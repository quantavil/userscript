import { cloakFunction, isObject } from '../common.js';

type LichessWindow = Window & { site?: unknown };

type RoundInitializer = (name: string, options?: unknown) => Promise<unknown>;
type PageInitializer = (name: string, ...args: unknown[]) => unknown;

/** Capture the controller returned by Lichess's own round page initializer. */
export function installLichessControllerBridge(
  page: LichessWindow,
  onController: (controller: unknown) => void,
): boolean {
  const hookedSites = new WeakSet<object>();
  const hookedAssets = new WeakMap<object, object>();

  const wrapAsset = (asset: unknown): unknown => {
    if (!isObject(asset)) return asset;
    const cached = hookedAssets.get(asset);
    if (cached) return cached;

    const originalPageInitializer = Reflect.get(asset, 'loadEsmPage') as PageInitializer | undefined;
    const roundInitializer = Reflect.get(asset, 'loadEsm') as RoundInitializer | undefined;
    if (typeof originalPageInitializer !== 'function' || typeof roundInitializer !== 'function') return asset;

    const descriptors = Object.getOwnPropertyDescriptors(asset);
    const wrappedAsset = {} as Record<PropertyKey, unknown>;
    for (const key of Reflect.ownKeys(descriptors)) {
      if (key === 'loadEsm' || key === 'loadEsmPage') continue;
      const descriptor = descriptors[key as keyof typeof descriptors];
      if (descriptor) Object.defineProperty(wrappedAsset, key, descriptor);
    }
    const loadEsmDesc = Object.getOwnPropertyDescriptor(asset, 'loadEsm');
    const loadEsmPageDesc = Object.getOwnPropertyDescriptor(asset, 'loadEsmPage');
    const wrappedRoundInitializer = cloakFunction(roundInitializer, (orig, name: string, ...args: unknown[]) => {
      const result = Reflect.apply(orig, asset, [name, ...args]);
      const options = args[0];
      const usesNpmModule = isObject(options) && Reflect.get(options, 'npm') === true;
      if (name !== 'round' || usesNpmModule) return result;
      return Promise.resolve(result).then((controller) => {
        try {
          onController(controller);
        } catch {
          // Controller capture must not interrupt Lichess round initialization.
        }
        return controller;
      });
    });
    Object.defineProperty(wrappedAsset, 'loadEsm', {
      configurable: true,
      enumerable: loadEsmDesc?.enumerable ?? true,
      writable: true,
      value: wrappedRoundInitializer,
    });
    Object.defineProperty(wrappedAsset, 'loadEsmPage', {
      configurable: true,
      enumerable: loadEsmPageDesc?.enumerable ?? true,
      writable: true,
      value: cloakFunction(originalPageInitializer, (orig, name: string, ...args: unknown[]) => {
        if (name !== 'round') return Reflect.apply(orig, asset, [name, ...args]);

        // Lichess passes the id of the <script type="application/json"> holding the round's init data.
        const [dataId] = args;
        const initElement = typeof dataId === 'string' ? page.document.getElementById(dataId) : null;
        if (initElement) {
          try {
            const init = JSON.parse(initElement.innerHTML);
            initElement.remove();
            return Reflect.apply(wrappedRoundInitializer, wrappedAsset, [name, { init }]);
          } catch {
            // Fall back cleanly to Lichess's original loader without exposing console noise.
          }
        }

        return Reflect.apply(orig, asset, [name, ...args]);
      }),
    });
    if (Object.isFrozen(asset)) Object.freeze(wrappedAsset);
    else if (Object.isSealed(asset)) Object.seal(wrappedAsset);
    hookedAssets.set(asset, wrappedAsset);
    return wrappedAsset;
  };

  const hookSite = (site: unknown): boolean => {
    if (!isObject(site)) return false;
    if (hookedSites.has(site)) return true;

    let asset = wrapAsset(Reflect.get(site, 'asset'));
    const descriptor = Object.getOwnPropertyDescriptor(site, 'asset');
    if (descriptor?.configurable === false) {
      if (!descriptor.writable || !Reflect.set(site, 'asset', asset)) return false;
      hookedSites.add(site);
      return true;
    }

    try {
      Object.defineProperty(site, 'asset', {
        configurable: true,
        enumerable: descriptor?.enumerable ?? true,
        get: () => asset,
        set: (next: unknown) => {
          asset = wrapAsset(next);
        },
      });
      hookedSites.add(site);
      return true;
    } catch {
      return false;
    }
  };

  let currentSite: unknown;
  try {
    currentSite = Reflect.get(page, 'site');
    const descriptor = Object.getOwnPropertyDescriptor(page, 'site');
    if (descriptor?.configurable === false) return hookSite(currentSite);
    Object.defineProperty(page, 'site', {
      configurable: true,
      enumerable: descriptor?.enumerable ?? true,
      get: () => currentSite,
      set: (next: unknown) => {
        currentSite = next;
        hookSite(next);
      },
    });
  } catch {
    return hookSite(currentSite);
  }

  if (currentSite !== undefined) hookSite(currentSite);
  return true;
}
