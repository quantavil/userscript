import { STORE } from './config';
import { type FormState, normalizeState } from './query';

export interface Preset {
  id: string;
  name: string;
  state: FormState;
}

const hasGM = () => typeof GM_getValue === 'function' && typeof GM_setValue === 'function';

/** GM storage survives clearing github.com data; localStorage covers earlier versions. */
function read(key: string): unknown {
  try {
    if (hasGM()) {
      const value: unknown = GM_getValue(key);
      if (value !== undefined) return value;
    }
    const raw = localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown) {
  try {
    if (hasGM()) GM_setValue(key, value);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage quota errors */
  }
}

export const getPresets = (): Preset[] => {
  const raw = read(STORE.presets);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is Preset => {
      const candidate = p as Partial<Preset> | null;
      return Boolean(candidate && typeof candidate.id === 'string' && typeof candidate.name === 'string' && candidate.id && candidate.name);
    })
    .map(p => ({ ...p, state: normalizeState(p.state) }));
};

/** Saving under an existing name overwrites that preset in place. */
export const savePreset = (name: string, state: FormState): Preset[] => {
  const presets = getPresets();
  const existing = presets.find(p => p.name.toLowerCase() === name.toLowerCase());
  if (existing) Object.assign(existing, { name, state });
  else presets.push({ id: `p${Date.now().toString(36)}`, name, state });
  write(STORE.presets, presets);
  return presets;
};

export const removePreset = (id: string): Preset[] => {
  const presets = getPresets().filter(p => p.id !== id);
  write(STORE.presets, presets);
  return presets;
};

export const getButtonVisible = (): boolean => read(STORE.button) !== false;
export const setButtonVisible = (visible: boolean) => write(STORE.button, visible);
