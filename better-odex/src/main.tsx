import { render } from 'preact';
import { APP_HOST_ID } from './domain/constants';
import { startEntityNormalizer } from './odex/normalizer';
import { startPromoPopupBlocker } from './odex/promoPopup';
import { injectPageStyles } from './styles/pageStyles';
import { App } from './ui/App';

function mountBetterOdex(): void {
  if (typeof document === 'undefined' || !document.body) return;
  if (document.getElementById(APP_HOST_ID)) return;

  injectPageStyles();
  startPromoPopupBlocker();
  startEntityNormalizer();

  const host = document.createElement('div');
  host.id = APP_HOST_ID;
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });
  render(<App />, shadow);
}

if (typeof document !== 'undefined' && !document.body) {
  document.addEventListener('DOMContentLoaded', mountBetterOdex, { once: true });
} else {
  mountBetterOdex();
}
