import { NAME, NAV_EVENTS } from './config';
import { mountApp } from './ui';

const app = mountApp();

// One throttled refresh for every kind of GitHub navigation and re-render.
let timer: ReturnType<typeof setTimeout> | undefined;
const schedule = () => {
  if (timer !== undefined) return;
  timer = setTimeout(() => {
    timer = undefined;
    app.refresh();
  }, 120);
};

new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
for (const event of NAV_EVENTS) window.addEventListener(event, schedule);
// Turbo events are dispatched on the document.
for (const event of NAV_EVENTS) document.addEventListener(event, schedule);

document.addEventListener(
  'keydown',
  e => {
    // `code`, not `key`: Option+Shift+F types a different character on macOS.
    if (e.code !== 'KeyF' || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.repeat) return;
    e.preventDefault();
    app.toggle();
  },
  true
);

if (typeof GM_registerMenuCommand === 'function') {
  GM_registerMenuCommand(`Open ${NAME} (Alt+Shift+F)`, app.toggle);
  GM_registerMenuCommand('Show / hide floating button', app.toggleButton);
}
