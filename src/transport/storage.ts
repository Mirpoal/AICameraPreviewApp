import type { ConnectionProfile, EdgeAiSettings } from '../protocol';

const PROFILE_KEY = 'smartcamera.connection.profile.v1';
const UI_PREFS_KEY = 'smartcamera.ui.prefs.v1';
const AI_PREFS_KEY = 'smartcamera.mock.ai.v1';

export interface UiPreferences {
  showDetections: boolean;
  showGrid: boolean;
}

export const DEFAULT_CONNECTION_PROFILE: ConnectionProfile = {
  mode: 'mock',
  baseUrl: 'https://192.168.42.1:8443',
  token: '',
  deviceName: 'RV1126B-EdgeCam-01',
};

export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  showDetections: true,
  showGrid: false,
};

export const DEFAULT_EDGE_AI_SETTINGS: EdgeAiSettings = {
  enabled: true,
  sensitivity: 'medium',
};

export function loadConnectionProfile(): ConnectionProfile {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return { ...DEFAULT_CONNECTION_PROFILE };
    const parsed = JSON.parse(raw) as Partial<ConnectionProfile>;
    return {
      mode: parsed.mode === 'live' ? 'live' : 'mock',
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? parsed.baseUrl.trim()
          : DEFAULT_CONNECTION_PROFILE.baseUrl,
      token: typeof parsed.token === 'string' ? parsed.token : '',
      deviceName:
        typeof parsed.deviceName === 'string' && parsed.deviceName.trim()
          ? parsed.deviceName.trim()
          : DEFAULT_CONNECTION_PROFILE.deviceName,
    };
  } catch {
    return { ...DEFAULT_CONNECTION_PROFILE };
  }
}

export function saveConnectionProfile(profile: ConnectionProfile): void {
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // 隐私模式或存储配额不足时静默降级
  }
}

export function loadUiPreferences(): UiPreferences {
  try {
    const raw = window.localStorage.getItem(UI_PREFS_KEY);
    if (!raw) return { ...DEFAULT_UI_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    return {
      showDetections:
        typeof parsed.showDetections === 'boolean'
          ? parsed.showDetections
          : DEFAULT_UI_PREFERENCES.showDetections,
      showGrid:
        typeof parsed.showGrid === 'boolean' ? parsed.showGrid : DEFAULT_UI_PREFERENCES.showGrid,
    };
  } catch {
    return { ...DEFAULT_UI_PREFERENCES };
  }
}

export function saveUiPreferences(prefs: UiPreferences): void {
  try {
    window.localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function loadEdgeAiSettings(): EdgeAiSettings {
  try {
    const raw = window.localStorage.getItem(AI_PREFS_KEY);
    if (!raw) return { ...DEFAULT_EDGE_AI_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<EdgeAiSettings>;
    const sensitivity =
      parsed.sensitivity === 'low' || parsed.sensitivity === 'high' ? parsed.sensitivity : 'medium';
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      sensitivity,
    };
  } catch {
    return { ...DEFAULT_EDGE_AI_SETTINGS };
  }
}

export function saveEdgeAiSettings(settings: EdgeAiSettings): void {
  try {
    window.localStorage.setItem(AI_PREFS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}
