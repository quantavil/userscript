import { useRef, useState } from 'preact/hooks';
import { DATE_PRESETS } from './config';
import { Icon, type IconName } from './icons';
import {
  type DateRange,
  type NumberRange,
  ratioToVal,
  resolveDate,
  shiftDays,
  stepValue,
  todayLocal,
  valToRatio
} from './query';

const formatCount = (value: number) => {
  if (value < 1000) return String(value);
  const k = Math.round(value / 100) / 10;
  return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
};

function rangeReadout(r: NumberRange): string {
  if (r.min > 0 && r.max > 0) return `${formatCount(r.min)} – ${formatCount(r.max)}`;
  if (r.min > 0) return `${formatCount(r.min)}+`;
  if (r.max > 0) return `≤ ${formatCount(r.max)}`;
  return 'Any';
}

function dateReadout(d: DateRange): string {
  if (d.days && !d.to) return `Last ${d.days} days`;
  if (d.from && d.to) return d.from === d.to ? d.from : `${d.from} – ${d.to}`;
  if (d.from) return `From ${d.from}`;
  if (d.to) return `Until ${d.to}`;
  return 'Any';
}

export function Field({
  id,
  label,
  value,
  placeholder,
  list,
  onChange
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  list?: string;
  onChange(val: string): void;
}) {
  return (
    <div class="ghf-field">
      <label class="ghf-label" for={`ghf-${id}`}>{label}</label>
      <div class="ghf-input-wrap">
        <input
          id={`ghf-${id}`}
          class="ghf-input"
          type="text"
          value={value}
          placeholder={placeholder}
          list={list}
          autocomplete="off"
          spellcheck={false}
          onInput={e => onChange(e.currentTarget.value)}
        />
        {value && (
          <button
            type="button"
            class="ghf-clear-btn"
            title={`Clear ${label}`}
            aria-label={`Clear ${label}`}
            onClick={() => onChange('')}
          >
            <Icon name="x" size={11} />
          </button>
        )}
      </div>
    </div>
  );
}

