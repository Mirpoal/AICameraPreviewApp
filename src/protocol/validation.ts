import type {
  AckCode,
  AckPayload,
  AlertPayload,
  Asset,
  AssetsPage,
  CameraParams,
  Capabilities,
  CaptureState,
  Detection,
  DeviceState,
  DownlinkMessage,
  ExposureMode,
  FormatTuple,
  PerceptionPayload,
} from './types';

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isFiniteNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

const ACK_CODES: ReadonlySet<AckCode> = new Set([
  'ok',
  'invalid',
  'unsupported',
  'busy',
  'storage_full',
  'unavailable',
  'internal',
]);

const CAPTURE_STATES: ReadonlySet<CaptureState> = new Set([
  'IDLE',
  'RECORDING',
  'PHOTO_CAPTURING',
]);

export function parseDetection(raw: unknown): Detection | null {
  if (!isRecord(raw)) return null;
  if (raw.class !== 'person' && raw.class !== 'motion_object') return null;
  if (!isFiniteNumber(raw.confidence) || typeof raw.moving !== 'boolean') return null;
  if (!Array.isArray(raw.box) || raw.box.length !== 4) return null;
  const [x, y, w, h] = raw.box;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(w) || !isFiniteNumber(h)) {
    return null;
  }
  return {
    class: raw.class,
    confidence: Math.max(0, Math.min(1, raw.confidence)),
    moving: raw.moving,
    box: [x, y, w, h],
  };
}

export function parseCameraParams(raw: unknown): CameraParams | null {
  if (!isRecord(raw)) return null;
  if (!isFiniteNumber(raw.width) || !isFiniteNumber(raw.height) || !isFiniteNumber(raw.fps)) {
    return null;
  }
  const exposureMode: ExposureMode = raw.exposureMode === 'manual' ? 'manual' : 'auto';
  const params: CameraParams = {
    width: raw.width,
    height: raw.height,
    fps: raw.fps,
    exposureMode,
  };
  if (isFiniteNumber(raw.exposureUs)) params.exposureUs = raw.exposureUs;
  if (isFiniteNumber(raw.ev)) params.ev = raw.ev;
  return params;
}

export function parseCapabilities(raw: unknown): Capabilities {
  if (!isRecord(raw)) {
    throw new Error('capabilities 响应格式无效');
  }

  const formats: FormatTuple[] = Array.isArray(raw.formats)
    ? raw.formats
        .filter(
          (item): item is FormatTuple =>
            Array.isArray(item) &&
            item.length === 3 &&
            isFiniteNumber(item[0]) &&
            isFiniteNumber(item[1]) &&
            isFiniteNumber(item[2]),
        )
        .map(([w, h, fps]) => [w, h, fps])
    : [];

  const exposureModes: ExposureMode[] = Array.isArray(raw.exposureModes)
    ? raw.exposureModes.filter((m): m is ExposureMode => m === 'auto' || m === 'manual')
    : ['auto'];

  const cap: Capabilities = {
    formats,
    exposureModes: exposureModes.length > 0 ? exposureModes : ['auto'],
    paramsWritable: Boolean(raw.paramsWritable),
  };

  if (
    Array.isArray(raw.exposureUs) &&
    raw.exposureUs.length === 2 &&
    isFiniteNumber(raw.exposureUs[0]) &&
    isFiniteNumber(raw.exposureUs[1])
  ) {
    cap.exposureUs = [raw.exposureUs[0], raw.exposureUs[1]];
  }

  if (
    Array.isArray(raw.ev) &&
    raw.ev.length === 2 &&
    isFiniteNumber(raw.ev[0]) &&
    isFiniteNumber(raw.ev[1])
  ) {
    cap.ev = [raw.ev[0], raw.ev[1]];
  }

  if (typeof raw.aiConfigurable === 'boolean') {
    cap.aiConfigurable = raw.aiConfigurable;
  }

  return cap;
}

export function parseAsset(raw: unknown): Asset | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || (raw.type !== 'photo' && raw.type !== 'video')) {
    return null;
  }
  return {
    id: raw.id,
    type: raw.type,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    size: isFiniteNumber(raw.size) ? raw.size : 0,
    thumbnailUrl: typeof raw.thumbnailUrl === 'string' ? raw.thumbnailUrl : null,
  };
}

export function parseAssetsPage(raw: unknown): AssetsPage {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    throw new Error('assets 列表响应格式无效');
  }
  const items = raw.items
    .map(parseAsset)
    .filter((item): item is Asset => item !== null);
  const nextCursor = typeof raw.nextCursor === 'string' ? raw.nextCursor : null;
  return { items, nextCursor };
}

