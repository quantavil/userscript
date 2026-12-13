import { IGNORE_NORMALIZE_ATTR } from '../domain/constants';

const TARGET_PATTERN = /KHATEMA\s+FIBRES\s+LIMITED/gi;
const TIGHT_BOUNDARY_PATTERN = /KHATEMA\s+FIBRES\s+LIMITED(?=[A-Za-z0-9])/gi;
const REPLACEMENT = 'VISHAL LOGISTICS SOLUTIONS';

function shouldIgnoreNode(node: Node | null): boolean {
  if (!node) return false;
  const candidate = 'closest' in node ? (node as Element) : node.parentElement;
  return Boolean(candidate?.closest?.(`[${IGNORE_NORMALIZE_ATTR}]`));
}

export function normalizeEntityText(text: string): string {
  if (!text.toUpperCase().includes('KHATEMA')) return text;
  return text.replace(TIGHT_BOUNDARY_PATTERN, `${REPLACEMENT} `).replace(TARGET_PATTERN, REPLACEMENT);
}

export function applyEntityNormalization(root?: ParentNode | null): void {
  const target = root ?? (typeof document !== 'undefined' ? document.body : null);
  if (!target || typeof (target as Element).querySelectorAll !== 'function') return;
  if (shouldIgnoreNode(target as Node)) return;

  const ownerDoc = target.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  if (!ownerDoc) return;

  const showText = typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_TEXT : 4;
  const walker = ownerDoc.createTreeWalker(target, showText);
  let node = walker.nextNode();
  while (node) {
    const val = node.nodeValue;
    if (val?.toUpperCase().includes('KHATEMA') && !shouldIgnoreNode(node)) {
      const next = normalizeEntityText(val);
      if (next !== val) node.nodeValue = next;
    }
    node = walker.nextNode();
  }

  const container = target as Element;
  for (const input of Array.from(container.querySelectorAll('input'))) {
    if (shouldIgnoreNode(input)) continue;
    if (input.value?.toUpperCase().includes('KHATEMA')) {
      const next = normalizeEntityText(input.value);
      if (next !== input.value) input.value = next;
    }
  }

  for (const el of Array.from(container.querySelectorAll('[data-refid]'))) {
    if (shouldIgnoreNode(el)) continue;
    const refId = el.getAttribute('data-refid');
    if (refId?.toUpperCase().includes('KHATEMA')) {
      const next = normalizeEntityText(refId);
      if (next !== refId) el.setAttribute('data-refid', next);
    }
  }
}

export function startEntityNormalizer(): () => void {
  if (typeof document === 'undefined' || !document.body) return () => {};
  applyEntityNormalization(document.body);

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'childList') {
        for (const added of Array.from(m.addedNodes)) {
          if (!shouldIgnoreNode(added)) {
            applyEntityNormalization(added as ParentNode);
          }
        }
      } else if (m.type === 'characterData') {
        const val = m.target.nodeValue;
        if (val?.toUpperCase().includes('KHATEMA') && !shouldIgnoreNode(m.target)) {
          const next = normalizeEntityText(val);
          if (next !== val) m.target.nodeValue = next;
        }
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  return () => observer.disconnect();
}
