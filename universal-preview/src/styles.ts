const HOST_CSS = `
.up-wrap-pos {
  position: relative !important;
}

.up-wrap-block {
  display: block !important;
}

.up-video {
  position: absolute !important;
  inset: 0 !important;
  width: 100% !important;
  height: 100% !important;
  object-fit: cover !important;
  border-radius: inherit !important;
  pointer-events: none !important;
  z-index: 1 !important;
  opacity: 0;
  transition: opacity 0.18s ease;
  background: transparent !important;
}

.up-playing > .up-video {
  opacity: 1 !important;
}

.up-existing-playing {
  display: block !important;
  opacity: 1 !important;
  visibility: visible !important;
}

[data-up-inspect="true"] [data-up-diag] {
  outline: 2px solid #f59e0b !important;
  outline-offset: -2px !important;
}

[data-up-inspect="true"] [data-up-diag="OK"],
[data-up-inspect="true"] [data-up-diag="HOVER"] {
  outline-color: #22c55e !important;
}

[data-up-inspect="true"] [data-up-diag="CSP"],
[data-up-inspect="true"] [data-up-diag="ERR"],
[data-up-inspect="true"] [data-up-diag="AUTOPLAY"] {
  outline-color: #ef4444 !important;
}

[data-up-inspect="true"] [data-up-diag]::after {
  content: attr(data-up-diag);
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 20;
  padding: 2px 5px;
  border-radius: 4px;
  background: rgba(15, 17, 21, 0.88);
  color: #f8fafc;
  font: 700 10px/1.2 ui-monospace, SFMono-Regular, monospace;
  pointer-events: none;
}

/* Zero specificity: anchors the tag on static boxes without moving positioned ones. */
:where([data-up-inspect="true"] [data-up-diag]) {
  position: relative;
}

@media (prefers-reduced-motion: reduce) {
  .up-video {
    transition: none !important;
  }
}
`;

export function injectHostStyles(): void {
  if (typeof document === 'undefined' || document.getElementById('up-styles')) return;
  const style = document.createElement('style');
  style.id = 'up-styles';
  style.dataset.upOwned = '1';
  style.textContent = HOST_CSS;
  (document.head || document.documentElement).append(style);
}

export function removeHostStyles(): void {
  if (typeof document === 'undefined') return;
  document.getElementById('up-styles')?.remove();
}
