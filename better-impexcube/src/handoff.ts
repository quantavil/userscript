/** Pass a short instruction to a tab this script opens, through `window.name`. */
export function openWithHandoff(path: string, message: string): void {
  const tab = window.open("", "_blank");
  if (!tab) return;
  tab.name = message;
  tab.location.href = path;
}

function fromSameOrigin(): boolean {
  if (!document.referrer || document.referrer.startsWith(location.origin))
    return true;
  try {
    return window.opener?.location.origin === location.origin;
  } catch {
    return false;
  }
}

/** Read and clear this tab's instruction; another origin's is ignored. */
export function takeHandoff(prefix: string): string | null {
  if (!window.name.startsWith(prefix) || !fromSameOrigin()) return null;
  const message = window.name.slice(prefix.length);
  window.name = "";
  return message;
}
