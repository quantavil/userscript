import {
  type DetectionMode,
  findGridCards,
  OBSERVED_ATTR_FILTER,
  sampleCardDataKeys,
} from './detect';
import { Diagnostics } from './diagnostics';
import { PreviewPool } from './pool';
import { findSiteRule } from './rules';
import { SettingsSheet } from './settings-ui';
import {
  isSiteEnabled,
  loadSettings,
  normalizeHost,
  saveSettings,
  setSiteEnabled,
} from './storage';
import { injectHostStyles, removeHostStyles } from './styles';
import type { SettingsData } from './types';

const SCAN_DEBOUNCE_MS = 150;

function isTouchDevice(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches ?? false;
}

function activeCap(settings: SettingsData, touch: boolean): number {
  return touch ? settings.mobileCap : settings.desktopCap;
}

function isInternalMutation(mutation: MutationRecord): boolean {
  const target = mutation.target;
  if (
    target instanceof HTMLElement &&
    (target.dataset.upOwned === '1' || target.dataset.upHost === '1')
  ) {
    return true;
  }
  if (mutation.type === 'attributes') {
    const attr = mutation.attributeName ?? '';
    return attr.startsWith('data-up-');
  }
  const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
  return (
    nodes.length > 0 &&
    nodes.every(
      (n) => n instanceof HTMLElement && (n.dataset.upOwned === '1' || n.dataset.upHost === '1'),
    )
  );
}

function bootstrap(): void {
  const host = normalizeHost(window.location.hostname);
  const rule = findSiteRule(window.location.hostname);
  const touch = isTouchDevice();

  let settings = loadSettings();
  const diag = new Diagnostics();
  diag.setInspectMode(settings.inspect);

  let pool: PreviewPool | null = null;
  let observer: MutationObserver | null = null;
  let scanTimer: number | null = null;
  let lastCards: HTMLElement[] = [];
  let lastMode: DetectionMode | 'idle' | 'disabled' = 'idle';
  let lastHref = window.location.href;

  const scan = (): void => {
    if (!pool || !document.body) return;
    const result = findGridCards(document.body, window.location.href, rule);
    lastCards = result.cards;
    lastMode = result.mode;
    for (const card of result.cards) {
      pool.observe(card);
    }
    pool.reconcile();
  };

  const scheduleScan = (): void => {
    if (!pool || scanTimer !== null) return;
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      scan();
    }, SCAN_DEBOUNCE_MS);
  };

  const onRouteChange = (): void => {
    const currentHref = window.location.href;
    if (currentHref === lastHref) return;
    lastHref = currentHref;
    pool?.resetHoverDiscovery();
    scheduleScan();
  };

  const startEngine = (): void => {
    if (pool || !document.body) return;
    injectHostStyles();
    pool = new PreviewPool({
      maxActive: activeCap(settings, touch),
      rule,
      isTouch: touch,
      hoverProbeEnabled: settings.hoverProbe,
      diagnostics: diag,
    });
    scan();
    observer = new MutationObserver((mutations) => {
      if (mutations.every(isInternalMutation)) return;
      if (mutations.some((m) => m.type === 'attributes')) {
        pool?.invalidateCache();
      }
      scheduleScan();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: OBSERVED_ATTR_FILTER,
    });
  };

  const stopEngine = (): void => {
    if (scanTimer !== null) {
      window.clearTimeout(scanTimer);
      scanTimer = null;
    }
    observer?.disconnect();
    observer = null;
    pool?.destroy();
    pool = null;
    lastCards = [];
    lastMode = 'disabled';
    removeHostStyles();
  };

  const syncActiveState = (): void => {
    if (isSiteEnabled(settings, host)) {
      startEngine();
    } else {
      stopEngine();
    }
  };

  const sheet = new SettingsSheet({
    host,
    isTouch: touch,
    getSettings: () => settings,
    isEnabled: () => isSiteEnabled(settings, host),
    getModeLabel: () => {
      if (!pool) return 'Disabled';
      if (rule) return `Site rule (${rule.id})`;
      if (pool.getHoverDiscoveryState() === 'supported') return 'Smart hover-assisted';
      if (lastMode === 'static') return 'Static preview detector';
      if (lastMode === 'structural') return 'Structural grid detector';
      return 'Auto detector';
    },
    getStats: () => ({
      tracked: pool?.getTrackedCards().length ?? 0,
      active: pool?.getActiveCount() ?? 0,
    }),
    onToggleSite: (enabled) => {
      settings = setSiteEnabled(settings, host, enabled);
      syncActiveState();
    },
    onToggleGlobal: (enabled) => {
      settings = { ...settings, autoEnableAll: enabled };
      saveSettings(settings);
      syncActiveState();
    },
    onToggleHoverProbe: (enabled) => {
      settings = { ...settings, hoverProbe: enabled };
      saveSettings(settings);
      pool?.setHoverProbeEnabled(enabled);
    },
    onChangeCap: (mobile, cap) => {
      settings = {
        ...settings,
        [mobile ? 'mobileCap' : 'desktopCap']: cap,
      };
      saveSettings(settings);
      pool?.setMaxActive(activeCap(settings, touch));
    },
    onToggleInspect: (enabled) => {
      settings = { ...settings, inspect: enabled };
      saveSettings(settings);
      diag.setInspectMode(enabled);
      pool?.reconcile();
    },
    buildReport: () =>
      diag.buildReport({
        host,
        mode: pool?.getHoverDiscoveryState() === 'supported' ? 'hover' : lastMode,
        enabled: isSiteEnabled(settings, host),
        autoEnableAll: settings.autoEnableAll,
        hoverProbe: settings.hoverProbe,
        saveData:
          (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
            ?.saveData === true,
        cap: activeCap(settings, touch),
        trackedCards: pool?.getTrackedCards().length ?? 0,
        activePlayers: pool?.getActiveCount() ?? 0,
        sampleDataKeys: sampleCardDataKeys(lastCards),
      }),
  });

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Preview settings', () => sheet.open());
  }

  for (const method of ['pushState', 'replaceState'] as const) {
    const orig = history[method];
    if (typeof orig === 'function') {
      history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
        const ret = orig.apply(this, args);
        onRouteChange();
        return ret;
      };
    }
  }
  window.addEventListener('popstate', onRouteChange);
  window.addEventListener('hashchange', onRouteChange);

  syncActiveState();
}

bootstrap();
