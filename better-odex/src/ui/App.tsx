import { useEffect, useState } from 'preact/hooks';
import { APP_HOST_ID, IGNORE_NORMALIZE_ATTR } from '../domain/constants';
import { formatDateDDMMYYYY } from '../domain/formatters';
import { prepareSearchExportElement } from '../odex/searchExport';
import { isNewVgmPage, isSearchVgmPage } from '../odex/selectors';
import { renderElementToPdf } from '../pdf/engine';
import { appendHistoryEntry } from '../storage/history';
import { WORKSPACE_CSS } from '../styles/workspaceStyles';
import { Icons } from './icons';
import { WorkspacePanel } from './WorkspacePanel';

interface PageMode {
  isNew: boolean;
  isSearch: boolean;
}

function readPageMode(): PageMode {
  return {
    isNew: isNewVgmPage(window.location, document),
    isSearch: isSearchVgmPage(window.location, document),
  };
}

function isExtensionNode(node: Node | null): boolean {
  if (!node) return false;
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  return Boolean(el?.closest?.(`#${APP_HOST_ID}, [${IGNORE_NORMALIZE_ATTR}]`));
}

export function App() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [pageMode, setPageMode] = useState<PageMode>(() => readPageMode());

  useEffect(() => {
    let rafId = 0;
    const syncPageMode = () => {
      const next = readPageMode();
      setPageMode((prev) => (prev.isNew === next.isNew && prev.isSearch === next.isSearch ? prev : next));
    };
    const scheduleSync = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        syncPageMode();
      });
    };

    const observer = new MutationObserver((mutations) => {
      const hasExternalChange = mutations.some(
        (m) => m.type === 'childList' && !isExtensionNode(m.target),
      );
      if (hasExternalChange) scheduleSync();
    });
    observer.observe(document.body ?? document.documentElement, { childList: true, subtree: true });
    window.addEventListener('popstate', syncPageMode);
    window.addEventListener('hashchange', syncPageMode);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('popstate', syncPageMode);
      window.removeEventListener('hashchange', syncPageMode);
    };
  }, []);

  const { isNew, isSearch } = pageMode;

  const handleSearchPagePdf = async () => {
    if (busy) return;
    setBusy(true);
    setSearchError(null);
    let prep: ReturnType<typeof prepareSearchExportElement> | null = null;
    try {
      prep = prepareSearchExportElement(document);
      const filename = `Better_ODeX_eVGM_Report_${formatDateDDMMYYYY()}.pdf`;
      const pdf = await renderElementToPdf(prep.element, filename, prep.widthPx);
      pdf.save();
      appendHistoryEntry({
        action: 'search-pdf',
        bookingNo: '',
        shippingLineName: '',
        customerName: prep.subtitle,
        weighbridgeName: '',
        containers: [],
        totalVgmKg: prep.rowCount,
        pdfFilename: pdf.filename,
      });
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Failed to export Search table PDF.');
    } finally {
      prep?.cleanup();
      setBusy(false);
    }
  };

  if (!isNew && !isSearch) {
    return null;
  }

  return (
    <>
      <style>{WORKSPACE_CSS}</style>

      {isNew && (
        <>
          {!open && (
            <button
              type="button"
              class="launcher"
              title="Open Better ODeX eVGM Workspace"
              aria-label="Open Better ODeX eVGM Workspace"
              onClick={() => setOpen(true)}
            >
              <Icons.Fab />
            </button>
          )}
          <WorkspacePanel open={open} onClose={() => setOpen(false)} />
        </>
      )}

      {isSearch && !isNew && (
        <>
          <button
            type="button"
            class={`launcher launcher-download${busy ? ' busy' : ''}`}
            disabled={busy}
            title={busy ? 'Generating eVGM Search PDF...' : 'Export eVGM Search Results as PDF'}
            aria-label={busy ? 'Generating eVGM Search PDF...' : 'Export eVGM Search Results as PDF'}
            onClick={handleSearchPagePdf}
          >
            {busy ? <Icons.Spinner size={20} /> : <Icons.Download size={20} />}
          </button>
          {searchError && (
            <div class="notice err search-error-toast">
              <span class="notice-text">{searchError}</span>
              <button
                type="button"
                class="mini-btn icon-only"
                title="Dismiss"
                aria-label="Dismiss error"
                onClick={() => setSearchError(null)}
              >
                <Icons.Close />
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
