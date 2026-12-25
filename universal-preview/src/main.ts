import {
  type DetectionMode,
  findGridCards,
  OBSERVED_ATTR_FILTER,
  sampleCardDataKeys,
} from './detect';
import { Diagnostics } from './diagnostics';
import { type PauseReason, PreviewPool } from './pool';
import { findSiteRule } from './rules';
import { SettingsSheet } from './settings-ui';
import {
  isSiteEnabled,
  loadSettings,
  normalizeHost,
  saveSettings,
  setSiteEnabled,
  STORAGE_KEY,
} from './storage';
import { injectHostStyles, removeHostStyles } from './styles';
import type { SettingsData } from './types';

const MIN_SCAN_DELAY_MS = 150;
const MAX_SCAN_DELAY_MS = 2000;

const PAUSE_TEXT: Record<PauseReason, string> = {
  hidden: 'Paused while the tab is hidden.',
  saveData: "Paused: your browser's Data Saver is on.",
  autoplay: 'Click or press a key to let your browser start videos.',
  watching: 'Paused while a video with sound is playing.',
};

function isOwn(node: Node): boolean {
  return (
    node instanceof HTMLElement && (node.dataset.upOwned === '1' || node.dataset.upHost === '1')
  );
}

/** True for page changes that can add, remove or re-point a preview clip. */
function isRelevantMutation(mutation: MutationRecord): boolean {
  if (isOwn(mutation.target)) return false;
  if (mutation.type === 'attributes') return true;
  // Tickers and clocks only swap text nodes; scanning for them is wasted work.
  return [...mutation.addedNodes, ...mutation.removedNodes].some(
    (node) => node instanceof Element && !isOwn(node),
  );
}

function bootstrap(): void {
  const host = normalizeHost(window.location.hostname);
  const rule = findSiteRule(window.location.hostname);
  const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;

  let settings = loadSettings();
  const diag = new Diagnostics();

  let pool: PreviewPool | null = null;
  let observer: MutationObserver | null = null;
  let scanTimer: number | null = null;
  let scanDelay = MIN_SCAN_DELAY_MS;
  let lastMode: DetectionMode | 'idle' = 'idle';
  let lastHref = window.location.href;

  const activeCap = (): number => (touch ? settings.mobileCap : settings.desktopCap);

  const scan = (): void => {
    if (!pool || !document.body) return;
    const started = performance.now();
    if (window.location.href !== lastHref) {
      lastHref = window.location.href;
      pool.resetHoverDiscovery();
    }
    const result = findGridCards(
      document.body,
      lastHref,
      rule,
      pool.getHoverDiscoveryState() === 'supported',
    );
    lastMode = result.mode;
    for (const card of result.cards) pool.observe(card);
    pool.reconcile();
    // Back off on heavy pages so scanning stays a small share of the main thread.
    scanDelay = Math.min(
      MAX_SCAN_DELAY_MS,
      Math.max(MIN_SCAN_DELAY_MS, (performance.now() - started) * 10),
    );
  };

  const scheduleScan = (): void => {
    if (!pool || scanTimer !== null) return;
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      scan();
    }, scanDelay);
  };

  // Navigation events are DOM events, so they reach the userscript sandbox;
  // patching `history` there never sees the page's own calls.
  const watchRoute = (on: boolean): void => {
    const method = on ? 'addEventListener' : 'removeEventListener';
    navigation?.[method]('currententrychange', scheduleScan);
    window[method]('popstate', scheduleScan);
    window[method]('hashchange', scheduleScan);
  };

  const startEngine = (): void => {
    if (pool || !document.body) return;
    injectHostStyles();
    pool = new PreviewPool({
      maxActive: activeCap(),
      rule,
      isTouch: touch,
      hoverProbeEnabled: settings.hoverProbe,
      diagnostics: diag,
    });
    observer = new MutationObserver((mutations) => {
      let relevant = false;
      for (const mutation of mutations) {
        if (!isRelevantMutation(mutation)) continue;
        pool?.invalidate(mutation.target);
        relevant = true;
      }
      if (relevant) scheduleScan();
    });
    // The root, not <body>: some routers swap the whole body on navigation.
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: OBSERVED_ATTR_FILTER,
    });
    watchRoute(true);
    scan();
  };

  const stopEngine = (): void => {
    if (!pool) return;
    if (scanTimer !== null) {
      window.clearTimeout(scanTimer);
      scanTimer = null;
    }
    watchRoute(false);
    observer?.disconnect();
    observer = null;
    pool.destroy();
    pool = null;
    diag.setInspectMode(false);
    removeHostStyles();
  };

  /** Brings the running engine in line with `settings`. */
  const apply = (): void => {
    if (!isSiteEnabled(settings, host)) {
      stopEngine();
      return;
    }
    startEngine();
    diag.setInspectMode(settings.inspect);
    pool?.setHoverProbeEnabled(settings.hoverProbe);
    pool?.setMaxActive(activeCap());
  };

  // Every write starts from what is stored now, so a stale tab cannot undo another's changes.
  const toggleSite = (enabled: boolean): void => {
    settings = setSiteEnabled(loadSettings(), host, enabled);
    apply();
  };

  const statusText = (): string => {
    if (!pool) return 'Off. Turn on previews for this site to start.';
    const pause = pool.getPauseReason();
    if (pause) return PAUSE_TEXT[pause];
    const tracked = pool.getTrackedCards().length;
    const active = pool.getActiveCount();
    if (active > 0) return `Playing ${active} of ${tracked} thumbnails.`;
    if (tracked === 0) return 'No video thumbnails found on this page yet.';
    if (pool.getHoverDiscoveryState() === 'probing') {
      return 'Checking whether thumbnails play on hover…';
    }
    const failures = diag.getCounts();
    if (failures.csp > 0) return "This site's security policy blocks preview clips.";
    if (failures.mediaErr > 0) return 'Preview clips on this page failed to load.';
    return `Thumbnails found: ${tracked}. None in view has a playable preview.`;
  };

  const sheet = new SettingsSheet({
    host,
    isTouch: touch,
    getSettings: () => settings,
    isEnabled: () => isSiteEnabled(settings, host),
    getStatus: statusText,
    onToggleSite: toggleSite,
    onChange: (patch: Partial<SettingsData>) => {
      settings = { ...loadSettings(), ...patch };
      saveSettings(settings);
      apply();
    },
    buildReport: () =>
      diag.buildReport({
        host,
        mode: pool?.getHoverDiscoveryState() === 'supported' ? 'hover' : lastMode,
        status: statusText(),
        enabled: isSiteEnabled(settings, host),
        autoEnableAll: settings.autoEnableAll,
        hoverProbe: settings.hoverProbe,
        saveData:
          (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
            ?.saveData === true,
        cap: activeCap(),
        trackedCards: pool?.getTrackedCards().length ?? 0,
        activePlayers: pool?.getActiveCount() ?? 0,
        sampleDataKeys: sampleCardDataKeys(pool?.getTrackedCards() ?? []),
      }),
  });

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Preview settings', () => sheet.open());
    GM_registerMenuCommand('Toggle previews on this site', () => {
      settings = loadSettings();
      toggleSite(!isSiteEnabled(settings, host));
    });
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.code !== 'KeyP') return;
      e.preventDefault();
      sheet.open();
    },
    true,
  );
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(STORAGE_KEY, (_key, _old, _new, remote) => {
      if (!remote) return;
      settings = loadSettings();
      apply();
    });
  }

  apply();
}

bootstrap();
