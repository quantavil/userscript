import { SAMPLE_CUSTOMER, SAMPLE_WEIGHBRIDGE, STORAGE_KEYS } from '../domain/constants';
import type { CustomerRecord, MastersBackupPayload, WeighbridgeRecord } from '../domain/types';

export interface StorageWriteResult {
  ok: boolean;
  error?: string;
}

function readJson<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(storage: Storage, key: string, value: unknown): StorageWriteResult {
  try {
    storage.setItem(key, JSON.stringify(value));
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Browser storage quota exceeded.';
    return { ok: false, error: msg };
  }
}

export function loadCustomers(): CustomerRecord[] {
  const initialized = localStorage.getItem(STORAGE_KEYS.customersInitialized);
  const existing = readJson<CustomerRecord[]>(localStorage, STORAGE_KEYS.customers, []);
  if (!initialized) {
    const seeded = existing.length > 0 ? existing : [{ ...SAMPLE_CUSTOMER }];
    writeJson(localStorage, STORAGE_KEYS.customers, seeded);
    localStorage.setItem(STORAGE_KEYS.customersInitialized, '1');
    return seeded;
  }
  return Array.isArray(existing) ? existing : [];
}

export function saveCustomers(customers: CustomerRecord[]): StorageWriteResult {
  try {
    localStorage.setItem(STORAGE_KEYS.customersInitialized, '1');
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Browser storage quota exceeded.' };
  }
  return writeJson(localStorage, STORAGE_KEYS.customers, customers);
}

export function loadWeighbridges(): WeighbridgeRecord[] {
  const initialized = localStorage.getItem(STORAGE_KEYS.weighbridgesInitialized);
  const existing = readJson<WeighbridgeRecord[]>(localStorage, STORAGE_KEYS.weighbridges, []);
  if (!initialized) {
    const seeded = existing.length > 0 ? existing : [{ ...SAMPLE_WEIGHBRIDGE }];
    writeJson(localStorage, STORAGE_KEYS.weighbridges, seeded);
    localStorage.setItem(STORAGE_KEYS.weighbridgesInitialized, '1');
    return seeded;
  }
  return Array.isArray(existing) ? existing : [];
}

export function saveWeighbridges(weighbridges: WeighbridgeRecord[]): StorageWriteResult {
  try {
    localStorage.setItem(STORAGE_KEYS.weighbridgesInitialized, '1');
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Browser storage quota exceeded.' };
  }
  return writeJson(localStorage, STORAGE_KEYS.weighbridges, weighbridges);
}

export function exportMastersBackup(): MastersBackupPayload {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    customers: loadCustomers(),
    weighbridges: loadWeighbridges(),
  };
}

function isSafeImageDataUrl(val: unknown): val is string | undefined {
  if (val === undefined || val === '') return true;
  return typeof val === 'string' && /^data:image\/[a-zA-Z0-9+.-]+;base64,/i.test(val);
}

function validateCustomerRecord(item: unknown, idx: number): CustomerRecord {
  if (!item || typeof item !== 'object') {
    throw new Error(`Invalid customer entry at index ${idx}.`);
  }
  const rec = item as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !rec.id.trim()) {
    throw new Error(`Customer entry #${idx + 1} is missing an id.`);
  }
  if (typeof rec.name !== 'string' || !rec.name.trim()) {
    throw new Error(`Customer entry #${idx + 1} is missing a name.`);
  }
  if (!isSafeImageDataUrl(rec.logoDataUrl) || !isSafeImageDataUrl(rec.sealDataUrl)) {
    throw new Error(`Customer "${rec.name}" has an invalid image data URL.`);
  }
  return {
    id: rec.id.trim(),
    name: rec.name.trim(),
    regType: typeof rec.regType === 'string' && rec.regType.trim() ? rec.regType.trim() : 'IEC No',
    regNo: typeof rec.regNo === 'string' ? rec.regNo.trim() : '',
    authorizedOfficial: typeof rec.authorizedOfficial === 'string' ? rec.authorizedOfficial.trim() : '',
    contactNo: typeof rec.contactNo === 'string' ? rec.contactNo.trim() : '',
    footerText: typeof rec.footerText === 'string' ? rec.footerText : '',
    logoDataUrl: rec.logoDataUrl || undefined,
    sealDataUrl: rec.sealDataUrl || undefined,
    isSample: rec.isSample === true ? true : undefined,
  };
}

function validateWeighbridgeRecord(item: unknown, idx: number): WeighbridgeRecord {
  if (!item || typeof item !== 'object') {
    throw new Error(`Invalid weighbridge entry at index ${idx}.`);
  }
  const rec = item as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !rec.id.trim()) {
    throw new Error(`Weighbridge entry #${idx + 1} is missing an id.`);
  }
  if (typeof rec.name !== 'string' || !rec.name.trim()) {
    throw new Error(`Weighbridge entry #${idx + 1} is missing a name.`);
  }
  return {
    id: rec.id.trim(),
    regNo: typeof rec.regNo === 'string' ? rec.regNo.trim() : '',
    name: rec.name.trim(),
    address: typeof rec.address === 'string' ? rec.address.trim() : '',
    isSample: rec.isSample === true ? true : undefined,
  };
}

export function parseMastersBackup(jsonText: string): MastersBackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup structure.');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error(`Unsupported backup version: ${String(obj.version ?? 'missing')}. Expected version 1.`);
  }
  if (!Array.isArray(obj.customers) || !Array.isArray(obj.weighbridges)) {
    throw new Error('Backup must contain "customers" and "weighbridges" arrays.');
  }

  return {
    version: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    customers: obj.customers.map(validateCustomerRecord),
    weighbridges: obj.weighbridges.map(validateWeighbridgeRecord),
  };
}

/** Writes both customers and weighbridges atomically, rolling back on quota or storage failures. */
export function restoreMastersBackup(payload: MastersBackupPayload): StorageWriteResult {
  const prevCustomers = localStorage.getItem(STORAGE_KEYS.customers);
  const prevCustInit = localStorage.getItem(STORAGE_KEYS.customersInitialized);
  const prevWeighbridges = localStorage.getItem(STORAGE_KEYS.weighbridges);
  const prevWbInit = localStorage.getItem(STORAGE_KEYS.weighbridgesInitialized);

  const custRes = saveCustomers(payload.customers);
  if (!custRes.ok) {
    return custRes;
  }

  const wbRes = saveWeighbridges(payload.weighbridges);
  if (!wbRes.ok) {
    // Roll back previous customers + init flags so state cannot split across masters.
    if (prevCustomers === null) localStorage.removeItem(STORAGE_KEYS.customers);
    else localStorage.setItem(STORAGE_KEYS.customers, prevCustomers);

    if (prevCustInit === null) localStorage.removeItem(STORAGE_KEYS.customersInitialized);
    else localStorage.setItem(STORAGE_KEYS.customersInitialized, prevCustInit);

    if (prevWeighbridges === null) localStorage.removeItem(STORAGE_KEYS.weighbridges);
    else localStorage.setItem(STORAGE_KEYS.weighbridges, prevWeighbridges);

    if (prevWbInit === null) localStorage.removeItem(STORAGE_KEYS.weighbridgesInitialized);
    else localStorage.setItem(STORAGE_KEYS.weighbridgesInitialized, prevWbInit);

    return { ok: false, error: wbRes.error || 'Failed to save weighbridges; restore rolled back.' };
  }

  return { ok: true };
}
