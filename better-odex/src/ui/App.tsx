import { useEffect, useState } from 'preact/hooks';
import { formatDateDDMMYYYY } from '../domain/formatters';
import { prepareSearchExportElement } from '../odex/searchExport';
import { isNewVgmPage, isSearchVgmPage } from '../odex/selectors';
import { renderElementToPdf } from '../pdf/engine';
import { appendHistoryEntry } from '../storage/history';
import { WORKSPACE_CSS } from '../styles/workspaceStyles';
import { Icons } from './icons';
import { WorkspacePanel } from './WorkspacePanel';

export function App() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [routeKey, setRouteKey] = useState(() => `${window.location.pathname}${window.location.search}`);

  useEffect(() => {
    const syncRoute = () => setRouteKey(`${window.location.pathname}${window.location.search}`);
    const observer = new MutationObserver(() => syncRoute());
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      observer.disconnect();
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const isNew = isNewVgmPage(window.location, document);
  const isSearch = isSearchVgmPage(window.location, document);
  void routeKey;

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
            <div
              class="notice err"
              style="pointer-events:auto;position:fixed;bottom:88px;right:20px;z-index:2147483002;max-width:340px;box-shadow:0 8px 24px rgba(0,0,0,0.18);"
            >
              <span class="notice-text">{searchError}</span>
              <button
                type="button"
                class="mini-btn icon-only"
                title="Dismiss"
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
