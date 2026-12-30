import {
  createUuid,
  parseAssetsPage,
  parseCapabilities,
  parseDownlinkMessage,
  type AckPayload,
  type Asset,
  type AssetsPage,
  type Capabilities,
  type CommandPayload,
  type ConnectionProfile,
  type EdgeAiSettings,
  type UplinkCommand,
} from '../protocol';
import type {
  CameraClient,
  CameraClientEvents,
  ConnectionTestResult,
  ListAssetsParams,
  PreviewSource,
} from './CameraClient';
import { DEFAULT_EDGE_AI_SETTINGS } from './storage';

type ListenerMap = {
  [K in keyof CameraClientEvents]: Set<CameraClientEvents[K]>;
};

interface PendingCommand {
  resolve: (ack: AckPayload) => void;
  timer: number;
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return 'https://192.168.42.1:8443';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function toWebSocketUrl(baseUrl: string, token: string): string {
  const normalized = normalizeBaseUrl(baseUrl);
  const wsBase = normalized.replace(/^http/i, (m) => (m.toLowerCase() === 'https' ? 'wss' : 'ws'));
  const url = new URL(`${wsBase}/api/v1/ws`);
  // 浏览器原生 WebSocket 无法自定义 Authorization Header，通过 query 透传供 web-hub 鉴权
  if (token.trim()) {
    url.searchParams.set('token', token.trim());
  }
  return url.toString();
}

export async function testLiveConnection(
  baseUrl: string,
  token: string,
  timeoutMs = 5000,
): Promise<ConnectionTestResult> {
  const normalized = normalizeBaseUrl(baseUrl);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = performance.now();

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (token.trim()) {
      headers.Authorization = `Bearer ${token.trim()}`;
    }

    const res = await fetch(`${normalized}/api/v1/capabilities`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    const latencyMs = Math.round(performance.now() - startedAt);

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        latencyMs,
        error: `鉴权失败 (HTTP ${res.status})，请检查 Bearer Token`,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        latencyMs,
        error: `设备返回异常状态 HTTP ${res.status}`,
      };
    }

