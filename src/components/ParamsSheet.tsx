import { useEffect, useState } from 'react';
import { Check, Lock, SlidersHorizontal, X } from 'lucide-react';
import {
  formatExposureUs,
  formatResolutionLabel,
  type CameraParams,
  type Capabilities,
  type DeviceState,
  type ExposureMode,
} from '../protocol';

export interface ParamsSheetProps {
  open: boolean;
  capabilities: Capabilities | null;
  deviceState: DeviceState | null;
  submitting: boolean;
  onClose: () => void;
  onApply: (params: Partial<CameraParams>) => Promise<void>;
}

export function ParamsSheet({
  open,
  capabilities,
  deviceState,
  submitting,
  onClose,
  onApply,
}: ParamsSheetProps) {
  const [draft, setDraft] = useState<CameraParams>({
    width: 1920,
    height: 1080,
    fps: 30,
    exposureMode: 'auto',
    exposureUs: 16667,
    ev: 0,
  });

  useEffect(() => {
    if (open && deviceState?.params) {
      setDraft({ ...deviceState.params });
    }
  }, [open, deviceState]);

  if (!open) return null;

  const writable = Boolean(capabilities?.paramsWritable);
  const isBusyRecording = Boolean(deviceState?.recording);
  const controlsDisabled = !writable || isBusyRecording || submitting;

  const formats = capabilities?.formats ?? [];
  const exposureModes: ExposureMode[] = capabilities?.exposureModes ?? ['auto'];
  const exposureUsRange = capabilities?.exposureUs;
  const evRange = capabilities?.ev;

  const currentParams = deviceState?.params;
  const hasChanges =
    !currentParams ||
    draft.width !== currentParams.width ||
    draft.height !== currentParams.height ||
    draft.fps !== currentParams.fps ||
    draft.exposureMode !== currentParams.exposureMode ||
    draft.exposureUs !== currentParams.exposureUs ||
    draft.ev !== currentParams.ev;

  const handleSubmit = async () => {
    if (controlsDisabled) return;
    const payload: Partial<CameraParams> = {
      width: draft.width,
      height: draft.height,
      fps: draft.fps,
      exposureMode: draft.exposureMode,
    };
    if (draft.exposureMode === 'manual' && exposureUsRange && typeof draft.exposureUs === 'number') {
      payload.exposureUs = draft.exposureUs;
    }
    if (evRange && typeof draft.ev === 'number') {
      payload.ev = draft.ev;
    }
    await onApply(payload);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="相机参数设置"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-sheet-up flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#111317] shadow-2xl sm:rounded-2xl">
        {/* 顶部拖拽提示条（移动端） */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-white/20" />
        </div>

        {/* 标题栏 */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-amber-400" />
            <h2 className="text-base font-semibold text-zinc-100">采集与曝光参数</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            aria-label="关闭参数面板"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 参数主体内容 */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* 关键约束：paramsWritable === false 时清晰提示只读 */}
          {!writable && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-3">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="space-y-0.5 text-xs">
                <p className="font-semibold text-amber-200">当前硬件模式参数只读</p>
                <p className="text-amber-200/80 leading-relaxed">
                  设备返回 <span className="font-mono-tabular">paramsWritable = false</span>
                  ，当前仅展示实时硬件采集配置，M04 动态参数写硬件就绪后自动解锁。
                </p>
              </div>
            </div>
          )}

          {writable && isBusyRecording && (
            <div className="flex items-start gap-3 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>录像进行中，请先停止录像后再调整分辨率或曝光参数。</span>
            </div>
          )}

          {/* 分辨率与帧率选择（由 capabilities.formats 动态驱动） */}
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between">
              <h3 className="text-xs font-medium text-zinc-400">分辨率与帧率</h3>
              <span className="text-xs text-zinc-300 font-mono-tabular">
                {draft.width}×{draft.height} · {draft.fps} fps
              </span>
            </div>

            {formats.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {formats.map(([w, h, fps]) => {
                  const selected = draft.width === w && draft.height === h && draft.fps === fps;
                  return (
                    <button
                      key={`${w}x${h}@${fps}`}
                      type="button"
                      disabled={controlsDisabled}
                      onClick={() => setDraft((prev) => ({ ...prev, width: w, height: h, fps }))}
                      className={`flex min-h-[52px] flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected
                          ? 'border-amber-400/70 bg-amber-500/15 text-amber-100'
                          : 'border-white/10 bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07]'
                      }`}
                    >
                      <span className="text-sm font-semibold leading-tight">
                        {formatResolutionLabel(w, h)}
                      </span>
                      <span className="mt-0.5 text-[11px] text-zinc-400 font-mono-tabular">
                        {w}×{h} · {fps}fps
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">设备未上报可选格式列表</p>
            )}
          </section>

          {/* 曝光模式（由 capabilities.exposureModes 动态驱动） */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-medium text-zinc-400">曝光模式</h3>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-white/[0.04] p-1">
              {exposureModes.map((m) => {
                const active = draft.exposureMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={controlsDisabled}
                    onClick={() => setDraft((prev) => ({ ...prev, exposureMode: m }))}
                    className={`min-h-[42px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      active
                        ? 'bg-zinc-100 text-zinc-950'
                        : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    {m === 'auto' ? '自动曝光 (Auto)' : '手动曝光 (Manual)'}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 手动快门/曝光时间（capabilities.exposureUs 存在且选择 manual 时展示） */}
          {exposureUsRange && draft.exposureMode === 'manual' && (
            <section className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <label htmlFor="exposure-us-slider" className="text-xs font-medium text-zinc-400">
                  曝光时间 (Shutter)
                </label>
                <div className="flex items-center gap-2 text-xs font-mono-tabular">
                  <span className="font-semibold text-amber-300">
                    {formatExposureUs(draft.exposureUs ?? exposureUsRange[0])}
                  </span>
                  <span className="text-zinc-500">
                    ({Math.round(draft.exposureUs ?? exposureUsRange[0])} µs)
                  </span>
                </div>
              </div>
              <input
                id="exposure-us-slider"
                type="range"
                min={exposureUsRange[0]}
                max={exposureUsRange[1]}
                step={Math.max(100, Math.round((exposureUsRange[1] - exposureUsRange[0]) / 100))}
                disabled={controlsDisabled}
                value={draft.exposureUs ?? exposureUsRange[0]}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, exposureUs: Number(e.target.value) }))
                }
                className="camera-slider w-full"
              />
              <div className="flex justify-between text-[11px] text-zinc-500 font-mono-tabular">
                <span>{formatExposureUs(exposureUsRange[0])}</span>
                <span>{formatExposureUs(exposureUsRange[1])}</span>
              </div>
            </section>
          )}

          {/* 曝光补偿 EV（由 capabilities.ev 动态驱动） */}
          {evRange && (
            <section className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <label htmlFor="ev-slider" className="text-xs font-medium text-zinc-400">
                  曝光补偿 (EV)
                </label>
                <span className="text-xs font-semibold text-amber-300 font-mono-tabular">
                  {(draft.ev ?? 0) > 0
                    ? `+${(draft.ev ?? 0).toFixed(1)}`
                    : (draft.ev ?? 0).toFixed(1)}{' '}
                  EV
                </span>
              </div>
              <input
                id="ev-slider"
                type="range"
                min={evRange[0]}
                max={evRange[1]}
                step={0.1}
                disabled={controlsDisabled}
                value={draft.ev ?? 0}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, ev: Number(Number(e.target.value).toFixed(1)) }))
                }
                className="camera-slider w-full"
              />
              <div className="flex justify-between text-[11px] text-zinc-500 font-mono-tabular">
                <span>{evRange[0].toFixed(1)}</span>
                <span>0.0</span>
                <span>+{evRange[1].toFixed(1)}</span>
              </div>
            </section>
          )}
        </div>

        {/* 底部操作栏 */}
        <div className="flex items-center justify-between gap-3 border-t border-white/10 bg-[#0d0f13] px-5 py-3.5 safe-pb">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
          >
            关闭
          </button>

          <button
            type="button"
            disabled={controlsDisabled || !hasChanges}
            onClick={handleSubmit}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500 sm:flex-none sm:min-w-[160px]"
          >
            <Check className="h-4 w-4" />
            <span>
              {!writable
                ? '只读不可提交'
                : submitting
                  ? '下发中…'
                  : '应用参数'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
