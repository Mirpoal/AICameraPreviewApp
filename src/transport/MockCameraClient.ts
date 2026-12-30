import {
  createUuid,
  type AckPayload,
  type AlertPayload,
  type Asset,
  type AssetsPage,
  type CameraParams,
  type Capabilities,
  type CommandPayload,
  type ConnectionStatus,
  type Detection,
  type DeviceState,
  type EdgeAiSettings,
  type PerceptionPayload,
} from '../protocol';
import type {
  CameraClient,
  CameraClientEvents,
  ListAssetsParams,
  MockSimulationOptions,
  PreviewSource,
} from './CameraClient';
import { loadEdgeAiSettings, saveEdgeAiSettings } from './storage';

interface MockAssetInternal extends Asset {
  dataUrl: string;
  durationSec?: number;
  sceneSeed: number;
}

type ListenerMap = {
  [K in keyof CameraClientEvents]: Set<CameraClientEvents[K]>;
};

const SENSITIVITY_CONF_THRESHOLD: Record<EdgeAiSettings['sensitivity'], number> = {
  low: 0.84,
  medium: 0.72,
  high: 0.58,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * 在离屏 Canvas 上绘制仿真工业工作室/通道场景，同时返回画面中活动目标的真实归一化检测框
 */
function renderSimulatedScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
  params: CameraParams,
  seedOffset = 0,
): Detection[] {
  const t = timeSec + seedOffset;

  // 曝光增益映射（响应 manual exposureUs 与 ev 补偿）
  const baseEv = params.ev ?? 0;
  const manualFactor =
    params.exposureMode === 'manual' && typeof params.exposureUs === 'number'
      ? Math.log2(params.exposureUs / 16667) * 0.42
      : 0;
  const brightnessGain = clamp(1 + baseEv * 0.16 + manualFactor, 0.35, 1.85);

  // 1. 深色建筑通道背景与柔和光柱
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, '#0d1118');
  bgGrad.addColorStop(0.54, '#151b26');
  bgGrad.addColorStop(0.56, '#10141c');
  bgGrad.addColorStop(1, '#090b10');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. 建筑透视走廊线条与玻璃幕墙
  const vpX = width * 0.52;
  const vpY = height * 0.44;
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = Math.max(1, width * 0.0012);

  // 透视天花板与地面引导线
  const rays = [
    [0, 0],
    [width * 0.25, 0],
    [width * 0.78, 0],
    [width, 0],
    [0, height],
    [width * 0.18, height],
    [width * 0.48, height],
    [width * 0.82, height],
    [width, height],
  ];
  for (const [rx, ry] of rays) {
    ctx.beginPath();
    ctx.moveTo(vpX, vpY);
    ctx.lineTo(rx, ry);
    ctx.stroke();
  }

  // 纵深结构立柱与安全门框
  const depthSteps = [0.22, 0.42, 0.68];
  for (const d of depthSteps) {
    const leftX = vpX - width * 0.46 * d;
    const rightX = vpX + width * 0.46 * d;
    const topY = vpY - height * 0.42 * d;
    const botY = vpY + height * 0.46 * d;
    ctx.strokeRect(leftX, topY, rightX - leftX, botY - topY);
  }

  // 3. 顶部工业照明灯带与暖色光锥
  const lightPositions = [0.28, 0.52, 0.76];
  for (let i = 0; i < lightPositions.length; i++) {
    const lx = width * lightPositions[i];
    const ly = height * (0.14 + (i === 1 ? 0.04 : 0));
    const cone = ctx.createRadialGradient(lx, ly, 4, lx, ly + height * 0.25, width * 0.28);
    cone.addColorStop(0, `rgba(254, 240, 200, ${0.26 * brightnessGain})`);
    cone.addColorStop(0.45, `rgba(210, 224, 245, ${0.09 * brightnessGain})`);
    cone.addColorStop(1, 'rgba(10, 14, 22, 0)');
    ctx.fillStyle = cone;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = `rgba(255, 247, 220, ${clamp(0.85 * brightnessGain, 0.25, 1)})`;
    ctx.fillRect(lx - width * 0.035, ly, width * 0.07, Math.max(2, height * 0.008));
  }

  // 4. 地面高光反射带
  const floorGlow = ctx.createLinearGradient(0, height * 0.56, 0, height);
  floorGlow.addColorStop(0, `rgba(56, 189, 248, ${0.06 * brightnessGain})`);
  floorGlow.addColorStop(0.6, `rgba(245, 158, 11, ${0.05 * brightnessGain})`);
  floorGlow.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
  ctx.fillStyle = floorGlow;
  ctx.fillRect(0, height * 0.56, width, height * 0.44);

  // 5. 静态工作台与设备机柜剪影（右侧）
  const rackX = width * 0.77;
  const rackY = height * 0.33;
  const rackW = width * 0.14;
  const rackH = height * 0.42;
  ctx.fillStyle = '#141923';
  ctx.fillRect(rackX, rackY, rackW, rackH);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.strokeRect(rackX, rackY, rackW, rackH);
  for (let u = 0; u < 6; u++) {
    const uy = rackY + rackH * (0.1 + u * 0.13);
    ctx.fillStyle = '#1f2634';
    ctx.fillRect(rackX + rackW * 0.08, uy, rackW * 0.84, rackH * 0.08);
    ctx.fillStyle = u % 2 === 0 ? 'rgba(16, 185, 129, 0.7)' : 'rgba(245, 158, 11, 0.55)';
    ctx.fillRect(rackX + rackW * 0.14, uy + rackH * 0.025, rackW * 0.08, rackH * 0.028);
  }

  // 6. 活动目标 1：巡检人员（person）沿走廊自然走动
  const personPhase = t * 0.34;
  const personCenterX = 0.5 + Math.sin(personPhase) * 0.27;
  const personDepth = 0.5 + Math.cos(personPhase * 0.7) * 0.12;
  const personH = clamp(0.28 + personDepth * 0.16, 0.26, 0.44);
  const personW = personH * 0.36;
  const personX = clamp(personCenterX - personW / 2, 0.06, 0.86 - personW);
  const personY = clamp(0.42 + (0.44 - personH) * 0.5, 0.28, 0.56);
  const personVelocity = Math.abs(Math.cos(personPhase));
  const personMoving = personVelocity > 0.18;

  const px = personX * width;
  const py = personY * height;
  const pw = personW * width;
  const ph = personH * height;
  const stride = personMoving ? Math.sin(t * 5.2) * pw * 0.16 : 0;

  // 地面投影
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.beginPath();
  ctx.ellipse(px + pw * 0.5, py + ph * 0.99, pw * 0.48, ph * 0.045, 0, 0, Math.PI * 2);
  ctx.fill();

  // 人体剪影与反光背心轮廓
  const torsoGrad = ctx.createLinearGradient(px, py, px + pw, py + ph);
  torsoGrad.addColorStop(0, '#3b485e');
  torsoGrad.addColorStop(0.55, '#252e3f');
  torsoGrad.addColorStop(1, '#171c26');
  ctx.fillStyle = torsoGrad;

  // 头部
  ctx.beginPath();
  ctx.arc(px + pw * 0.5, py + ph * 0.11, pw * 0.21, 0, Math.PI * 2);
  ctx.fill();

  // 躯干
  ctx.beginPath();
  ctx.roundRect(px + pw * 0.22, py + ph * 0.22, pw * 0.56, ph * 0.39, Math.max(4, pw * 0.14));
  ctx.fill();

  // 高可见度安全条纹（工服反光带）
  ctx.fillStyle = `rgba(251, 191, 36, ${clamp(0.45 * brightnessGain, 0.18, 0.85)})`;
  ctx.fillRect(px + pw * 0.25, py + ph * 0.36, pw * 0.5, Math.max(2, ph * 0.032));
  ctx.fillRect(px + pw * 0.25, py + ph * 0.44, pw * 0.5, Math.max(2, ph * 0.025));

  // 双腿步态
  ctx.strokeStyle = '#1f2736';
  ctx.lineWidth = Math.max(4, pw * 0.16);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(px + pw * 0.39, py + ph * 0.59);
  ctx.lineTo(px + pw * 0.35 + stride, py + ph * 0.94);
  ctx.moveTo(px + pw * 0.61, py + ph * 0.59);
  ctx.lineTo(px + pw * 0.65 - stride, py + ph * 0.94);
  ctx.stroke();

  // 7. 活动目标 2：智能 AGV 搬运小车（motion_object）在前景横向移动
  const cartCycle = (t * 0.12) % 1;
  const cartVisible = cartCycle < 0.78;
  const detections: Detection[] = [
    {
      class: 'person',
      confidence: Number(clamp(0.87 + Math.sin(t * 1.4) * 0.07, 0.76, 0.97).toFixed(2)),
      moving: personMoving,
      box: [
        Number(personX.toFixed(4)),
        Number(personY.toFixed(4)),
        Number(personW.toFixed(4)),
        Number(personH.toFixed(4)),
      ],
    },
  ];

  if (cartVisible) {
    const progress = cartCycle / 0.78;
    const cartW = 0.145;
    const cartH = 0.145;
    const cartX = clamp(0.08 + progress * 0.58, 0.06, 0.74);
    const cartY = 0.68 + Math.sin(progress * Math.PI) * 0.04;
    const cx = cartX * width;
    const cy = cartY * height;
    const cw = cartW * width;
    const ch = cartH * height;

    // 投影
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx + cw * 0.5, cy + ch * 0.95, cw * 0.52, ch * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    // 车体与货箱
    ctx.fillStyle = '#243242';
    ctx.beginPath();
    ctx.roundRect(cx + cw * 0.06, cy + ch * 0.42, cw * 0.88, ch * 0.42, 6);
    ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(cx + cw * 0.16, cy + ch * 0.1, cw * 0.68, ch * 0.36, 4);
    ctx.fill();
    // 车头信号灯
    ctx.fillStyle = '#2dd4bf';
    ctx.fillRect(cx + cw * 0.86, cy + ch * 0.55, cw * 0.08, ch * 0.14);
    // 车轮
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(cx + cw * 0.24, cy + ch * 0.86, ch * 0.11, 0, Math.PI * 2);
    ctx.arc(cx + cw * 0.76, cy + ch * 0.86, ch * 0.11, 0, Math.PI * 2);
    ctx.fill();

    detections.push({
      class: 'motion_object',
      confidence: Number(clamp(0.76 + Math.cos(t * 2.1) * 0.09, 0.64, 0.91).toFixed(2)),
      moving: true,
      box: [
        Number(cartX.toFixed(4)),
        Number(cartY.toFixed(4)),
        Number(cartW.toFixed(4)),
        Number(cartH.toFixed(4)),
      ],
    });
  }

  // 8. 曝光补偿叠层（模拟 ISP 暗部/高光变化）
  if (brightnessGain < 0.98) {
    ctx.fillStyle = `rgba(0, 0, 0, ${clamp((1 - brightnessGain) * 0.82, 0, 0.68)})`;
    ctx.fillRect(0, 0, width, height);
  } else if (brightnessGain > 1.03) {
    ctx.fillStyle = `rgba(255, 252, 245, ${clamp((brightnessGain - 1) * 0.3, 0, 0.32)})`;
    ctx.fillRect(0, 0, width, height);
  }

  // 9. 镜头轻微暗角（模拟广角模组光学质感）
  const vignette = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.34,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.76,
  );
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.44)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);

  ctx.restore();
  return detections;
}

