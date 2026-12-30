import { useState } from 'react';
import {
  Activity,
  Bell,
  Cpu,
  Image as ImageIcon,
  Lock,
  ShieldAlert,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  formatTimestamp,
  type AiSensitivity,
  type Capabilities,
  type EdgeAiSettings,
  type TimelineRecord,
  type TransportMode,
} from '../protocol';

export interface AlertsDrawerProps {
  open: boolean;
  records: TimelineRecord[];
  transportMode: TransportMode;
  capabilities: Capabilities | null;
  edgeAiSettings: EdgeAiSettings;
  onUpdateEdgeAi: (next: EdgeAiSettings) => void;
  onClearRecords: () => void;
  onClose: () => void;
}

type TimelineFilter = 'all' | 'alert' | 'person' | 'motion_object';

export function AlertsDrawer({
  open,
  records,
  transportMode,
  capabilities,
  edgeAiSettings,
  onUpdateEdgeAi,
  onClearRecords,
  onClose,
}: AlertsDrawerProps) {
  const [filter, setFilter] = useState<TimelineFilter>('all');

  if (!open) return null;

  const filtered = records.filter((rec) => {
    if (filter === 'all') return true;
    if (filter === 'alert') return rec.kind === 'alert';
    return rec.detection.class === filter;
  });

  // Live 模式下根据 capabilities.aiConfigurable 判定 M07 能力是否就绪；Mock 模式可直接体验
  const aiInteractive =
    transportMode === 'mock' || Boolean(capabilities?.aiConfigurable);

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-end bg-black/60 backdrop-blur-sm sm:items-stretch"
      role="dialog"
      aria-modal="true"
      aria-label="AI 事件与告警时间线"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-sheet-up flex h-[86vh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#111317] shadow-2xl sm:h-full sm:max-w-md sm:rounded-none sm:border-y-0 sm:border-r-0 sm:border-l">
        {/* 移动端拖拽条 */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-white/20" />
        </div>

        {/* 顶栏 */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5 sm:safe-pt">
          <div className="flex items-center gap-2.5">
            <Bell className="h-4 w-4 text-amber-400" />
            <div>
              <h2 className="text-base font-semibold text-zinc-100 leading-tight">
                AI 感知与告警时间线
              </h2>
              <p className="text-[11px] text-zinc-400 font-mono-tabular">
                共 {records.length} 条记录
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {records.length > 0 && (
              <button
                type="button"
                onClick={onClearRecords}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                title="清空列表"
                aria-label="清空事件记录"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
              aria-label="关闭告警面板"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 筛选分段条 */}
        <div className="border-b border-white/[0.06] bg-[#0c0e12] px-5 py-2.5">
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/[0.05] p-1">
            {(
              [
                { key: 'all', label: '全部' },
                { key: 'alert', label: '告警' },
                { key: 'person', label: '人员' },
                { key: 'motion_object', label: '移动体' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`min-h-[34px] rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  filter === tab.key
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* 事件时间线列表 */}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {filtered.length === 0 ? (
            <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 text-center px-6">
              <Activity className="h-7 w-7 text-zinc-600" />
              <p className="text-sm font-medium text-zinc-300">暂无匹配事件</p>
              <p className="text-xs text-zinc-500">
                实时收到的 <span className="font-mono-tabular">alert</span> 与关键{' '}
                <span className="font-mono-tabular">perception</span> 事件将按时间倒序展示在此。
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.07]">
              {filtered.map((rec) => {
                const isAlert = rec.kind === 'alert';
                const isPerson = rec.detection.class === 'person';
                const confPct = Math.round(rec.detection.confidence * 100);
                return (
                  <li key={rec.id} className="flex items-center gap-3 py-3">
                    {/* 缩略图 / 图标回退 */}
                    <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-zinc-900">
                      {rec.thumbnailUrl ? (
                        <img
                          src={rec.thumbnailUrl}
                          alt={isPerson ? '人员抓拍' : '移动目标抓拍'}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-600">
                          <ImageIcon className="h-4 w-4" />
                        </div>
                      )}
                      {isAlert && (
                        <span className="absolute top-1 left-1 flex h-4 w-4 items-center justify-center rounded bg-amber-500 text-zinc-950">
                          <ShieldAlert className="h-3 w-3" />
                        </span>
                      )}
                    </div>

                    {/* 事件元信息（遵循零胶囊干净排布） */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                          {isPerson ? (
                            <User className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                          ) : (
                            <Activity className="h-3.5 w-3.5 text-teal-400 shrink-0" />
                          )}
                          <span className="truncate">
                            {isAlert ? '触发告警 · ' : ''}
                            {isPerson ? '人员' : '移动目标'}
                          </span>
                        </div>
                        <span className="shrink-0 text-[11px] text-zinc-400 font-mono-tabular">
                          {formatTimestamp(rec.stampMs)}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400 font-mono-tabular">
                        <span className={isPerson ? 'text-amber-300' : 'text-teal-300'}>
                          置信度 {confPct}%
                        </span>
                        <span aria-hidden="true" className="text-zinc-600">
                          ·
                        </span>
                        <span>{rec.detection.moving ? '持续移动' : '区域静止'}</span>
                        {rec.objectCount && rec.objectCount > 1 && (
                          <>
                            <span aria-hidden="true" className="text-zinc-600">
                              ·
                            </span>
                            <span>同帧 {rec.objectCount} 目标</span>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* 底部：边缘 AI 设置（M06/M07 预留） */}
        <section className="border-t border-white/10 bg-[#0c0e12] px-5 py-4 safe-pb">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-amber-400" />
              <h3 className="text-xs font-semibold text-zinc-100">边缘 AI 设置（M06/M07）</h3>
            </div>
            {!aiInteractive ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
                <Lock className="h-3 w-3" />
                待设备端 M07 能力就绪
              </span>
            ) : (
              <span className="text-[11px] text-zinc-400">
                {transportMode === 'mock' ? 'Mock 可交互体验' : 'NPU 实时生效'}
              </span>
            )}
          </div>

          <div className={`space-y-3 ${!aiInteractive ? 'opacity-55' : ''}`}>
            {/* AI 开关 */}
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-300">启用端侧目标感知与告警</span>
              <button
                type="button"
                role="switch"
                aria-checked={edgeAiSettings.enabled}
                disabled={!aiInteractive}
                onClick={() =>
                  onUpdateEdgeAi({ ...edgeAiSettings, enabled: !edgeAiSettings.enabled })
                }
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed ${
                  edgeAiSettings.enabled ? 'bg-amber-500' : 'bg-zinc-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                    edgeAiSettings.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* 灵敏度分段选择 */}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-zinc-300 whitespace-nowrap">检测灵敏度</span>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-white/[0.06] p-1">
                {(
                  [
                    { value: 'low', label: '低' },
                    { value: 'medium', label: '中' },
                    { value: 'high', label: '高' },
                  ] as Array<{ value: AiSensitivity; label: string }>
                ).map((opt) => {
                  const active = edgeAiSettings.sensitivity === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!aiInteractive || !edgeAiSettings.enabled}
                      onClick={() =>
                        onUpdateEdgeAi({ ...edgeAiSettings, sensitivity: opt.value })
                      }
                      className={`min-h-[32px] min-w-[44px] rounded-md px-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed ${
                        active
                          ? 'bg-zinc-100 text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