    const json: unknown = await res.json();
    const capabilities = parseCapabilities(json);
    return {
      ok: true,
      latencyMs,
      capabilities,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - startedAt);
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    const isHttps = normalized.startsWith('https://');
    return {
      ok: false,
      latencyMs,
      isTlsCertLikely: !isAbort && isHttps,
      error: isAbort
        ? `连接超时 (${timeoutMs}ms)，请确认手机与相机在同一局域网或热点下`
        : isHttps
          ? '请求被拦截或证书未信任（若设备使用自签名 HTTPS 证书，请先在系统浏览器访问该地址并信任证书）'
          : '无法连接到设备，请检查 IP 地址、端口与 CORS 配置',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * 真实嵌入式设备适配器（对接 Rockchip RV1126B Go web-hub）
 * 严格遵循：
 * - REST: GET /api/v1/capabilities, /api/v1/assets, /api/v1/assets/{id}, /thumbnail, DELETE
 * - WebRTC WHEP: POST /api/v1/preview/whep
 * - WebSocket: GET /api/v1/ws (v: 1)
 */
export class LiveCameraClient implements CameraClient {
  readonly mode = 'live' as const;
  readonly displayName: string;
  readonly endpointLabel: string;

  private readonly baseUrl: string;
  private readonly token: string;

  private listeners: ListenerMap = {
    status: new Set(),
    state: new Set(),
    capabilities: new Set(),
    ack: new Set(),
    perception: new Set(),
    alert: new Set(),
    preview: new Set(),
  };

  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private whepResourceUrl: string | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private intentionallyClosed = false;
  private lastBootId: string | null = null;
  private lastRev = -1;
  private pendingCommands = new Map<string, PendingCommand>();
  private blobUrlCache = new Map<string, string>();
  private edgeAiSettings: EdgeAiSettings = { ...DEFAULT_EDGE_AI_SETTINGS };

  constructor(profile: ConnectionProfile) {
    this.baseUrl = normalizeBaseUrl(profile.baseUrl);
    this.token = profile.token.trim();
    this.displayName = profile.deviceName.trim() || 'SmartCamera';
    this.endpointLabel = this.baseUrl.replace(/^https?:\/\//i, '');
  }

  private emit<K extends keyof CameraClientEvents>(
    event: K,
    ...args: Parameters<CameraClientEvents[K]>
  ): void {
    for (const listener of this.listeners[event]) {
      (listener as (...a: Parameters<CameraClientEvents[K]>) => void)(...args);
    }
  }

  on<K extends keyof CameraClientEvents>(
    event: K,
    listener: CameraClientEvents[K],
  ): () => void {
    this.listeners[event].add(listener);
    return () => {
      this.listeners[event].delete(listener);
    };
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...(extra ?? {}) };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    return headers;
  }

  private resolveUrl(pathOrUrl: string): string {
    if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
    const prefix = pathOrUrl.startsWith('/') ? '' : '/';
    return `${this.baseUrl}${prefix}${pathOrUrl}`;
  }

  async connect(): Promise<void> {
    this.intentionallyClosed = false;
    this.reconnectAttempt = 0;
    this.emit('status', 'connecting', `正在连接 ${this.endpointLabel}`);

    try {
      const cap = await this.getCapabilities();
      this.emit('capabilities', cap);
    } catch (err) {
      const message = err instanceof Error ? err.message : '无法获取设备能力信息';
      this.emit('status', 'error', message);
    }

    this.openWebSocket();
    void this.startPreview();
  }

  async disconnect(): Promise<void> {
    this.intentionallyClosed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'client_disconnect');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    for (const [, pending] of this.pendingCommands) {
      window.clearTimeout(pending.timer);
      pending.resolve({ code: 'unavailable' });
    }
    this.pendingCommands.clear();
    await this.stopPreview();
    this.revokeCachedUrls();
    this.emit('status', 'disconnected');
  }

  private openWebSocket(): void {
    if (this.intentionallyClosed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const wsUrl = toWebSocketUrl(this.baseUrl, this.token);
    const socket = new WebSocket(wsUrl);
    this.ws = socket;

    socket.onopen = () => {
      this.reconnectAttempt = 0;
      this.emit('status', 'connected', `已连接 ${this.endpointLabel}`);
    };

    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      try {
        const parsed: unknown = JSON.parse(event.data);
        const msg = parseDownlinkMessage(parsed);
        if (!msg) return;

        switch (msg.type) {
          case 'state': {
            // 检测设备重启 (bootId 变化) 或乱序 rev
            if (this.lastBootId !== msg.payload.bootId) {
              this.lastBootId = msg.payload.bootId;
              this.lastRev = msg.payload.rev;
              this.emit('state', msg.payload);
            } else if (msg.payload.rev >= this.lastRev) {
              this.lastRev = msg.payload.rev;
              this.emit('state', msg.payload);
            }
            break;
          }
          case 'ack': {
            if (msg.id && this.pendingCommands.has(msg.id)) {
              const entry = this.pendingCommands.get(msg.id)!;
              window.clearTimeout(entry.timer);
              this.pendingCommands.delete(msg.id);
              entry.resolve(msg.payload);
            }
            this.emit('ack', msg.payload, msg.id);
            break;
          }
          case 'perception': {
            const thumb = msg.payload.thumbnailUrl
              ? this.resolveUrl(msg.payload.thumbnailUrl)
              : null;
            this.emit('perception', { ...msg.payload, thumbnailUrl: thumb });
            break;
          }
          case 'alert': {
            this.emit('alert', msg.payload);
            break;
          }
        }
      } catch {
        // 忽略非法 JSON 帧
      }
    };

    socket.onerror = () => {
      // onclose 会统一处理重连调度
    };

    socket.onclose = () => {
      this.ws = null;
      if (this.intentionallyClosed) return;
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    this.reconnectAttempt += 1;
    const delayMs = Math.min(10_000, 1000 * Math.pow(1.6, Math.min(this.reconnectAttempt - 1, 5)));
    this.emit(
      'status',
      'reconnecting',
      `连接中断，${Math.round(delayMs / 1000)}s 后重试 (#${this.reconnectAttempt})`,
    );
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openWebSocket();
      void this.getCapabilities()
        .then((cap) => this.emit('capabilities', cap))
        .catch(() => {
          // 保持重连循环
        });
    }, delayMs);
  }