function captureSnapshotDataUrl(
  timeSec: number,
  params: CameraParams,
  seedOffset: number,
  w = 640,
  h = 360,
): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  renderSimulatedScene(ctx, w, h, timeSec, params, seedOffset);
  return canvas.toDataURL('image/jpeg', 0.86);
}

export class MockCameraClient implements CameraClient {
  readonly mode = 'mock' as const;
  readonly displayName = 'RV1126B 离线演示机';
  readonly endpointLabel = 'Mock 本地仿真通道';

  private listeners: ListenerMap = {
    status: new Set(),
    state: new Set(),
    capabilities: new Set(),
    ack: new Set(),
    perception: new Set(),
    alert: new Set(),
    preview: new Set(),
  };

  private connected = false;
  private startPerfMs = performance.now();
  private latestDetections: Detection[] = [];
  private recordTimer: number | null = null;
  private perceptionTimer: number | null = null;
  private alertCooldownMs = 0;
  private eventSeq = 100;
  private alertSeq = 1;
  private aiSettings: EdgeAiSettings = loadEdgeAiSettings();

  private simOptions: MockSimulationOptions = {
    paramsWritable: true,
    lowStorage: false,
    hideBattery: false,
  };

  private capabilities: Capabilities = {
    formats: [
      [3840, 2160, 25],
      [2560, 1440, 30],
      [1920, 1080, 30],
      [1920, 1080, 60],
      [1280, 720, 60],
    ],
    exposureModes: ['auto', 'manual'],
    paramsWritable: true,
    exposureUs: [500, 33000],
    ev: [-2, 2],
    aiConfigurable: true,
  };

