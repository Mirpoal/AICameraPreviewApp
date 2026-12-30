import { useCallback, useEffect, useRef, useState } from 'react';
import {
  describeAckCode,
  type AckCode,
  type Asset,
  type CameraMode,
  type CameraParams,
  type Capabilities,
  type ConnectionProfile,
  type ConnectionStatus,
  type Detection,
  type DeviceState,
  type EdgeAiSettings,
  type TimelineRecord,
} from './protocol';
import {
  LiveCameraClient,
  MockCameraClient,
  loadConnectionProfile,
  loadUiPreferences,
  saveConnectionProfile,
  saveUiPreferences,
  type CameraClient,
  type MockSimulationOptions,
  type PreviewSource,
} from './transport';
import {
  AlertsDrawer,
  ConnectionModal,
  GalleryModal,
  ParamsSheet,
  ShutterDock,
  TopStatusBar,
  Viewfinder,
  type ToastNotice,
} from './components';

const MAX_TIMELINE_RECORDS = 80;

function createClientForProfile(profile: ConnectionProfile): CameraClient {
  return profile.mode === 'live'
    ? new LiveCameraClient(profile)
    : new MockCameraClient();
}

export default function App() {
  const [profile, setProfile] = useState<ConnectionProfile>(() => loadConnectionProfile());
  const [uiPrefs, setUiPrefs] = useState(() => loadUiPreferences());

  // 设备通信客户端实例（严格与 UI 视图层解耦）
  const [client, setClient] = useState<CameraClient>(() => createClientForProfile(profile));

  // 设备实时状态与能力
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [deviceState, setDeviceState] = useState<DeviceState | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [previewSource, setPreviewSource] = useState<PreviewSource | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // AI 感知与告警状态
  const [detections, setDetections] = useState<Detection[]>([]);
  const [timelineRecords, setTimelineRecords] = useState<TimelineRecord[]>([]);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [edgeAiSettings, setEdgeAiSettings] = useState<EdgeAiSettings>(() =>
    client.getEdgeAiSettings(),
  );

  // 相册最新缩略图（供快门坞左下角展示）
  const [latestAsset, setLatestAsset] = useState<Asset | null>(null);
  const [latestThumbUrl, setLatestThumbUrl] = useState<string | null>(null);

  // 交互动效与弹窗控制
  const [shutterFlashKey, setShutterFlashKey] = useState(0);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [paramsSubmitting, setParamsSubmitting] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [connectionOpen, setConnectionOpen] = useState(false);

  // Mock 边界调试选项同步
  const [simOptions, setSimOptions] = useState<MockSimulationOptions>({
    paramsWritable: true,
    lowStorage: false,
    hideBattery: false,
  });

  const alertsOpenRef = useRef(alertsOpen);
  alertsOpenRef.current = alertsOpen;
  const perceptionThumbCacheRef = useRef<Map<string, string>>(new Map());
  const lastPerceptionLogMsRef = useRef<number>(0);

  const pushToast = useCallback((notice: Omit<ToastNotice, 'id'>, durationMs = 3600) => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
    setToasts((prev) => [{ ...notice, id }, ...prev].slice(0, 3));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, durationMs);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const refreshLatestAsset = useCallback(async (activeClient: CameraClient) => {
    try {
      const page = await activeClient.listAssets({ limit: 1 });
      const newest = page.items[0] ?? null;
      setLatestAsset(newest);
      if (newest) {
        const src = await activeClient.getThumbnailSrc(newest);
        setLatestThumbUrl(src);
      } else {
        setLatestThumbUrl(null);
      }
    } catch {
      // 离线或尚未连上时静默保留空态
    }
  }, []);

  // 订阅当前 CameraClient 生命周期与实时事件流
  useEffect(() => {
    let active = true;
    setConnectionStatus('connecting');
    setDeviceState(null);
    setCapabilities(null);
    setDetections([]);
    setPreviewSource(null);
    setPreviewError(null);
    setEdgeAiSettings(client.getEdgeAiSettings());
    if (client.getSimulationOptions) {
      setSimOptions(client.getSimulationOptions());
    }

    const unsubs: Array<() => void> = [
      client.on('status', (status, detail) => {
        if (!active) return;
        setConnectionStatus(status);
        if (status === 'connected') {
          void refreshLatestAsset(client);
        } else if (status === 'error' && detail) {
          pushToast({ severity: 'error', title: '设备连接异常', detail }, 5000);
        }
      }),

      client.on('capabilities', (cap) => {
        if (!active) return;
        setCapabilities(cap);
      }),

      client.on('state', (nextState) => {
        if (!active) return;
        setDeviceState(nextState);
      }),

      client.on('preview', (source, err) => {
        if (!active) return;
        setPreviewSource(source);
        setPreviewError(err ?? null);
      }),

      client.on('ack', (ack) => {
        if (!active) return;
        const desc = describeAckCode(ack.code, ack.assetId);
        if (ack.code === 'ok') {
          if (ack.assetId) {
            pushToast({ severity: 'success', title: desc.title, detail: desc.detail }, 2600);
            void refreshLatestAsset(client);
          }
        } else {
          pushToast(
            { severity: desc.severity, title: desc.title, detail: desc.detail },
            4200,
          );
        }
      }),

      client.on('perception', (payload) => {
        if (!active) return;
        setDetections(payload.objects);

        if (payload.thumbnailUrl) {
          const cache = perceptionThumbCacheRef.current;
          cache.set(payload.eventId, payload.thumbnailUrl);
          if (cache.size > 40) {
            const firstKey = cache.keys().next().value;
            if (firstKey) cache.delete(firstKey);
          }
        }

        // 将关键感知帧按节流间隔写入时间线，避免高频刷屏
        const primary = payload.objects[0];
        if (primary && payload.stampMs - lastPerceptionLogMsRef.current >= 3600) {
          lastPerceptionLogMsRef.current = payload.stampMs;
          const record: TimelineRecord = {
            id: `p-${payload.eventId}`,
            kind: 'perception',
            stampMs: payload.stampMs,
            detection: primary,
            thumbnailUrl: payload.thumbnailUrl,
            objectCount: payload.objects.length,
          };
          setTimelineRecords((prev) => [record, ...prev].slice(0, MAX_TIMELINE_RECORDS));
        }
      }),

      client.on('alert', (payload) => {
        if (!active) return;
        const matchedThumb =
          perceptionThumbCacheRef.current.get(payload.sourceEventId) ?? null;

        const record: TimelineRecord = {
          id: `a-${payload.alertId}`,
          kind: 'alert',
          stampMs: payload.stampMs,
          detection: payload.object,
          thumbnailUrl: matchedThumb,
          sourceEventId: payload.sourceEventId,
        };
        setTimelineRecords((prev) => [record, ...prev].slice(0, MAX_TIMELINE_RECORDS));

        if (!alertsOpenRef.current) {
          setUnreadAlerts((n) => n + 1);
        }

        const label = payload.object.class === 'person' ? '人员闯入/活动' : '移动目标检测';
        const confPct = Math.round(payload.object.confidence * 100);
        pushToast(
          {
            severity: 'alert',
            title: `AI 告警 · ${label}`,
            detail: `置信度 ${confPct}% · 点击查看事件时间线`,
            clickable: true,
          },
          4200,
        );
      }),
    ];

    void client.connect();

    return () => {
      active = false;
      for (const unsub of unsubs) unsub();
      void client.disconnect();
    };
  }, [client, pushToast, refreshLatestAsset]);

  const handleApplyProfile = useCallback((nextProfile: ConnectionProfile) => {
    saveConnectionProfile(nextProfile);
    setProfile(nextProfile);
    setTimelineRecords([]);
    setUnreadAlerts(0);
    setClient(createClientForProfile(nextProfile));
  }, []);

  const handleModeChange = useCallback(
    async (mode: CameraMode) => {
      if (!deviceState || deviceState.mode === mode) return;
      await client.sendCommand({ op: 'mode.set', mode });
    },
    [client, deviceState],
  );

  const handleShutterTrigger = useCallback(async () => {
    if (deviceState?.captureState === 'PHOTO_CAPTURING') return;
    if (deviceState?.mode === 'photo') {
      setShutterFlashKey(Date.now());
    }
    await client.sendCommand({ op: 'shutter.trigger' });
  }, [client, deviceState]);

  const handleApplyParams = useCallback(
    async (params: Partial<CameraParams>) => {
      setParamsSubmitting(true);
      try {
        const ack = await client.sendCommand({ op: 'params.set', params });
        if (ack.code === 'ok') {
          pushToast({ severity: 'success', title: '相机参数已生效' }, 2200);
          setParamsOpen(false);
        }
      } finally {
        setParamsSubmitting(false);
      }
    },
    [client, pushToast],
  );

  const handleToggleDetections = useCallback(() => {
    setUiPrefs((prev) => {
      const next = { ...prev, showDetections: !prev.showDetections };
      saveUiPreferences(next);
      return next;
    });
  }, []);

  const handleToggleGrid = useCallback(() => {
    setUiPrefs((prev) => {
      const next = { ...prev, showGrid: !prev.showGrid };
      saveUiPreferences(next);
      return next;
    });
  }, []);

  const handleUpdateEdgeAi = useCallback(
    (next: EdgeAiSettings) => {
      setEdgeAiSettings(next);
      client.updateEdgeAiSettings(next);
    },
    [client],
  );

  const handleChangeSimOptions = useCallback(
    (patch: Partial<MockSimulationOptions>) => {
      client.setSimulationOptions?.(patch);
      if (client.getSimulationOptions) {
        setSimOptions(client.getSimulationOptions());
      }
    },
    [client],
  );

  const handleSimulateAckError = useCallback(
    (code: AckCode) => {
      client.simulateAckError?.(code);
    },
    [client],
  );

  // 桌面端快捷键：Escape 关闭弹窗，Space 触发快门
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (connectionOpen) setConnectionOpen(false);
        else if (paramsOpen) setParamsOpen(false);
        else if (alertsOpen) setAlertsOpen(false);
        else if (galleryOpen) setGalleryOpen(false);
        return;
      }

      const anyModalOpen = connectionOpen || paramsOpen || alertsOpen || galleryOpen;
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (
        !anyModalOpen &&
        e.code === 'Space' &&
        targetTag !== 'INPUT' &&
        targetTag !== 'TEXTAREA' &&
        targetTag !== 'BUTTON'
      ) {
        e.preventDefault();
        void handleShutterTrigger();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [alertsOpen, connectionOpen, galleryOpen, handleShutterTrigger, paramsOpen]);

  return (
    <div className="relative flex h-dvh w-screen flex-col overflow-hidden bg-[#060709] text-zinc-100 lg:flex-row">
      {/* 顶部沉浸式 HUD 状态栏 */}
      <TopStatusBar
        transportMode={client.mode}
        connectionStatus={connectionStatus}
        deviceName={client.displayName}
        endpointLabel={client.endpointLabel}
        deviceState={deviceState}
        unreadAlerts={unreadAlerts}
        onOpenConnection={() => setConnectionOpen(true)}
        onOpenAlerts={() => {
          setAlertsOpen(true);
          setUnreadAlerts(0);
        }}
      />

      {/* 主取景器画布（移动端占满上部核心视口，桌面端占满左侧主视口） */}
      <main className="relative flex-1 overflow-hidden">
        <Viewfinder
          previewSource={previewSource}
          previewError={previewError}
          transportMode={client.mode}
          connectionStatus={connectionStatus}
          deviceState={deviceState}
          detections={detections}
          showDetections={uiPrefs.showDetections}
          showGrid={uiPrefs.showGrid}
          shutterFlashKey={shutterFlashKey}
          toasts={toasts}
          onToggleDetections={handleToggleDetections}
          onToggleGrid={handleToggleGrid}
          onDismissToast={dismissToast}
          onToastAction={(toast) => {
            if (toast.severity === 'alert') {
              setAlertsOpen(true);
              setUnreadAlerts(0);
            }
          }}
          onRetryPreview={() => {
            void client.startPreview();
          }}
        />
      </main>

      {/* 快门控制坞（移动端在底部拇指区，桌面宽屏在右侧专业控台） */}
      <ShutterDock
        deviceState={deviceState}
        disabled={connectionStatus !== 'connected'}
        latestAsset={latestAsset}
        latestThumbUrl={latestThumbUrl}
        onModeChange={(m) => void handleModeChange(m)}
        onShutterTrigger={() => void handleShutterTrigger()}
        onOpenGallery={() => setGalleryOpen(true)}
        onOpenParams={() => setParamsOpen(true)}
      />

      {/* 相机参数抽屉（半屏 Bottom Sheet，由 capabilities 驱动） */}
      <ParamsSheet
        open={paramsOpen}
        capabilities={capabilities}
        deviceState={deviceState}
        submitting={paramsSubmitting}
        onClose={() => setParamsOpen(false)}
        onApply={handleApplyParams}
      />

      {/* 相册与媒体全屏回放 */}
      <GalleryModal
        open={galleryOpen}
        client={client}
        connectionStatus={connectionStatus}
        onClose={() => setGalleryOpen(false)}
        onAssetsMutated={() => void refreshLatestAsset(client)}
      />

      {/* AI 事件与告警时间线 + M06/M07 边缘 AI 设置 */}
      <AlertsDrawer
        open={alertsOpen}
        records={timelineRecords}
        transportMode={client.mode}
        capabilities={capabilities}
        edgeAiSettings={edgeAiSettings}
        onUpdateEdgeAi={handleUpdateEdgeAi}
        onClearRecords={() => setTimelineRecords([])}
        onClose={() => setAlertsOpen(false)}
      />

      {/* 设备发现与连接管理弹窗（Web + Android Capacitor 7） */}
      <ConnectionModal
        open={connectionOpen}
        profile={profile}
        simOptions={simOptions}
        onClose={() => setConnectionOpen(false)}
        onApplyProfile={handleApplyProfile}
        onChangeSimOptions={handleChangeSimOptions}
        onSimulateAckError={handleSimulateAckError}
      />
    </div>
  );
}
