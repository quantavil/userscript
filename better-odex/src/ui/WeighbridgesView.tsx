import { useRef, useState } from 'preact/hooks';
import { doesAddressOverflow3x35, formatDateDDMMYYYY, splitAddressLines } from '../domain/formatters';
import type { AuthPersonDefaults, CustomerRecord, MastersBackupPayload, WeighbridgeRecord } from '../domain/types';
import { normalizeKey } from '../domain/validators';
import { toGeneratedPdf } from '../pdf/engine';
import { exportMastersBackup, parseMastersBackup, restoreMastersBackup } from '../storage/masters';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Icons } from './icons';

interface WeighbridgesViewProps {
  weighbridges: WeighbridgeRecord[];
  selectedWeighbridgeId: string;
  authDefaults: AuthPersonDefaults;
  disabled?: boolean;
  onSelectWeighbridge: (id: string, navigateToEntry?: boolean) => void;
  onSaveWeighbridges: (next: WeighbridgeRecord[]) => boolean;
  onSaveAuthDefaults: (next: AuthPersonDefaults) => void;
  onBackupRestored: (customers: CustomerRecord[], weighbridges: WeighbridgeRecord[]) => void;
  onNotify: (kind: 'ok' | 'err' | 'info' | 'warn', text: string) => void;
}

const EMPTY_WB: Omit<WeighbridgeRecord, 'id'> = {
  regNo: '',
  name: '',
  address: '',
};

