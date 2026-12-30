import type {
  AckPayload,
  AlertPayload,
  Asset,
  AssetsPage,
  AssetType,
  Capabilities,
  CommandPayload,
  ConnectionStatus,
  DeviceState,
  DiscoveredDevice,
  EdgeAiSettings,
  PerceptionPayload,
  TransportMode,
} from '../protocol';

export type PreviewSource =
  | {
      kind: 'stream';
      stream: MediaStream;
      aspectRatio?: number;
    }
  | {
      kind: 'canvas';
      aspectRatio: number;
      renderFrame: (
        ctx: CanvasRenderingContext2D,
        width: number,
        height: number,
        nowMs: number,
      ) => void;
    };

export interface CameraClientEvents {
  status: (status: ConnectionStatus, detail?: string) => void;
  state: (state: DeviceState) => void;
  capabilities: (capabilities: Capabilities) => void;
  ack: (ack: AckPayload, cmdId?: string) => void;
  perception: (perception: PerceptionPayload) => void;
  alert: (alert: AlertPayload) => void;
  preview: (source: PreviewSource | null, error?: string) => void;
}

export interface ListAssetsParams {
  cursor?: string | null;
  limit?: number;
  type?: AssetType | 'all';
}

export interface MockSimulationOptions {
  paramsWritable: boolean;
  lowStorage: boolean;
  hideBattery: boolean;
}

export interface CameraClient {
  readonly mode: TransportMode;
  readonly displayName: string;
  readonly endpointLabel: string;

  connect(): Promise<void>;
  disconnect(): Promise<void>;

  getCapabilities(): Promise<Capabilities>;
  listAssets(params?: ListAssetsParams): Promise<AssetsPage>;
  deleteAsset(id: string): Promise<void>;
  getAssetMediaUrl(asset: Asset, opts?: { download?: boolean }): Promise<string>;
  getThumbnailSrc(asset: Asset): Promise<string | null>;
  downloadAsset(asset: Asset): Promise<void>;

  sendCommand(payload: CommandPayload): Promise<AckPayload>;

  startPreview(): Promise<PreviewSource | null>;
  stopPreview(): Promise<void>;

  /** 仅在 Mock 或支持 M07 的固件上可用 */
  getEdgeAiSettings(): EdgeAiSettings;
  updateEdgeAiSettings(next: EdgeAiSettings): void;

  /** 仅 MockClient 提供的调试模拟控制 */
  getSimulationOptions?: () => MockSimulationOptions;
  setSimulationOptions?: (patch: Partial<MockSimulationOptions>) => void;
  simulateAckError?: (code: AckPayload['code']) => void;

  on<K extends keyof CameraClientEvents>(
    event: K,
    listener: CameraClientEvents[K],
  ): () => void;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  capabilities?: Capabilities;
  error?: string;
  isTlsCertLikely?: boolean;
}

/**
 * 局域网设备发现桥接接口（mDNS / Wi-Fi Direct / AP 扫描）
 * - Web 浏览器环境受限于沙箱无法发起原生 mDNS 广播，提示手动输入地址
 * - Android Capacitor 7 壳可通过注册 `SmartCameraDiscovery` 原生插件无缝接入
 */
export interface DiscoveryBridge {
  readonly platform: 'web' | 'capacitor-android';
  readonly supported: boolean;
  readonly unavailableReason?: string;
  scan(timeoutMs?: number): Promise<DiscoveredDevice[]>;
  stopScan(): Promise<void>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      SmartCameraDiscovery?: {
        scan?: (opts: { timeoutMs: number }) => Promise<{ devices?: DiscoveredDevice[] }>;
        stopScan?: () => Promise<void>;
      };
    };
  };
}

export function createDiscoveryBridge(): DiscoveryBridge {
  const cap = (typeof window !== 'undefined' ? (window as CapacitorWindow).Capacitor : undefined);
  const nativePlugin = cap?.Plugins?.SmartCameraDiscovery;
  const isAndroidNative =
    Boolean(cap?.isNativePlatform?.()) && cap?.getPlatform?.() === 'android' && Boolean(nativePlugin?.scan);

  if (isAndroidNative && nativePlugin?.scan) {
    return {
      platform: 'capacitor-android',
      supported: true,
      async scan(timeoutMs = 4500) {
        const res = await nativePlugin.scan!({ timeoutMs });
        return Array.isArray(res?.devices) ? res.devices : [];
      },
      async stopScan() {
        await nativePlugin.stopScan?.();
      },
    };
  }

  return {
    platform: 'web',
    supported: false,
    unavailableReason:
      '当前运行在浏览器沙箱中，无法执行原生 mDNS/Wi-Fi 局域网扫描。请手动输入相机 IP 地址，或打包至 Android Capacitor 7 壳后启用原生发现插件。',
    async scan() {
      return [];
    },
    async stopScan() {
      return;
    },
  };
}
