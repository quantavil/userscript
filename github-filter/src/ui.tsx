import { render } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  CHOICE_FIELDS,
  FORK_PRESETS,
  FORKS_MAX,
  HOST_ID,
  isSearchPath,
  KEYWORDS,
  LICENSES,
  NAME,
  OPEN_ATTR,
  POPULAR_LANGUAGES,
  SORTS,
  STAR_PRESETS,
  STARS_MAX,
  TEXT_FIELDS
} from './config';
import { DatePicker, Field, SmoothSlider } from './controls';
import { Icon } from './icons';
import {
  buildQuery,
  buildUrl,
  countActiveFilters,
  emptyState,
  type FormState,
  fieldValues,
  hideWords,
  isEmptyState,
  parseUrl,
  queryParts,
  queryWarnings,
  removeQueryPart,
  stateForPage,
  unquote
} from './query';
import { scanResults } from './scanner';
import { getButtonVisible, getPresets, type Preset, removePreset, savePreset, setButtonVisible } from './storage';
import { PAGE_CSS, PANEL_CSS } from './styles';

export interface AppControl {
  /** Opens or closes the filter panel. */
  toggle(): void;
  /** Re-applies the hide list and badge after GitHub navigates or re-renders. */
  refresh(): void;
  toggleButton(): void;
}

type CopyState = 'idle' | 'copied' | 'failed';

const profileName = () =>
  document.querySelector<HTMLMetaElement>('meta[property="profile:username"]')?.content ?? '';

const openInNewTab = (state: FormState) => window.open(buildUrl(state), '_blank', 'noopener');

const sameLanguage = (a: string, b: string) => unquote(a).toLowerCase() === b.toLowerCase();

const PANEL_TEXT_FIELDS = TEXT_FIELDS.filter(f => f.id !== 'lang');
const LANGUAGE_FIELD = TEXT_FIELDS.find(f => f.id === 'lang')!;