  async getCapabilities(): Promise<Capabilities> {
    const res = await fetch(`${this.baseUrl}/api/v1/capabilities`, {
      method: 'GET',
      headers: this.buildHeaders({ Accept: 'application/json' }),
    });
    if (!res.ok) {
      throw new Error(`获取 capabilities 失败 (HTTP ${res.status})`);
    }
    const json: unknown = await res.json();
    return parseCapabilities(json);
  }

  async listAssets(params?: ListAssetsParams): Promise<AssetsPage> {
    const url = new URL(`${this.baseUrl}/api/v1/assets`);
    if (params?.cursor) url.searchParams.set('cursor', params.cursor);
    if (params?.limit) url.searchParams.set('limit', String(params.limit));
    if (params?.type && params.type !== 'all') url.searchParams.set('type', params.type);

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: this.buildHeaders({ Accept: 'application/json' }),
    });
    if (!res.ok) {
      throw new Error(`获取相册列表失败 (HTTP ${res.status})`);
    }
    const json: unknown = await res.json();
    return parseAssetsPage(json);
  }

  async deleteAsset(id: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/v1/assets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.buildHeaders(),
    });
    if (!res.ok) {
      throw new Error(`删除媒体失败 (HTTP ${res.status})`);
    }
  }

  async getAssetMediaUrl(asset: Asset, opts?: { download?: boolean }): Promise<string> {
    const url = new URL(`${this.baseUrl}/api/v1/assets/${encodeURIComponent(asset.id)}`);
    if (opts?.download) {
      url.searchParams.set('download', '1');
    }
    // 照片且需要 Bearer Token 时走鉴权 fetch -> ObjectURL；视频直接返回直链以原生支持 HTTP Range 206 拖动播放
    if (asset.type === 'photo' && this.token && !opts?.download) {
      return this.fetchAuthenticatedObjectUrl(url.toString());
    }
    if (this.token) {
      url.searchParams.set('token', this.token);
    }
    return url.toString();
  }

  async getThumbnailSrc(asset: Asset): Promise<string | null> {
    const rawUrl = asset.thumbnailUrl
      ? this.resolveUrl(asset.thumbnailUrl)
      : `${this.baseUrl}/api/v1/assets/${encodeURIComponent(asset.id)}/thumbnail`;

    if (!this.token) {
      return rawUrl;
    }
    try {
      return await this.fetchAuthenticatedObjectUrl(rawUrl);
    } catch {
      return null;
    }
  }

  async downloadAsset(asset: Asset): Promise<void> {
    const downloadUrl = `${this.baseUrl}/api/v1/assets/${encodeURIComponent(asset.id)}?download=1`;
    if (this.token) {
      const res = await fetch(downloadUrl, {
        method: 'GET',
        headers: this.buildHeaders(),
      });
      if (!res.ok) throw new Error(`下载失败 (HTTP ${res.status})`);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = `${asset.id}.${asset.type === 'photo' ? 'jpg' : 'mp4'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
      return;
    }

    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `${asset.id}.${asset.type === 'photo' ? 'jpg' : 'mp4'}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async sendCommand(payload: CommandPayload): Promise<AckPayload> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      const ack: AckPayload = { code: 'unavailable' };
      this.emit('ack', ack);
      return ack;
    }

    const id = createUuid();
    const cmd: UplinkCommand = {
      v: 1,
      type: 'cmd',
      id,
      payload,
    };

    return new Promise<AckPayload>((resolve) => {
      const timer = window.setTimeout(() => {
        this.pendingCommands.delete(id);
        resolve({ code: 'unavailable' });
      }, 6000);

      this.pendingCommands.set(id, { resolve, timer });
      try {
        this.ws!.send(JSON.stringify(cmd));
      } catch {
        window.clearTimeout(timer);
        this.pendingCommands.delete(id);
        resolve({ code: 'unavailable' });
      }
    });
  }

  /**
   * WebRTC WHEP 实时预览建链（POST /api/v1/preview/whep）
   */
  async startPreview(): Promise<PreviewSource | null> {
    await this.stopPreview();

    if (typeof RTCPeerConnection === 'undefined') {
      this.emit('preview', null, '当前 WebView 不支持 WebRTC');
      return null;
    }

    try {
      const pc = new RTCPeerConnection({
        // 纯局域网直连，无需外部 STUN/TURN 服务器
        iceServers: [],
      });
      this.pc = pc;

      const remoteStream = new MediaStream();
      pc.ontrack = (evt) => {
        for (const track of evt.streams[0]?.getTracks() ?? [evt.track]) {
          remoteStream.addTrack(track);
        }
        this.emit('preview', { kind: 'stream', stream: remoteStream, aspectRatio: 16 / 9 });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          this.emit('preview', null, 'WHEP 实时视频流中断');
        }
      };

      pc.addTransceiver('video', { direction: 'recvonly' });
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      // 等待本地局域网 ICE Candidate 收集完成（最多 1.2s）
      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === 'complete') {
          resolve();
          return;
        }
        const timeout = window.setTimeout(resolve, 1200);
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') {
            window.clearTimeout(timeout);
            resolve();
          }
        };
      });

      const sdpOffer = pc.localDescription?.sdp ?? offer.sdp ?? '';
      const res = await fetch(`${this.baseUrl}/api/v1/preview/whep`, {
        method: 'POST',
        headers: this.buildHeaders({
          'Content-Type': 'application/sdp',
          Accept: 'application/sdp',
        }),
        body: sdpOffer,
      });

      if (!res.ok) {
        throw new Error(`WHEP 建链失败 (HTTP ${res.status})`);
      }

      const locationHeader = res.headers.get('Location');
      if (locationHeader) {
        this.whepResourceUrl = this.resolveUrl(locationHeader);
      }

      const answerSdp = await res.text();
      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      return { kind: 'stream', stream: remoteStream, aspectRatio: 16 / 9 };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'WHEP 预览建链失败';
      this.emit('preview', null, msg);
      return null;
    }
  }

  async stopPreview(): Promise<void> {
    if (this.whepResourceUrl) {
      const urlToDelete = this.whepResourceUrl;
      this.whepResourceUrl = null;
      void fetch(urlToDelete, {
        method: 'DELETE',
        headers: this.buildHeaders(),
      }).catch(() => {
        // 清理失败忽略
      });
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    this.emit('preview', null);
  }

  getEdgeAiSettings(): EdgeAiSettings {
    return { ...this.edgeAiSettings };
  }

  updateEdgeAiSettings(next: EdgeAiSettings): void {
    this.edgeAiSettings = { ...next };
  }

  private async fetchAuthenticatedObjectUrl(url: string): Promise<string> {
    const cached = this.blobUrlCache.get(url);
    if (cached) return cached;
    const res = await fetch(url, {
      method: 'GET',
      headers: this.buildHeaders(),
    });
    if (!res.ok) {
      throw new Error(`加载受保护资源失败 (HTTP ${res.status})`);
    }
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    this.blobUrlCache.set(url, objUrl);
    return objUrl;
  }

  private revokeCachedUrls(): void {
    for (const objUrl of this.blobUrlCache.values()) {
      URL.revokeObjectURL(objUrl);
    }
    this.blobUrlCache.clear();
  }
}