export function SmoothSlider({
  label,
  icon,
  maxCap,
  value,
  presets,
  onChange
}: {
  label: string;
  icon: IconName;
  maxCap: number;
  value: NumberRange;
  presets: readonly number[];
  onChange(val: NumberRange): void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const activeThumbRef = useRef<'min' | 'max' | null>(null);
  const [activeThumb, setActiveThumb] = useState<'min' | 'max' | null>(null);
  const [lead, setLead] = useState<'min' | 'max'>('max');

  const loRatio = valToRatio(value.min, maxCap, 'min');
  const hiRatio = valToRatio(value.max, maxCap, 'max');
  const filtered = value.min > 0 || value.max > 0;

  const getRatioFromPointer = (clientX: number): number => {
    if (!trackRef.current) return 0;
    const rect = trackRef.current.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const activate = (thumb: 'min' | 'max') => {
    // A ref lets pointermove see the thumb immediately, before React re-renders.
    activeThumbRef.current = thumb;
    setLead(thumb);
    setActiveThumb(thumb);
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const ratio = getRatioFromPointer(e.clientX);
    const distToLo = Math.abs(ratio - loRatio);
    const distToHi = Math.abs(ratio - hiRatio);

    const target: 'min' | 'max' =
      distToLo === distToHi ? (ratio < loRatio ? 'min' : 'max') : distToLo < distToHi ? 'min' : 'max';

    activate(target);

    if (target === 'min') {
      const clampedRatio = Math.min(ratio, hiRatio);
      onChange({ min: ratioToVal(clampedRatio, maxCap, 'min'), max: value.max });
    } else {
      const clampedRatio = Math.max(ratio, loRatio);
      onChange({ min: value.min, max: ratioToVal(clampedRatio, maxCap, 'max') });
    }

    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: PointerEvent) => {
    const thumb = activeThumbRef.current;
    if (!thumb) return;
    const ratio = getRatioFromPointer(e.clientX);
    if (thumb === 'min') {
      const clampedRatio = Math.min(ratio, hiRatio);
      const newMin = ratioToVal(clampedRatio, maxCap, 'min');
      if (newMin !== value.min) onChange({ min: newMin, max: value.max });
    } else {
      const clampedRatio = Math.max(ratio, loRatio);
      const newMax = ratioToVal(clampedRatio, maxCap, 'max');
      if (newMax !== value.max) onChange({ min: value.min, max: newMax });
    }
  };

  const endDrag = (e: PointerEvent) => {
    if (!activeThumbRef.current) return;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    activeThumbRef.current = null;
    setActiveThumb(null);
  };

  const handleKey = (thumb: 'min' | 'max', e: KeyboardEvent) => {
    const key = e.key;
    if (
      key !== 'ArrowRight' &&
      key !== 'ArrowUp' &&
      key !== 'ArrowLeft' &&
      key !== 'ArrowDown' &&
      key !== 'Home' &&
      key !== 'End'
    ) {
      return;
    }

    e.preventDefault();
    setLead(thumb);
    const current = thumb === 'min' ? value.min : value.max;
    let next: number;
    if (key === 'Home') next = thumb === 'min' ? 0 : 1;
    else if (key === 'End') next = thumb === 'min' ? maxCap : 0;
    else {
      const direction = key === 'ArrowRight' || key === 'ArrowUp' ? 1 : -1;
      next = stepValue(current, maxCap, thumb, direction);
    }

    if (thumb === 'min') {
      onChange({ min: value.max > 0 ? Math.min(next, value.max) : next, max: value.max });
    } else {
      onChange({ min: value.min, max: next > 0 ? Math.max(next, value.min) : 0 });
    }
  };

  const minText = value.min > 0 ? `${formatCount(value.min)}+` : 'Any';
  const maxText = value.max > 0 ? `Up to ${formatCount(value.max)}` : 'Any';

  return (
    <div class="ghf-slider-row">
      <div class="ghf-slider-header">
        <div class="ghf-slider-title-group">
          <span class="ghf-slider-title"><Icon name={icon} size={13} />{label}</span>
          <div class="ghf-mini-chips">
            {presets.map(p => {
              const active = value.min === p && value.max === 0;
              return (
                <button
                  key={p}
                  type="button"
                  class={`ghf-mini-chip ${active ? 'ghf-mini-chip-active' : ''}`}
                  aria-pressed={active}
                  aria-label={`${label} at least ${formatCount(p)}`}
                  onClick={() => onChange({ min: active ? 0 : p, max: 0 })}
                >
                  {formatCount(p)}+
                </button>
              );
            })}
          </div>
        </div>
        <div class="ghf-slider-readout-group">
          <span class="ghf-readout">{rangeReadout(value)}</span>
          {filtered && (
            <button
              type="button"
              class="ghf-clear-btn"
              title={`Clear ${label}`}
              aria-label={`Clear ${label}`}
              onClick={() => onChange({ min: 0, max: 0 })}
            >
              <Icon name="x" size={11} />
            </button>
          )}
        </div>
      </div>
      <div
        ref={trackRef}
        class="ghf-slider"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        <div class="ghf-slider-track">
          {filtered && (
            <div
              class="ghf-slider-fill"
              style={{
                left: `${loRatio * 100}%`,
                width: `${Math.max(0, hiRatio - loRatio) * 100}%`
              }}
            />
          )}
        </div>
        <div
          class={`ghf-slider-thumb ${activeThumb === 'min' ? 'ghf-thumb-active' : ''}`}
          style={{ left: `${loRatio * 100}%`, zIndex: lead === 'min' ? 4 : 2 }}
          tabIndex={0}
          role="slider"
          aria-label={`Minimum ${label}`}
          aria-orientation="horizontal"
          aria-valuenow={value.min}
          aria-valuemin={0}
          aria-valuemax={maxCap}
          aria-valuetext={minText}
          onKeyDown={e => handleKey('min', e)}
          onFocus={() => setLead('min')}
        />
        <div
          class={`ghf-slider-thumb ${activeThumb === 'max' ? 'ghf-thumb-active' : ''}`}
          style={{ left: `${hiRatio * 100}%`, zIndex: lead === 'max' ? 4 : 2 }}
          tabIndex={0}
          role="slider"
          aria-label={`Maximum ${label}`}
          aria-orientation="horizontal"
          aria-valuenow={value.max}
          aria-valuemin={0}
          aria-valuemax={maxCap}
          aria-valuetext={maxText}
          onKeyDown={e => handleKey('max', e)}
          onFocus={() => setLead('max')}
        />
      </div>
    </div>
  );
}

export function DatePicker({
  label,
  value,
  onChange
}: {
  label: string;
  value: DateRange;
  onChange(val: DateRange): void;
}) {
  const shown = resolveDate(value);
  const filtered = Boolean(shown.from || shown.to);
  const today = todayLocal();

  return (
    <div class="ghf-slider-row">
      <div class="ghf-slider-header">
        <div class="ghf-slider-title-group">
          <span class="ghf-slider-title"><Icon name="calendar" size={13} />{label}</span>
          <div class="ghf-mini-chips">
            {DATE_PRESETS.map(p => {
              const active = value.to === '' && shown.from === shiftDays(today, -p.days);
              return (
                <button
                  key={p.days}
                  type="button"
                  class={`ghf-mini-chip ${active ? 'ghf-mini-chip-active' : ''}`}
                  aria-pressed={active}
                  aria-label={`${label} in the last ${p.days} days`}
                  onClick={() => onChange(active ? { from: '', to: '' } : { from: '', to: '', days: p.days })}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
        <div class="ghf-slider-readout-group">
          <span class="ghf-readout">{dateReadout(shown)}</span>
          {filtered && (
            <button
              type="button"
              class="ghf-clear-btn"
              title={`Clear ${label}`}
              aria-label={`Clear ${label}`}
              onClick={() => onChange({ from: '', to: '' })}
            >
              <Icon name="x" size={11} />
            </button>
          )}
        </div>
      </div>
      <div class="ghf-dates">
        <input
          class="ghf-date"
          type="date"
          value={shown.from}
          max={value.to || undefined}
          aria-label={`${label} from`}
          onInput={e => onChange({ from: e.currentTarget.value, to: value.to })}
        />
        <span class="ghf-date-sep" aria-hidden="true">→</span>
        <input
          class="ghf-date"
          type="date"
          value={value.to}
          min={shown.from || undefined}
          aria-label={`${label} to`}
          onInput={e => onChange({ ...value, to: e.currentTarget.value })}
        />
      </div>
    </div>
  );
}
