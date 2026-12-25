import { selectors } from '../selectors';

const sections = '.gmail_signature, .gmail_quote';
const controls = new WeakMap<Element, HTMLButtonElement>();
let enabled = true;

// Whether the sender wrote anything outside signatures and quotes, after `from` if given.
function hasOwnText(body: HTMLElement, from?: Node): boolean {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  if (from) walker.currentNode = from;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.textContent?.trim() && !node.parentElement?.closest(`${sections}, .bgm-reveal`))
      return true;
  }
  return false;
}

// A forwarded message is the content being sent, not repeated history.
function isForward(section: Element): boolean {
  return /^\s*-{5,}/.test(section.querySelector(':scope > .gmail_attr')?.textContent ?? '');
}

// Gmail trims some quotes itself; a second control inside its hidden block is useless.
function hiddenByGmail(section: HTMLElement, body: HTMLElement): boolean {
  for (let node = section.parentElement; node && node !== body; node = node.parentElement) {
    if (node.hidden || getComputedStyle(node).display === 'none') return true;
  }
  return false;
}

function enhanceBody(body: HTMLElement): void {
  if (!body.closest(selectors.thread)) return;
  const candidates = body.querySelectorAll<HTMLElement>(sections);
  if (!candidates.length || !hasOwnText(body)) return;
  for (const section of candidates) {
    if (section.parentElement?.closest(sections)) continue;
    const existing = controls.get(section);
    if (existing?.isConnected) continue;
    if (section.hidden && !existing) continue;
    const quote = section.matches('.gmail_quote');
    // Text below a quote means an inline reply, which needs the quote for context.
    if (quote && (isForward(section) || hasOwnText(body, section))) continue;
    if (hiddenByGmail(section, body)) continue;
    const kind = quote ? 'quoted text' : 'signature';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bgm-reveal';
    button.textContent = `Show ${kind}`;
    button.setAttribute('aria-expanded', 'false');
    section.classList.add('bgm-collapsed-section');
    section.hidden = true;
    section.before(button);
    controls.set(section, button);
    button.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      section.hidden = !section.hidden;
      button.setAttribute('aria-expanded', String(!section.hidden));
      button.textContent = `${section.hidden ? 'Show' : 'Hide'} ${kind}`;
    });
  }
}

export function enhanceConversation(root: ParentNode): void {
  if (!enabled) {
    restoreConversation(root);
    return;
  }
  for (const body of root.querySelectorAll<HTMLElement>(selectors.messageBody)) enhanceBody(body);
}

export function setConversationEnabled(value: boolean): void {
  if (enabled === value) return;
  enabled = value;
  if (enabled) enhanceConversation(document);
  else restoreConversation(document);
}

function restoreConversation(root: ParentNode): void {
  for (const section of root.querySelectorAll<HTMLElement>('.bgm-collapsed-section')) {
    const button = controls.get(section);
    if (!button) continue;
    section.hidden = false;
    section.classList.remove('bgm-collapsed-section');
    button.remove();
    controls.delete(section);
  }
}
