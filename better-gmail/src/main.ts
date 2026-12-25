import { GM_registerMenuCommand, GM_unregisterMenuCommand } from '$';
import { observeUpdates } from './core/observer';
import { enhanceConversation, setConversationEnabled } from './features/conversation';
import { registerConversationMenu } from './features/conversation-menu';
import { printExpanded } from './features/print';
import { ensurePrintButton } from './features/print-button';
import { enhanceRows } from './features/rows';
import './style.css';

const copy = async (value: string): Promise<void> => navigator.clipboard.writeText(value);
const refreshThread = (): void => {
  enhanceConversation(document);
  ensurePrintButton();
};
observeUpdates((row) => enhanceRows(row, copy), refreshThread);
enhanceRows(document, copy);
refreshThread();

if (typeof GM_registerMenuCommand === 'function') {
  if (typeof GM_unregisterMenuCommand === 'function') {
    registerConversationMenu(
      GM_registerMenuCommand,
      GM_unregisterMenuCommand,
      setConversationEnabled,
    );
  }
  GM_registerMenuCommand('Print expanded messages', () => void printExpanded(), 'p');
}
