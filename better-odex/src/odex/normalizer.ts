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

function normalizeTextNode(node: Node): void {
  const val = node.nodeValue;
  if (val?.toUpperCase().includes('KHATEMA') && !shouldIgnoreNode(node)) {
    const next = normalizeEntityText(val);
    if (next !== val) node.nodeValue = next;
  }
}

function normalizeRefIdAttr(el: Element): void {
  if (shouldIgnoreNode(el)) return;
  const refId = el.getAttribute('data-refid');
  if (refId?.toUpperCase().includes('KHATEMA')) {
    const next = normalizeEntityText(refId);
    if (next !== refId) el.setAttribute('data-refid', next);
  }
}

function applyEntityNormalization(root?: ParentNode | null): void {
  const target = root ?? (typeof document !== 'undefined' ? document.body : null);
  if (!target) return;
  if (shouldIgnoreNode(target as Node)) return;

  if ((target as Node).nodeType === 3) {
    normalizeTextNode(target as Node);
    return;
  }
  if (typeof (target as Element).querySelectorAll !== 'function') return;

  const ownerDoc = target.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  if (!ownerDoc) return;

  const showText = typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_TEXT : 4;
  const walker = ownerDoc.createTreeWalker(target, showText);
  let node = walker.nextNode();
  while (node) {
    normalizeTextNode(node);
    node = walker.nextNode();
  }

  const container = target as Element;
  if (container.tagName === 'INPUT') {
    const input = container as HTMLInputElement;
    if (input.value?.toUpperCase().includes('KHATEMA')) {
      const next = normalizeEntityText(input.value);
      if (next !== input.value) input.value = next;
    }
  }
  for (const input of Array.from(container.querySelectorAll('input'))) {
    if (shouldIgnoreNode(input)) continue;
    if (input.value?.toUpperCase().includes('KHATEMA')) {
      const next = normalizeEntityText(input.value);
      if (next !== input.value) input.value = next;
    }
  }

  if (container.hasAttribute?.('data-refid')) {
    normalizeRefIdAttr(container);
  }
  for (const el of Array.from(container.querySelectorAll('[data-refid]'))) {
    normalizeRefIdAttr(el);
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
        normalizeTextNode(m.target);
      } else if (m.type === 'attributes' && m.target.nodeType === 1) {
        normalizeRefIdAttr(m.target as Element);
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['data-refid'],
  });

  return () => observer.disconnect();
}
