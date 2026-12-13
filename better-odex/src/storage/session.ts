import { createEmptyRow, normalizeBatchState } from '../domain/batch';
import { STORAGE_KEYS } from '../domain/constants';
import type { AuthPersonDefaults, CustomerRecord, VgmBatch, WeighbridgeRecord } from '../domain/types';

export function loadAuthDefaults(domFallback?: AuthPersonDefaults): AuthPersonDefaults {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.authDefaults);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AuthPersonDefaults>;
      return {
        name: parsed.name ?? '',
        designation: parsed.designation ?? '',
        contactNo: parsed.contactNo ?? '',
      };
    }
  } catch {
    // Fall back to DOM defaults.
  }
  return domFallback ?? { name: '', designation: '', contactNo: '' };
}

export function saveAuthDefaults(defaults: AuthPersonDefaults): void {
  try {
    localStorage.setItem(STORAGE_KEYS.authDefaults, JSON.stringify(defaults));
  } catch {
    // Ignore storage failures.
  }
}

export function loadSessionBatch(
  customers: CustomerRecord[],
  weighbridges: WeighbridgeRecord[],
): VgmBatch {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEYS.sessionBatch);
    if (raw) {
      return normalizeBatchState(JSON.parse(raw) as Partial<VgmBatch>);
    }
  } catch {
    // Ignore corrupted sessionStorage.
  }

  return {
    shippingLineId: '',
    shippingLineName: '',
    bookingNo: '',
    customerId: customers[0]?.id ?? '',
    weighbridgeId: weighbridges[0]?.id ?? '',
    method: '1',
    activeIndex: 0,
    rows: [createEmptyRow()],
  };
}

export function saveSessionBatch(batch: VgmBatch): void {
  try {
    sessionStorage.setItem(STORAGE_KEYS.sessionBatch, JSON.stringify(batch));
  } catch {
    // Ignore storage failures.
  }
}

export function loadPanelExpanded(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.panelExpanded) === '1';
  } catch {
    return false;
  }
}

export function savePanelExpanded(expanded: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEYS.panelExpanded, expanded ? '1' : '0');
  } catch {
    // Ignore storage failures.
  }
}
