import { useState } from 'preact/hooks';
import { REG_TYPES } from '../domain/constants';
import type { CustomerRecord } from '../domain/types';
import { findDuplicateCustomer } from '../domain/validators';
import { compressImageFile } from '../storage/images';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Icons } from './icons';

interface CustomersViewProps {
  customers: CustomerRecord[];
  selectedCustomerId: string;
  onSelectCustomer: (id: string) => void;
  onSaveCustomers: (next: CustomerRecord[]) => boolean;
  onNotify: (kind: 'ok' | 'err' | 'info' | 'warn', text: string) => void;
}

const EMPTY_DRAFT: Omit<CustomerRecord, 'id'> = {
  name: '',
  regType: 'IEC No',
  regNo: '',
  authorizedOfficial: '',
  contactNo: '',
  footerText: '',
  logoDataUrl: undefined,
  sealDataUrl: undefined,
};

export function CustomersView({
  customers,
  selectedCustomerId,
  onSelectCustomer,
  onSaveCustomers,
  onNotify,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Omit<CustomerRecord, 'id'> | null>(null);

  const openNew = () => {
    setEditingId(null);
    setDraft({ ...EMPTY_DRAFT });
  };

  const openEdit = (c: CustomerRecord) => {
    setEditingId(c.id);
    setDraft({
      name: c.name,
      regType: c.regType,
      regNo: c.regNo,
      authorizedOfficial: c.authorizedOfficial,
      contactNo: c.contactNo,
      footerText: c.footerText,
      logoDataUrl: c.logoDataUrl,
      sealDataUrl: c.sealDataUrl,
    });
  };

  const handleImageUpload = async (field: 'logoDataUrl' | 'sealDataUrl', e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !draft) return;
    try {
      const kind = field === 'logoDataUrl' ? 'logo' : 'seal';
      const dataUrl = await compressImageFile(file, kind);
      setDraft({ ...draft, [field]: dataUrl });
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'Failed to process image');
    }
  };

  const handleSaveDraft = () => {
    if (!draft) return;
    const cleanName = draft.name.trim();
    const cleanReg = draft.regNo.trim();
    if (!cleanName) {
      onNotify('err', 'Customer / Shipper Name is required.');
      return;
    }
    const duplicate = findDuplicateCustomer(customers, cleanName, cleanReg, editingId ?? undefined);
    if (duplicate) {
      onNotify('err', `Duplicate customer already exists: "${duplicate.name}".`);
      return;
    }

    const record: CustomerRecord = {
      ...draft,
      id: editingId ?? `cust_${Date.now()}`,
      name: cleanName,
      regNo: cleanReg,
      authorizedOfficial: draft.authorizedOfficial.trim(),
      contactNo: draft.contactNo.trim(),
      footerText: draft.footerText.trim(),
      isSample: false,
    };

    const next = editingId ? customers.map((c) => (c.id === editingId ? record : c)) : [record, ...customers];
    if (!onSaveCustomers(next)) return;
    onSelectCustomer(record.id);
    setDraft(null);
    setEditingId(null);
    onNotify('ok', `Saved customer "${record.name}".`);
  };

  const handleDelete = (cust: CustomerRecord) => {
    const next = customers.filter((c) => c.id !== cust.id);
    if (!onSaveCustomers(next)) return;
    if (selectedCustomerId === cust.id) {
      onSelectCustomer(next[0]?.id ?? '');
    }
    onNotify('info', `Deleted "${cust.name}".`);
  };

  const filtered = customers.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.regNo.toLowerCase().includes(q);
  });

  if (draft) {
    return (
      <div class="section-card">
        <div class="section-head">
          <span class="section-title">{editingId ? 'Edit Customer' : 'Add Customer'}</span>
          <button
            type="button"
            class="mini-btn"
            onClick={() => {
              setDraft(null);
              setEditingId(null);
            }}
          >
            Back to List
          </button>
        </div>

        <div class="grid-1" style="gap:10px;">
          <label class="field">
            <span>
              Shipper / Exporter Name <span class="req">*</span>
            </span>
            <input
              type="text"
              value={draft.name}
              placeholder="e.g. DELTA ELECTRONICS INDIA PRIVATE LIMITED"
              onInput={(e) => setDraft({ ...draft, name: (e.target as HTMLInputElement).value })}
            />
          </label>

          <div class="grid-2">
            <label class="field">
              <span>Registration Type</span>
              <select
                value={draft.regType}
                onChange={(e) => setDraft({ ...draft, regType: (e.target as HTMLSelectElement).value })}
              >
                {REG_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            <label class="field">
              <span>Registration / IEC / PAN No.</span>
              <input
                type="text"
                class="mono"
                value={draft.regNo}
                placeholder="e.g. 0508083010"
                onInput={(e) => setDraft({ ...draft, regNo: (e.target as HTMLInputElement).value })}
              />
            </label>
          </div>

          <div class="grid-2">
            <label class="field">
              <span>Authorized Official Name &amp; Designation</span>
              <input
                type="text"
                value={draft.authorizedOfficial}
                placeholder="e.g. BHARAT ARORA - MANAGER"
                onInput={(e) => setDraft({ ...draft, authorizedOfficial: (e.target as HTMLInputElement).value })}
              />
            </label>

            <label class="field">
              <span>24x7 Contact Number</span>
              <input
                type="text"
                class="mono"
                value={draft.contactNo}
                placeholder="e.g. 9897042267"
                onInput={(e) => setDraft({ ...draft, contactNo: (e.target as HTMLInputElement).value })}
              />
            </label>
          </div>

          <label class="field">
            <span>Company Address / Letterhead Footer</span>
            <textarea
              rows={2}
              value={draft.footerText}
              placeholder="Registered Office, Factory Address, CIN, Phone, Website"
              onInput={(e) => setDraft({ ...draft, footerText: (e.target as HTMLTextAreaElement).value })}
            />
          </label>

          <div class="grid-2">
            <div class="field">
              <span>Company Logo / Letterhead Banner (PNG/JPG)</span>
              <input type="file" accept="image/*" onChange={(e) => handleImageUpload('logoDataUrl', e)} />
              {draft.logoDataUrl && (
                <div class="thumb-row">
                  <img class="thumb" src={draft.logoDataUrl} alt="Logo preview" />
                  <button
                    type="button"
                    class="mini-btn danger"
                    onClick={() => setDraft({ ...draft, logoDataUrl: undefined })}
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>

            <div class="field">
              <span>Authorized Seal &amp; Stamp (PNG/JPG)</span>
              <input type="file" accept="image/*" onChange={(e) => handleImageUpload('sealDataUrl', e)} />
              {draft.sealDataUrl && (
                <div class="thumb-row">
                  <img class="thumb" src={draft.sealDataUrl} alt="Seal preview" />
                  <button
                    type="button"
                    class="mini-btn danger"
                    onClick={() => setDraft({ ...draft, sealDataUrl: undefined })}
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          </div>

          <div class="btn-row" style="justify-content:flex-end;margin-top:4px;">
            <button
              type="button"
              class="mini-btn"
              onClick={() => {
                setDraft(null);
                setEditingId(null);
              }}
            >
              Cancel
            </button>
            <button type="button" class="mini-btn primary" onClick={handleSaveDraft}>
              Save Customer
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div class="section-card">
        <div class="section-head">
          <span class="section-title">Customer / Shipper Directory ({customers.length})</span>
          <button type="button" class="mini-btn primary" onClick={openNew}>
            <Icons.Plus /> Add Customer
          </button>
        </div>
        <div class="field">
          <input
            type="search"
            value={search}
            placeholder="Search customer by name or IEC/PAN number..."
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div class="empty-state">
          <div class="empty-title">No matching customers</div>
          <button type="button" class="mini-btn primary" onClick={openNew}>
            <Icons.Plus /> Add First Customer
          </button>
        </div>
      ) : (
        <div class="dir-list">
          {filtered.map((c) => {
            const isSelected = c.id === selectedCustomerId;
            return (
              <div key={c.id} class={`dir-card${isSelected ? ' selected' : ''}`}>
                <div class="dir-card-main">
                  <div class="dir-card-title">
                    {c.name}
                    {c.isSample && <span class="badge sample">Sample</span>}
                    {isSelected && <span class="badge filled">Active</span>}
                  </div>
                  <div class="dir-card-meta">
                    {c.regType}: <span class="mono">{c.regNo || 'N/A'}</span> &bull; {c.authorizedOfficial || 'No Official'} (
                    {c.contactNo || 'No Contact'})
                  </div>
                  <div class="dir-card-tags">
                    {c.logoDataUrl && <span class="badge neutral">Logo Ready</span>}
                    {c.sealDataUrl && <span class="badge neutral">Seal Ready</span>}
                  </div>
                </div>
                <div class="dir-card-actions">
                  {!isSelected && (
                    <button type="button" class="mini-btn primary" onClick={() => onSelectCustomer(c.id)}>
                      Use
                    </button>
                  )}
                  <button type="button" class="mini-btn" title="Edit" onClick={() => openEdit(c)}>
                    Edit
                  </button>
                  <ConfirmDeleteButton
                    iconOnly
                    confirmLabel="Delete?"
                    title="Delete Customer"
                    onConfirm={() => handleDelete(c)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
