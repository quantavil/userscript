import { useState } from 'preact/hooks';
import type { HistoryAction, HistoryEntry } from '../domain/types';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Icons } from './icons';

interface HistoryViewProps {
  entries: HistoryEntry[];
  busy: boolean;
  onLoadBatch: (entry: HistoryEntry) => void;
  onDeleteEntry: (id: string) => void;
  onClearHistory: () => void;
}

type HistoryFilter = 'all' | 'fill' | 'pdf' | 'search';

function actionBadgeMeta(action: HistoryAction): { cls: string; label: string } {
  if (action === 'fill') return { cls: 'badge done', label: 'Filled ODeX' };
  if (action === 'pdf-multi') return { cls: 'badge filled', label: 'Multi-PDF' };
  if (action === 'pdf-single') return { cls: 'badge filled', label: 'Single PDF' };
  if (action === 'docx-multi') return { cls: 'badge filled', label: 'Multi-DOCX' };
  if (action === 'docx-single') return { cls: 'badge filled', label: 'Single DOCX' };
  return { cls: 'badge neutral', label: 'Search PDF' };
}

function matchesFilter(entry: HistoryEntry, filter: HistoryFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'fill') return entry.action === 'fill';
  if (filter === 'pdf') {
    return (
      entry.action === 'pdf-single' ||
      entry.action === 'pdf-multi' ||
      entry.action === 'docx-single' ||
      entry.action === 'docx-multi'
    );
  }
  return entry.action === 'search-pdf';
}

export function HistoryView({
  entries,
  busy,
  onLoadBatch,
  onDeleteEntry,
  onClearHistory,
}: HistoryViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');

  const q = search.trim().toLowerCase();
  const filtered = entries.filter((entry) => {
    if (!matchesFilter(entry, filter)) return false;
    if (!q) return true;
    return (
      entry.bookingNo.toLowerCase().includes(q) ||
      entry.customerName.toLowerCase().includes(q) ||
      entry.weighbridgeName.toLowerCase().includes(q) ||
      entry.shippingLineName.toLowerCase().includes(q) ||
      (entry.pdfFilename ?? '').toLowerCase().includes(q) ||
      entry.containers.some((c) => c.toLowerCase().includes(q))
    );
  });

  return (
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div class="section-card white">
        <div class="section-head">
          <span class="section-title">Activity History ({entries.length})</span>
          {entries.length > 0 && (
            <ConfirmDeleteButton
              label="Clear History"
              confirmLabel="Clear All?"
              title="Clear all recorded history"
              disabled={busy}
              onConfirm={onClearHistory}
            />
          )}
        </div>

        <label class="field">
          <input
            type="text"
            value={search}
            disabled={busy}
            placeholder="Search by booking, container, customer, weighbridge, or PDF..."
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
          />
        </label>

        <div class="filter-pills">
          {(
            [
              ['all', 'All'],
              ['fill', 'ODeX Fills'],
              ['pdf', 'VGM Docs'],
              ['search', 'Search PDFs'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              class={`pill-btn${filter === key ? ' active' : ''}`}
              disabled={busy}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div class="empty-state">
          <div class="empty-title">
            {entries.length === 0 ? 'No history recorded yet' : 'No matching history entries'}
          </div>
          <div class="preview-line">
            {entries.length === 0
              ? 'Actions like Fill ODeX, VGM PDF exports, and Search PDF exports are tracked here with 24-hr timestamps.'
              : 'Try clearing the search query or switching the filter above.'}
          </div>
        </div>
      ) : (
        <div class="dir-list">
          {filtered.map((entry) => {
            const badge = actionBadgeMeta(entry.action);
            const containerPreview =
              entry.containers.length > 3
                ? `${entry.containers.slice(0, 3).join(', ')} +${entry.containers.length - 3} more`
                : entry.containers.join(', ');

            return (
              <div key={entry.id} class="dir-card">
                <div class="dir-card-main">
                  <div class="dir-card-title">
                    <span class={badge.cls}>{badge.label}</span>
                    <span class="mono">{entry.bookingNo || (entry.action === 'search-pdf' ? 'Search Table' : 'No Booking')}</span>
                    {entry.attached && <span class="badge sample">PDF Attached</span>}
                    <span class="badge neutral mono">{entry.timestamp}</span>
                  </div>

                  {(entry.customerName || entry.weighbridgeName || entry.shippingLineName) && (
                    <div class="dir-card-meta">
                      {[entry.customerName, entry.shippingLineName, entry.weighbridgeName].filter(Boolean).join(' • ')}
                    </div>
                  )}

                  <div class="dir-card-meta">
                    {entry.action === 'search-pdf' ? (
                      <>Rows exported: <strong>{entry.totalVgmKg}</strong></>
                    ) : (
                      <>
                        {containerPreview ? (
                          <>
                            Containers ({entry.containers.length}): <span class="mono">{containerPreview}</span>
                          </>
                        ) : (
                          'No containers'
                        )}
                        {entry.totalVgmKg > 0 ? ` • VGM: ${entry.totalVgmKg} kg` : ''}
                      </>
                    )}
                    {entry.pdfFilename ? (
                      <>
                        {' • '}
                        <span class="mono">{entry.pdfFilename}</span>
                      </>
                    ) : null}
                  </div>
                </div>

                <div class="dir-card-actions">
                  {entry.batchSnapshot && (
                    <button
                      type="button"
                      class="mini-btn"
                      disabled={busy}
                      title="Load this batch into VGM Entry"
                      onClick={() => onLoadBatch(entry)}
                    >
                      <Icons.ArrowRight /> Load
                    </button>
                  )}
                  <button
                    type="button"
                    class="mini-btn danger icon-only"
                    disabled={busy}
                    title="Remove entry from history"
                    onClick={() => onDeleteEntry(entry.id)}
                  >
                    <Icons.Trash />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
