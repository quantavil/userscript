import { CARGO_TYPES, CONTAINER_SIZES, CONTAINER_TYPES, IMO_CLASSES } from '../domain/constants';
import {
  formatTimestampDDMMYYYYHHMM,
  hasMatchingMethodBreakdown,
  normalizeTime24Hour,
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

      <div class="grid-2" style="margin-top:8px;">
        <label class="field">
          <span>Weighing Date &amp; Time (24-hr)</span>
          <input
            type="text"
            class="mono"
            disabled={disabled}
            value={row.weighingDateTime}
            placeholder="DD-MM-YYYY HH:MM (24-hr)"
            onInput={(e) => onUpdateRow(activeIndex, { weighingDateTime: (e.target as HTMLInputElement).value })}
            onBlur={(e) => {
              const normalized = normalizeTime24Hour((e.target as HTMLInputElement).value.trim());
              if (normalized !== row.weighingDateTime) {
                onUpdateRow(activeIndex, { weighingDateTime: normalized });
              }
            }}
          />
        </label>
        <div class="field" style="justify-content:flex-end;">
          <small style="color:#334155;font-size:11.5px;font-weight:500;line-height:1.35;">
            {breakdownMatches
              ? `PDF will include breakdown: ${row.cargoWt} + ${row.tareWt} = ${row.vgmWt} Kgs.`
              : 'Optional Cargo + Tare prints on PDF only when both are entered and sum to VGM.'}
            {method === '2' && !method2EnabledOnOdex
              ? ' Note: ODeX Method 2 radio is disabled for the current shipper; autofill will use Total VGM.'
              : ''}
          </small>
        </div>
      </div>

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
