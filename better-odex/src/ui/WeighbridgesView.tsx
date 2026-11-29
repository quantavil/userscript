import { useState } from 'preact/hooks';
import { doesAddressOverflow3x35, formatDateDDMMYYYY, splitAddressLines } from '../domain/formatters';
import type { AuthPersonDefaults, CustomerRecord, WeighbridgeRecord } from '../domain/types';
import { exportMastersBackup, parseMastersBackup, restoreMastersBackup } from '../storage/masters';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Icons } from './icons';

interface WeighbridgesViewProps {
  weighbridges: WeighbridgeRecord[];
  selectedWeighbridgeId: string;
  authDefaults: AuthPersonDefaults;
  onSelectWeighbridge: (id: string) => void;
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
  onSelectWeighbridge,
  onSaveWeighbridges,
  onSaveAuthDefaults,
  onBackupRestored,
  onNotify,
}: WeighbridgesViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Omit<WeighbridgeRecord, 'id'> | null>(null);
  const [authDraft, setAuthDraft] = useState<AuthPersonDefaults>({ ...authDefaults });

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
    if (!draft.name.trim()) {
      onNotify('err', 'Weighbridge Name is required.');
      return;
    }
    const record: WeighbridgeRecord = {
      id: editingId ?? `wb_${Date.now()}`,
      regNo: draft.regNo.trim(),
      name: draft.name.trim(),
      address: draft.address.trim(),
      isSample: false,
    };
    const next = editingId ? weighbridges.map((w) => (w.id === editingId ? record : w)) : [record, ...weighbridges];
    if (!onSaveWeighbridges(next)) return;
    onSelectWeighbridge(record.id);
    setDraft(null);
    setEditingId(null);
    onNotify('ok', `Saved weighbridge "${record.name}".`);
  };

  const handleExportBackup = () => {
    const payload = exportMastersBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Better_ODeX_Backup_${formatDateDDMMYYYY()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onNotify('ok', `Exported ${payload.customers.length} customers & ${payload.weighbridges.length} weighbridges.`);
  };

  const handleImportBackup = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const payload = parseMastersBackup(await file.text());
      const current = exportMastersBackup();
      const confirmed = window.confirm(
        `Replace ${current.customers.length} customer(s) & ${current.weighbridges.length} weighbridge(s) with ${payload.customers.length} customer(s) & ${payload.weighbridges.length} weighbridge(s) from this backup?`,
      );
      if (!confirmed) {
        onNotify('info', 'Backup restore cancelled.');
        return;
      }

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
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'Invalid backup JSON file.');
    }
  };

  return (
    <div style="display:flex;flex-direction:column;gap:12px;">
      {draft ? (
        <div class="section-card">
          <div class="section-head">
            <span class="section-title">{editingId ? 'Edit Weighbridge' : 'Add Weighbridge'}</span>
            <button type="button" class="mini-btn" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
          <div class="grid-1" style="gap:10px;">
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
              <small style="color:#334155;font-size:11.5px;font-weight:500;">
                ODeX preview: {splitAddressLines(draft.address).filter(Boolean).join(' / ') || '(empty)'}
              </small>
              {doesAddressOverflow3x35(draft.address) && (
                <small style="color:#9a3412;">
                  Exceeds 3×35 chars: ODeX autofill will truncate the tail beyond line 3.
                </small>
              )}
            </label>

            <div class="btn-row" style="justify-content:flex-end;">
              <button type="button" class="mini-btn" onClick={() => setDraft(null)}>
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
                      <button type="button" class="mini-btn primary" onClick={() => onSelectWeighbridge(w.id)}>
                        Use
                      </button>
                    )}
                    <button type="button" class="mini-btn" onClick={() => openEdit(w)}>
                      Edit
                    </button>
                    <ConfirmDeleteButton
                      iconOnly
                      confirmLabel="Delete?"
                      title="Delete Weighbridge"
                      onConfirm={() => {
                        const next = weighbridges.filter((x) => x.id !== w.id);
                        if (!onSaveWeighbridges(next)) return;
                        if (selectedWeighbridgeId === w.id) onSelectWeighbridge(next[0]?.id ?? '');
                        onNotify('info', `Deleted "${w.name}".`);
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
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
        <div class="btn-row" style="justify-content:flex-end;margin-top:8px;">
          <button
            type="button"
            class="mini-btn primary"
            onClick={() => {
              onSaveAuthDefaults(authDraft);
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
            <label class="mini-btn primary" style="cursor:pointer;">
              <Icons.Upload /> Import JSON
              <input type="file" accept="application/json,.json" hidden onChange={handleImportBackup} />
            </label>
          </div>
        </div>
        <div class="roster-meta">
          Save a JSON backup of your Customer directory (with logos &amp; seals) and Weighbridges before clearing browser
          site data.
        </div>
      </div>
    </div>
  );
}
