import {
  clampActiveIndex,
  cloneRowForNewContainer,
  computeBatchTotals,
  createEmptyRow,
  resetFilledStatuses,
} from '../domain/batch';
import { CARGO_TYPE_DOC_LABEL } from '../domain/constants';
import type {
  CustomerRecord,
  ShippingLineOption,
  VgmBatch,
  VgmContainerRow,
  VgmRowStatus,
  WeighbridgeRecord,
  WorkspaceTab,
} from '../domain/types';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { ContainerForm } from './ContainerForm';
import { Icons } from './icons';

interface VgmEntryViewProps {
  batch: VgmBatch;
  customers: CustomerRecord[];
  weighbridges: WeighbridgeRecord[];
  shippingLines: ShippingLineOption[];
  method2EnabledOnOdex: boolean;
  busy: boolean;
  onUpdateBatch: (updater: (prev: VgmBatch) => VgmBatch) => void;
  onUpdateRow: (index: number, patch: Partial<VgmContainerRow>) => void;
  onRemoveRow: (index: number) => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
}

function statusBadgeMeta(status: VgmRowStatus): { cls: string; label: string } {
  if (status === 'done') return { cls: 'badge done', label: 'Saved' };
  if (status === 'filled') return { cls: 'badge filled', label: 'Filled' };
  return { cls: 'badge pending', label: 'Pending' };
}

