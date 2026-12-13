import { describe, expect, it } from 'bun:test';
import { JSDOM } from 'jsdom';
import { SettingsSheet } from '../src/settings-ui';
import { defaultSettings } from '../src/storage';

describe('SettingsSheet', () => {
  it('renders a Trusted-Types-safe <dialog closedby="any"> slide-over drawer with live telemetry and switches', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
      url: 'https://tube.example/',
    });
    const doc = dom.window.document;
    globalThis.window = dom.window as unknown as Window & typeof globalThis;
    globalThis.document = doc;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.HTMLInputElement = dom.window.HTMLInputElement;

    const settings = defaultSettings();
    let siteEnabled = false;
    let mode = 'Disabled';
    let stats = { tracked: 0, active: 0 };

    const sheet = new SettingsSheet({
      host: 'tube.example',
      isTouch: true,
      getSettings: () => settings,
      isEnabled: () => siteEnabled,
      getModeLabel: () => mode,
      getStats: () => stats,
      onToggleSite: (v) => {
        siteEnabled = v;
        mode = v ? 'Static preview detector' : 'Disabled';
        stats = v ? { tracked: 12, active: 3 } : { tracked: 0, active: 0 };
      },
      onToggleGlobal: (v) => {
        settings.autoEnableAll = v;
      },
      onToggleHoverProbe: (v) => {
        settings.hoverProbe = v;
      },
      onChangeCap: (_touch, cap) => {
        settings.mobileCap = cap;
      },
      onToggleInspect: (v) => {
        settings.inspect = v;
      },
      buildReport: () => 'report',
    });

    sheet.open();
    const host = doc.querySelector<HTMLElement>('[data-up-host="1"]');
    expect(host).not.toBeNull();
    const shadow = host!.shadowRoot!;
    const drawer = shadow.querySelector('dialog.drawer');
    expect(drawer).not.toBeNull();
    expect(drawer?.getAttribute('closedby')).toBe('any');
    expect(shadow.querySelector('.mode-label')?.textContent).toBe('Disabled');
    expect(shadow.querySelector<HTMLElement>('.status-dot')?.dataset.active).toBe('false');

    const enableInput = shadow.querySelector<HTMLInputElement>('#up-enable')!;
    expect(enableInput.getAttribute('role')).toBe('switch');
    enableInput.checked = true;
    enableInput.dispatchEvent(new dom.window.Event('change'));
    expect(siteEnabled).toBe(true);
    expect(shadow.querySelector('.mode-label')?.textContent).toBe('Static preview detector');
    expect(shadow.querySelector<HTMLElement>('.status-dot')?.dataset.active).toBe('true');
    expect(Array.from(shadow.querySelectorAll('.telemetry-val'), (n) => n.textContent)).toEqual([
      '3',
      '12',
      'Touch',
    ]);

    const hoverInput = shadow.querySelector<HTMLInputElement>('#up-hover')!;
    expect(hoverInput.checked).toBe(true);
    hoverInput.checked = false;
    hoverInput.dispatchEvent(new dom.window.Event('change'));
    expect(settings.hoverProbe).toBe(false);

    const incBtn = shadow.querySelectorAll<HTMLButtonElement>('.step-btn')[1];
    incBtn.click();
    expect(settings.mobileCap).toBe(4);
    expect(shadow.querySelector('.cap-val')?.textContent).toBe('4');

    sheet.close();
    expect(doc.querySelector('[data-up-host="1"]')).toBeNull();
  });
});