  private state: DeviceState = {
    bootId: `mock-rv1126b-${Math.random().toString(16).slice(2, 8)}`,
    rev: 1,
    mode: 'photo',
    recording: false,
    captureState: 'IDLE',
    recordMs: 0,
    batteryPct: 86,
    storageFreeBytes: 18_420_000_000,
    params: {
      width: 1920,
      height: 1080,
      fps: 30,
      exposureMode: 'auto',
      exposureUs: 16667,
      ev: 0,
    },
  };

  private assets: MockAssetInternal[] = [];

  constructor() {
    this.seedInitialAssets();
  }

  private seedInitialAssets(): void {
    const now = Date.now();
    const seeds: Array<{ type: 'photo' | 'video'; minsAgo: number; size: number; seed: number; durationSec?: number }> = [
      { type: 'photo', minsAgo: 4, size: 2_840_120, seed: 12.4 },
      { type: 'video', minsAgo: 18, size: 24_610_400, seed: 25.1, durationSec: 18 },
      { type: 'photo', minsAgo: 42, size: 3_120_880, seed: 41.7 },
      { type: 'photo', minsAgo: 95, size: 2_590_440, seed: 63.2 },
      { type: 'video', minsAgo: 160, size: 41_220_000, seed: 88.9, durationSec: 32 },
      { type: 'photo', minsAgo: 280, size: 2_980_012, seed: 112.3 },
      { type: 'video', minsAgo: 410, size: 19_850_600, seed: 147.6, durationSec: 14 },
      { type: 'photo', minsAgo: 620, size: 3_410_290, seed: 195.0 },
    ];

    this.assets = seeds.map((item, idx) => {
      const id = `${item.type === 'photo' ? 'IMG' : 'VID'}_${20261229}_${String(1040 - idx * 7).padStart(4, '0')}`;
      const dataUrl = captureSnapshotDataUrl(item.seed, this.state.params, item.seed, 640, 360);
      return {
        id,
        type: item.type,
        createdAt: new Date(now - item.minsAgo * 60_000).toISOString(),
        size: item.size,
        thumbnailUrl: dataUrl,
        dataUrl,
        durationSec: item.durationSec,
        sceneSeed: item.seed,
      };
    });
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

  private bumpState(patch: Partial<DeviceState>): void {
    this.state = {
      ...this.state,
      ...patch,
      rev: this.state.rev + 1,
    };
    this.emit('state', { ...this.state, params: { ...this.state.params } });
  }

  async connect(): Promise<void> {
    this.emit('status', 'connecting', '正在初始化本地仿真管线');
    await new Promise((r) => window.setTimeout(r, 180));
    this.connected = true;
    this.startPerfMs = performance.now();
    this.emit('status', 'connected', '离线演示模式就绪');
    this.emit('capabilities', { ...this.capabilities });
    this.emit('state', { ...this.state, params: { ...this.state.params } });
    this.startPerceptionLoop();
    await this.startPreview();
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.stopPerceptionLoop();
    this.stopRecordLoop();
    await this.stopPreview();
    this.emit('status', 'disconnected');
  }

  async getCapabilities(): Promise<Capabilities> {
    return { ...this.capabilities };
  }

  async listAssets(params?: ListAssetsParams): Promise<AssetsPage> {
    const limit = params?.limit ?? 6;
    const typeFilter = params?.type ?? 'all';
    const filtered =
      typeFilter === 'all'
        ? this.assets
        : this.assets.filter((item) => item.type === typeFilter);

    const startIdx = params?.cursor ? Math.max(0, Number.parseInt(params.cursor, 10) || 0) : 0;
    const slice = filtered.slice(startIdx, startIdx + limit);
    const nextIdx = startIdx + slice.length;
    const nextCursor = nextIdx < filtered.length ? String(nextIdx) : null;

    return {
      items: slice.map(({ id, type, createdAt, size, thumbnailUrl }) => ({
        id,
        type,
        createdAt,
        size,
        thumbnailUrl,
      })),
      nextCursor,
    };
  }

  async deleteAsset(id: string): Promise<void> {
    const idx = this.assets.findIndex((a) => a.id === id);
    if (idx >= 0) {
      const removed = this.assets[idx];
      this.assets.splice(idx, 1);
      if (this.state.storageFreeBytes !== null) {
        this.bumpState({
          storageFreeBytes: this.state.storageFreeBytes + removed.size,
        });
      }
    }
  }

  async getAssetMediaUrl(asset: Asset): Promise<string> {
    const found = this.assets.find((a) => a.id === asset.id);
    return found?.dataUrl ?? asset.thumbnailUrl ?? '';
  }

  async getThumbnailSrc(asset: Asset): Promise<string | null> {
    const found = this.assets.find((a) => a.id === asset.id);
    return found?.thumbnailUrl ?? asset.thumbnailUrl;
  }

  async downloadAsset(asset: Asset): Promise<void> {
    const found = this.assets.find((a) => a.id === asset.id);
    const dataUrl = found?.dataUrl ?? asset.thumbnailUrl;
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${asset.id}.${asset.type === 'photo' ? 'jpg' : 'jpg'}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async sendCommand(payload: CommandPayload): Promise<AckPayload> {
    const cmdId = createUuid();
    if (!this.connected) {
      const ack: AckPayload = { code: 'unavailable' };
      this.emit('ack', ack, cmdId);
      return ack;
    }

    switch (payload.op) {
      case 'mode.set': {
        if (this.state.recording || this.state.captureState === 'PHOTO_CAPTURING') {
          const ack: AckPayload = { code: 'busy' };
          this.emit('ack', ack, cmdId);
          return ack;
        }
        this.bumpState({ mode: payload.mode, captureState: 'IDLE', recordMs: 0 });
        const ack: AckPayload = { code: 'ok' };
        this.emit('ack', ack, cmdId);
        return ack;
      }

      case 'params.set': {
        if (!this.capabilities.paramsWritable) {
          const ack: AckPayload = { code: 'unsupported' };
          this.emit('ack', ack, cmdId);
          return ack;
        }
        if (this.state.recording || this.state.captureState === 'PHOTO_CAPTURING') {
          const ack: AckPayload = { code: 'busy' };
          this.emit('ack', ack, cmdId);
          return ack;
        }
        const merged: CameraParams = {
          ...this.state.params,
          ...payload.params,
        };
        this.bumpState({ params: merged });
        const ack: AckPayload = { code: 'ok' };
        this.emit('ack', ack, cmdId);
        return ack;
      }

      case 'shutter.trigger': {
        if (this.state.captureState === 'PHOTO_CAPTURING') {
          const ack: AckPayload = { code: 'busy' };
          this.emit('ack', ack, cmdId);
          return ack;
        }

        if (
          this.state.storageFreeBytes !== null &&
          this.state.storageFreeBytes < 20_000_000 &&
          !this.state.recording
        ) {
          const ack: AckPayload = { code: 'storage_full' };
          this.emit('ack', ack, cmdId);
          return ack;
        }

        if (this.state.mode === 'photo') {
          this.bumpState({ captureState: 'PHOTO_CAPTURING' });
          await new Promise((r) => window.setTimeout(r, 420));
          const nowSec = (performance.now() - this.startPerfMs) / 1000;
          const snapshot = captureSnapshotDataUrl(nowSec, this.state.params, 0, 960, 540);
          const assetId = `IMG_${Date.now().toString().slice(-6)}`;
          const photoSize = 2_400_000 + Math.floor(Math.random() * 1_100_000);
          this.assets.unshift({
            id: assetId,
            type: 'photo',
            createdAt: new Date().toISOString(),
            size: photoSize,
            thumbnailUrl: snapshot,
            dataUrl: snapshot,
            sceneSeed: nowSec,
          });
          this.bumpState({
            captureState: 'IDLE',
            storageFreeBytes:
              this.state.storageFreeBytes !== null
                ? Math.max(0, this.state.storageFreeBytes - photoSize)
                : null,
          });
          const ack: AckPayload = { code: 'ok', assetId };
          this.emit('ack', ack, cmdId);
          return ack;
        }

        // 录像启停
        if (!this.state.recording) {
          this.bumpState({
            recording: true,
            captureState: 'RECORDING',
            recordMs: 0,
          });
          this.startRecordLoop();
          const ack: AckPayload = { code: 'ok' };
          this.emit('ack', ack, cmdId);
          return ack;
        } else {
          const elapsed = this.state.recordMs;
          this.stopRecordLoop();
          const nowSec = (performance.now() - this.startPerfMs) / 1000;
          const snapshot = captureSnapshotDataUrl(nowSec, this.state.params, 0, 960, 540);
          const assetId = `VID_${Date.now().toString().slice(-6)}`;
          const videoSize = Math.max(3_200_000, Math.round((elapsed / 1000) * 1_650_000));
          this.assets.unshift({
            id: assetId,
            type: 'video',
            createdAt: new Date().toISOString(),
            size: videoSize,
            thumbnailUrl: snapshot,
            dataUrl: snapshot,
            durationSec: Math.max(1, Math.round(elapsed / 1000)),
            sceneSeed: nowSec,
          });
          this.bumpState({
            recording: false,
            captureState: 'IDLE',
            recordMs: 0,
            storageFreeBytes:
              this.state.storageFreeBytes !== null
                ? Math.max(0, this.state.storageFreeBytes - videoSize)
                : null,
          });
          const ack: AckPayload = { code: 'ok', assetId };
          this.emit('ack', ack, cmdId);
          return ack;
        }
      }
    }
  }

  async startPreview(): Promise<PreviewSource | null> {
    const source: PreviewSource = {
      kind: 'canvas',
      aspectRatio: 16 / 9,
      renderFrame: (ctx, width, height, nowMs) => {
        const elapsedSec = (nowMs - this.startPerfMs) / 1000;
        const detections = renderSimulatedScene(ctx, width, height, elapsedSec, this.state.params, 0);
        this.latestDetections = detections;
      },
    };
    this.emit('preview', source);
    return source;
  }

  async stopPreview(): Promise<void> {
    this.emit('preview', null);
  }

  getEdgeAiSettings(): EdgeAiSettings {
    return { ...this.aiSettings };
  }

  updateEdgeAiSettings(next: EdgeAiSettings): void {
    this.aiSettings = { ...next };
    saveEdgeAiSettings(this.aiSettings);
    if (!this.aiSettings.enabled) {
      this.emit('perception', {
        eventId: `evt-${++this.eventSeq}`,
        stampMs: Date.now(),
        thumbnailUrl: null,
        objects: [],
      });
    }
  }

  getSimulationOptions(): MockSimulationOptions {
    return { ...this.simOptions };
  }

  setSimulationOptions(patch: Partial<MockSimulationOptions>): void {
    this.simOptions = { ...this.simOptions, ...patch };
    this.capabilities = {
      ...this.capabilities,
      paramsWritable: this.simOptions.paramsWritable,
    };
    this.emit('capabilities', { ...this.capabilities });

    this.bumpState({
      storageFreeBytes: this.simOptions.lowStorage ? 240_000_000 : 18_420_000_000,
      batteryPct: this.simOptions.hideBattery ? null : 86,
    });
  }

  simulateAckError(code: AckPayload['code']): void {
    this.emit('ack', { code }, createUuid());
  }

  private startRecordLoop(): void {
    this.stopRecordLoop();
    const startedAt = performance.now();
    this.recordTimer = window.setInterval(() => {
      const elapsed = Math.floor(performance.now() - startedAt);
      this.state = {
        ...this.state,
        recordMs: elapsed,
        rev: this.state.rev + 1,
      };
      this.emit('state', { ...this.state, params: { ...this.state.params } });
    }, 200);
  }

  private stopRecordLoop(): void {
    if (this.recordTimer !== null) {
      window.clearInterval(this.recordTimer);
      this.recordTimer = null;
    }
  }

  private startPerceptionLoop(): void {
    this.stopPerceptionLoop();
    this.perceptionTimer = window.setInterval(() => {
      if (!this.connected) return;
      const now = Date.now();
      if (!this.aiSettings.enabled) {
        return;
      }

      const threshold = SENSITIVITY_CONF_THRESHOLD[this.aiSettings.sensitivity];
      const filtered = this.latestDetections.filter((d) => d.confidence >= threshold);

      const eventId = `evt-${++this.eventSeq}`;
      const shouldAttachThumb = this.eventSeq % 12 === 0 && filtered.length > 0;
      const nowSec = (performance.now() - this.startPerfMs) / 1000;
      const thumb = shouldAttachThumb
        ? captureSnapshotDataUrl(nowSec, this.state.params, 0, 320, 180)
        : null;

      this.emit('perception', {
        eventId,
        stampMs: now,
        thumbnailUrl: thumb,
        objects: filtered,
      });

      // 周期触发模拟告警（受灵敏度控制间隔）
      const minInterval =
        this.aiSettings.sensitivity === 'high'
          ? 7000
          : this.aiSettings.sensitivity === 'medium'
            ? 12000
            : 20000;
      const alertCandidate = filtered.find((d) => d.moving && d.confidence >= threshold + 0.04);

      if (alertCandidate && now - this.alertCooldownMs >= minInterval) {
        this.alertCooldownMs = now;
        const alertThumb =
          thumb ?? captureSnapshotDataUrl(nowSec, this.state.params, 0, 320, 180);
        // 先带缩略图补发一条关联 perception 便于时间线匹配缩略图
        this.emit('perception', {
          eventId,
          stampMs: now,
          thumbnailUrl: alertThumb,
          objects: filtered,
        });
        const alertPayload: AlertPayload = {
          alertId: `alt-${++this.alertSeq}`,
          sourceEventId: eventId,
          stampMs: now,
          object: alertCandidate,
        };
        this.emit('alert', alertPayload);
      }
    }, 240);
  }

  private stopPerceptionLoop(): void {
    if (this.perceptionTimer !== null) {
      window.clearInterval(this.perceptionTimer);
      this.perceptionTimer = null;
    }
  }
}
