import type { SettingsData, SiteOverride } from './types';

export const STORAGE_KEY = 'universal-preview:v2';
const LEGACY_STORAGE_KEY = 'universal-preview:v1';
export const DEFAULT_MOBILE_CAP = 3;
export const DEFAULT_DESKTOP_CAP = 6;
export const MIN_CAP = 1;
export const MAX_CAP = 12;

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

const gmStore: KeyValueStore = {
  get(key: string): string | null {
    try {
      if (typeof GM_getValue === 'function') {
        const val = GM_getValue<unknown>(key, null);
        return typeof val === 'string' ? val : val == null ? null : JSON.stringify(val);
      }
    } catch {
      // Fallback handled below.
    }
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      if (typeof GM_setValue === 'function') {
        GM_setValue(key, value);
        return;
      }
    } catch {
      // Fallback handled below.
    }
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  },
};

/** Normalizes a hostname so `www.`, `m.`, and `mobile.` share per-site settings. */
export function normalizeHost(hostname: string): string {
  return hostname
    .trim()
    .toLowerCase()
    .replace(/^(?:(?:www|m|mobile)\.)+(?=[^.]+\.)/, '');
}

function clampCap(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(MIN_CAP, Math.min(MAX_CAP, Math.round(value)));
}

export function defaultSettings(): SettingsData {
  return {
    schemaVersion: 2,
    autoEnableAll: false,
    hoverProbe: true,
    mobileCap: DEFAULT_MOBILE_CAP,
    desktopCap: DEFAULT_DESKTOP_CAP,
    inspect: false,
    sites: {},
  };
}

/** Loads and validates versioned user settings (migrating v1 if present). */
export function loadSettings(store: KeyValueStore = gmStore): SettingsData {
  const base = defaultSettings();
  const raw = store.get(STORAGE_KEY) || store.get(LEGACY_STORAGE_KEY);
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2)
    ) {
      return base;
    }
    const sites: Record<string, SiteOverride> = {};
    if (parsed.sites && typeof parsed.sites === 'object') {
      for (const [host, entry] of Object.entries(parsed.sites as Record<string, unknown>)) {
        if (!entry || typeof entry !== 'object') continue;
        const enabled = (entry as Record<string, unknown>).enabled;
        if (typeof enabled === 'boolean') {
          sites[host] = { enabled };
        }
      }
    }
    return {
      schemaVersion: 2,
      autoEnableAll: typeof parsed.autoEnableAll === 'boolean' ? parsed.autoEnableAll : false,
      hoverProbe: typeof parsed.hoverProbe === 'boolean' ? parsed.hoverProbe : true,
      mobileCap: clampCap(parsed.mobileCap, DEFAULT_MOBILE_CAP),
      desktopCap: clampCap(parsed.desktopCap, DEFAULT_DESKTOP_CAP),
      inspect: typeof parsed.inspect === 'boolean' ? parsed.inspect : false,
      sites,
    };
  } catch {
    return base;
  }
}

export function saveSettings(settings: SettingsData, store: KeyValueStore = gmStore): void {
  const clean: SettingsData = {
    schemaVersion: 2,
    autoEnableAll: Boolean(settings.autoEnableAll),
    hoverProbe: Boolean(settings.hoverProbe),
    mobileCap: clampCap(settings.mobileCap, DEFAULT_MOBILE_CAP),
    desktopCap: clampCap(settings.desktopCap, DEFAULT_DESKTOP_CAP),
    inspect: Boolean(settings.inspect),
    sites: { ...settings.sites },
  };
  store.set(STORAGE_KEY, JSON.stringify(clean));
}

/** Returns true when `normalizedHost` is enabled explicitly or via global `autoEnableAll`. */
export function isSiteEnabled(settings: SettingsData, normalizedHost: string): boolean {
  const override = settings.sites[normalizedHost]?.enabled;
  if (typeof override === 'boolean') return override;
  return settings.autoEnableAll;
}

export function setSiteEnabled(
  settings: SettingsData,
  normalizedHost: string,
  enabled: boolean,
  store: KeyValueStore = gmStore,
): SettingsData {
  const next: SettingsData = {
    ...settings,
    sites: {
      ...settings.sites,
      [normalizedHost]: { enabled },
    },
  };
  saveSettings(next, store);
  return next;
}
