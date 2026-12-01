import { CARGO_TYPES, CONTAINER_SIZES, CONTAINER_TYPES, IMO_CLASSES } from '../domain/constants';
import {
  buildWeighingTimestamp,
  formatTimestampDDMMYYYYHHMM,
  hasMatchingMethodBreakdown,
  parseWeighingTimestamp,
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

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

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
  const { isoDate, hour, minute } = parseWeighingTimestamp(row.weighingDateTime);

  const todayIso = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const handleDateChange = (nextIso: string) => {
    if (!nextIso) {
      onUpdateRow(activeIndex, { weighingDateTime: '' });
      return;
    }
    const now = new Date();
    const nextH = hour || String(now.getHours()).padStart(2, '0');
    const nextM = minute || String(now.getMinutes()).padStart(2, '0');
    onUpdateRow(activeIndex, { weighingDateTime: buildWeighingTimestamp(nextIso, nextH, nextM) });
  };

  const handleTimeChange = (nextHour: string, nextMinute: string) => {
    const targetIso = isoDate || todayIso();
    onUpdateRow(activeIndex, { weighingDateTime: buildWeighingTimestamp(targetIso, nextHour, nextMinute) });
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
              const cleaned = sanitizeContainerNo((e.target as HTMLInputElement).value);
              (e.target as HTMLInputElement).value = cleaned;
              onUpdateRow(activeIndex, { containerNo: cleaned });
            }}
          />
          {!containerValid && <small style="color:#b91c1c;">Expected 4 letters + 7 digits</small>}
          {isoCheckWarn && <small style="color:#9a3412;">ISO 6346 check digit mismatch</small>}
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
            class={`mono${overCsc ? ' invalid' : ''}`}
            disabled={disabled}
            value={row.vgmWt}
            placeholder="Total kg"
            onInput={(e) => onUpdateRow(activeIndex, { vgmWt: (e.target as HTMLInputElement).value })}
          />
          {overCsc && <small style="color:#b91c1c;">Exceeds CSC Max ({row.cscMaxWt} kg)</small>}
        </label>
      </div>

      <div class="datetime-row">
        <label class="field">
          <span>Weighing Date (Calendar)</span>
          <input
            type="date"
            class="mono"
            disabled={disabled}
            value={isoDate}
            onChange={(e) => handleDateChange((e.target as HTMLInputElement).value)}
          />
        </label>

        <div class="field">
          <span>Weighing Time (24-hr)</span>
          <div class="time-24-box">
            <select
              class="mono"
              aria-label="Weighing Hour (24-hr)"
              disabled={disabled}
              value={hour}
              onChange={(e) => handleTimeChange((e.target as HTMLSelectElement).value, minute || '00')}
            >
              <option value="" disabled>
                HH
              </option>
              {HOURS_24.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
            <span class="time-24-sep">:</span>
            <select
              class="mono"
              aria-label="Weighing Minute"
              disabled={disabled}
              value={minute}
              onChange={(e) => handleTimeChange(hour || '00', (e.target as HTMLSelectElement).value)}
            >
              <option value="" disabled>
                MM
              </option>
              {MINUTES_60.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {method === '2' && !method2EnabledOnOdex && (
        <div class="preview-line" style="margin-top:6px;color:#9a3412;">
          Note: ODeX Method 2 radio is disabled for the current shipper; autofill will use Total VGM.
        </div>
      )}

      {row.cargoType === 'HAZ' && (
        <div class="grid-2" style="margin-top:8px;">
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
