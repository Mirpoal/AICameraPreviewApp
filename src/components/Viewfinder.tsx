import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Grid3x3,
  Radio,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  formatDurationMs,
  formatExposureUs,
  formatResolutionLabel,
  type ConnectionStatus,
  type Detection,
  type DeviceState,
  type TransportMode,
} from '../protocol';
import type { PreviewSource } from '../transport';
import { DetectionOverlay } from './DetectionOverlay';

export interface ToastNotice {
  id: string;
  severity: 'info' | 'success' | 'warning' | 'error' | 'alert';
  title: string;
  detail?: string;
  clickable?: boolean;
}

export interface ViewfinderProps {
  previewSource: PreviewSource | null;
  previewError: string | null;
  transportMode: TransportMode;
  connectionStatus: ConnectionStatus;
  deviceState: DeviceState | null;
  detections: Detection[];
  showDetections: boolean;
  showGrid: boolean;
  shutterFlashKey: number;
  toasts: ToastNotice[];
  onToggleDetections: () => void;
  onToggleGrid: () => void;
  onDismissToast: (id: string) => void;
  onToastAction?: (toast: ToastNotice) => void;
  onRetryPreview?: () => void;
}

interface FocusPoint {
  xPct: number;
  yPct: number;
  key: number;
}

function getTouchDistance(t1: React.Touch, t2: React.Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

export function Viewfinder({
  previewSource,
  previewError,
  transportMode,
  connectionStatus,
  deviceState,
  detections,
  showDetections,
  showGrid,
  shutterFlashKey,
  toasts,
  onToggleDetections,
  onToggleGrid,
  onDismissToast,
  onToastAction,
  onRetryPreview,
}: ViewfinderProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [focusPoint, setFocusPoint] = useState<FocusPoint | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [videoAspect, setVideoAspect] = useState<number>(16 / 9);

  const pinchRef = useRef<{ initialDist: number; initialZoom: number } | null>(null);

  // 监测容器尺寸以精确匹配 16:9 / 视频原始比例，确保归一化检测框严格贴合画面
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setStageSize({ w: rect.width, h: rect.height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 绑定 Live WebRTC MediaStream
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (previewSource?.kind === 'stream') {
      video.srcObject = previewSource.stream;
      void video.play().catch(() => {
        // 移动端自动播放受策略限制时静默等待交互
      });
    } else {
      video.srcObject = null;
    }
  }, [previewSource]);

  // 驱动 Mock Canvas 60fps 仿真画面渲染
  useEffect(() => {
    if (previewSource?.kind !== 'canvas') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const targetW = 1280;
    const targetH = 720;
    canvas.width = targetW;
    canvas.height = targetH;

    const loop = (now: number) => {
      previewSource.renderFrame(ctx, targetW, targetH, now);
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [previewSource]);

  const aspect =
    previewSource?.kind === 'canvas'
      ? previewSource.aspectRatio
      : previewSource?.kind === 'stream'
        ? videoAspect
        : 16 / 9;

  // 计算画面渲染区域尺寸（保证完整视野，无变形裁切导致检测框漂移）
  let frameW = stageSize.w;
  let frameH = stageSize.h;
  if (stageSize.w > 0 && stageSize.h > 0) {
    const containerAspect = stageSize.w / stageSize.h;
    if (containerAspect > aspect) {
      frameH = stageSize.h;
      frameW = frameH * aspect;
    } else {
      frameW = stageSize.w;
      frameH = frameW / aspect;
    }
  }

  const triggerFocusAt = (clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const xPct = Math.max(8, Math.min(92, ((clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(12, Math.min(88, ((clientY - rect.top) / rect.height) * 100));
    setFocusPoint({ xPct, yPct, key: Date.now() });
  };

  const handleStageClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    triggerFocusAt(e.clientX, e.clientY);
  };

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      pinchRef.current = {
        initialDist: getTouchDistance(e.touches[0], e.touches[1]),
        initialZoom: zoom,
      };
    }
  };

  const handleTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      if (pinchRef.current.initialDist > 0) {
        const ratio = dist / pinchRef.current.initialDist;
        const nextZoom = Math.max(1, Math.min(4, pinchRef.current.initialZoom * ratio));
        setZoom(Number(nextZoom.toFixed(2)));
      }
    }
  };

  const handleTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchRef.current = null;
    }
  };

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && Math.abs(e.deltaY) < 4) return;
    const delta = -e.deltaY * 0.002;
    setZoom((prev) => Number(Math.max(1, Math.min(4, prev + delta)).toFixed(2)));
  };

  const isRecording = Boolean(deviceState?.recording);
  const recordMs = deviceState?.recordMs ?? 0;
  const params = deviceState?.params;

  return (
    <div
      ref={stageRef}
      onClick={handleStageClick}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onWheel={handleWheel}
      className="relative flex h-full w-full select-none items-center justify-center overflow-hidden bg-[#060709] touch-none"
    >
      {/* 画面主帧容器（视频流 / Mock Canvas + 归一化 AI 检测框同轴缩放） */}
      <div
        style={{
          width: frameW > 0 ? `${frameW}px` : '100%',
          height: frameH > 0 ? `${frameH}px` : '100%',
          transform: `scale(${zoom})`,
        }}
        className="relative overflow-hidden bg-black transition-transform duration-100 ease-out will-change-transform"
      >
        {previewSource?.kind === 'stream' ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setVideoAspect(v.videoWidth / v.videoHeight);
              }
            }}
            className="h-full w-full object-contain bg-black"
          />
        ) : previewSource?.kind === 'canvas' ? (
          <canvas ref={canvasRef} className="h-full w-full block" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center bg-[#090b10]">
            <Radio className="h-8 w-8 text-zinc-500" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-200">
                {connectionStatus === 'connecting' || connectionStatus === 'reconnecting'
                  ? '正在建立实时预览流…'
                  : '暂无实时视频画面'}
              </p>
              <p className="max-w-sm text-xs text-zinc-400 leading-relaxed">
                {previewError ??
                  (transportMode === 'live'
                    ? '请确认设备端 POST /api/v1/preview/whep 服务已启动且证书已信任。'
                    : '点击重试以恢复本地仿真画面。')}
              </p>
            </div>
            {onRetryPreview && (
              <button
                type="button"
                onClick={onRetryPreview}
                className="mt-1 inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/10"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重新拉流
              </button>
            )}
          </div>
        )}

        {/* 三分法辅助构图网格 */}
        {showGrid && (
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            <div className="absolute top-1/3 left-0 right-0 h-px bg-white/20" />
            <div className="absolute top-2/3 left-0 right-0 h-px bg-white/20" />
            <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/20" />
            <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/20" />
          </div>
        )}

        {/* AI 感知检测框叠加层 */}
        <DetectionOverlay detections={detections} visible={showDetections} />
      </div>

      {/* 点击对焦动效（AF-S 光学对焦框） */}
      {focusPoint && (
        <div
          key={focusPoint.key}
          style={{ left: `${focusPoint.xPct}%`, top: `${focusPoint.yPct}%` }}
          className="animate-af-lock pointer-events-none absolute z-10 h-16 w-16"
          aria-hidden="true"
        >
          <span className="absolute top-0 left-0 h-3.5 w-3.5 border-t-2 border-l-2 border-amber-400" />
          <span className="absolute top-0 right-0 h-3.5 w-3.5 border-t-2 border-r-2 border-amber-400" />
          <span className="absolute bottom-0 left-0 h-3.5 w-3.5 border-b-2 border-l-2 border-amber-400" />
          <span className="absolute bottom-0 right-0 h-3.5 w-3.5 border-b-2 border-r-2 border-amber-400" />
          <span className="absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-400" />
        </div>
      )}

      {/* 拍照快门闪白反馈 */}
      {shutterFlashKey > 0 && (
        <div
          key={shutterFlashKey}
          className="animate-shutter-flash pointer-events-none absolute inset-0 z-20 bg-white"
          aria-hidden="true"
        />
      )}

      {/* 录像中顶部居中红点与实时 recordMs 计时器 */}
      {isRecording && (
        <div className="pointer-events-none absolute top-16 left-1/2 z-20 -translate-x-1/2 safe-pt">
          <div className="flex items-center gap-2 rounded-lg bg-black/75 px-3 py-1.5 backdrop-blur-md border border-red-500/40">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
            <span className="text-[11px] font-bold tracking-wider text-red-400">REC</span>
            <span className="text-sm font-semibold text-white font-mono-tabular">
              {formatDurationMs(recordMs)}
            </span>
          </div>
        </div>
      )}

      {/* 顶部非侵入式 Toast / Alert 横幅栈 */}
      {toasts.length > 0 && (
        <div className="pointer-events-none absolute top-16 left-3 right-3 z-20 mx-auto flex max-w-md flex-col gap-2 safe-pt sm:top-20">
          {toasts.map((toast) => {
            const borderCls =
              toast.severity === 'alert'
                ? 'border-amber-500/50 bg-[#14110b]/92'
                : toast.severity === 'error'
                  ? 'border-red-500/50 bg-[#180d0f]/92'
                  : toast.severity === 'warning'
                    ? 'border-amber-400/45 bg-[#16130c]/92'
                    : toast.severity === 'success'
                      ? 'border-emerald-500/40 bg-[#0c1612]/92'
                      : 'border-white/15 bg-[#111317]/92';

            const Icon =
              toast.severity === 'alert'
                ? ShieldAlert
                : toast.severity === 'error'
                  ? AlertCircle
                  : toast.severity === 'warning'
                    ? AlertTriangle
                    : CheckCircle2;

            const iconColor =
              toast.severity === 'alert' || toast.severity === 'warning'
                ? 'text-amber-400'
                : toast.severity === 'error'
                  ? 'text-red-400'
                  : 'text-emerald-400';

            return (
              <div
                key={toast.id}
                className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3 py-2.5 shadow-lg backdrop-blur-md ${borderCls}`}
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
                <button
                  type="button"
                  onClick={() => toast.clickable && onToastAction?.(toast)}
                  className={`min-w-0 flex-1 text-left ${toast.clickable ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  <p className="text-xs font-semibold text-zinc-100 leading-snug">{toast.title}</p>
                  {toast.detail && (
                    <p className="mt-0.5 text-[11px] text-zinc-300 leading-snug">{toast.detail}</p>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onDismissToast(toast.id)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                  aria-label="关闭通知"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* 取景器底部悬浮快捷工具与光学参数只读条 */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-20 flex items-end justify-between gap-2 sm:bottom-4 sm:left-5 sm:right-5">
        {/* 当前光学参数摘要（无胶囊纯文字读数） */}
        <div className="hidden sm:flex items-center gap-2 rounded-lg bg-black/55 px-2.5 py-1.5 text-[11px] text-zinc-200 backdrop-blur-sm font-mono-tabular">
          {params ? (
            <>
              <span>{formatResolutionLabel(params.width, params.height)}</span>
              <span aria-hidden="true" className="text-zinc-500">
                ·
              </span>
              <span>{params.fps}fps</span>
              <span aria-hidden="true" className="text-zinc-500">
                ·
              </span>
              <span>
                {params.exposureMode === 'manual' && typeof params.exposureUs === 'number'
                  ? `M ${formatExposureUs(params.exposureUs)}`
                  : 'AUTO'}
              </span>
              {typeof params.ev === 'number' && params.ev !== 0 && (
                <>
                  <span aria-hidden="true" className="text-zinc-500">
                    ·
                  </span>
                  <span>
                    EV {params.ev > 0 ? `+${params.ev.toFixed(1)}` : params.ev.toFixed(1)}
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="text-zinc-400">等待设备状态同步…</span>
          )}
        </div>

        {/* 右下角取景辅助开关：AI 检测框显隐 / 网格 / 缩放复位 */}
        <div className="pointer-events-auto ml-auto flex items-center gap-1.5">
          {zoom > 1.01 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="flex min-h-[38px] items-center gap-1 rounded-lg bg-black/65 px-2.5 text-xs font-medium text-amber-300 backdrop-blur-md border border-white/15 hover:bg-black/80 font-mono-tabular"
              title="点击重置为 1.0×"
            >
              {zoom.toFixed(1)}×
            </button>
          )}

          <button
            type="button"
            onClick={onToggleGrid}
            className={`flex h-10 w-10 items-center justify-center rounded-lg backdrop-blur-md border transition-colors ${
              showGrid
                ? 'border-amber-400/50 bg-amber-500/20 text-amber-300'
                : 'border-white/10 bg-black/55 text-zinc-300 hover:bg-black/75'
            }`}
            aria-label={showGrid ? '隐藏构图网格' : '显示构图网格'}
            aria-pressed={showGrid}
            title="三分法构图网格"
          >
            <Grid3x3 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleDetections}
            className={`flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium backdrop-blur-md border transition-colors whitespace-nowrap ${
              showDetections
                ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                : 'border-white/10 bg-black/55 text-zinc-300 hover:bg-black/75'
            }`}
            aria-pressed={showDetections}
          >
            {showDetections ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>AI 框</span>
            {showDetections && detections.length > 0 && (
              <span className="font-mono-tabular text-amber-300">{detections.length}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
