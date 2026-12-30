import type { Detection } from '../protocol';

export interface DetectionOverlayProps {
  detections: Detection[];
  visible: boolean;
}

export function DetectionOverlay({ detections, visible }: DetectionOverlayProps) {
  if (!visible || detections.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {detections.map((det, idx) => {
        const [rawX, rawY, rawW, rawH] = det.box;
        const left = Math.max(0, Math.min(1, rawX)) * 100;
        const top = Math.max(0, Math.min(1, rawY)) * 100;
        const width = Math.max(0, Math.min(1 - rawX, rawW)) * 100;
        const height = Math.max(0, Math.min(1 - rawY, rawH)) * 100;

        const isPerson = det.class === 'person';
        const strokeColor = isPerson ? 'border-amber-400' : 'border-teal-400';
        const accentFill = isPerson ? 'bg-amber-500/90 text-zinc-950' : 'bg-teal-400/90 text-zinc-950';
        const frameGlow = det.moving
          ? isPerson
            ? 'bg-amber-400/10'
            : 'bg-teal-400/10'
          : 'bg-transparent';
        const label = isPerson ? '人员' : '移动目标';
        const confPct = `${Math.round(det.confidence * 100)}%`;

        // 防止顶部靠近边缘时标签被裁切
        const labelInside = top < 9;

        return (
          <div
            key={`${det.class}-${idx}`}
            style={{
              left: `${left}%`,
              top: `${top}%`,
              width: `${width}%`,
              height: `${height}%`,
            }}
            className={`absolute transition-[left,top,width,height] duration-150 ease-out ${frameGlow}`}
          >
            {/* 细边框基底（运动状态实线高亮，静止状态柔和虚框） */}
            <div
              className={`absolute inset-0 border ${
                det.moving
                  ? isPerson
                    ? 'border-amber-400/65'
                    : 'border-teal-400/65'
                  : isPerson
                    ? 'border-amber-400/35'
                    : 'border-teal-400/35'
              }`}
            />

            {/* 四角光学取景角标 */}
            <span className={`absolute -top-[1px] -left-[1px] h-3 w-3 border-t-2 border-l-2 ${strokeColor}`} />
            <span className={`absolute -top-[1px] -right-[1px] h-3 w-3 border-t-2 border-r-2 ${strokeColor}`} />
            <span className={`absolute -bottom-[1px] -left-[1px] h-3 w-3 border-b-2 border-l-2 ${strokeColor}`} />
            <span className={`absolute -bottom-[1px] -right-[1px] h-3 w-3 border-b-2 border-r-2 ${strokeColor}`} />

            {/* 检测标签与置信度 */}
            <div
              className={`absolute left-0 flex items-center gap-1.5 px-1.5 py-0.5 text-[11px] font-semibold leading-none whitespace-nowrap font-mono-tabular shadow-sm ${accentFill} ${
                labelInside ? 'top-0' : '-top-5'
              }`}
            >
              <span>{label}</span>
              <span>{confPct}</span>
              {det.moving && (
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-600" />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
