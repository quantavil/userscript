import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { STORAGE_KEYS } from '../src/domain/constants';
import { appendHistoryEntry, clearHistory, deleteHistoryEntry, loadHistory } from '../src/storage/history';
import {
  exportMastersBackup,
  loadCustomers,
  loadWeighbridges,
  parseMastersBackup,
  restoreMastersBackup,
  saveCustomers,
  saveWeighbridges,
} from '../src/storage/masters';
import { loadAuthDefaults, loadSessionBatch, saveAuthDefaults, saveSessionBatch } from '../src/storage/session';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (idx) => Array.from(map.keys())[idx] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, val) => {
      map.set(key, val);
    },
  };
}

describe('storage & backup validation', () => {
  let prevWindow: unknown;
  let prevLocal: unknown;
  let prevSession: unknown;

  beforeEach(() => {
    const win = new Window({ url: 'https://in.odexglobal.com/' });
    prevWindow = globalThis.window;
    prevLocal = globalThis.localStorage;
    prevSession = globalThis.sessionStorage;
    Object.assign(globalThis, {
      window: win,
      localStorage: createMemoryStorage(),
      sessionStorage: createMemoryStorage(),
    });
  });

  afterEach(() => {
    Object.assign(globalThis, {
      window: prevWindow,
      localStorage: prevLocal,
      sessionStorage: prevSession,
    });
  });

  it('seeds defaults once and does not re-seed after deliberate deletion', () => {
    expect(loadCustomers().length).toBe(1);
    saveCustomers([]);
    expect(loadCustomers()).toEqual([]);

    expect(loadWeighbridges().length).toBe(1);
    saveWeighbridges([]);
    expect(loadWeighbridges()).toEqual([]);
  });

  it('preserves done status and does not silently fall back missing customer IDs', () => {
    const c = loadCustomers();
    const w = loadWeighbridges();
    saveSessionBatch({
      shippingLineId: '85',
      shippingLineName: 'EVERGREEN',
      bookingNo: 'EBKG1',
      customerId: 'deleted-id',
      weighbridgeId: w[0].id,
      method: '2',
      activeIndex: 0,
      rows: [
        {
          id: 'r1',
          containerNo: 'TXGU8834456',
          containerSize: '1X40',
          containerType: 'HC',
          cargoType: 'GEN',
          cscMaxWt: '32500',
          cargoWt: '5010',
          tareWt: '3700',
          vgmWt: '8710',
          weighBridgeSlip: '57884',
          weighingDateTime: '19-11-2026 16:11',
          unNo: '',
          imdgClass: '',
          status: 'done',
        },
      ],
    });

    const loaded = loadSessionBatch(c, w);
    expect(loaded.customerId).toBe('deleted-id');
    expect(loaded.rows[0].status).toBe('done');
  });

  it('rejects bad backup versions and rolls back atomically on quota failure', () => {
    expect(() => parseMastersBackup('{"version":2,"customers":[],"weighbridges":[]}')).toThrow('Unsupported backup version');
    expect(() => parseMastersBackup('{"version":1,"customers":[{"id":"1"}],"weighbridges":[]}')).toThrow('missing a name');

    saveCustomers([
      {
        id: 'orig-cust',
        name: 'ORIGINAL SHIPPER',
        regType: 'IEC No',
        regNo: '111',
        authorizedOfficial: 'A',
        contactNo: '999',
        footerText: '',
      },
    ]);
    saveWeighbridges([{ id: 'orig-wb', regNo: 'WB1', name: 'ORIG WB', address: 'ADDR' }]);

    const validBackup = parseMastersBackup(
      JSON.stringify({
        version: 1,
        exportedAt: '2026-11-30T00:00:00.000Z',
        customers: [
          {
            id: 'new-cust',
            name: 'NEW SHIPPER',
            regType: 'IEC No',
            regNo: '222',
            authorizedOfficial: 'B',
            contactNo: '888',
            footerText: '',
          },
        ],
        weighbridges: [{ id: 'new-wb', regNo: 'WB2', name: 'NEW WB', address: 'NEW ADDR' }],
      }),
    );

    const origSetItem = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = (k: string, v: string) => {
      if (k === STORAGE_KEYS.weighbridges && v.includes('new-wb')) {
        throw new Error('QuotaExceededError');
      }
      origSetItem(k, v);
    };

    const failRes = restoreMastersBackup(validBackup);
    expect(failRes.ok).toBe(false);
    expect(loadCustomers()[0].id).toBe('orig-cust');
    expect(loadWeighbridges()[0].id).toBe('orig-wb');

    globalThis.localStorage.setItem = origSetItem;
    const okRes = restoreMastersBackup(validBackup);
    expect(okRes.ok).toBe(true);
    expect(exportMastersBackup().customers[0].id).toBe('new-cust');

    saveAuthDefaults({ name: 'KISHAN', designation: 'MGR', contactNo: '9876543210' });
    expect(loadAuthDefaults().name).toBe('KISHAN');
  });

  it('tracks history newest-first with 24-hr timestamps and supports deleting or clearing', () => {
    expect(loadHistory()).toEqual([]);

    appendHistoryEntry({
      id: 'h1',
      timestamp: '19-11-2026 04:11 PM',
      action: 'pdf-multi',
      bookingNo: 'EBKG100',
      shippingLineName: 'MSC',
      customerName: 'ACME EXPORTS',
      weighbridgeName: 'PORT WB',
      containers: ['TXGU8834456', 'MSKU1234567'],
      totalVgmKg: 18500,
      pdfFilename: 'VGM_EBKG100.pdf',
    });

    const afterSecond = appendHistoryEntry({
      id: 'h2',
      timestamp: '20-11-2026 09:30',
      action: 'fill',
      bookingNo: 'EBKG200',
      shippingLineName: 'MAERSK',
      customerName: 'ACME EXPORTS',
      weighbridgeName: 'PORT WB',
      containers: ['MSKU7654321'],
      totalVgmKg: 9200,
      attached: true,
    });

    expect(afterSecond.map((e) => e.id)).toEqual(['h2', 'h1']);
    expect(afterSecond[1].timestamp).toBe('19-11-2026 16:11');

    const afterDelete = deleteHistoryEntry('h2');
    expect(afterDelete.map((e) => e.id)).toEqual(['h1']);

    expect(clearHistory()).toEqual([]);
    expect(loadHistory()).toEqual([]);
  });
});