export function parseDownlinkMessage(raw: unknown): DownlinkMessage | null {
  if (!isRecord(raw) || raw.v !== 1 || typeof raw.type !== 'string') {
    return null;
  }

  // 兼容标准 { v: 1, type, payload: {...} } 及服务端平铺字段两种序列化形态
  const body = isRecord(raw.payload) ? raw.payload : raw;

  switch (raw.type) {
    case 'state': {
      const params = parseCameraParams(body.params);
      if (
        typeof body.bootId !== 'string' ||
        !isFiniteNumber(body.rev) ||
        (body.mode !== 'photo' && body.mode !== 'video') ||
        typeof body.recording !== 'boolean' ||
        !isFiniteNumber(body.recordMs) ||
        !params
      ) {
        return null;
      }
      const state: DeviceState = {
        bootId: body.bootId,
        rev: body.rev,
        mode: body.mode,
        recording: body.recording,
        recordMs: body.recordMs,
        batteryPct: isFiniteNumber(body.batteryPct) ? body.batteryPct : null,
        storageFreeBytes: isFiniteNumber(body.storageFreeBytes) ? body.storageFreeBytes : null,
        params,
      };
      if (typeof body.captureState === 'string' && CAPTURE_STATES.has(body.captureState as CaptureState)) {
        state.captureState = body.captureState as CaptureState;
      }
      return { v: 1, type: 'state', payload: state };
    }

    case 'ack': {
      if (typeof body.code !== 'string' || !ACK_CODES.has(body.code as AckCode)) {
        return null;
      }
      const ack: AckPayload = { code: body.code as AckCode };
      if (typeof body.assetId === 'string') ack.assetId = body.assetId;
      return {
        v: 1,
        type: 'ack',
        id: typeof raw.id === 'string' ? raw.id : undefined,
        payload: ack,
      };
    }

    case 'perception': {
      if (typeof body.eventId !== 'string' || !isFiniteNumber(body.stampMs) || !Array.isArray(body.objects)) {
        return null;
      }
      const objects = body.objects
        .map(parseDetection)
        .filter((d): d is Detection => d !== null);
      const perception: PerceptionPayload = {
        eventId: body.eventId,
        stampMs: body.stampMs,
        thumbnailUrl: typeof body.thumbnailUrl === 'string' ? body.thumbnailUrl : null,
        objects,
      };
      return { v: 1, type: 'perception', payload: perception };
    }

    case 'alert': {
      const obj = parseDetection(body.object);
      if (
        typeof body.alertId !== 'string' ||
        typeof body.sourceEventId !== 'string' ||
        !isFiniteNumber(body.stampMs) ||
        !obj
      ) {
        return null;
      }
      const alert: AlertPayload = {
        alertId: body.alertId,
        sourceEventId: body.sourceEventId,
        stampMs: body.stampMs,
        object: obj,
      };
      return { v: 1, type: 'alert', payload: alert };
    }

    default:
      return null;
  }
}

export interface AckFeedbackDescriptor {
  severity: 'success' | 'warning' | 'error';
  title: string;
  detail: string;
}

export function describeAckCode(code: AckCode, assetId?: string): AckFeedbackDescriptor {
  switch (code) {
    case 'ok':
      return {
        severity: 'success',
        title: assetId ? '拍摄已保存' : '指令已执行',
        detail: assetId ? `媒体编号 ${assetId}` : '设备已同步最新状态',
      };
    case 'busy':
      return {
        severity: 'warning',
        title: '设备正忙 (busy)',
        detail: '当前正在执行拍摄或管线切换，请稍后重试',
      };
    case 'storage_full':
      return {
        severity: 'error',
        title: '存储空间不足 (storage_full)',
        detail: 'TF 卡/本地存储已满，请先在相册清理旧文件',
      };
    case 'unsupported':
      return {
        severity: 'warning',
        title: '当前模式不支持 (unsupported)',
        detail: '设备硬件或固件暂不支持该参数或操作',
      };
    case 'unavailable':
      return {
        severity: 'error',
        title: '相机服务不可用 (unavailable)',
        detail: '媒体采集管线未就绪或传感器离线',
      };
    case 'invalid':
      return {
        severity: 'warning',
        title: '参数无效 (invalid)',
        detail: '提交的参数超出当前能力范围',
      };
    case 'internal':
    default:
      return {
        severity: 'error',
        title: '设备内部异常 (internal)',
        detail: '设备端返回内部错误，请检查 web-hub 日志',
      };
  }
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return '--';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatDurationMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const totalSec = Math.floor(safe / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((safe % 1000) / 100);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}.${tenths}`;
}

export function formatExposureUs(us: number): string {
  if (us <= 0) return '--';
  if (us >= 1000000) return `${(us / 1000000).toFixed(1)}s`;
  const denom = Math.round(1000000 / us);
  if (denom >= 2) return `1/${denom}s`;
  return `${Math.round(us / 1000)}ms`;
}

export function formatResolutionLabel(width: number, height: number): string {
  if (width === 3840 && height === 2160) return '4K UHD';
  if (width === 2560 && height === 1440) return '2K QHD';
  if (width === 1920 && height === 1080) return '1080p';
  if (width === 1280 && height === 720) return '720p';
  return `${width}×${height}`;
}

export function formatTimestamp(stampMsOrIso: number | string): string {
  const d = typeof stampMsOrIso === 'number' ? new Date(stampMsOrIso) : new Date(stampMsOrIso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatDateTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
