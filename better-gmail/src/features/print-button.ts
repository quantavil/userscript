import { selectors } from '../selectors';
import { printExpanded } from './print';

const className = 'bgm-print-button';

export function ensurePrintButton(root: Document = document): void {
  const subject = root.querySelector<HTMLElement>(selectors.threadSubject);
  if (!subject) return;
  // Sit with Gmail's own print icon; fall back to the subject until that bar exists.
  const header = subject.closest(selectors.threadHeader) ?? subject.parentElement;
  const actions = header?.querySelector(selectors.threadActions);
  const existing = header?.querySelector(`.${className}`);
  if (existing) {
    if (actions && existing.parentElement !== actions) actions.prepend(existing);
    return;
  }

  const button = root.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = 'Print open';
  button.title = 'Print expanded messages';
  button.setAttribute('aria-label', 'Print expanded messages');
  button.addEventListener('mousedown', (event) => event.stopPropagation());
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    void printExpanded(root);
  });
  if (actions) actions.prepend(button);
  else subject.after(button);
}
