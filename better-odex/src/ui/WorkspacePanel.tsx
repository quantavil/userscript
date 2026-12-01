import { useEffect, useState } from 'preact/hooks';
import pkg from '../../package.json';
import {
  clampActiveIndex,
  computeBatchTotals,
  createEmptyRow,
  findNextPendingIndex,
  normalizeBatchState,
  patchContainerRow,
  removeContainerRow,
  resetFilledStatuses,
} from '../domain/batch';
import { formatDateDDMMYYYY, parseWeight } from '../domain/formatters';
import type {
  AuthPersonDefaults,
  CustomerRecord,
  HistoryEntry,
  OdexFillResult,
  OdexPageContext,
  ShippingLineOption,
  StatusNotice,
  VgmBatch,
  VgmContainerRow,
  WeighbridgeRecord,
  WorkspaceTab,
} from '../domain/types';
import { validateBatchForAction } from '../domain/validators';
import { fillOdexNewVgm, openFreshNewVgm } from '../odex/autofill';
import { getOdexShippingLines, readDomAuthPerson, readOdexPageContext } from '../odex/selectors';
import { buildMultiVgmDoc, buildSingleVgmDoc, finishVgmPdf } from '../pdf/vgm';
import { generateVgmDocx } from '../pdf/vgmDocx';
import { appendHistoryEntry, clearHistory, deleteHistoryEntry, loadHistory } from '../storage/history';
import { loadCustomers, loadWeighbridges, saveCustomers, saveWeighbridges } from '../storage/masters';
import {
  loadAuthDefaults,
  loadPanelExpanded,
  loadSessionBatch,
  saveAuthDefaults,
  savePanelExpanded,
  saveSessionBatch,
} from '../storage/session';
import { CustomersView } from './CustomersView';
import { HistoryView } from './HistoryView';
import { Icons } from './icons';
import { VgmEntryView } from './VgmEntryView';
import { WeighbridgesView } from './WeighbridgesView';

interface WorkspacePanelProps {
  open: boolean;
  onClose: () => void;
}

function summarizeFillResult(
  containerNo: string,
  res: OdexFillResult,
): { kind: StatusNotice['kind']; text: string } {
  if (res.abortedReason) {
    return { kind: 'err', text: res.abortedReason };
  }

  const lines: string[] = [];
  if (res.failed.length > 0) {
    lines.push(`Filled ${containerNo} with issues:`);
    for (const f of res.failed) lines.push(`• ${f}`);
    for (const w of res.warnings) lines.push(`• ${w}`);
    for (const l of res.locked) lines.push(`• Locked on ODeX (${l.label}): kept "${l.actual || 'empty'}"`);
    return { kind: 'err', text: lines.join('\n') };
  }

  lines.push(`Filled ${containerNo}. Review and click Save / Send To Liner on ODeX.`);
  if (res.locked.length > 0) {
    lines.push(
      `Locked on ODeX (skipped): ${res.locked.map((l) => `${l.label}=${l.actual || 'empty'}`).join(', ')}`,
    );
  }
  for (const w of res.warnings) {
    lines.push(`Note: ${w}`);
  }
  return { kind: res.locked.length > 0 || res.warnings.length > 0 ? 'warn' : 'ok', text: lines.join('\n') };
}

