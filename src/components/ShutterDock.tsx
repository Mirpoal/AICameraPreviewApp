import { useRef, type TouchEvent as ReactTouchEvent } from 'react';
import { Image as ImageIcon, Loader2, SlidersHorizontal, Video } from 'lucide-react';
import {
  formatResolutionLabel,
  type Asset,
  type CameraMode,
  type DeviceState,
} from '../protocol';

export interface ShutterDockProps {
  deviceState: DeviceState | null;
  disabled: boolean;
  latestAsset: Asset | null;
  latestThumbUrl: string | null;
  onModeChange: (mode: CameraMode) => void;
  onShutterTrigger: () => void;
  onOpenGallery: () => void;
  onOpenParams: () => void;
}

export function ShutterDock({
  deviceState,
  disabled,
  latestAsset,
  latestThumbUrl,
  onModeChange,
  onShutterTrigger,
  onOpenGallery,
  onOpenParams,
}: ShutterDockProps) {
  const swipeStartX = useRef<number | null>(null);

  const mode: CameraMode = deviceState?.mode ?? 'photo';
  const isRecording = Boolean(deviceState?.recording);
  const isCapturingPhoto = deviceState?.captureState === 'PHOTO_CAPTURING';
  const modeSwitchDisabled = disabled || isRecording || isCapturingPhoto;
  const shutterDisabled = disabled || isCapturingPhoto;

  const handleModeTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    swipeStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleModeTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (modeSwitchDisabled || swipeStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? swipeStartX.current;
    const deltaX = endX - swipeStartX.current;
    swipeStartX.current = null;
    if (Math.abs(deltaX) < 28) return;
    if (deltaX < 0 && mode === 'photo') {
      onModeChange('video');
    } else if (deltaX > 0 && mode === 'video') {
      onModeChange('photo');
    }
  };

  const paramsSummary = deviceState?.params
    ? `${formatResolutionLabel(deviceState.params.width, deviceState.params.height)} · ${deviceState.params.fps}`
    : '参数';

  return (
    <aside
      aria-label="拍摄控制坞"
      className="relative z-30 shrink-0 border-t border-white/10 bg-[#0b0d11]/95 backdrop-blur-md safe-pb safe-px pt-2.5 lg:flex lg:h-full lg:w-28 xl:w-32 lg:flex-col lg:items-center lg:justify-between lg:border-t-0 lg:border-l lg:px-3 lg:py-8"
    >
      {/* 模式切换器：移动端支持横向滑动或点击切换，桌面端置于侧栏顶部 */}
      <div
        onTouchStart={handleModeTouchStart}
        onTouchEnd={handleModeTouchEnd}
        className="mb-3 flex items-center justify-center lg:mb-0 lg:w-full"
      >
        <div
          role="tablist"
          aria-label="拍摄模式切换"
          className="inline-flex items-center gap-1 rounded-xl bg-white/[0.06] p-1 lg:w-full lg:flex-col"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'photo'}
            disabled={modeSwitchDisabled}
            onClick={() => onModeChange('photo')}
            className={`min-h-[36px] rounded-lg px-4 py-1.5 text-xs font-semibold tracking-wide transition-colors whitespace-nowrap lg:w-full lg:px-2 ${
              mode === 'photo'
                ? 'bg-zinc-100 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100 disabled:opacity-45'
            }`}
          >
            拍照
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'video'}
            disabled={modeSwitchDisabled}
            onClick={() => onModeChange('video')}
            className={`min-h-[36px] rounded-lg px-4 py-1.5 text-xs font-semibold tracking-wide transition-colors whitespace-nowrap lg:w-full lg:px-2 ${
              mode === 'video'
                ? 'bg-red-500 text-white'
                : 'text-zinc-400 hover:text-zinc-100 disabled:opacity-45'
            }`}
          >
            录像
          </button>
        </div>
      </div>

      {/* 主控三联区：相册缩略图 / 中央硬件大快门键 / 参数抽屉开关 */}
      <div className="mx-auto flex max-w-md items-center justify-between gap-4 px-2 lg:mx-0 lg:w-full lg:flex-1 lg:flex-col-reverse lg:justify-center lg:gap-10 lg:px-0">
        {/* 左下角（桌面侧栏下方）：最新相册缩略图入口 */}
        <button
          type="button"
          onClick={onOpenGallery}
          className="group relative flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl border border-white/20 bg-zinc-900 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          aria-label="打开相册与媒体回放"
          title="相册回放"
        >
          {latestThumbUrl ? (
            <>
              <img
                src={latestThumbUrl}
                alt={latestAsset ? `最新媒体 ${latestAsset.id}` : '最新相册缩略图'}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
              {latestAsset?.type === 'video' && (
                <span className="absolute right-1 bottom-1 flex h-5 w-5 items-center justify-center rounded bg-black/75 text-white">
                  <Video className="h-3 w-3" />
                </span>
              )}
            </>
          ) : (
            <ImageIcon className="h-6 w-6 text-zinc-400 group-hover:text-zinc-200" />
          )}
        </button>

        {/* 中央：大快门键（拍照态圆形白键 / 录像态红点变形方块 / PHOTO_CAPTURING 防连点加载态） */}
        <button
          type="button"
          disabled={shutterDisabled}
          onClick={onShutterTrigger}
          aria-label={
            mode === 'photo'
              ? isCapturingPhoto
                ? '正在拍照'
                : '拍照快门'
              : isRecording
                ? '停止录像'
                : '开始录像'
          }
          className="relative flex h-[78px] w-[78px] items-center justify-center rounded-full border-[3.5px] border-white/90 bg-transparent p-1.5 transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0d11]"
        >
          {isCapturingPhoto ? (
            <span className="flex h-full w-full items-center justify-center rounded-full bg-zinc-200/90 text-zinc-950">
              <Loader2 className="h-7 w-7 animate-spin" />
            </span>
          ) : mode === 'photo' ? (
            <span className="h-full w-full rounded-full bg-white shadow-inner transition-transform duration-150" />
          ) : (
            <span
              className={`bg-red-500 transition-all duration-200 ease-out ${
                isRecording ? 'h-7 w-7 rounded-md' : 'h-full w-full rounded-full'
              }`}
            />
          )}
        </button>

        {/* 右下角（桌面侧栏上方）：相机参数抽屉入口 */}
        <button
          type="button"
          onClick={onOpenParams}
          className="flex h-14 min-w-[56px] flex-col items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.06] px-2.5 text-zinc-100 transition-colors hover:bg-white/[0.12] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 lg:w-full"
          aria-label="打开相机参数设置"
          title="相机参数"
        >
          <SlidersHorizontal className="h-5 w-5 text-amber-400" />
          <span className="max-w-[76px] truncate text-[10px] font-medium text-zinc-300 font-mono-tabular">
            {paramsSummary}
          </span>
        </button>
      </div>

      {/* 桌面端底部占位提示，保持视觉平衡 */}
      <div className="hidden lg:block text-center text-[10px] text-zinc-500 font-mono-tabular">
        {deviceState?.params.exposureMode === 'manual' ? 'MANUAL' : 'AUTO AE'}
      </div>
    </aside>
  );
}
