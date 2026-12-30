import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Radar,
  Server,
  ShieldCheck,
  Smartphone,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import type { AckCode, ConnectionProfile, DiscoveredDevice, TransportMode } from '../protocol';
import {
  createDiscoveryBridge,
  testLiveConnection,
  type ConnectionTestResult,
  type MockSimulationOptions,
} from '../transport';

export interface ConnectionModalProps {
  open: boolean;
  profile: ConnectionProfile;
  simOptions: MockSimulationOptions;
  onClose: () => void;
  onApplyProfile: (profile: ConnectionProfile) => void;
  onChangeSimOptions: (patch: Partial<MockSimulationOptions>) => void;
  onSimulateAckError: (code: AckCode) => void;
}

const QUICK_ENDPOINTS = [
  { label: 'AP 热点 HTTPS', url: 'https://192.168.42.1:8443' },
  { label: '局域网 mDNS', url: 'http://smartcamera.local:8080' },
];

export function ConnectionModal({
  open,
  profile,
  simOptions,
  onClose,
  onApplyProfile,
  onChangeSimOptions,
  onSimulateAckError,
}: ConnectionModalProps) {
  const [mode, setMode] = useState<TransportMode>(profile.mode);
  const [baseUrl, setBaseUrl] = useState(profile.baseUrl);
  const [token, setToken] = useState(profile.token);
  const [deviceName, setDeviceName] = useState(profile.deviceName);
  const [showToken, setShowToken] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  const discoveryBridge = useMemo(() => createDiscoveryBridge(), []);
  const [scanning, setScanning] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredDevice[]>([]);

  if (!open) return null;

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const result = await testLiveConnection(baseUrl, token);
    setTestResult(result);
    setTesting(false);
  };

  const handleScan = async () => {
    if (!discoveryBridge.supported || scanning) return;
    setScanning(true);
    try {
      const devices = await discoveryBridge.scan(4500);
      setDiscovered(devices);
    } finally {
      setScanning(false);
    }
  };

  const handleSave = () => {
    onApplyProfile({
      mode,
      baseUrl: baseUrl.trim() || 'https://192.168.42.1:8443',
      token: token.trim(),
      deviceName: deviceName.trim() || 'RV1126B-EdgeCam',
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="设备发现与连接管理"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-sheet-up flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#111317] shadow-2xl sm:rounded-2xl">
        {/* 移动端拖拽条 */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-white/20" />
        </div>

        {/* 顶栏 */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Wifi className="h-4 w-4 text-amber-400" />
            <h2 className="text-base font-semibold text-zinc-100">设备发现与连接管理</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            aria-label="关闭连接管理"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 主体 */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* 模式切换：离线演示（Mock） vs 连接真实相机（Live） */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-white/[0.05] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('mock');
                setTestResult(null);
              }}
              className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                mode === 'mock'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              离线演示（Mock）
            </button>
            <button
              type="button"
              onClick={() => setMode('live')}
              className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                mode === 'live'
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              连接真实相机（Live）
            </button>
          </div>

          {mode === 'mock' ? (
            /* Mock 模式说明与协议联调模拟项 */
            <div className="space-y-4">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-1.5">
                <p className="text-sm font-semibold text-zinc-100">本地离线仿真通道</p>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  使用本地 Canvas 渲染实时取景画面，完整驱动 <span className="font-mono-tabular">state / ack / perception / alert</span> 状态流、快门防连点、录像计时与本地分页相册，无需连接真实 RV1126B 硬件即可测试全套前端交互。
                </p>
              </div>

              {/* 工程边界测试面板 */}
              <div className="space-y-3 rounded-xl border border-white/10 bg-[#0c0e12] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                  <Wrench className="h-3.5 w-3.5 text-amber-400" />
                  <span>协议边界状态模拟（供调试验证）</span>
                </div>

                <div className="divide-y divide-white/[0.06] text-xs">
                  <div className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="text-zinc-200">允许动态修改相机参数</p>
                      <p className="text-[11px] text-zinc-500 font-mono-tabular">
                        capabilities.paramsWritable = {String(simOptions.paramsWritable)}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={simOptions.paramsWritable}
                      onClick={() =>
                        onChangeSimOptions({ paramsWritable: !simOptions.paramsWritable })
                      }
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        simOptions.paramsWritable ? 'bg-amber-500' : 'bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                          simOptions.paramsWritable ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="text-zinc-200">模拟低剩余存储空间警告</p>
                      <p className="text-[11px] text-zinc-500">触发顶栏低空间警告（240 MB）</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={simOptions.lowStorage}
                      onClick={() => onChangeSimOptions({ lowStorage: !simOptions.lowStorage })}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        simOptions.lowStorage ? 'bg-red-500' : 'bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                          simOptions.lowStorage ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="text-zinc-200">模拟无电池供电设备</p>
                      <p className="text-[11px] text-zinc-500 font-mono-tabular">
                        batteryPct = null（自动隐藏电量图标）
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={simOptions.hideBattery}
                      onClick={() => onChangeSimOptions({ hideBattery: !simOptions.hideBattery })}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        simOptions.hideBattery ? 'bg-amber-500' : 'bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                          simOptions.hideBattery ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* 触发典型 ack 反馈测试 */}
                <div className="pt-1 space-y-2">
                  <p className="text-[11px] text-zinc-400">快速模拟下行 ack 异常提示：</p>
                  <div className="flex flex-wrap gap-2">
                    {(['busy', 'storage_full', 'unsupported', 'unavailable'] as AckCode[]).map(
                      (code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => onSimulateAckError(code)}
                          className="min-h-[34px] rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 font-mono-tabular"
                        >
                          {code}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Live 真实设备连接配置 + 局域网发现桥接 */
            <div className="space-y-5">
              {/* 表单配置区 */}
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="camera-base-url"
                    className="mb-1.5 block text-xs font-medium text-zinc-300"
                  >
                    设备地址（web-hub Base URL）
                  </label>
                  <input
                    id="camera-base-url"
                    type="url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://192.168.42.1:8443"
                    className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#0a0c10] px-3.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none font-mono-tabular"
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    {QUICK_ENDPOINTS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => setBaseUrl(preset.url)}
                        className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="camera-device-name"
                      className="mb-1.5 block text-xs font-medium text-zinc-300"
                    >
                      设备备注名称
                    </label>
                    <input
                      id="camera-device-name"
                      type="text"
                      value={deviceName}
                      onChange={(e) => setDeviceName(e.target.value)}
                      placeholder="RV1126B-EdgeCam-01"
                      className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#0a0c10] px-3.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="camera-bearer-token"
                      className="mb-1.5 block text-xs font-medium text-zinc-300"
                    >
                      Bearer Token（本地安全持久化）
                    </label>
                    <div className="relative">
                      <input
                        id="camera-bearer-token"
                        type={showToken ? 'text' : 'password'}
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder="留空则无鉴权直连"
                        autoComplete="off"
                        className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#0a0c10] pl-3.5 pr-11 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none font-mono-tabular"
                      />
                      <button
                        type="button"
                        onClick={() => setShowToken((s) => !s)}
                        className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100"
                        aria-label={showToken ? '隐藏 Token' : '显示 Token'}
                      >
                        {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* 连接探测 */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={testing}
                    onClick={() => void handleTest()}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-zinc-100 hover:bg-white/12 disabled:opacity-50"
                  >
                    {testing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                    ) : (
                      <Server className="h-3.5 w-3.5 text-amber-400" />
                    )}
                    <span>探测 /api/v1/capabilities</span>
                  </button>

                  {testResult && (
                    <div
                      className={`flex items-center gap-1.5 text-xs ${
                        testResult.ok ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {testResult.ok ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>
                            连通成功 · {testResult.latencyMs}ms ·{' '}
                            {testResult.capabilities?.formats.length ?? 0} 种格式 ·{' '}
                            {testResult.capabilities?.paramsWritable ? '参数可写' : '参数只读'}
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>{testResult.error}</span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* 自签名 HTTPS 证书信任引导 */}
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] p-3.5 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                  <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
                  <span>自签名 HTTPS 证书信任引导</span>
                </div>
                <p className="text-[11px] text-amber-100/80 leading-relaxed">
                  若设备端 <span className="font-mono-tabular">web-hub</span> 使用局域网自签名证书，Web 浏览器请先在新标签打开{' '}
                  <span className="font-mono-tabular">{baseUrl}/api/v1/capabilities</span>{' '}
                  并手动确认“继续访问”；Android Capacitor 7 壳可在{' '}
                  <span className="font-mono-tabular">network_security_config.xml</span>{' '}
                  中配置信任设备局域网 CA 证书或绑定指纹校验。
                </p>
              </div>

              {/* 局域网设备发现区域（DiscoveryBridge 抽象） */}
              <div className="rounded-xl border border-white/10 bg-[#0c0e12] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Radar className="h-4 w-4 text-teal-400" />
                    <h3 className="text-xs font-semibold text-zinc-200">
                      局域网设备发现（DiscoveryBridge）
                    </h3>
                  </div>
                  <span className="text-[11px] text-zinc-400 font-mono-tabular">
                    {discoveryBridge.platform === 'capacitor-android' ? 'Android 原生桥接' : 'Web 环境'}
                  </span>
                </div>

                {discoveryBridge.supported ? (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={() => void handleScan()}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-teal-500/35 bg-teal-500/10 px-3.5 text-xs font-medium text-teal-200 hover:bg-teal-500/20 disabled:opacity-50"
                    >
                      {scanning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Radar className="h-3.5 w-3.5" />
                      )}
                      <span>{scanning ? '正在扫描 mDNS / Wi-Fi…' : '扫描局域网 SmartCamera'}</span>
                    </button>

                    {discovered.length > 0 ? (
                      <ul className="divide-y divide-white/[0.06]">
                        {discovered.map((dev) => (
                          <li key={dev.id} className="flex items-center justify-between py-2">
                            <div>
                              <p className="text-xs font-medium text-zinc-100">{dev.name}</p>
                              <p className="text-[11px] text-zinc-400 font-mono-tabular">
                                {dev.url}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setBaseUrl(dev.url);
                                setDeviceName(dev.name);
                              }}
                              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15"
                            >
                              填入
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-zinc-500">点击上方按钮通过原生 mDNS 发现设备。</p>
                    )}
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5 text-xs text-zinc-400 leading-relaxed">
                    <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
                    <p>{discoveryBridge.unavailableReason}</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 底部保存按钮 */}
        <div className="flex items-center justify-end gap-3 border-t border-white/10 bg-[#0d0f13] px-5 py-3.5 safe-pb">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-white/10 px-4 text-xs font-medium text-zinc-300 hover:bg-white/5"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="min-h-[44px] min-w-[144px] rounded-xl bg-zinc-100 px-5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-white"
          >
            {mode === 'mock' ? '切换至离线演示' : '保存并连接'}
          </button>
        </div>
      </div>
    </div>
  );
}
