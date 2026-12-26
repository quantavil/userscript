/** Sound is on unless the user turned it off. Media requests are left pending: nothing decodes here anyway. */
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const FEED = '/r/oddlysatisfying/';
const inReel = (page: Page, sel: string) => page.locator('#rr-reel-host').locator(sel);
const muted = (page: Page) => inReel(page, 'video').evaluate((v: HTMLVideoElement) => v.muted);

async function openReel(page: Page, url = FEED) {
  await page.goto(url);
  await page.locator('#rr-fab-host button').dispatchEvent('click');
  await expect(inReel(page, '.slide.active')).toBeVisible();
}

async function goTo(page: Page, index: number) {
  await inReel(page, '.track').evaluate((t, i) => {
    t.scrollTop = i * t.clientHeight;
  }, index);
  await expect(inReel(page, `.slide[data-index="${index}"]`)).toHaveClass(/active/);
}

test.beforeEach(async ({ page }) => {
  await page.route(/(packaged-media|v|preview)\.redd\.it\/.*(\.mp4|HLS|\.m3u8|format=mp4)/, () => {});
});

test('a fresh install plays with sound, slide after slide', async ({ page }) => {
  await openReel(page);
  await expect(inReel(page, '[data-action="sound"]')).toHaveAttribute('aria-label', 'Mute');
  expect(await muted(page)).toBe(false);
  await goTo(page, 1);
  expect(await muted(page)).toBe(false);
});

test('a mute the user chose stays, across slides and reopening', async ({ page }) => {
  await openReel(page);
  await inReel(page, '[data-action="sound"]').click();
  expect(await muted(page)).toBe(true);
  await goTo(page, 1);
  expect(await muted(page)).toBe(true);
  await openReel(page);
  expect(await muted(page)).toBe(true);
  await expect(inReel(page, '.unmute-hint')).toBeHidden();
});

test('if the browser refuses sound, one tap brings it back for the following slides too', async ({ page }) => {
  await page.addInitScript(() => {
    let tapped = false;
    addEventListener('pointerdown', () => (tapped = true), true);
    HTMLMediaElement.prototype.play = function () {
      return tapped || this.muted
        ? Promise.resolve()
        : Promise.reject(new DOMException('no gesture', 'NotAllowedError'));
    };
  });
  await openReel(page);
  await expect(inReel(page, '.unmute-hint')).toBeVisible();
  expect(await muted(page)).toBe(true);
  await page.mouse.click(150, 300);
  await expect(inReel(page, '.unmute-hint')).toBeHidden();
  expect(await muted(page)).toBe(false);
  await goTo(page, 1);
  expect(await muted(page)).toBe(false);
  await expect(inReel(page, '.unmute-hint')).toBeHidden();
});

test('RedGifs plays its file in our player, with sound (userscript manager request stubbed)', async ({ page }) => {
  // A one-second WebM with an audio track stands in for the file, so the player really decodes it.
  await page.addInitScript(
    (file) => {
      const tone = Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
      (window as any).GM_xmlhttpRequest = (d: any) => {
        const gif = { urls: { hd: 'https://media.redgifs.com/X.mp4', sd: 'https://media.redgifs.com/X-mobile.mp4' } };
        const response =
          d.responseType === 'blob'
            ? new Blob([tone], { type: 'video/webm' })
            : d.url.endsWith('/auth/temporary')
              ? { token: 'a.b.c' }
              : { gif };
        setTimeout(() => d.onload({ status: 200, response }), 20);
        return { abort() {} };
      };
    },
    readFileSync(new URL('./fixtures/tone.webm', import.meta.url), 'base64'),
  );
  await page.goto(FEED);
  await page.evaluate(() =>
    document.querySelector('shreddit-post')!.setAttribute('content-href', 'https://www.redgifs.com/watch/stubbed'),
  );
  await page.locator('#rr-fab-host button').dispatchEvent('click');
  await expect.poll(() => inReel(page, 'video').evaluate((v: HTMLVideoElement) => v.src)).toMatch(/^blob:/);
  expect(await muted(page)).toBe(false);
  await expect.poll(() => inReel(page, 'video').evaluate((v: any) => v.webkitAudioDecodedByteCount)).toBeGreaterThan(0);
  await expect(inReel(page, 'iframe')).toHaveCount(0);
});

test('the RedGifs iframe fallback says how to get sound, and is gone on the end slide', async ({ page }) => {
  await page.route(/redgifs\.com/, (route) =>
    route.request().url().includes('api.') ? route.abort() : route.fulfill({ body: '', contentType: 'text/html' }),
  );
  await page.goto('/r/extras/');
  await page.evaluate(() =>
    document.querySelectorAll('shreddit-post')[1].setAttribute('content-href', 'https://redgifs.com/watch/blockedapi'),
  );
  await page.locator('#rr-fab-host button').dispatchEvent('click');
  await goTo(page, 1);
  await expect(inReel(page, 'iframe.rg-fallback')).toHaveCount(1);
  await expect(inReel(page, '.toast')).toContainText('speaker');
  await inReel(page, '.track').evaluate((t) => (t.scrollTop = t.scrollHeight));
  await expect(inReel(page, '.slide.active')).toHaveCount(0);
  await expect(inReel(page, 'iframe')).toHaveCount(0);
});
