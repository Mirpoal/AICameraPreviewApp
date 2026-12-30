import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Download,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  Video,
  WifiOff,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatBytes,
  formatDateTimeShort,
  formatDurationMs,
  type Asset,
  type AssetType,
  type ConnectionStatus,
} from '../protocol';
import type { CameraClient } from '../transport';

export interface GalleryModalProps {
  open: boolean;
  client: CameraClient;
  connectionStatus: ConnectionStatus;
  onClose: () => void;
  onAssetsMutated?: () => void;
}

type GalleryFilter = 'all' | AssetType;

function getTouchDistance(t1: React.Touch, t2: React.Touch): number {
  return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
}

interface AssetTileProps {
  asset: Asset;
  client: CameraClient;
  onSelect: (asset: Asset) => void;
}

function AssetTile({ asset, client, onSelect }: AssetTileProps) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(asset.thumbnailUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    void client.getThumbnailSrc(asset).then((src) => {
      if (active) setThumbUrl(src);
    });
    return () => {
      active = false;
    };
  }, [asset, client]);

  return (
    <button
      type="button"
      onClick={() => onSelect(asset)}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12151b] text-left transition-colors hover:border-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
        {thumbUrl && !failed ? (
          <img
            src={thumbUrl}
            alt={asset.id}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-zinc-900 to-zinc-950 text-zinc-500">
            {asset.type === 'video' ? (
              <Video className="h-6 w-6" />
            ) : (
              <ImageIcon className="h-6 w-6" />
            )}
            <span className="text-[10px]">无缩略图</span>
          </div>
        )}

        {asset.type === 'video' && (
          <div className="absolute right-2 bottom-2 flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
            <Video className="h-3 w-3 text-red-400" />
            <span>视频</span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-[11px]">
        <span className="truncate font-medium text-zinc-200 font-mono-tabular">{asset.id}</span>
        <span className="shrink-0 text-zinc-400 font-mono-tabular">{formatBytes(asset.size)}</span>
      </div>
      <div className="px-2.5 pb-2 text-[10px] text-zinc-500 font-mono-tabular">
        {formatDateTimeShort(asset.createdAt)}
      </div>
    </button>
  );
}

interface MockVideoPlayerProps {
  posterUrl: string;
  assetId: string;
}

/** Mock 模式下提供可拖动进度条的交互式视频回放器，保证离线预览全流程可测 */
function MockVideoPlayer({ posterUrl, assetId }: MockVideoPlayerProps) {
  const durationMs = 18_000;
  const [playing, setPlaying] = useState(false);
  const [posMs, setPosMs] = useState(0);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setPosMs((prev) => {
        if (prev + 120 >= durationMs) {
          setPlaying(false);
          return durationMs;
        }
        return prev + 120;
      });
    }, 120);
    return () => window.clearInterval(timer);
  }, [playing]);

  const progressRatio = posMs / durationMs;

  return (
    <div className="flex w-full max-w-4xl flex-col items-center gap-4 px-4">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black">
        {posterUrl ? (
          <img
            src={posterUrl}
            alt={assetId}
            referrerPolicy="no-referrer"
            style={{
              transform: `scale(${1 + Math.sin(progressRatio * Math.PI) * 0.04})`,
            }}
            className="h-full w-full object-contain transition-transform duration-150"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-zinc-500">
            <Video className="h-10 w-10" />
          </div>
        )}

        <div className="absolute top-3 left-3 rounded bg-black/70 px-2 py-1 text-[11px] text-zinc-200 font-mono-tabular">
          Mock 录像回放 · {formatDurationMs(posMs)} / {formatDurationMs(durationMs)}
        </div>

        <button
          type="button"
          onClick={() => {
            if (posMs >= durationMs) setPosMs(0);
            setPlaying((p) => !p);
          }}
          className="absolute inset-0 flex items-center justify-center bg-black/20 transition-opacity hover:bg-black/30"
          aria-label={playing ? '暂停视频' : '播放视频'}
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/75 text-white border border-white/25 backdrop-blur-sm">
            {playing ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6 ml-0.5" />}
          </span>
        </button>
      </div>

      {/* 进度条 */}
      <div className="flex w-full items-center gap-3 px-1">
        <button
          type="button"
          onClick={() => {
            if (posMs >= durationMs) setPosMs(0);
            setPlaying((p) => !p);
          }}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-zinc-100 hover:bg-white/15"
          aria-label={playing ? '暂停' : '播放'}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
        </button>
        <input
          type="range"
          min={0}
          max={durationMs}
          step={100}
          value={posMs}
          onChange={(e) => setPosMs(Number(e.target.value))}
          className="camera-slider flex-1"
          aria-label="视频播放进度"
        />
        <span className="shrink-0 text-xs text-zinc-300 font-mono-tabular">
          {formatDurationMs(posMs)}
        </span>
      </div>
    </div>
  );
}