export function VgmEntryView({
  batch,
  customers,
  weighbridges,
  shippingLines,
  method2EnabledOnOdex,
  busy,
  onUpdateBatch,
  onUpdateRow,
  onRemoveRow,
  onNavigateTab,
}: VgmEntryViewProps) {
  const activeIndex = clampActiveIndex(batch.activeIndex, batch.rows.length);
  const activeRow = batch.rows[activeIndex] ?? createEmptyRow();
  const totals = computeBatchTotals(batch.rows);
  const selectedCustomer = customers.find((c) => c.id === batch.customerId) ?? null;
  const selectedWb = weighbridges.find((w) => w.id === batch.weighbridgeId) ?? null;
  const selectedLine = shippingLines.find((s) => s.value === batch.shippingLineId) ?? null;

  const hasLineMismatch = Boolean(batch.shippingLineId && !selectedLine);
  const hasCustomerMismatch = Boolean(batch.customerId && !selectedCustomer);
  const hasWbMismatch = Boolean(batch.weighbridgeId && !selectedWb);

  const handleShipmentFieldChange = (patch: Partial<VgmBatch>) => {
    onUpdateBatch((prev) => ({
      ...prev,
      ...patch,
      rows: resetFilledStatuses(prev.rows),
    }));
  };

  return (
    <div class="stack-col">
      <div class="section-card">
        <div class="section-head">
          <span class="section-title">Shipment &amp; Party Details</span>
          <span class="badge neutral">
            {batch.rows.length} {batch.rows.length === 1 ? 'Container' : 'Containers'}
          </span>
        </div>

        <div class="grid-2">
          <label class="field">
            <span>Shipping Line (ODeX)</span>
            <select
              disabled={busy}
              value={selectedLine ? selectedLine.value : ''}
              onChange={(e) => {
                const sel = e.target as HTMLSelectElement;
                const label = sel.options[sel.selectedIndex]?.textContent ?? '';
                handleShipmentFieldChange({ shippingLineId: sel.value, shippingLineName: sel.value ? label : '' });
              }}
            >
              <option value="">-- Select from ODeX --</option>
              {shippingLines.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {hasLineMismatch && (
              <small class="warn-txt warm">
                Saved line "{batch.shippingLineName || batch.shippingLineId}" unavailable; re-select above.
              </small>
            )}
          </label>

          <label class="field">
            <span>
              Booking No. <span class="req">*</span>
            </span>
            <input
              type="text"
              class="mono"
              disabled={busy}
              value={batch.bookingNo}
              placeholder="e.g. KAS587883JKR"
              onInput={(e) => {
                const input = e.target as HTMLInputElement;
                const start = input.selectionStart;
                const upper = input.value.toUpperCase();
                if (input.value !== upper) {
                  input.value = upper;
                  if (start !== null) input.setSelectionRange(start, start);
                }
                handleShipmentFieldChange({ bookingNo: upper });
              }}
            />
          </label>

          <label class="field">
            <span class="field-label-row">
              <span>
                Customer / Shipper <span class="req">*</span>
              </span>
              <button type="button" class="link-btn" disabled={busy} onClick={() => onNavigateTab('customers')}>
                Manage
              </button>
            </span>
            <select
              disabled={busy}
              value={selectedCustomer ? selectedCustomer.id : ''}
              onChange={(e) => handleShipmentFieldChange({ customerId: (e.target as HTMLSelectElement).value })}
            >
              <option value="">-- Select Customer --</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.regNo || 'No Reg'})
                </option>
              ))}
            </select>
            {hasCustomerMismatch && <small class="warn-txt">Saved customer missing; re-select above.</small>}
            {selectedCustomer?.isSample && (
              <small class="warn-txt warm">Sample customer active — replace with real party before filing.</small>
            )}
          </label>

          <label class="field">
            <span class="field-label-row">
              <span>
                Weighbridge <span class="req">*</span>
              </span>
              <button type="button" class="link-btn" disabled={busy} onClick={() => onNavigateTab('weighbridges')}>
                Manage
              </button>
            </span>
            <select
              disabled={busy}
              value={selectedWb ? selectedWb.id : ''}
              onChange={(e) => handleShipmentFieldChange({ weighbridgeId: (e.target as HTMLSelectElement).value })}
            >
              <option value="">-- Select Weighbridge --</option>
              {weighbridges.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.regNo || 'No Reg'})
                </option>
              ))}
            </select>
            {hasWbMismatch && <small class="warn-txt">Saved weighbridge missing; re-select above.</small>}
            {selectedWb?.isSample && (
              <small class="warn-txt warm">Sample weighbridge active — replace with real site before filing.</small>
            )}
          </label>
        </div>

        <label class="field">
          <span>Weighing Method</span>
          <select
            disabled={busy}
            value={batch.method}
            onChange={(e) =>
              handleShipmentFieldChange({ method: ((e.target as HTMLSelectElement).value === '2' ? '2' : '1') })
            }
          >
            <option value="1">Method-1 (Weighed Packed Container)</option>
            <option value="2">Method-2 (Calculated Cargo + Tare)</option>
          </select>
        </label>
      </div>

      <div class="section-card">
        <div class="section-head">
          <span class="section-title">
            Container Roster ({batch.rows.length}) &bull; Total VGM: {totals.totalVgm} kg
          </span>
          <div class="btn-row">
            <button
              type="button"
              class="mini-btn"
              disabled={busy}
              title="Copy Size/Type/CSC/Cargo specs to a blank container row"
              onClick={() =>
                onUpdateBatch((prev) => {
                  const idx = clampActiveIndex(prev.activeIndex, prev.rows.length);
                  const source = prev.rows[idx] ?? createEmptyRow();
                  const rows = [...prev.rows, cloneRowForNewContainer(source)];
                  return { ...prev, rows, activeIndex: rows.length - 1 };
                })
              }
            >
              <Icons.Copy /> Duplicate Specs
            </button>
            <button
              type="button"
              class="mini-btn primary"
              disabled={busy}
              onClick={() =>
                onUpdateBatch((prev) => {
                  const rows = [...prev.rows, createEmptyRow()];
                  return { ...prev, rows, activeIndex: rows.length - 1 };
                })
              }
            >
              <Icons.Plus /> Add Row
            </button>
          </div>
        </div>

        <div class="roster-list">
          {batch.rows.map((row, idx) => {
            const isActive = idx === activeIndex;
            const badge = statusBadgeMeta(row.status);
            const hasData = Boolean(row.containerNo || row.vgmWt || row.weighBridgeSlip);
            return (
              <div key={row.id} class={`roster-row${isActive ? ' active' : ''}`}>
                <button
                  type="button"
                  class="roster-main"
                  disabled={busy}
                  onClick={() => onUpdateBatch((prev) => ({ ...prev, activeIndex: idx }))}
                >
                  <div class="roster-title">
                    <span class="badge neutral">#{idx + 1}</span>
                    <span class="mono">{row.containerNo || 'NEW CONTAINER'}</span>
                    <span class="badge neutral">{row.containerSize}</span>
                    <span class="badge neutral">{CARGO_TYPE_DOC_LABEL[row.cargoType] || row.cargoType}</span>
                    <span class={badge.cls}>{badge.label}</span>
                  </div>
                  <div class="roster-meta">
                    VGM: <strong>{row.vgmWt ? `${row.vgmWt} kg` : 'Not set'}</strong>
                    {row.weighBridgeSlip ? ` • Slip: ${row.weighBridgeSlip}` : ''}
                    {row.weighingDateTime ? ` • ${row.weighingDateTime}` : ''}
                  </div>
                </button>
                <div class="btn-row">
                  <button
                    type="button"
                    class="mini-btn"
                    disabled={busy}
                    title={row.status === 'done' ? 'Mark as Pending' : 'Mark manually saved on ODeX'}
                    onClick={() =>
                      onUpdateRow(idx, {
                        status: row.status === 'done' ? 'pending' : 'done',
                      })
                    }
                  >
                    <Icons.Check /> {row.status === 'done' ? 'Saved' : 'Mark Saved'}
                  </button>
                  {batch.rows.length > 1 &&
                    (hasData ? (
                      <ConfirmDeleteButton
                        iconOnly
                        confirmLabel="Remove?"
                        disabled={busy}
                        title="Remove container"
                        onConfirm={() => onRemoveRow(idx)}
                      />
                    ) : (
                      <button
                        type="button"
                        class="mini-btn danger icon-only"
                        disabled={busy}
                        title="Remove empty container"
                        onClick={() => onRemoveRow(idx)}
                      >
                        <Icons.Trash />
                      </button>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ContainerForm
        row={activeRow}
        activeIndex={activeIndex}
        method={batch.method}
        method2EnabledOnOdex={method2EnabledOnOdex}
        disabled={busy}
        onUpdateRow={onUpdateRow}
      />
    </div>
  );
}
