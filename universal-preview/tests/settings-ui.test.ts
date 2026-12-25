import { describe, expect, it } from 'bun:test';
import { JSDOM } from 'jsdom';
import { SettingsSheet } from '../src/settings-ui';
import { defaultSettings } from '../src/storage';

describe('SettingsSheet', () => {
  it('renders a Trusted-Types-safe <dialog closedby="any"> drawer with presets, switches, and live telemetry', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
      url: 'https://tube.example/',
    });
    const doc = dom.window.document;
    globalThis.window = dom.window as unknown as Window & typeof globalThis;
    globalThis.document = doc;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.HTMLInputElement = dom.window.HTMLInputElement;

    let settings = defaultSettings();
    let siteEnabled = false;
    let status = 'Off.';

    const sheet = new SettingsSheet({
      host: 'tube.example',
      isTouch: true,
      getSettings: () => settings,
      isEnabled: () => siteEnabled,
      getStatus: () => status,
      onToggleSite: (v) => {
        siteEnabled = v;
        status = v ? 'Playing 3 of 12 thumbnails.' : 'Off.';
      },
      onChange: (patch) => {
        settings = { ...settings, ...patch };
      },
      buildReport: () => 'report',
    });

    sheet.open();
    const host = doc.querySelector<HTMLElement>('[data-up-host="1"]');
    expect(host).not.toBeNull();
    const shadow = host!.shadowRoot!;
    expect(shadow.querySelector('dialog.drawer')?.getAttribute('closedby')).toBe('any');
    expect(shadow.querySelector('.status-pill')?.textContent).toBe('Off');

    const change = (id: string, checked: boolean): void => {
      const input = shadow.querySelector<HTMLInputElement>(id)!;
      expect(input.getAttribute('role')).toBe('switch');
      input.checked = checked;
      input.dispatchEvent(new dom.window.Event('change'));
    };

    change('#up-enable', true);
    expect(siteEnabled).toBe(true);
    expect(shadow.querySelector('.status-pill')?.textContent).toBe('On');
    expect(shadow.querySelector('.status-line')?.textContent).toBe('Playing 3 of 12 thumbnails.');

    change('#up-hover', false);
    expect(settings.hoverProbe).toBe(false);

    const range = shadow.querySelector<HTMLInputElement>('#up-cap')!;
    expect(range.value).toBe('3');
    range.value = '9';
    range.dispatchEvent(new dom.window.Event('input'));
    expect(settings.mobileCap).toBe(9);
    expect(settings.desktopCap).toBe(6);
    expect(shadow.querySelector('.cap-val')?.textContent).toBe('9');

    sheet.open();
    expect(doc.querySelector('[data-up-host="1"]')).toBeNull();
  });
});
