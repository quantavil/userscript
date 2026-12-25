import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_DESKTOP_CAP,
  DEFAULT_MOBILE_CAP,
  defaultSettings,
  isSiteEnabled,
  loadSettings,
  MAX_CAP,
  MIN_CAP,
  normalizeHost,
  saveSettings,
  setSiteEnabled,
  STORAGE_KEY,
  type KeyValueStore,
} from '../src/storage';

function memStore(initial?: Record<string, string>): KeyValueStore {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    get: (k) => map.get(k) ?? null,
    set: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('normalizeHost', () => {
  it('strips single and chained www/m/mobile prefixes and lowercases', () => {
    expect(normalizeHost('WWW.Example.ORG')).toBe('example.org');
    expect(normalizeHost('m.site.com')).toBe('site.com');
    expect(normalizeHost('mobile.site.net')).toBe('site.net');
    expect(normalizeHost('www.m.site.com')).toBe('site.com');
    expect(normalizeHost('m.co')).toBe('m.co');
  });
});

describe('storage', () => {
  it('returns defaults for empty, malformed, or wrong-version data', () => {
    expect(loadSettings(memStore())).toEqual(defaultSettings());
    expect(loadSettings(memStore({ [STORAGE_KEY]: 'not-json' }))).toEqual(defaultSettings());
    expect(
      loadSettings(memStore({ [STORAGE_KEY]: JSON.stringify({ schemaVersion: 99 }) })),
    ).toEqual(defaultSettings());
  });

  it('migrates v1 settings cleanly into schemaVersion 2', () => {
    const store = memStore({
      'universal-preview:v1': JSON.stringify({
        schemaVersion: 1,
        autoEnableAll: false,
        mobileCap: 4,
        desktopCap: 8,
        inspect: true,
        sites: { 'tube.example': { enabled: true } },
      }),
    });
    const loaded = loadSettings(store);
    expect(loaded).toEqual({
      schemaVersion: 2,
      autoEnableAll: false,
      hoverProbe: true,
      mobileCap: 4,
      desktopCap: 8,
      inspect: true,
      sites: { 'tube.example': { enabled: true } },
    });
  });

  it('clamps mobile and desktop caps cleanly', () => {
    const store = memStore({
      [STORAGE_KEY]: JSON.stringify({
        schemaVersion: 2,
        autoEnableAll: true,
        hoverProbe: false,
        mobileCap: 999,
        desktopCap: -5,
        inspect: true,
        sites: { 'example.com': { enabled: true }, bad: { enabled: 'yes' } },
      }),
    });
    const loaded = loadSettings(store);
    expect(loaded.autoEnableAll).toBe(true);
    expect(loaded.hoverProbe).toBe(false);
    expect(loaded.mobileCap).toBe(MAX_CAP);
    expect(loaded.desktopCap).toBe(MIN_CAP);
    expect(loaded.inspect).toBe(true);
    expect(loaded.sites).toEqual({ 'example.com': { enabled: true } });
  });

  it('defaults sites off unless enabled explicitly or via autoEnableAll', () => {
    const store = memStore();
    let settings = loadSettings(store);
    expect(settings.mobileCap).toBe(DEFAULT_MOBILE_CAP);
    expect(settings.desktopCap).toBe(DEFAULT_DESKTOP_CAP);
    expect(isSiteEnabled(settings, 'example.com')).toBe(false);

    settings = setSiteEnabled(settings, 'example.com', true, store);
    expect(isSiteEnabled(settings, 'example.com')).toBe(true);

    settings = { ...settings, autoEnableAll: true, hoverProbe: false };
    settings = setSiteEnabled(settings, 'blocked.org', false, store);
    saveSettings(settings, store);

    const reloaded = loadSettings(store);
    expect(reloaded.hoverProbe).toBe(false);
    expect(isSiteEnabled(reloaded, 'any-new-site.com')).toBe(true);
    expect(isSiteEnabled(reloaded, 'blocked.org')).toBe(false);
  });
});
