/**
 * Every control stays on screen and clear of the others, at any phone size.
 * Kinds in feed.html: video, HLS video, gallery, image, text, link; extras.html: "gif", long text.
 */
import { expect, type Page, test } from '@playwright/test';

const FEED = '/r/oddlysatisfying/';
const EXTRAS = '/r/extras/';
const SIZES = [
  [320, 480],
  [360, 400],
  [360, 640],
  [412, 760],
  [740, 340],
  [844, 390],
] as const;
const LONG = 'A very long post title that keeps going and needs more than three lines on any phone, '.repeat(2);

const inReel = (page: Page, sel: string) => page.locator('#rr-reel-host').locator(sel);

async function openReel(page: Page, url: string, prepare?: () => void) {
  // The first-run hint is a passing overlay, not a control.
  await page.addInitScript(() => localStorage.setItem('@reddit-reels/hint-seen', '1'));
  await page.goto(url);
  if (prepare) await page.evaluate(prepare);
  await page.locator('#rr-fab-host button').dispatchEvent('click');
  await expect(inReel(page, '.slide.active')).toBeVisible();
}

async function goTo(page: Page, index: number) {
  await inReel(page, '.track').evaluate((t, i) => {
    t.scrollTop = i * t.clientHeight;
  }, index);
  await expect(inReel(page, `.slide[data-index="${index}"]`)).toHaveClass(/active/);
  // "Read more" is decided on the next frame.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

/** Controls that leave the screen (or the safe area), and pairs that cover each other. */
function problems(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('#rr-reel-host')!.shadowRoot!;
    const slide = root.querySelector('.slide.active')!;
    const reel = root.querySelector<HTMLElement>('.reel')!;
    const safe = (side: string) => parseFloat(reel.style.getPropertyValue(`--safe-${side}`)) || 0;
    const controls = [
      ...root.querySelectorAll('.topbar button, .feed-name, .hud .seek'),
      ...slide.querySelectorAll(
        '.rail button, .rail span, .info, .count, .card h2, .card .body, .card .more, .card .domain, .card .thumb, .card a.cta, iframe',
      ),
    ]
      .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
      .map((el) => ({
        name: el.getAttribute('data-action') || el.className || el.tagName,
        r: el.getBoundingClientRect(),
      }))
      .filter((c) => c.r.width > 0 && c.r.height > 0);
    const out: string[] = [];
    for (const [i, a] of controls.entries()) {
      if (
        a.r.left < safe('l') - 0.5 ||
        a.r.top < safe('t') - 0.5 ||
        a.r.right > innerWidth - safe('r') + 0.5 ||
        a.r.bottom > innerHeight - safe('b') + 0.5
      ) {
        out.push(`${a.name} off screen: ${[a.r.left, a.r.top, a.r.right, a.r.bottom].map(Math.round).join()}`);
      }
      for (const b of controls.slice(i + 1)) {
        const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (x > 1 && y > 1) out.push(`${a.name} covers ${b.name} by ${Math.round(x)}x${Math.round(y)}`);
      }
    }
    return out;
  });
}

const longNames = () => {
  for (const post of document.querySelectorAll('shreddit-post')) {
    post.setAttribute('author', 'An_Unusually_Long_Name_20');
    post.setAttribute('subreddit-prefixed-name', 'r/AVeryLongCommunityName');
    post.setAttribute('score', '166200');
    post.setAttribute('nsfw', '');
  }
};

for (const [width, height] of SIZES) {
  test(`${width}x${height}: controls are on screen and apart on every kind of slide`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openReel(page, FEED, longNames);
    for (let i = 0; i < 6; i++) {
      await goTo(page, i);
      expect.soft(await problems(page), `slide ${i}`).toEqual([]);
    }
    await openReel(page, EXTRAS, longNames);
    for (let i = 0; i < 2; i++) {
      await goTo(page, i);
      expect.soft(await problems(page), `extras slide ${i}`).toEqual([]);
    }
  });
}

test('an opened long title grows without reaching the top bar or the rail', async ({ page }) => {
  await page.addInitScript((title) => ((window as any).longTitle = title), LONG);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await openReel(page, FEED, () =>
      document.querySelector('shreddit-post')!.setAttribute('post-title', (window as any).longTitle),
    );
    await inReel(page, '.slide.active .title').dispatchEvent('click');
    await expect(inReel(page, '.slide.active .title')).toHaveClass(/open/);
    expect.soft(await problems(page), `${width}x${height}`).toEqual([]);
  }
});

test('notches and the gesture bar are respected', async ({ page }) => {
  for (const [width, height, t, r, b, l] of [
    [412, 760, 40, 0, 34, 0],
    [844, 390, 0, 47, 21, 47],
  ]) {
    await page.setViewportSize({ width, height });
    await openReel(page, FEED, longNames);
    // env(safe-area-inset-*) is zero in tests: feed the properties that read it.
    await inReel(page, '.reel').evaluate(
      (el: HTMLElement, px) => {
        for (const [side, value] of Object.entries(px)) el.style.setProperty(`--safe-${side}`, `${value}px`);
      },
      { t, r, b, l },
    );
    for (let i = 0; i < 6; i++) {
      await goTo(page, i);
      expect.soft(await problems(page), `${width}x${height} slide ${i}`).toEqual([]);
    }
  }
});

test('embedded players are not covered: their own buttons stay reachable', async ({ page }) => {
  await page.route(/youtube-nocookie\.com|redgifs\.com/, (route) =>
    route.request().url().includes('api.') ? route.abort() : route.fulfill({ body: '', contentType: 'text/html' }),
  );
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await openReel(page, EXTRAS, () => {
      const [gif, text] = document.querySelectorAll('shreddit-post');
      for (const post of [gif, text]) post.setAttribute('post-title', 'A long embed title '.repeat(12));
      gif.setAttribute('content-href', 'https://www.redgifs.com/watch/blockedapi');
      text.setAttribute('content-href', 'https://youtu.be/dQw4w9WgXcQ');
    });
    for (let i = 0; i < 2; i++) {
      await goTo(page, i);
      await expect(inReel(page, '.slide.active iframe')).toBeVisible();
      expect.soft(await problems(page), `${width}x${height} embed ${i}`).toEqual([]);
    }
  }
});

test('"Read more" follows the screen size', async ({ page }) => {
  await page.setViewportSize({ width: 880, height: 3000 });
  await openReel(page, EXTRAS);
  await goTo(page, 1);
  const card = inReel(page, '.slide.active .card');
  await expect(card).not.toHaveClass(/overflowing/);
  await page.setViewportSize({ width: 360, height: 400 });
  await expect(card).toHaveClass(/overflowing/);
  await expect(card.locator('.more')).toBeVisible();
});

// Playwright has no browser toolbar. A track that exactly fills the screen lets Android move it
// on every swipe, which resized the slides mid-swipe: keep the track short of that.
test('the track does not fill the whole screen', async ({ page }) => {
  await openReel(page, FEED);
  expect(await inReel(page, '.track').evaluate((t) => innerHeight - t.clientHeight)).toBeGreaterThan(0);
});