export function WorkspacePanel({ open, onClose }: WorkspacePanelProps) {
  const [tab, setTab] = useState<WorkspaceTab>('entry');
  const [customers, setCustomers] = useState<CustomerRecord[]>(() => loadCustomers());
  const [weighbridges, setWeighbridges] = useState<WeighbridgeRecord[]>(() => loadWeighbridges());
  const [authDefaults, setAuthDefaults] = useState<AuthPersonDefaults>(() =>
    loadAuthDefaults(readDomAuthPerson()),
  );
  const [batch, setBatch] = useState<VgmBatch>(() => loadSessionBatch(customers, weighbridges));
  const [shippingLines, setShippingLines] = useState<ShippingLineOption[]>(() => getOdexShippingLines());
  const [odexCtx, setOdexCtx] = useState<OdexPageContext>(() => readOdexPageContext());
  const [allowOverwriteSaved, setAllowOverwriteSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(() => loadPanelExpanded());
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [notice, setNotice] = useState<StatusNotice | null>(null);

  useEffect(() => {
    saveSessionBatch(batch);
  }, [batch]);

  useEffect(() => {
    if (!open) return;
    const syncOdexState = () => {
      setShippingLines(getOdexShippingLines());
      setOdexCtx(readOdexPageContext());
    };
    syncOdexState();
    setHistory(loadHistory());
    const ctx = readOdexPageContext();
    // On a fresh ODeX form, advance focus cleanly to the first pending row if the current row was marked Saved.
    if (!ctx.encVgmId) {
      setBatch((prev) => {
        const curIdx = clampActiveIndex(prev.activeIndex, prev.rows.length);
        const cur = prev.rows[curIdx];
        if (cur && cur.status === 'done') {
          const nextIdx = findNextPendingIndex(prev.rows);
          if (nextIdx !== curIdx && prev.rows[nextIdx]?.status === 'pending') {
            return { ...prev, activeIndex: nextIdx };
          }
        }
        return prev;
      });
    }
    document.addEventListener('change', syncOdexState, true);
    return () => document.removeEventListener('change', syncOdexState, true);
  }, [open]);

  const notify = (kind: StatusNotice['kind'], text: string) => setNotice({ kind, text });

  const activeIndex = clampActiveIndex(batch.activeIndex, batch.rows.length);
  const activeCustomer = customers.find((c) => c.id === batch.customerId) ?? null;
  const activeWeighbridge = weighbridges.find((w) => w.id === batch.weighbridgeId) ?? null;

  const updateRow = (index: number, patch: Partial<VgmContainerRow>) => {
    setBatch((prev) => {
      const rows = prev.rows.map((r, i) => (i === index ? patchContainerRow(r, patch) : r));
      return { ...prev, rows };
    });
  };

  const handleRemoveRow = (index: number) => {
    setBatch((prev) => removeContainerRow(prev, index));
  };

  const buildVgmFilename = (mode: 'single' | 'multi', ext: 'pdf' | 'docx') => {
    const row = batch.rows[activeIndex] ?? createEmptyRow();
    const name = mode === 'multi' ? batch.bookingNo || 'BATCH' : row.containerNo || 'CONTAINER';
    return `VGM_${name.toUpperCase()}_${formatDateDDMMYYYY()}.${ext}`;
  };

  const renderVgmPdf = (mode: 'single' | 'multi') => {
    const row = batch.rows[activeIndex] ?? createEmptyRow();
    const doc =
      mode === 'multi'
        ? buildMultiVgmDoc(batch, activeCustomer, activeWeighbridge)
        : buildSingleVgmDoc(batch, row, activeCustomer, activeWeighbridge);
    return finishVgmPdf(doc, buildVgmFilename(mode, 'pdf'));
  };

  const handleExportDocument = async (format: 'pdf' | 'docx') => {
    if (busy) return;
    const mode = batch.rows.length > 1 ? 'multi' : 'single';
    const report = validateBatchForAction(batch, activeCustomer, activeWeighbridge, mode, { requireBooking: true });
    if (report.errors.length > 0) {
      notify('err', report.errors[0]);
      return;
    }

    setBusy(true);
    try {
      const row = batch.rows[activeIndex] ?? createEmptyRow();
      const file =
        format === 'pdf'
          ? renderVgmPdf(mode)
          : await generateVgmDocx(mode, batch, row, activeCustomer, activeWeighbridge, buildVgmFilename(mode, 'docx'));
      file.save();
      const exportedRows = mode === 'multi' ? batch.rows : [row];
      const { totalVgm: totalVgmKg } = computeBatchTotals(exportedRows);
      setHistory(
        appendHistoryEntry({
          action: format === 'pdf' ? (mode === 'multi' ? 'pdf-multi' : 'pdf-single') : mode === 'multi' ? 'docx-multi' : 'docx-single',
          bookingNo: batch.bookingNo.trim().toUpperCase(),
          shippingLineName: batch.shippingLineName,
          customerName: activeCustomer?.name ?? '',
          weighbridgeName: activeWeighbridge?.name ?? '',
          containers: exportedRows.map((r) => r.containerNo.trim().toUpperCase()).filter(Boolean),
          totalVgmKg,
          pdfFilename: file.filename,
          batchSnapshot: batch,
        }),
      );
      const kb = Math.round(file.blob.size / 1024);
      const warnSuffix = report.warnings.length > 0 ? `\nNote: ${report.warnings[0]}` : '';
      const pageSuffix = format === 'pdf' ? `, ${file.pageCount} page(s)` : '';
      notify('ok', `Exported ${file.filename} (${kb} KB${pageSuffix}).${warnSuffix}`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : `${format.toUpperCase()} generation failed.`);
    } finally {
      setBusy(false);
    }
  };

  const handleFillOdex = async () => {
    if (busy) return;
    const ctxNow = readOdexPageContext();
    setOdexCtx(ctxNow);
    if (ctxNow.encVgmId && !allowOverwriteSaved) {
      notify('err', 'This ODeX form already has a saved VGM. Click "Open Fresh VGM" above or allow overwrite.');
      return;
    }

    const row = batch.rows[activeIndex] ?? createEmptyRow();
    const report = validateBatchForAction(batch, activeCustomer, activeWeighbridge, 'single', {
      requireBooking: true,
    });
    if (report.errors.length > 0) {
      notify('err', report.errors[0]);
      return;
    }
    if (!activeCustomer || !activeWeighbridge) return;

    setBusy(true);
    try {
      const fillResult = await fillOdexNewVgm({
        shippingLineId: batch.shippingLineId,
        bookingNo: batch.bookingNo,
        method: batch.method,
        customer: activeCustomer,
        weighbridge: activeWeighbridge,
        authDefaults,
        row,
        allowOverwriteSaved,
      });

      setOdexCtx(readOdexPageContext());
      const summary = summarizeFillResult(row.containerNo.toUpperCase(), fillResult);
      if (report.warnings.length > 0 && summary.kind === 'ok') {
        summary.kind = 'warn';
        summary.text += `\nNote: ${report.warnings[0]}`;
      }
      notify(summary.kind, summary.text);

      if (fillResult.ok) {
        const parsedVgm = parseWeight(row.vgmWt);
        let snapshotForHistory = batch;
        setBatch((prev) => {
          const idx = clampActiveIndex(prev.activeIndex, prev.rows.length);
          const nextBatch: VgmBatch = {
            ...prev,
            rows: prev.rows.map((r, i) => (i === idx ? patchContainerRow(r, { status: 'filled' }) : r)),
          };
          snapshotForHistory = nextBatch;
          return nextBatch;
        });
        setHistory(
          appendHistoryEntry({
            action: 'fill',
            bookingNo: batch.bookingNo.trim().toUpperCase(),
            shippingLineName: batch.shippingLineName,
            customerName: activeCustomer.name,
            weighbridgeName: activeWeighbridge.name,
            containers: [row.containerNo.trim().toUpperCase()].filter(Boolean),
            totalVgmKg: Number.isFinite(parsedVgm) ? parsedVgm : 0,
            batchSnapshot: snapshotForHistory,
          }),
        );
      }
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'ODeX autofill failed.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const showSavedVgmBanner = Boolean(odexCtx.encVgmId);
  const showOdexHintBanner =
    !showSavedVgmBanner &&
    ((odexCtx.isBookLineReq && !odexCtx.bookLinId) ||
      (odexCtx.isVslMndtry && !odexCtx.vesselNm) ||
      (odexCtx.thirdPartyChecked && !odexCtx.shipperId && !odexCtx.hasAuthLetter));

  return (
    <aside class={`panel-shell${expanded ? ' expanded' : ''}`} aria-label="Better ODeX Workspace">
      <header class="panel-header">
        <div class="brand-wrap">
          <div class="brand-icon">
            <Icons.Fab size={18} />
          </div>
          <span class="brand-title">Better ODeX</span>
          <span class="brand-version">v{pkg.version}</span>
        </div>
        <div class="header-actions">
          <button
            type="button"
            class="header-btn"
            disabled={busy}
            title={expanded ? 'Compact width (540px)' : 'Expand width (820px)'}
            aria-label={expanded ? 'Compact panel width' : 'Expand panel width'}
            onClick={() => {
              const next = !expanded;
              setExpanded(next);
              savePanelExpanded(next);
            }}
          >
            {expanded ? <Icons.Shrink /> : <Icons.Expand />}
          </button>
          <button
            type="button"
            class="header-btn"
            disabled={busy}
            title="Close"
            aria-label="Close workspace"
            onClick={onClose}
          >
            <Icons.Close />
          </button>
        </div>
      </header>

      <div class="tab-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'entry'}
          class={`tab-btn${tab === 'entry' ? ' active' : ''}`}
          disabled={busy}
          onClick={() => setTab('entry')}
        >
          <Icons.File /> VGM Entry
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          class={`tab-btn${tab === 'history' ? ' active' : ''}`}
          disabled={busy}
          onClick={() => setTab('history')}
        >
          <Icons.History /> History <span class="tab-count">{history.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'customers'}
          class={`tab-btn${tab === 'customers' ? ' active' : ''}`}
          disabled={busy}
          onClick={() => setTab('customers')}
        >
          <Icons.Users /> Customers <span class="tab-count">{customers.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'weighbridges'}
          class={`tab-btn${tab === 'weighbridges' ? ' active' : ''}`}
          disabled={busy}
          onClick={() => setTab('weighbridges')}
        >
          <Icons.Scale /> Weighbridges <span class="tab-count">{weighbridges.length}</span>
        </button>
      </div>

        <div class="panel-body" role="tabpanel">
          {showSavedVgmBanner && (
            <div class="odex-banner">
              <div>
                <strong>Saved VGM open on ODeX</strong> ({odexCtx.encVgmId}). Open a blank form before filling the next
                container, or tick overwrite below.
                <div style="margin-top:4px;">
                  <label class="check-inline">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={allowOverwriteSaved}
                      onChange={(e) => setAllowOverwriteSaved((e.target as HTMLInputElement).checked)}
                    />
                    Allow overwrite on saved form
                  </label>
                </div>
              </div>
              <button type="button" class="mini-btn primary" disabled={busy} onClick={() => openFreshNewVgm()}>
                Open Fresh VGM
              </button>
            </div>
          )}

          {showOdexHintBanner && (
            <div class="odex-banner">
              <div>
                {odexCtx.isBookLineReq && !odexCtx.bookLinId && (
                  <div>ODeX requires Booking Line (#bookLinId) for this shipping line.</div>
                )}
                {odexCtx.isVslMndtry && !odexCtx.vesselNm && (
                  <div>ODeX requires Vessel Name (#vesselNm) for this shipping line.</div>
                )}
                {odexCtx.thirdPartyChecked && !odexCtx.shipperId && !odexCtx.hasAuthLetter && (
                  <div>Unregistered 3rd-party shipper needs AUTH_LETTER attached before Send To Liner.</div>
                )}
              </div>
            </div>
          )}

          {tab === 'entry' && (
            <VgmEntryView
              batch={batch}
              customers={customers}
              weighbridges={weighbridges}
              shippingLines={shippingLines}
              method2EnabledOnOdex={odexCtx.method2Enabled}
              busy={busy}
              onUpdateBatch={setBatch}
              onUpdateRow={updateRow}
              onRemoveRow={handleRemoveRow}
              onNavigateTab={setTab}
            />
          )}

          {tab === 'history' && (
            <HistoryView
              entries={history}
              busy={busy}
              onLoadBatch={(entry) => {
                if (!entry.batchSnapshot) return;
                const restored = normalizeBatchState(entry.batchSnapshot);
                setBatch({
                  ...restored,
                  rows: restored.rows.map((r) => ({ ...r, status: 'pending' })),
                });
                setTab('entry');
                notify('info', `Loaded booking ${entry.bookingNo || '(no booking)'} from history into VGM Entry.`);
              }}
              onDeleteEntry={(id) => {
                setHistory(deleteHistoryEntry(id));
                notify('info', 'Removed entry from history.');
              }}
              onClearHistory={() => {
                setHistory(clearHistory());
                notify('info', 'History cleared.');
              }}
            />
          )}

          {tab === 'customers' && (
            <CustomersView
              customers={customers}
              selectedCustomerId={batch.customerId}
              disabled={busy}
              onSelectCustomer={(id, navigateToEntry = true) => {
                setBatch((prev) => ({
                  ...prev,
                  customerId: id,
                  rows: resetFilledStatuses(prev.rows),
                }));
                if (navigateToEntry) setTab('entry');
              }}
              onSaveCustomers={(next) => {
                const res = saveCustomers(next);
                if (!res.ok) {
                  notify('err', res.error || 'Could not save customers to browser storage.');
                  return false;
                }
                setCustomers(next);
                setBatch((prev) => ({ ...prev, rows: resetFilledStatuses(prev.rows) }));
                return true;
              }}
              onNotify={notify}
            />
          )}

          {tab === 'weighbridges' && (
            <WeighbridgesView
              weighbridges={weighbridges}
              selectedWeighbridgeId={batch.weighbridgeId}
              authDefaults={authDefaults}
              disabled={busy}
              onSelectWeighbridge={(id, navigateToEntry = true) => {
                setBatch((prev) => ({
                  ...prev,
                  weighbridgeId: id,
                  rows: resetFilledStatuses(prev.rows),
                }));
                if (navigateToEntry) setTab('entry');
              }}
              onSaveWeighbridges={(next) => {
                const res = saveWeighbridges(next);
                if (!res.ok) {
                  notify('err', res.error || 'Could not save weighbridges to browser storage.');
                  return false;
                }
                setWeighbridges(next);
                setBatch((prev) => ({ ...prev, rows: resetFilledStatuses(prev.rows) }));
                return true;
              }}
              onSaveAuthDefaults={(next) => {
                saveAuthDefaults(next);
                setAuthDefaults(next);
              }}
              onBackupRestored={(nextCust, nextWb) => {
                setCustomers(nextCust);
                setWeighbridges(nextWb);
                setBatch((prev) => ({
                  ...prev,
                  customerId: nextCust[0]?.id ?? '',
                  weighbridgeId: nextWb[0]?.id ?? '',
                  rows: resetFilledStatuses(prev.rows),
                }));
              }}
              onNotify={notify}
            />
          )}
        </div>

        {notice && (
          <div class="notice-dock">
            <div class={`notice ${notice.kind}`}>
              <span class="notice-text">{notice.text}</span>
              <button type="button" class="mini-btn icon-only" title="Dismiss" onClick={() => setNotice(null)}>
                <Icons.Close />
              </button>
            </div>
          </div>
        )}

        <footer class="panel-footer">
          <div class="footer-sub-row">
            <span>Manual Save / Send To Liner on ODeX</span>
            <span class="mono">Active: #{activeIndex + 1}</span>
          </div>
          <div class="footer-grid">
            <button type="button" class="btn-pdf" disabled={busy} onClick={() => handleExportDocument('pdf')}>
              {busy ? <Icons.Spinner size={14} /> : <Icons.Download />}{' '}
              {busy ? 'Working...' : batch.rows.length > 1 ? 'Export Multi-PDF' : 'Export Single PDF'}
            </button>
            <button type="button" class="btn-docx" disabled={busy} onClick={() => handleExportDocument('docx')}>
              {busy ? <Icons.Spinner size={14} /> : <Icons.Download />}{' '}
              {busy ? 'Working...' : batch.rows.length > 1 ? 'Export Multi-DOCX' : 'Export Single DOCX'}
            </button>
          </div>
          <button type="button" class="btn-fill" disabled={busy} onClick={handleFillOdex}>
            {busy ? <Icons.Spinner size={14} /> : <Icons.Fill />}{' '}
            {busy ? 'Filling...' : `Fill ODeX Form (#${activeIndex + 1})`}
          </button>
        </footer>
    </aside>
  );
}
