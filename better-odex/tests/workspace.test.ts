import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { h, render } from 'preact';
import { STORAGE_KEYS } from '../src/domain/constants';
import type { VgmBatch } from '../src/domain/types';
import { WorkspacePanel } from '../src/ui/WorkspacePanel';
import { createMockOdexNewVgmDom } from './fixtures/odexDom';

const ROW = {
  containerSize: '1X20',
  containerType: 'GPC',
  cargoType: 'GEN',
  cscMaxWt: '30480',
  cargoWt: '',
  tareWt: '',
  weighBridgeSlip: '',
  weighingDateTime: '12-12-2026 09:45',
  unNo: '',
  imdgClass: '',
};

const SAVED_BATCH: VgmBatch = {
  shippingLineId: '12',
  shippingLineName: 'MSC',
  bookingNo: 'EBKG195',
  customerId: 'c1',
  weighbridgeId: 'w1',
  method: '1',
  activeIndex: 0,
  rows: [{ id: 'a', containerNo: 'BMOU2850772', vgmWt: '23750', status: 'filled', ...ROW }],
};

const GLOBAL_KEYS = ['window', 'document', 'localStorage', 'sessionStorage', 'MutationObserver'] as const;
let saved: Partial<Record<(typeof GLOBAL_KEYS)[number], unknown>> = {};

function install(encVgmId: string) {
  const { win, doc } = createMockOdexNewVgmDom({ encVgmId });
  const g = globalThis as Record<string, unknown>;
  saved = Object.fromEntries(GLOBAL_KEYS.map((k) => [k, g[k]]));
  g.window = win;
  g.document = doc;
  g.localStorage = win.localStorage;
  g.sessionStorage = win.sessionStorage;
  g.MutationObserver = win.MutationObserver;
  win.sessionStorage.setItem(STORAGE_KEYS.sessionBatch, JSON.stringify(SAVED_BATCH));
  const assigned: string[] = [];
  (win.location as unknown as { assign: (url: string) => void }).assign = (url) => {
    assigned.push(url);
  };
  doc.body.insertAdjacentHTML('beforeend', '<div id="mount"></div>');
  const mount = doc.getElementById('mount') as Element;
  render(h(WorkspacePanel, { open: true, onClose: () => {} }), mount);
  return { win, doc, mount, assigned };
}

describe('Workspace: new container (+) and import button', () => {
  beforeEach(() => {
    saved = {};
  });
  afterEach(() => {
    Object.assign(globalThis, saved);
  });

  it('+ adds a blank active row and opens a blank ODeX form when a saved VGM is showing', async () => {
    const { win, mount, assigned } = install('SAVED_1');
    (mount.querySelector('button[aria-label="New container"]') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 20));

    const stored = JSON.parse(win.sessionStorage.getItem(STORAGE_KEYS.sessionBatch) ?? '{}') as VgmBatch;
    expect(stored.rows).toHaveLength(2);
    expect(stored.activeIndex).toBe(1);
    expect(stored.rows[1]).toMatchObject({ containerNo: '', vgmWt: '', status: 'pending' });
    expect(assigned).toEqual(['/newPyrVGM.do']);
    render(null, mount);
  });

  it('+ does not leave the page while the ODeX form is still unsaved', async () => {
    const { mount, assigned } = install('');
    (mount.querySelector('button[aria-label="New container"]') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 20));
    expect(assigned).toEqual([]);
    render(null, mount);
  });

  it('shows an icon-only Import button at the end of the export row and no Done & New button', () => {
    const { mount } = install('');
    const row = mount.querySelector('.footer-grid') as Element;
    const buttons = row.querySelectorAll('button');
    const last = buttons[buttons.length - 1] as HTMLElement;
    expect(last.classList.contains('btn-import')).toBe(true);
    expect(last.textContent?.trim()).toBe('');
    expect(last.querySelector('svg')).not.toBeNull();
    expect(mount.textContent).not.toContain('Done & New');
    render(null, mount);
  });
});