export function WeighbridgesView({
  weighbridges,
  selectedWeighbridgeId,
  authDefaults,
  disabled = false,
  onSelectWeighbridge,
  onSaveWeighbridges,
  onSaveAuthDefaults,
  onBackupRestored,
  onNotify,
}: WeighbridgesViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Omit<WeighbridgeRecord, 'id'> | null>(null);
  const [authDraft, setAuthDraft] = useState<AuthPersonDefaults>({ ...authDefaults });
  const [pendingBackup, setPendingBackup] = useState<MastersBackupPayload | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const closeDraft = () => {
    setDraft(null);
    setEditingId(null);
  };

  const openNew = () => {
    setEditingId(null);
    setDraft({ ...EMPTY_WB });
  };

  const openEdit = (w: WeighbridgeRecord) => {
    setEditingId(w.id);
    setDraft({ regNo: w.regNo, name: w.name, address: w.address });
  };

  const handleSaveDraft = () => {
    if (!draft) return;
    const cleanName = draft.name.trim();
    if (!cleanName) {
      onNotify('err', 'Weighbridge Name is required.');
      return;
    }
    const normName = normalizeKey(cleanName);
    const duplicate = weighbridges.find((w) => w.id !== editingId && normalizeKey(w.name) === normName);
    if (duplicate) {
      onNotify('err', `Duplicate weighbridge already exists: "${duplicate.name}".`);
      return;
    }
    const record: WeighbridgeRecord = {
      id: editingId ?? `wb_${Date.now()}`,
      regNo: draft.regNo.trim(),
      name: cleanName,
      address: draft.address.trim(),
      isSample: false,
    };
    const next = editingId ? weighbridges.map((w) => (w.id === editingId ? record : w)) : [record, ...weighbridges];
    if (!onSaveWeighbridges(next)) return;
    onSelectWeighbridge(record.id, true);
    closeDraft();
    onNotify('ok', `Saved weighbridge "${record.name}".`);
  };

  const handleExportBackup = () => {
    const payload = exportMastersBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    toGeneratedPdf(blob, `Better_ODeX_Backup_${formatDateDDMMYYYY()}.json`, 1).save();
    onNotify('ok', `Exported ${payload.customers.length} customers & ${payload.weighbridges.length} weighbridges.`);
  };

  const handleImportBackup = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const payload = parseMastersBackup(await file.text());
      setPendingBackup(payload);
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'Invalid backup JSON file.');
    }
  };

  const confirmBackupRestore = () => {
    if (!pendingBackup) return;
    const payload = pendingBackup;
    setPendingBackup(null);
    const writeRes = restoreMastersBackup(payload);
    if (!writeRes.ok) {
      onNotify('err', writeRes.error || 'Backup restore failed; existing data was kept.');
      return;
    }
    onBackupRestored(payload.customers, payload.weighbridges);
    onNotify(
      'ok',
      `Restored ${payload.customers.length} customers & ${payload.weighbridges.length} weighbridges from backup.`,
    );
  };

  return (
    <div class="stack-col">
      {draft ? (
        <div class="section-card">
          <div class="section-head">
            <span class="section-title">{editingId ? 'Edit Weighbridge' : 'Add Weighbridge'}</span>
            <button type="button" class="mini-btn" onClick={closeDraft}>
              Cancel
            </button>
          </div>
          <div class="grid-1">
            <div class="grid-2">
              <label class="field">
                <span>
                  Weighbridge Name <span class="req">*</span>
                </span>
                <input
                  type="text"
                  value={draft.name}
                  placeholder="e.g. ANSHIKA (LOGISTICS) DHARAM KANTA"
                  onInput={(e) => setDraft({ ...draft, name: (e.target as HTMLInputElement).value })}
                />
              </label>
              <label class="field">
                <span>Weighbridge Reg No.</span>
                <input
                  type="text"
                  class="mono"
                  value={draft.regNo}
                  placeholder="e.g. WB-UK-102"
                  onInput={(e) => setDraft({ ...draft, regNo: (e.target as HTMLInputElement).value })}
                />
              </label>
            </div>

            <label class="field">
              <span>Full Address (auto-wrapped into 3×35 char ODeX lines)</span>
              <textarea
                rows={2}
                value={draft.address}
                placeholder="PLOT 14, SECTOR-5, IIE SIDCUL PANTNAGAR, RUDRAPUR"
                onInput={(e) => setDraft({ ...draft, address: (e.target as HTMLTextAreaElement).value })}
              />
              <small class="preview-line">
                ODeX preview: {splitAddressLines(draft.address).filter(Boolean).join(' / ') || '(empty)'}
              </small>
              {doesAddressOverflow3x35(draft.address) && (
                <small class="warn-txt warm">
                  Exceeds 3×35 chars: ODeX autofill will truncate the tail beyond line 3.
                </small>
              )}
            </label>

            <div class="btn-row" style="justify-content:flex-end;">
              <button type="button" class="mini-btn" onClick={closeDraft}>
                Cancel
              </button>
              <button type="button" class="mini-btn primary" onClick={handleSaveDraft}>
                Save Weighbridge
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div class="section-card">
          <div class="section-head">
            <span class="section-title">Saved Weighbridges ({weighbridges.length})</span>
            <button type="button" class="mini-btn primary" onClick={openNew}>
              <Icons.Plus /> Add Weighbridge
            </button>
          </div>
          {weighbridges.length === 0 ? (
            <div class="empty-state">
              <div class="empty-title">No weighbridges saved</div>
              <button type="button" class="mini-btn primary" onClick={openNew}>
                <Icons.Plus /> Add First Weighbridge
              </button>
            </div>
          ) : (
            <div class="dir-list">
              {weighbridges.map((w) => {
                const isSelected = w.id === selectedWeighbridgeId;
                return (
                  <div key={w.id} class={`dir-card${isSelected ? ' selected' : ''}`}>
                    <div class="dir-card-main">
                      <div class="dir-card-title">
                        {w.name}
                        {w.isSample && <span class="badge sample">Sample</span>}
                        {isSelected && <span class="badge filled">Active</span>}
                      </div>
                      <div class="dir-card-meta">
                        Reg: <span class="mono">{w.regNo || 'N/A'}</span> &bull; {w.address || 'No address'}
                      </div>
                    </div>
                    <div class="dir-card-actions">
                      {!isSelected && (
                        <button
                          type="button"
                          class="mini-btn primary"
                          disabled={disabled}
                          onClick={() => onSelectWeighbridge(w.id, true)}
                        >
                          Use
                        </button>
                      )}
                      <button type="button" class="mini-btn" disabled={disabled} onClick={() => openEdit(w)}>
                        Edit
                      </button>
                      <ConfirmDeleteButton
                        iconOnly
                        disabled={disabled}
                        confirmLabel="Delete?"
                        title="Delete Weighbridge"
                        onConfirm={() => {
                          const next = weighbridges.filter((x) => x.id !== w.id);
                          if (!onSaveWeighbridges(next)) return;
                          if (selectedWeighbridgeId === w.id) onSelectWeighbridge(next[0]?.id ?? '', false);
                          onNotify('info', `Deleted "${w.name}".`);
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div class="section-card">
        <div class="section-head">
          <span class="section-title">Authorised Person Defaults (CHA Fallback)</span>
        </div>
        <div class="grid-3">
          <label class="field">
            <span>Person Name</span>
            <input
              type="text"
              value={authDraft.name}
              placeholder="Mr. KISHANSINGH"
              onInput={(e) => setAuthDraft({ ...authDraft, name: (e.target as HTMLInputElement).value })}
            />
          </label>
          <label class="field">
            <span>Designation</span>
            <input
              type="text"
              value={authDraft.designation}
              placeholder="MANAGER"
              onInput={(e) => setAuthDraft({ ...authDraft, designation: (e.target as HTMLInputElement).value })}
            />
          </label>
          <label class="field">
            <span>Contact No.</span>
            <input
              type="text"
              class="mono"
              value={authDraft.contactNo}
              placeholder="98XXXXXXXX"
              onInput={(e) => setAuthDraft({ ...authDraft, contactNo: (e.target as HTMLInputElement).value })}
            />
          </label>
        </div>
        <div class="btn-row" style="justify-content:flex-end;">
          <button
            type="button"
            class="mini-btn primary"
            onClick={() => {
              const trimmed: AuthPersonDefaults = {
                name: authDraft.name.trim(),
                designation: authDraft.designation.trim(),
                contactNo: authDraft.contactNo.trim(),
              };
              setAuthDraft(trimmed);
              onSaveAuthDefaults(trimmed);
              onNotify('ok', 'Saved Authorized Person defaults.');
            }}
          >
            Save Defaults
          </button>
        </div>
      </div>

      <div class="section-card">
        <div class="section-head">
          <span class="section-title">Backup &amp; Restore Masters</span>
          <div class="btn-row">
            <button type="button" class="mini-btn" onClick={handleExportBackup}>
              <Icons.Download /> Export JSON
            </button>
            <button
              type="button"
              class="mini-btn primary"
              disabled={disabled}
              onClick={() => importInputRef.current?.click()}
            >
              <Icons.Upload /> Import JSON
            </button>
            <input ref={importInputRef} type="file" accept="application/json,.json" hidden onChange={handleImportBackup} />
          </div>
        </div>
        {pendingBackup ? (
          <div class="notice warn">
            <span class="notice-text">
              Replace current masters with {pendingBackup.customers.length} customer(s) &amp;{' '}
              {pendingBackup.weighbridges.length} weighbridge(s)?
            </span>
            <div class="btn-row">
              <button
                type="button"
                class="mini-btn"
                disabled={disabled}
                onClick={() => {
                  setPendingBackup(null);
                  onNotify('info', 'Backup restore cancelled.');
                }}
              >
                Cancel
              </button>
              <button type="button" class="mini-btn danger" disabled={disabled} onClick={confirmBackupRestore}>
                Replace All
              </button>
            </div>
          </div>
        ) : (
          <div class="roster-meta">
            Save a JSON backup of your Customer directory (with logos &amp; seals) and Weighbridges before clearing
            browser site data.
          </div>
        )}
      </div>
    </div>
  );
}
