/**
 * SmartCamera (Rockchip RV1126B) 设备通信协议定义
 * 严格对齐 Go web-hub REST API (/api/v1/*) 与 WebSocket (/api/v1/ws, v: 1) 字段规范
 */

export type FormatTuple = [width: number, height: number, fps: number];

export type ExposureMode = 'auto' | 'manual';

export type CameraMode = 'photo' | 'video';

export type CaptureState = 'IDLE' | 'RECORDING' | 'PHOTO_CAPTURING';

export type AssetType = 'photo' | 'video';

export type DetectionClass = 'person' | 'motion_object';

export type AckCode =
  | 'ok'
  | 'invalid'
  | 'unsupported'
  | 'busy'
  | 'storage_full'
  | 'unavailable'
  | 'internal';

export type AiSensitivity = 'low' | 'medium' | 'high';

/** GET /api/v1/capabilities */
export interface Capabilities {
  formats: FormatTuple[];
  exposureModes: ExposureMode[];
  paramsWritable: boolean;
  exposureUs?: [min: number, max: number];
  ev?: [min: number, max: number];
  /** M06/M07 预留能力位：若设备端尚未下发或为 false，边缘 AI 设置区显示只读待就绪提示 */
  aiConfigurable?: boolean;
}

/** GET /api/v1/assets 单条媒体记录 */
export interface Asset {
  id: string;
  type: AssetType;
  createdAt: string;
  size: number;
  thumbnailUrl: string | null;
}

/** GET /api/v1/assets 分页响应 */
export interface AssetsPage {
  items: Asset[];
  nextCursor: string | null;
}

export interface CameraParams {
  width: number;
  height: number;
  fps: number;
  exposureMode: ExposureMode;
  exposureUs?: number;
  ev?: number;
}

/** WS 下行 type: 'state' */
export interface DeviceState {
  bootId: string;
  rev: number;
  mode: CameraMode;
  recording: boolean;
  captureState?: CaptureState;
  recordMs: number;
  batteryPct: number | null;
  storageFreeBytes: number | null;
  params: CameraParams;
}

/** WS 下行 type: 'ack' */
export interface AckPayload {
  code: AckCode;
  assetId?: string;
}

/** 归一化检测框 [x, y, w, h]，取值范围 0~1 */
export interface Detection {
  class: DetectionClass;
  confidence: number;
  moving: boolean;
  box: [x: number, y: number, w: number, h: number];
}

/** WS 下行 type: 'perception' */
export interface PerceptionPayload {
  eventId: string;
  stampMs: number;
  thumbnailUrl: string | null;
  objects: Detection[];
}

/** WS 下行 type: 'alert' */
export interface AlertPayload {
  alertId: string;
  sourceEventId: string;
  stampMs: number;
  object: Detection;
}

/** WS 下行标准信封 (v: 1) */
export type DownlinkMessage =
  | { v: 1; type: 'state'; payload: DeviceState }
  | { v: 1; type: 'ack'; id?: string; payload: AckPayload }
  | { v: 1; type: 'perception'; payload: PerceptionPayload }
  | { v: 1; type: 'alert'; payload: AlertPayload };

/** WS 上行控制指令载荷 */
export type CommandPayload =
  | { op: 'mode.set'; mode: CameraMode }
  | { op: 'params.set'; params: Partial<CameraParams> }
  | { op: 'shutter.trigger' };

/** WS 上行标准信封 (v: 1) */
export interface UplinkCommand {
  v: 1;
  type: 'cmd';
  id: string;
  payload: CommandPayload;
}

/** 客户端本地与 M06/M07 预留边缘 AI 配置 */
export interface EdgeAiSettings {
  enabled: boolean;
  sensitivity: AiSensitivity;
}

/** 前端时间线聚合记录项 */
export interface TimelineRecord {
  id: string;
  kind: 'alert' | 'perception';
  stampMs: number;
  detection: Detection;
  thumbnailUrl: string | null;
  sourceEventId?: string;
  objectCount?: number;
}

export type TransportMode = 'mock' | 'live';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface ConnectionProfile {
  mode: TransportMode;
  baseUrl: string;
  token: string;
  deviceName: string;
}

export interface DiscoveredDevice {
  id: string;
  name: string;
  host: string;
  port: number;
  protocol: 'http' | 'https';
  url: string;
  model?: string;
  rssi?: number;
}
