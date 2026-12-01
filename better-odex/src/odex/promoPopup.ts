import { PROMO_MODAL_CONTENT_SELECTOR } from '../domain/constants';

const OPEN_MODAL_SELECTOR = '.modal.in, .modal.show, .modal[style*="display: block"], .modal[style*="display:block"]';

function clearBootstrapBackdrop(doc: Document): void {
  if (doc.querySelector(OPEN_MODAL_SELECTOR)) return;
  for (const backdrop of Array.from(doc.querySelectorAll('.modal-backdrop'))) {
    backdrop.remove();
  }
  doc.body?.classList.remove('modal-open');
  if (doc.body?.style.paddingRight) {
    doc.body.style.paddingRight = '';
  }
}

export function dismissPromoPopups(doc: Document = document): boolean {
  const matches = Array.from(doc.querySelectorAll(PROMO_MODAL_CONTENT_SELECTOR));
  if (matches.length === 0) return false;

  let removed = false;
  for (const match of matches) {
    const modal = match.closest('.modal') ?? match.closest('.modal-content');
    if (modal) {
      modal.remove();
      removed = true;
    }
  }

  if (removed) {
    clearBootstrapBackdrop(doc);
  }
  return removed;
}

export function startPromoPopupBlocker(doc: Document = document): () => void {
  if (!doc.body) return () => {};

  let lastDismissedAt = 0;
  if (dismissPromoPopups(doc)) {
    lastDismissedAt = Date.now();
  }

  const observer = new MutationObserver((mutations) => {
    let checkPromo = false;
    let checkOrphanBackdrop = false;

    for (const m of mutations) {
      if (m.type === 'childList') {
        for (const node of Array.from(m.addedNodes)) {
          if (node.nodeType !== 1) continue;
          const el = node as Element;
          if (el.classList?.contains('modal-backdrop')) {
            checkOrphanBackdrop = true;
          } else {
            checkPromo = true;
          }
        }
      } else if (m.type === 'attributes') {
        const el = m.target as Element;
        if (el.classList?.contains('modal')) {
          checkPromo = true;
        } else if (el === doc.body) {
          checkOrphanBackdrop = true;
        }
      }
    }

    if (checkPromo && dismissPromoPopups(doc)) {
      lastDismissedAt = Date.now();
    } else if (checkOrphanBackdrop && Date.now() - lastDismissedAt < 1000) {
      clearBootstrapBackdrop(doc);
    }
  });

  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
  });

  return () => observer.disconnect();
}