function App({ register }: { register(control: AppControl): void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  /** URL the form was filled from: reopening on the same page keeps unsent edits. */
  const seededFrom = useRef('');
  const revealedFor = useRef('');

  const [state, setState] = useState<FormState>(emptyState);
  const [presets, setPresets] = useState<Preset[]>(getPresets);
  const [name, setName] = useState('');
  const [saved, setSaved] = useState('');
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const [buttonVisible, setVisible] = useState(getButtonVisible);
  const [page, setPage] = useState({ filters: 0, hidden: 0, revealed: false });

  const parts = queryParts(state);
  const warnings = queryWarnings(state);
  const activeCount = countActiveFilters(state);
  const hidden = hideWords(state.hide);

  const setField = <K extends keyof FormState>(key: K, val: FormState[K]) => {
    setSaved('');
    setState(cur => ({ ...cur, [key]: val }));
  };

  const toggleLang = (language: string) => {
    const current = fieldValues('lang', state.lang);
    const next = current.some(value => sameLanguage(value, language))
      ? current.filter(value => !sameLanguage(value, language))
      : [...current, language];
    setField('lang', next.join(', '));
  };

  const refresh = () => {
    const revealed = revealedFor.current === location.href;
    const next = {
      filters: isSearchPath(location.pathname) ? countActiveFilters(parseUrl(location.search)) : 0,
      hidden: scanResults(revealed),
      revealed
    };
    setPage(cur =>
      cur.filters === next.filters && cur.hidden === next.hidden && cur.revealed === next.revealed ? cur : next
    );
  };

  const close = () => dialogRef.current?.close();

  const toggle = () => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (dialog.open) {
      dialog.close();
      return;
    }
    if (seededFrom.current !== location.href) {
      seededFrom.current = location.href;
      setState(stateForPage(location.pathname, location.search, profileName()));
    }
    setPresets(getPresets());
    setSaved('');
    document.documentElement.setAttribute(OPEN_ATTR, '');
    dialog.showModal();
    // On phones focus the sheet itself: a field would pop the keyboard over it.
    const target = window.innerWidth > 767 ? dialog.querySelector<HTMLInputElement>('.ghf-input') : dialog;
    target?.focus();
  };

  const toggleButton = () => {
    const next = !getButtonVisible();
    setButtonVisible(next);
    setVisible(next);
  };

  useLayoutEffect(() => {
    register({ toggle, refresh, toggleButton });
    return () => window.clearTimeout(copyTimer.current);
  }, []);

  const search = (next: FormState) => {
    if (!buildQuery(next)) return;
    close();
    location.assign(buildUrl(next));
  };

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed || isEmptyState(state)) return;
    setPresets(savePreset(trimmed, state));
    setName('');
    setSaved(trimmed);
  };

  const copyQuery = () => {
    const markResult = (result: CopyState) => {
      setCopyState(result);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopyState('idle'), 1600);
    };
    if (!navigator.clipboard?.writeText) {
      markResult('failed');
      return;
    }
    void navigator.clipboard
      .writeText(buildQuery(state))
      .then(() => markResult('copied'))
      .catch(() => markResult('failed'));
  };

  const toggleReveal = () => {
    revealedFor.current = page.revealed ? '' : location.href;
    refresh();
  };

  return (
    <>
      <div class="ghf-dock">
        {page.hidden > 0 && (
          <div class="ghf-notice" role="status">
            <span>
              {page.hidden} result{page.hidden === 1 ? '' : 's'} {page.revealed ? 'matching your hide list' : 'hidden'}
            </span>
            <button type="button" class="ghf-link" onClick={toggleReveal}>
              {page.revealed ? 'Hide' : 'Show'}
            </button>
          </div>
        )}
        {buttonVisible && (
          <button
            type="button"
            class="ghf-fab"
            title={`${NAME} (Alt+Shift+F)`}
            aria-label={page.filters ? `${NAME}, ${page.filters} active filters` : NAME}
            aria-haspopup="dialog"
            onClick={toggle}
          >
            <Icon name="filter" size={18} />
            {page.filters > 0 && <span class="ghf-fab-badge" aria-hidden="true">{page.filters}</span>}
          </button>
        )}
      </div>

      {/* biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click only; <dialog> handles Esc natively */}
      <dialog
        ref={dialogRef}
        tabIndex={-1}
        // `closedby` gives native light dismiss; the click handler covers browsers without it.
        {...({ closedby: 'any' } as any)}
        aria-labelledby="ghf-panel-title"
        onClose={() => {
          document.documentElement.removeAttribute(OPEN_ATTR);
          setPendingDelete(null);
          setCopyState('idle');
        }}
        onClick={e => {
          if (e.target !== e.currentTarget) return;
          const rect = e.currentTarget.getBoundingClientRect();
          if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
            close();
          }
        }}
      >
        <form
          class="ghf-form"
          onSubmit={e => {
            e.preventDefault();
            search(state);
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && parts.length) {
              e.preventDefault();
              openInNewTab(state);
            }
          }}
        >
          <header class="ghf-head">
            <div class="ghf-drag-handle" aria-hidden="true" />
            <div class="ghf-titlebar">
              <div class="ghf-brand">
                <span class="ghf-brand-icon"><Icon name="filter" size={14} /></span>
                <h2 id="ghf-panel-title">Filter repositories</h2>
                {activeCount > 0 && (
                  <span class="ghf-pill">{activeCount}<span class="ghf-sr-only"> active filters</span></span>
                )}
              </div>
              <button type="button" class="ghf-icon-btn" title="Close (Esc)" aria-label="Close" onClick={close}>
                <Icon name="x" size={14} />
              </button>
            </div>
          </header>

          <div class="ghf-body">
            {presets.length > 0 && (
              <div class="ghf-preset-chips">
                {presets.map(p => (
                  <div key={p.id} class="ghf-preset-chip-item">
                    <button
                      type="button"
                      class="ghf-preset-apply-btn"
                      title={`Load: ${buildQuery(p.state) || 'all repositories'}`}
                      aria-label={`Load preset ${p.name}`}
                      onClick={() => {
                        setState(p.state);
                        setName(p.name);
                      }}
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      class="ghf-preset-run-btn"
                      title="Run search"
                      aria-label={`Run preset ${p.name}`}
                      disabled={!buildQuery(p.state)}
                      onClick={() => search(p.state)}
                    >
                      <Icon name="arrowRight" size={10} />
                    </button>
                    <button
                      type="button"
                      class="ghf-preset-del-btn"
                      title={pendingDelete === p.id ? 'Confirm delete' : 'Delete preset'}
                      aria-label={`${pendingDelete === p.id ? 'Confirm delete' : 'Delete'} preset ${p.name}`}
                      onBlur={() => setPendingDelete(null)}
                      onClick={e => {
                        // Safari does not focus buttons on click, so blur would never fire.
                        e.currentTarget.focus();
                        if (pendingDelete !== p.id) {
                          setPendingDelete(p.id);
                          return;
                        }
                        setPresets(removePreset(p.id));
                        setPendingDelete(null);
                      }}
                    >
                      {pendingDelete === p.id ? <span class="ghf-del-confirm">del?</span> : <Icon name="x" size={10} />}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div class="ghf-card">
              <h3 class="ghf-card-title"><Icon name="search" size={13} />Keywords</h3>
              <div class="ghf-fields">
                {KEYWORDS.map(k => (
                  <Field
                    key={k.id}
                    id={k.id}
                    label={k.label}
                    placeholder={k.placeholder}
                    value={state[k.id]}
                    onChange={v => setField(k.id, v)}
                  />
                ))}
              </div>
            </div>

            <div class="ghf-card">
              <div class="ghf-card-head">
                <h3 class="ghf-card-title"><Icon name="code" size={13} />Repository</h3>
                <select
                  class="ghf-select"
                  aria-label="Sort repositories by"
                  value={state.sort}
                  onChange={e => setField('sort', e.currentTarget.value)}
                >
                  {SORTS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </div>
              <div class="ghf-fields">
                <div class="ghf-field">
                  <Field
                    id={LANGUAGE_FIELD.id}
                    label={LANGUAGE_FIELD.label}
                    placeholder={LANGUAGE_FIELD.placeholder}
                    value={state.lang}
                    onChange={v => setField('lang', v)}
                  />
                  <div class="ghf-chips">
                    {POPULAR_LANGUAGES.map(language => {
                      const active = fieldValues('lang', state.lang).some(value => sameLanguage(value, language));
                      return (
                        <button
                          key={language}
                          type="button"
                          class="ghf-chip"
                          aria-pressed={active}
                          onClick={() => toggleLang(language)}
                        >
                          {language}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {PANEL_TEXT_FIELDS.map(f => (
                  <Field
                    key={f.id}
                    id={f.id}
                    label={f.label}
                    placeholder={f.placeholder}
                    list={f.id === 'license' ? 'ghf-licenses' : undefined}
                    value={state[f.id]}
                    onChange={v => setField(f.id, v)}
                  />
                ))}
                <datalist id="ghf-licenses">
                  {LICENSES.map(license => <option key={license} value={license} />)}
                </datalist>
                <div class="ghf-pair">
                  {CHOICE_FIELDS.map(f => (
                    <label key={f.id} class="ghf-field">
                      <span class="ghf-label">{f.label}</span>
                      <select class="ghf-select" value={state[f.id]} onChange={e => setField(f.id, e.currentTarget.value)}>
                        {f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div class="ghf-card">
              <SmoothSlider
                label="Stars"
                icon="star"
                maxCap={STARS_MAX}
                value={state.stars}
                presets={STAR_PRESETS}
                onChange={v => setField('stars', v)}
              />
              <SmoothSlider
                label="Forks"
                icon="gitFork"
                maxCap={FORKS_MAX}
                value={state.forks}
                presets={FORK_PRESETS}
                onChange={v => setField('forks', v)}
              />
            </div>

            <div class="ghf-card">
              <DatePicker label="Created" value={state.created} onChange={v => setField('created', v)} />
              <DatePicker label="Pushed" value={state.pushed} onChange={v => setField('pushed', v)} />
            </div>

            <div class="ghf-card">
              <h3 class="ghf-card-title"><Icon name="bookmark" size={13} />Save as preset</h3>
              <div class="ghf-preset-save-row">
                <div class="ghf-input-wrap">
                  <input
                    class="ghf-input"
                    type="text"
                    aria-label="Preset name"
                    placeholder="Preset name"
                    maxLength={60}
                    value={name}
                    onInput={e => {
                      setName(e.currentTarget.value);
                      setSaved('');
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        save();
                      }
                    }}
                  />
                </div>
                <button type="button" class="ghf-btn" disabled={isEmptyState(state) || !name.trim()} onClick={save}>
                  Save
                </button>
              </div>
              {saved && <p class="ghf-saved" role="status">Saved “{saved}”.</p>}
            </div>
          </div>

          <footer class="ghf-foot">
            {warnings.map(warning => <p key={warning} class="ghf-warning" role="alert">{warning}</p>)}
            <div class="ghf-tape-box">
              <div class="ghf-tape-chips">
                {parts.length ? (
                  parts.map((p, i) => (
                    <span key={`${i}:${p.text}`} class="ghf-tape-chip">
                      {p.text}
                      <button
                        type="button"
                        class="ghf-tape-chip-x"
                        aria-label={`Remove ${p.text}`}
                        onClick={() => setState(cur => removeQueryPart(cur, p))}
                      >
                        <Icon name="x" size={9} />
                      </button>
                    </span>
                  ))
                ) : <span class="ghf-tape-empty">No query yet</span>}
              </div>
              <button
                type="button"
                class="ghf-icon-btn"
                title={copyState === 'failed' ? 'Copy failed' : 'Copy query'}
                aria-label="Copy query"
                disabled={!parts.length}
                onClick={copyQuery}
              >
                <Icon name={copyState === 'copied' ? 'check' : copyState === 'failed' ? 'x' : 'copy'} size={13} />
              </button>
            </div>
            {hidden.length > 0 && (
              <div class="ghf-tape-hide">
                <Icon name="filter" size={11} />
                <span>Hiding <b>{hidden.join(', ')}</b></span>
              </div>
            )}
            <span class="ghf-sr-only" role="status">
              {copyState === 'copied' ? 'Query copied' : copyState === 'failed' ? 'Copy failed' : ''}
            </span>

            <div class="ghf-actions">
              <button
                type="button"
                class="ghf-btn"
                disabled={isEmptyState(state)}
                onClick={() => setState(emptyState())}
              >
                Reset
              </button>
              <button type="submit" class="ghf-btn ghf-btn-primary" disabled={!parts.length} title="Ctrl+Enter opens a new tab">
                Search <Icon name="arrowRight" size={12} />
              </button>
            </div>
          </footer>
        </form>
      </dialog>
    </>
  );
}

const styleElement = (css: string) => {
  const style = document.createElement('style');
  style.textContent = css;
  return style;
};

/**
 * Mounts everything into a shadow root on <html>. Nothing depends on GitHub's
 * markup, Turbo only swaps <body>, and page CSS cannot leak into the panel.
 */
export function mountApp(): AppControl {
  const host = document.createElement('div');
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: 'open' });
  const container = document.createElement('div');
  root.append(styleElement(PANEL_CSS), container);
  // Events leave a shadow root retargeted to the host, so GitHub's hotkeys
  // would not know the user is typing in a field.
  host.addEventListener('keydown', e => e.stopPropagation());

  const pageStyle = styleElement(PAGE_CSS);
  const attach = () => {
    for (const node of [pageStyle, host]) if (!node.isConnected) document.documentElement.append(node);
  };
  attach();

  let control!: AppControl;
  render(<App register={next => (control = next)} />, container);
  control.refresh();

  return {
    toggle: () => {
      attach();
      control.toggle();
    },
    refresh: () => {
      attach();
      control.refresh();
    },
    toggleButton: () => control.toggleButton()
  };
}