export function GalleryModal({
  open,
  client,
  connectionStatus,
  onClose,
  onAssetsMutated,
}: GalleryModalProps) {
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const [items, setItems] = useState<Asset[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 全屏回放器状态
  const [selected, setSelected] = useState<Asset | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string>('');
  const [mediaLoading, setMediaLoading] = useState(false);
  const [photoZoom, setPhotoZoom] = useState(1);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);

  const loadFirstPage = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await client.listAssets({ limit: 6, type: filter });
      setItems(page.items);
      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载相册失败');
      setItems([]);
      setNextCursor(null);
    } finally {
      setLoading(false);
    }
  }, [client, filter]);

  useEffect(() => {
    if (open) {
      void loadFirstPage();
    } else {
      setSelected(null);
      setConfirmDelete(false);
    }
  }, [open, loadFirstPage]);

  useEffect(() => {
    if (!selected) {
      setMediaUrl('');
      setPhotoZoom(1);
      setConfirmDelete(false);
      return;
    }
    let active = true;
    setMediaLoading(true);
    setPhotoZoom(1);
    setConfirmDelete(false);
    void client
      .getAssetMediaUrl(selected)
      .then((url) => {
        if (active) setMediaUrl(url);
      })
      .catch(() => {
        if (active) setMediaUrl(selected.thumbnailUrl ?? '');
      })
      .finally(() => {
        if (active) setMediaLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selected, client]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await client.listAssets({ cursor: nextCursor, limit: 6, type: filter });
      setItems((prev) => [...prev, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载更多失败');
    } finally {
      setLoadingMore(false);
    }
  };

  const handleDownload = async () => {
    if (!selected || downloading) return;
    setDownloading(true);
    try {
      await client.downloadAsset(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : '下载失败');
    } finally {
      setDownloading(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!selected || deleting) return;
    setDeleting(true);
    try {
      await client.deleteAsset(selected.id);
      setItems((prev) => prev.filter((item) => item.id !== selected.id));
      setSelected(null);
      setConfirmDelete(false);
      onAssetsMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  const handlePhotoTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      pinchRef.current = {
        dist: getTouchDistance(e.touches[0], e.touches[1]),
        zoom: photoZoom,
      };
    }
  };

  const handlePhotoTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchRef.current && pinchRef.current.dist > 0) {
      const next = pinchRef.current.zoom * (getTouchDistance(e.touches[0], e.touches[1]) / pinchRef.current.dist);
      setPhotoZoom(Number(Math.max(1, Math.min(4, next)).toFixed(2)));
    }
  };

  const handlePhotoTouchEnd = () => {
    pinchRef.current = null;
  };

  if (!open) return null;

  const isOffline = connectionStatus === 'disconnected' || connectionStatus === 'error';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#080a0d] text-zinc-100"
      role="dialog"
      aria-modal="true"
      aria-label="相册与媒体回放"
    >
      {/* 顶栏 */}
      <header className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#0d1015] safe-pt safe-px pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={selected ? () => setSelected(null) : onClose}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-200 hover:bg-white/10"
            aria-label={selected ? '返回列表' : '关闭相册'}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h2 className="text-base font-semibold leading-tight">
              {selected ? selected.id : '本地相册'}
            </h2>
            <p className="text-[11px] text-zinc-400 font-mono-tabular">
              {selected
                ? `${selected.type === 'photo' ? '照片' : '视频'} · ${formatBytes(selected.size)} · ${formatDateTimeShort(selected.createdAt)}`
                : `${items.length} 个媒体文件`}
            </p>
          </div>
        </div>

        {!selected ? (
          <button
            type="button"
            onClick={() => void loadFirstPage()}
            disabled={loading}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-300 hover:bg-white/10 disabled:opacity-50"
            aria-label="刷新相册"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        ) : (
          <div className="flex items-center gap-1.5">
            {selected.type === 'photo' && (
              <>
                <button
                  type="button"
                  onClick={() => setPhotoZoom((z) => Math.max(1, Number((z - 0.5).toFixed(2))))}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-300 hover:bg-white/10"
                  aria-label="缩小"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="min-w-[40px] text-center text-xs text-zinc-300 font-mono-tabular">
                  {photoZoom.toFixed(1)}×
                </span>
                <button
                  type="button"
                  onClick={() => setPhotoZoom((z) => Math.min(4, Number((z + 0.5).toFixed(2))))}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-300 hover:bg-white/10"
                  aria-label="放大"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        )}
      </header>

      {/* 视图切换：网格列表 vs 全屏预览 */}
      {!selected ? (
        <>
          {/* 类型筛选条 */}
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] bg-[#0b0d11] safe-px py-2.5">
            <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.06] p-1">
              {(
                [
                  { key: 'all', label: '全部' },
                  { key: 'photo', label: '照片' },
                  { key: 'video', label: '视频' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    filter === tab.key
                      ? 'bg-zinc-100 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <span className="text-[11px] text-zinc-500 font-mono-tabular">
              {client.mode === 'live' ? '/api/v1/assets' : 'Mock 本地库'}
            </span>
          </div>

          {/* 网格滚动主体 */}
          <div className="flex-1 overflow-y-auto safe-px py-4 safe-pb">
            {isOffline && items.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-3 text-center">
                <WifiOff className="h-8 w-8 text-zinc-500" />
                <p className="text-sm font-medium text-zinc-200">设备离线，无法读取相册</p>
                <p className="max-w-xs text-xs text-zinc-400">
                  请先在连接管理中确认与相机的局域网链路正常，或切换至离线演示模式。
                </p>
              </div>
            ) : error ? (
              <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center">
                <AlertCircle className="h-7 w-7 text-red-400" />
                <p className="text-sm font-medium text-red-200">{error}</p>
                <button
                  type="button"
                  onClick={() => void loadFirstPage()}
                  className="min-h-[40px] rounded-xl bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
                >
                  重试加载
                </button>
              </div>
            ) : loading ? (
              <div className="flex h-60 items-center justify-center gap-2 text-sm text-zinc-400">
                <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
                <span>正在加载相册…</span>
              </div>
            ) : items.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2.5 text-center">
                <ImageIcon className="h-9 w-9 text-zinc-600" />
                <p className="text-sm font-medium text-zinc-300">暂无匹配媒体</p>
                <p className="text-xs text-zinc-500">返回取景器按下快门即可立即生成照片或录像。</p>
              </div>
            ) : (
              <div className="mx-auto max-w-6xl space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {items.map((asset) => (
                    <AssetTile
                      key={asset.id}
                      asset={asset}
                      client={client}
                      onSelect={setSelected}
                    />
                  ))}
                </div>

                {nextCursor && (
                  <div className="flex justify-center pt-1 pb-4">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => void handleLoadMore()}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-5 py-2 text-xs font-medium text-zinc-100 hover:bg-white/10 disabled:opacity-50"
                    >
                      {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>{loadingMore ? '加载中…' : '加载更多媒体'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      ) : (
        /* 全屏预览视图 */
        <div className="flex flex-1 flex-col overflow-hidden">
          <div
            onTouchStart={selected.type === 'photo' ? handlePhotoTouchStart : undefined}
            onTouchMove={selected.type === 'photo' ? handlePhotoTouchMove : undefined}
            onTouchEnd={selected.type === 'photo' ? handlePhotoTouchEnd : undefined}
            onDoubleClick={
              selected.type === 'photo'
                ? () => setPhotoZoom((z) => (z > 1 ? 1 : 2))
                : undefined
            }
            className="relative flex flex-1 items-center justify-center overflow-auto bg-black p-3 touch-pan-x touch-pan-y"
          >
            {mediaLoading ? (
              <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
            ) : selected.type === 'photo' ? (
              mediaUrl ? (
                <img
                  src={mediaUrl}
                  alt={selected.id}
                  referrerPolicy="no-referrer"
                  style={{ transform: `scale(${photoZoom})` }}
                  className="max-h-full max-w-full object-contain transition-transform duration-150 will-change-transform"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-zinc-500">
                  <ImageIcon className="h-10 w-10" />
                  <span className="text-xs">无法加载原图</span>
                </div>
              )
            ) : client.mode === 'live' ? (
              /* 真实设备直链支持 HTTP Range 206 拖动播放 */
              <video
                src={mediaUrl}
                controls
                playsInline
                preload="metadata"
                className="max-h-full max-w-full rounded-lg bg-black"
              />
            ) : (
              <MockVideoPlayer posterUrl={mediaUrl} assetId={selected.id} />
            )}
          </div>

          {/* 底部下载与二次确认删除栏 */}
          <footer className="border-t border-white/10 bg-[#0d1015] safe-px py-3 safe-pb">
            {confirmDelete ? (
              <div className="mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5">
                <p className="text-xs font-medium text-red-200">
                  确认从设备永久删除 <span className="font-mono-tabular">{selected.id}</span>？
                </p>
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[38px] rounded-lg border border-white/15 px-3 text-xs text-zinc-200 hover:bg-white/10"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleDeleteConfirmed()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-red-500 px-3.5 text-xs font-semibold text-white hover:bg-red-400 disabled:opacity-50"
                  >
                    {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    确认删除
                  </button>
                </div>
              </div>
            ) : (
              <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownload()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-zinc-100 hover:bg-white/12 disabled:opacity-50"
                >
                  {downloading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4 text-amber-400" />
                  )}
                  <span>下载原文件</span>
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-4 text-xs font-semibold text-red-300 hover:bg-red-500/20"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>删除</span>
                </button>
              </div>
            )}
          </footer>
        </div>
      )}
    </div>
  );
}
