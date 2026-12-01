import { useRef, useState } from 'preact/hooks';
import { CARGO_TYPES, CONTAINER_SIZES, CONTAINER_TYPES, IMO_CLASSES } from '../domain/constants';
import {
  buildWeighingTimestamp,
  formatTimestampDDMMYYYYHHMM,
  hasMatchingMethodBreakdown,
  parseTime24Input,
  parseWeighingTimestamp,
  parseWeight,
  sanitizeContainerNo,
} from '../domain/formatters';
import type { VgmContainerRow, VgmMethod } from '../domain/types';
import { isIso6346CheckDigitValid, isOverCscLimit, isValidContainerNo } from '../domain/validators';

interface ContainerFormProps {
  row: VgmContainerRow;
  activeIndex: number;
  method: VgmMethod;
  method2EnabledOnOdex: boolean;
  disabled: boolean;
  onUpdateRow: (index: number, patch: Partial<VgmContainerRow>) => void;
}

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function currentHm(): { h: string; m: string } {
  const now = new Date();
  return {
    h: String(now.getHours()).padStart(2, '0'),
    m: String(now.getMinutes()).padStart(2, '0'),
  };
}

export function ContainerForm({
  row,
  activeIndex,
  method,
  method2EnabledOnOdex,
  disabled,
  onUpdateRow,
}: ContainerFormProps) {
  const containerValid = !row.containerNo || isValidContainerNo(row.containerNo);
  const isoCheckWarn = isValidContainerNo(row.containerNo) && !isIso6346CheckDigitValid(row.containerNo);
  const overCsc = isOverCscLimit(row.vgmWt, row.cscMaxWt);
  const breakdownMatches = hasMatchingMethodBreakdown(row);
  const vgmNum = parseWeight(row.vgmWt);
  const cargoNum = parseWeight(row.cargoWt);
  const tareNum = parseWeight(row.tareWt);
  const method2Mismatch =
    method === '2' &&
    Number.isFinite(cargoNum) &&
    cargoNum > 0 &&
    Number.isFinite(tareNum) &&
    tareNum > 0 &&
    Number.isFinite(vgmNum) &&
    vgmNum > 0 &&
    Math.abs(cargoNum + tareNum - vgmNum) >= 0.005;

  const parsedTs = parseWeighingTimestamp(row.weighingDateTime);
  const parsedTime = parsedTs.hour && parsedTs.minute ? `${parsedTs.hour}:${parsedTs.minute}` : '';

  const [dateDraft, setDateDraft] = useState(parsedTs.isoDate);
  const [timeDraft, setTimeDraft] = useState(parsedTime);
  const [timeFocused, setTimeFocused] = useState(false);
  const prevRowIdRef = useRef(row.id);
  const prevTsRef = useRef(row.weighingDateTime);
  const lastOwnTsRef = useRef<string | null>(null);

  if (prevRowIdRef.current !== row.id || prevTsRef.current !== row.weighingDateTime) {
    const rowChanged = prevRowIdRef.current !== row.id;
    prevRowIdRef.current = row.id;
    prevTsRef.current = row.weighingDateTime;
    const isOwnCommit = !rowChanged && lastOwnTsRef.current === row.weighingDateTime;
    lastOwnTsRef.current = null;
    if (!isOwnCommit) {
      setDateDraft(parsedTs.isoDate);
      setTimeDraft(parsedTime);
    }
  }

  const commitTs = (nextTs: string) => {
    lastOwnTsRef.current = nextTs;
    if (nextTs !== row.weighingDateTime) {
      onUpdateRow(activeIndex, { weighingDateTime: nextTs });
    }
  };

  const formatRawWithIsoDate = (iso: string, rawTime: string): string => {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return rawTime.trim();
    return `${m[3]}-${m[2]}-${m[1]} ${rawTime.trim()}`.trim();
  };

  const parsedDraftTime = parseTime24Input(timeDraft);
  const timeInvalid = !timeFocused && timeDraft.trim() !== '' && parsedDraftTime === null;

  const commitParts = (nextIso: string, nextTimeStr: string) => {
    const cleanTime = parseTime24Input(nextTimeStr);
    if (!nextIso) {
      commitTs(cleanTime === null && nextTimeStr.trim() ? nextTimeStr.trim() : '');
      return;
    }
    if (cleanTime === '') {
      commitTs('');
      return;
    }
    if (cleanTime === null) {
      commitTs(formatRawWithIsoDate(nextIso, nextTimeStr));
      return;
    }
    const [hh, mm] = cleanTime.split(':');
    commitTs(buildWeighingTimestamp(nextIso, hh, mm));
  };

  const handleDateChange = (nextIso: string) => {
    setDateDraft(nextIso);
    if (!nextIso) {
      commitTs(parseTime24Input(timeDraft) === null && timeDraft.trim() ? timeDraft.trim() : '');
      return;
    }
    if (!timeDraft.trim()) {
      const now = currentHm();
      const nowStr = `${now.h}:${now.m}`;
      setTimeDraft(nowStr);
      commitParts(nextIso, nowStr);
      return;
    }
    commitParts(nextIso, timeDraft);
  };

  const handleTimeInput = (raw: string) => {
    setTimeDraft(raw);
    const parsed = parseTime24Input(raw);
    if (parsed) {
      const targetIso = dateDraft || todayIso();
      if (!dateDraft) setDateDraft(targetIso);
      const [hh, mm] = parsed.split(':');
      commitTs(buildWeighingTimestamp(targetIso, hh, mm));
    } else if (!raw.trim()) {
      commitTs('');
    } else {
      commitTs(formatRawWithIsoDate(dateDraft, raw));
    }
  };

  const handleTimeBlur = () => {
    setTimeFocused(false);
    const parsed = parseTime24Input(timeDraft);
    if (parsed) {
      setTimeDraft(parsed);
      const targetIso = dateDraft || todayIso();
      if (!dateDraft) setDateDraft(targetIso);
      commitParts(targetIso, parsed);
    } else if (!timeDraft.trim()) {
      setTimeDraft('');
      commitTs('');
    } else {
      commitTs(formatRawWithIsoDate(dateDraft, timeDraft));
    }
  };

  return (
    <div class="section-card white">
      <div class="section-head">
        <span class="section-title">Active Container Details (#{activeIndex + 1})</span>
        <button
          type="button"
          class="link-btn"
          disabled={disabled}
          onClick={() => onUpdateRow(activeIndex, { weighingDateTime: formatTimestampDDMMYYYYHHMM() })}
        >
          Use Current Time
        </button>
      </div>

      <div class="grid-3">
        <label class="field">
          <span>
            Container No. <span class="req">*</span>
          </span>
          <input
            type="text"
            class={`mono${containerValid ? '' : ' invalid'}`}
            disabled={disabled}
            value={row.containerNo}
            placeholder="MSKU1234567"
            onInput={(e) => {
              const input = e.target as HTMLInputElement;
              const start = input.selectionStart;
              const cleaned = sanitizeContainerNo(input.value);
              if (input.value !== cleaned) {
                input.value = cleaned;
                if (start !== null) {
                  const pos = Math.min(start, cleaned.length);
                  input.setSelectionRange(pos, pos);
                }
              }
              onUpdateRow(activeIndex, { containerNo: cleaned });
            }}
          />
          {!containerValid && <small class="warn-txt">Expected 4 letters + 7 digits</small>}
          {isoCheckWarn && <small class="warn-txt warm">ISO 6346 check digit mismatch</small>}
        </label>

        <label class="field">
          <span>Size</span>
          <select
            disabled={disabled}
            value={row.containerSize}
            onChange={(e) => onUpdateRow(activeIndex, { containerSize: (e.target as HTMLSelectElement).value })}
          >
            {Object.entries(CONTAINER_SIZES).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label class="field">
          <span>Type</span>
          <select
            disabled={disabled}
            value={row.containerType}
            onChange={(e) => onUpdateRow(activeIndex, { containerType: (e.target as HTMLSelectElement).value })}
          >
            {Object.entries(CONTAINER_TYPES).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label class="field">
          <span>Cargo Type</span>
          <select
            disabled={disabled}
            value={row.cargoType}
            onChange={(e) => onUpdateRow(activeIndex, { cargoType: (e.target as HTMLSelectElement).value })}
          >
            {Object.entries(CARGO_TYPES).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label class="field">
          <span>CSC Max Weight (kg)</span>
          <input
            type="text"
            class="mono"
            disabled={disabled}
            value={row.cscMaxWt}
            placeholder="32500"
            onInput={(e) => onUpdateRow(activeIndex, { cscMaxWt: (e.target as HTMLInputElement).value })}
          />
        </label>

        <label class="field">
          <span>Weighing Slip No.</span>
          <input
            type="text"
            disabled={disabled}
            value={row.weighBridgeSlip}
            placeholder="Slip #"
            onInput={(e) => onUpdateRow(activeIndex, { weighBridgeSlip: (e.target as HTMLInputElement).value })}
          />
        </label>
      </div>

      <div class="weight-eq-row">
        <label class="field">
          <span>Cargo Wt (kg){method === '2' ? ' *' : ''}</span>
          <input
            type="text"
            class="mono"
            disabled={disabled}
            value={row.cargoWt}
            placeholder="Optional"
            onInput={(e) => onUpdateRow(activeIndex, { cargoWt: (e.target as HTMLInputElement).value })}
          />
        </label>

        <span class={`eq-op${breakdownMatches ? ' match' : ''}`} aria-hidden="true">
          +
        </span>

        <label class="field">
          <span>Tare Wt (kg){method === '2' ? ' *' : ''}</span>
          <input
            type="text"
            class="mono"
            disabled={disabled}
            value={row.tareWt}
            placeholder="Optional"
            onInput={(e) => onUpdateRow(activeIndex, { tareWt: (e.target as HTMLInputElement).value })}
          />
        </label>

        <span class={`eq-op${breakdownMatches ? ' match' : ''}`} aria-hidden="true">
          =
        </span>

        <label class="field">
          <span>
            VGM Weight (kg) <span class="req">*</span>
          </span>
          <input
            type="text"
            class={`mono${overCsc || method2Mismatch ? ' invalid' : ''}`}
            disabled={disabled}
            value={row.vgmWt}
            placeholder="Total kg"
            onInput={(e) => onUpdateRow(activeIndex, { vgmWt: (e.target as HTMLInputElement).value })}
          />
          {overCsc && <small class="warn-txt">Exceeds CSC Max ({row.cscMaxWt} kg)</small>}
          {method2Mismatch && <small class="warn-txt">Cargo + Tare must equal VGM</small>}
        </label>
      </div>

      <div class="datetime-row">
        <label class="field">
          <span>Weighing Date</span>
          <input
            type="date"
            class="mono"
            disabled={disabled}
            value={dateDraft}
            onChange={(e) => handleDateChange((e.target as HTMLInputElement).value)}
          />
        </label>

        <label class="field">
          <span>Weighing Time (24-hr)</span>
          <input
            type="text"
            inputMode="numeric"
            class={`mono${timeInvalid ? ' invalid' : ''}`}
            disabled={disabled}
            value={timeDraft}
            placeholder="HH:MM (e.g. 14:30)"
            maxLength={8}
            onFocus={() => setTimeFocused(true)}
            onInput={(e) => handleTimeInput((e.target as HTMLInputElement).value)}
            onBlur={handleTimeBlur}
          />
          {timeInvalid && <small class="warn-txt">Use 24-hr HH:MM (00:00–23:59)</small>}
        </label>
      </div>

      {method === '2' && !method2EnabledOnOdex && (
        <div class="preview-line warm">
          Note: ODeX Method 2 radio is disabled for the current shipper; autofill will use Total VGM.
        </div>
      )}

      {row.cargoType === 'HAZ' && (
        <div class="grid-2">
          <label class="field">
            <span>
              UN No. <span class="req">*</span>
            </span>
            <input
              type="text"
              class="mono"
              disabled={disabled}
              value={row.unNo}
              placeholder="e.g. 1203"
              onInput={(e) => onUpdateRow(activeIndex, { unNo: (e.target as HTMLInputElement).value })}
            />
          </label>
          <label class="field">
            <span>
              IMDG Class <span class="req">*</span>
            </span>
            <select
              disabled={disabled}
              value={row.imdgClass}
              onChange={(e) => onUpdateRow(activeIndex, { imdgClass: (e.target as HTMLSelectElement).value })}
            >
              <option value="">-- Select Class --</option>
              {IMO_CLASSES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}
