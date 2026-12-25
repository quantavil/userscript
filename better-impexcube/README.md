# Better ImpexCube

A userscript that makes ImpexCube export filing quicker and easier to read, while the site's own forms keep doing the work.

- **Find jobs** by job number, SB number, exporter or consignee from one box.
- **Fill forms faster** with searchable dropdowns, forgiving date entry and DBK schemes matched to the RITC.
- **Switch invoices and products** in one click on the product page.
- **Read comfortably** with one dark theme across the sign-in, job, invoice, product and report pages.
- **Delete safely:** a job is removed only after you type its number.

## Install

Install Tampermonkey or Violentmonkey, then install `dist/better-impexcube.user.js` after building. Refresh the ImpexCube page.

## Features

- On the export job page, search job number, SB number, exporter or consignee in one box. Open a matching job in a new tab, or use Copy job to prefill the original copy form and review it before proceeding. Choose a search field from the dropdown to use the original search; leave it at --Choose-- for the combined search. Search checks up to three pages per field and offers Load more, up to twelve pages per field. Close matches use Fuse.js on retrieved results; when no exact server results exist, a three-character prefix supplies candidates. Typos within that prefix and consignee-only fuzzy matches may be missed. When ImpexCube returns a consignee name it is shown; the current job list does not supply the name.
- Search native dropdown options by text or code; use arrows, Enter and Escape. The underlying select and its events remain in use.
- Type dates in common formats, use the calendar or use arrow keys to change the day. Dates are formatted as `DD/MM/YYYY`. Date inputs maintain a guaranteed minimum width (`98px`) so full 10-character dates never clip. For a new supporting document, the issue date defaults to the selected invoice’s saved date when the job and invoice can be matched. You can edit it afterward; existing documents are left alone.
- ImpexCube pages use a warm dark theme for shared navigation, forms, grids, tabs and native autocomplete suggestions. Invoice and product forms also have tailored styling; native controls remain in use.
- The top navigation bar (`#nav`) and its multi-level flyouts render as sleek floating popover cards with rounded corners, subtle chevrons, and drop shadows, eliminating native navbar masking and blackouts.
- SSRS ReportViewer checklist previews (`frmSBChecklistVerificationNew.aspx`) display reports cleanly on centered white document pages with dark-themed toolbars and inverted glyphs, eliminating unreadable black backgrounds and vertical page slicing.
- DevExtreme grids (`frmDocketCreation.aspx` FreightCube) and row action context menus (`.contextMenu` on `efrmJobDetails.aspx`) seamlessly follow the dark panel palette.
- High-contrast color overrides replace hardcoded native inline styles (black text, dark green, dark blue) for optimal readability across dark backgrounds.
- In the export product form, the DBK field shows schemes from ImpexCube's export duty structure for the current eight-digit RITC. Type to filter the scheme number or description, then click or use arrows and Enter. The original change handler runs after selection. ImpexCube remains responsible for validating and calculating product values.
- On the export product page, the History panel becomes a compact card. The first available invoice is selected automatically once per job, so the product list loads without choosing `--Choose--`. One-click invoice and product chips replace walking the dropdowns; they set the native select and trigger its usual postback. Chip groups stay hidden when there is only one real option, and an invoice you clear or change yourself is never overridden. The Job No field, Go button and Submit All remain the native controls.
- Hover over a product field to see its full value. The product table highlights the row under the pointer or keyboard focus. When a row's Select link is focused, use Alt+Up or Alt+Down to move to another row's Select link.

Job search sends your query to the same ImpexCube server for each of the four fields. Job data is not stored by the userscript.

DBK lookup sends the RITC to `impexcube.in`; no job or customer data is sent. Results are cached in memory for five minutes. If the lookup fails, reopen the field to retry. The script does not enable fields disabled by ImpexCube. A lookup is guidance from the site's data, not a guarantee that a scheme applies to a particular shipment.

## Development

Install with `bun install`. Run `bun run check` for tests, type checking, lint, Knip and the production build. Build with `bun run build`. Refresh dependencies with `bun update --latest`, then rerun `bun run check` and rebuild. The date picker, searchable dropdown, DBK selector and product History panel are TypeScript modules. The DBK selector uses Preact; floating menus use Floating UI.

Licensed GPL-3.0-or-later.

The job list’s three-dot action menu includes **Delete job**. It opens the native delete page with the selected job, loads its details, and asks you to type the exact job number before invoking ImpexCube’s delete button. ImpexCube may also ask for its own confirmation.

After credentials are entered, Better ImpexCube selects Moradabad and the current Indian financial year. If exactly one company is available, it continues automatically; otherwise choose the company and continue.

The header branch and financial-year dropdowns use the options from ImpexCube’s switch form. Choosing a different value navigates through that form and changes the active session context.

## Changelog

### 2.7.2

- Field text no longer turns black when the field is not focused.
- Any other text the site colours too close to its background is detected and recoloured, on every page. Report previews are left as they are.

### 2.7.1

- Focused fields show a single border instead of a double one.
- Text no longer turns monospace when the desktop's UI font is monospaced.
- Clearer userscript description.

### 2.7.0

- New look: a deeper dark palette with clearer layers, one typeface across the legacy pages, rounded fields and buttons with focus glow, quieter tabs, grids with horizontal rules and row hover, and a raised sign-in card. All colours come from the `--bic-*` tokens.
- Fixed the Delete job dialog, whose title and warning were nearly invisible on the dark background.
- Searchable dropdowns now open on the current choice, tick it, highlight matched text and show more rows.
- Reopening a filled DBK field lists every scheme for the RITC and marks the current one (previously only that code was shown). Added a scheme count, matched-text highlighting and rate badges.
- Job search: press `/` to focus it, `↑`/`↓` to move between results, `Enter` to open and `Esc` to close. Clicking a result's text opens it.
- Date fields show the accepted input formats on hover, the calendar button uses an icon, and invalid dates are marked for screen readers.
- Larger labels and chips in the product History panel, and one consistent style for all added controls.
- Clicking inside the Delete job dialog's padding no longer closes it.
- Dropped the unused `GM_addStyle` permission, and the pop-up positioning, tab hand-off and page-watching code is now shared between features.
- Updated dependencies: Vite+ 1.12, TypeScript 7.1, Preact 11.3, Floating UI 1.8.1, Biome 2.6.12 and Knip 6.58.

### 2.5.2

- Enlarged the invoice and product chip lists to whole rows (up to eight invoice rows and four product rows) with a thin scrollbar, and allowed scrolling to chain to the page at the list edges instead of trapping it.
- Fixed an occasional page scroll lock after the “New Login Detected” prompt closed. A leftover `jconfirm-noscroll` class on `<body>` is now removed once no jquery-confirm dialog remains.

### 2.5.1

- Refreshed dependencies: Biome 2.6.8 (config schema updated) and Vite+ 1.7.0, plus transitive updates. Rebuilt `dist/better-impexcube.user.js`.

### 2.5.0

- Reworked the export product page History panel into a compact card with automatic first-invoice selection, one-click invoice/product chips, hidden single-option chip groups, and highlighted key values. The native selects, Job No, Go and Submit All controls still drive ImpexCube.
