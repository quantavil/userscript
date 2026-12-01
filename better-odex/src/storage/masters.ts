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

function safeGetItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeRestoreItem(key: string, prev: string | null): void {
  try {
    if (prev === null) localStorage.removeItem(key);
    else localStorage.setItem(key, prev);
  } catch {
    // Best-effort rollback under quota pressure.
  }
}

function loadMasterList<T>(
  dataKey: string,
  initKey: string,
  sample: T,
  validate: (item: unknown, idx: number) => T,
): T[] {
  const initialized = safeGetItem(initKey);
  const rawList = readJson<unknown[]>(localStorage, dataKey, []);
  const existing = Array.isArray(rawList)
    ? rawList.flatMap((item, idx) => {
        try {
          return [validate(item, idx)];
        } catch {
          return [];
        }
      })
    : [];

  if (!initialized) {
    const seeded = existing.length > 0 ? existing : [{ ...sample }];
    const writeRes = writeJson(localStorage, dataKey, seeded);
    if (writeRes.ok) {
      try {
        localStorage.setItem(initKey, '1');
      } catch {
        // Ignore init flag failure when storage is restricted.
      }
    }
    return seeded;
  }
  return existing;
}

function saveMasterList<T>(dataKey: string, initKey: string, items: T[]): StorageWriteResult {
  const res = writeJson(localStorage, dataKey, items);
  if (!res.ok) return res;
  try {
    localStorage.setItem(initKey, '1');
  } catch {
    // Non-fatal once data itself is persisted.
  }
  return res;
}

export function loadCustomers(): CustomerRecord[] {
  return loadMasterList(
    STORAGE_KEYS.customers,
    STORAGE_KEYS.customersInitialized,
    SAMPLE_CUSTOMER,
    validateCustomerRecord,
  );
}

export function saveCustomers(customers: CustomerRecord[]): StorageWriteResult {
  return saveMasterList(STORAGE_KEYS.customers, STORAGE_KEYS.customersInitialized, customers);
}

export function loadWeighbridges(): WeighbridgeRecord[] {
  return loadMasterList(
    STORAGE_KEYS.weighbridges,
    STORAGE_KEYS.weighbridgesInitialized,
    SAMPLE_WEIGHBRIDGE,
    validateWeighbridgeRecord,
  );
}

export function saveWeighbridges(weighbridges: WeighbridgeRecord[]): StorageWriteResult {
  return saveMasterList(STORAGE_KEYS.weighbridges, STORAGE_KEYS.weighbridgesInitialized, weighbridges);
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
  return typeof val === 'string' && /^data:image\/(png|jpe?g|gif|bmp);base64,[A-Za-z0-9+/=]+$/i.test(val);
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

/** Writes customers and weighbridges with best-effort rollback on storage failures. */
export function restoreMastersBackup(payload: MastersBackupPayload): StorageWriteResult {
  const prevCustomers = safeGetItem(STORAGE_KEYS.customers);
  const prevCustInit = safeGetItem(STORAGE_KEYS.customersInitialized);
  const prevWeighbridges = safeGetItem(STORAGE_KEYS.weighbridges);
  const prevWbInit = safeGetItem(STORAGE_KEYS.weighbridgesInitialized);

  const custRes = saveCustomers(payload.customers);
  if (!custRes.ok) {
    safeRestoreItem(STORAGE_KEYS.customers, prevCustomers);
    safeRestoreItem(STORAGE_KEYS.customersInitialized, prevCustInit);
    return custRes;
  }

  const wbRes = saveWeighbridges(payload.weighbridges);
  if (!wbRes.ok) {
    // Roll back previous customers + init flags so state cannot split across masters.
    safeRestoreItem(STORAGE_KEYS.customers, prevCustomers);
    safeRestoreItem(STORAGE_KEYS.customersInitialized, prevCustInit);
    safeRestoreItem(STORAGE_KEYS.weighbridges, prevWeighbridges);
    safeRestoreItem(STORAGE_KEYS.weighbridgesInitialized, prevWbInit);

    return { ok: false, error: wbRes.error || 'Failed to save weighbridges; restore rolled back.' };
  }

  return { ok: true };
}
