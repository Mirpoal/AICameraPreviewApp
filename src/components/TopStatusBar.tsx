import {
  AlertTriangle,
  Battery,
  BatteryLow,
  Bell,
  HardDrive,
  RefreshCw,
  Settings2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { formatBytes, type ConnectionStatus, type DeviceState, type TransportMode } from '../protocol';

export interface TopStatusBarProps {
  transportMode: TransportMode;
  connectionStatus: ConnectionStatus;
  deviceName: string;
  endpointLabel: string;
  deviceState: DeviceState | null;
  unreadAlerts: number;
  onOpenConnection: () => void;
  onOpenAlerts: () => void;
}

const LOW_STORAGE_BYTES = 512 * 1024 * 1024; // 512 MB

export function TopStatusBar({
  transportMode,
  connectionStatus,
  deviceName,
  endpointLabel,
  deviceState,
  unreadAlerts,
  onOpenConnection,
  onOpenAlerts,
}: TopStatusBarProps) {
  const batteryPct = deviceState?.batteryPct ?? null;
  const storageBytes = deviceState?.storageFreeBytes ?? null;
  const isLowStorage = storageBytes !== null && storageBytes < LOW_STORAGE_BYTES;
  const isLowBattery = batteryPct !== null && batteryPct <= 20;

  const modeLabel =
    connectionStatus === 'reconnecting'
      ? '重连中'
      : connectionStatus === 'connecting'
        ? '连接中'
        : connectionStatus === 'error' || connectionStatus === 'disconnected'
          ? '未连接'
          : transportMode === 'live'
            ? 'Live'
            : 'Mock';

  const statusTone =
    connectionStatus === 'connected'
      ? transportMode === 'live'
        ? 'text-emerald-400'
        : 'text-amber-400'
      : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
        ? 'text-amber-300'
        : 'text-red-400';

  const dotColor =
    connectionStatus === 'connected'
      ? transportMode === 'live'
        ? 'bg-emerald-400'
        : 'bg-amber-400'
      : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
        ? 'bg-amber-300'
        : 'bg-red-500';

  return (
    <header className="pointer-events-none fixed top-0 left-0 right-0 z-30 bg-gradient-to-b from-black/85 via-black/45 to-transparent safe-pt safe-px pb-5 lg:right-28 xl:right-32">
      <div className="flex items-center justify-between gap-3">
        {/* 左侧：连接状态与设备标识（点击直达连接管理） */}
        <button
          type="button"
          onClick={onOpenConnection}
          className="pointer-events-auto group flex min-h-[44px] min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          aria-label="打开设备连接管理"
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
            <span className={`h-2 w-2 rounded-full ${dotColor}`} />
          </span>

          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold leading-tight">
              <span className={`whitespace-nowrap ${statusTone}`}>{modeLabel}</span>
              <span aria-hidden="true" className="text-zinc-600">
                ·
              </span>
              <span className="truncate text-zinc-100 max-w-[130px] sm:max-w-[220px]">
                {deviceName}
              </span>
              {connectionStatus === 'reconnecting' && (
                <RefreshCw className="h-3 w-3 shrink-0 animate-spin text-amber-300" />
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-400 font-mono-tabular">
              <span className="truncate max-w-[155px] sm:max-w-[240px]">{endpointLabel}</span>
              {deviceState && (
                <>
                  <span aria-hidden="true" className="text-zinc-600">
                    /
                  </span>
                  <span className="whitespace-nowrap text-zinc-300">rev {deviceState.rev}</span>
                </>
              )}
            </div>
          </div>
        </button>

        {/* 右侧：硬件状态读数（电池/存储）+ 告警与连接入口 */}
        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-3 shrink-0">
          {/* 电池电量：batteryPct 为 null 时优雅隐藏 */}
          {batteryPct !== null && (
            <div
              className={`hidden xs:flex sm:flex items-center gap-1.5 text-xs font-mono-tabular ${
                isLowBattery ? 'text-red-400' : 'text-zinc-200'
              }`}
              title={`电池电量 ${batteryPct}%`}
            >
              {isLowBattery ? (
                <BatteryLow className="h-4 w-4 shrink-0" />
              ) : (
                <Battery className="h-4 w-4 shrink-0 text-zinc-300" />
              )}
              <span className="whitespace-nowrap">{Math.round(batteryPct)}%</span>
            </div>
          )}

          {/* 剩余存储空间与低空间警告 */}
          {storageBytes !== null && (
            <div
              className={`flex items-center gap-1.5 text-xs font-mono-tabular ${
                isLowStorage ? 'text-red-400 font-semibold' : 'text-zinc-200'
              }`}
              title={`剩余存储空间 ${formatBytes(storageBytes)}`}
            >
              {isLowStorage ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" />
              ) : (
                <HardDrive className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              )}
              <span className="whitespace-nowrap">{formatBytes(storageBytes)}</span>
              {isLowStorage && (
                <span className="hidden sm:inline whitespace-nowrap text-[11px] text-red-300">
                  空间不足
                </span>
              )}
            </div>
          )}

          {/* AI 告警时间线入口 */}
          <button
            type="button"
            onClick={onOpenAlerts}
            className="relative flex h-11 w-11 items-center justify-center rounded-xl text-zinc-100 transition-colors hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            aria-label="打开 AI 事件与告警时间线"
            title="AI 事件与告警"
          >
            <Bell className="h-5 w-5" />
            {unreadAlerts > 0 && (
              <span className="absolute top-1.5 right-1.5 flex min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-[18px] text-white font-mono-tabular">
                {unreadAlerts > 99 ? '99+' : unreadAlerts}
              </span>
            )}
          </button>

          {/* 设置与连接管理入口 */}
          <button
            type="button"
            onClick={onOpenConnection}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-100 transition-colors hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            aria-label="设备连接与设置"
            title="设备连接与设置"
          >
            {connectionStatus === 'error' || connectionStatus === 'disconnected' ? (
              <WifiOff className="h-5 w-5 text-red-400" />
            ) : transportMode === 'live' ? (
              <Wifi className="h-5 w-5 text-emerald-400" />
            ) : (
              <Settings2 className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
