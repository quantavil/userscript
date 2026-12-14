# Better ODeX (`v1.9.1`)

Docked eVGM workspace, Customer directory, DWR-safe ODeX auto-fill, Search Report PDF exporter, and SOLAS Annexure-1 PDF & DOCX generator and importer for **ODeX** (`odexglobal.com` / `odex.co`).

> Built with **Preact + TypeScript + Vite+ (`vite-plugin-monkey`)** and bundled for Tampermonkey / Violentmonkey.

---

## Features

1. **Docked Slide-Over eVGM Workspace** (`newPyrVGM.do`, `editPyrVGM.do`, `copyPyrVGM.do`)
   - **Compact / Expanded Width Toggle:** Switch cleanly between `540px` and `820px` (persisted via `localStorage`).
   - **Multi-Container Batch Roster:** Manage single or multiple containers under one booking, duplicate container specifications cleanly without carrying over weights/slips, confirm-guard deletions on populated rows, toggle explicit `Saved` (`done`) marks, and auto-advance to the next `Pending` container on fresh `newPyrVGM.do` forms.
   - **New container (+):** starts an entirely new container: a blank row becomes active and, when a saved VGM is still showing, a blank `/newPyrVGM.do` opens.
   - **Import DOCX** (small icon at the end of the export row): loads containers, booking, method, shipper and weighbridge from a Word VGM sheet, whether exported by this tool or typed by hand with the usual Annexure-1 labels. Shipper and weighbridge are matched to your masters; a weighing date without a time is kept as-is and flagged, never invented. Replacing already-entered rows asks first.
   - **Saved-Form Overwrite Guard:** Detects populated `#encVgmId` forms and prompts to open a fresh `/newPyrVGM.do` before risking unintended overwrites.

2. **DWR-Safe ODeX Form Auto-Fill (`src/odex/autofill.ts`)**
   - Polls ODeX's global DWR batch queue (`dwr.engine._batchesLength` / `_batches` / `_batchQueue`) across shipping line, booking lookup, third-party shipper lookup, and container weighbridge steps, aborting on timeout or unexpected `#encVgmId` changes.
   - **Weighbridge Block:** fills Reg. No., **Name**, the 3×35 address lines, slip and weighing time. Values are clipped to each field's `maxlength` (with a warning), and an e-Weighbridge name already supplied by ODeX is kept.
   - **Respects ODeX Locks:** Never forces `readOnly` or `disabled` fields; reports skipped locks (integrated e-Weighbridge `encVgmWbId`, `isWbDataOnly`, registered `#shipperId`, disabled Method 2) and warns on missing `AUTH_LETTER`, Booking Line, or Vessel fields. Authorized Person inputs that a given ODeX layout omits (profile-prefilled) are skipped, not treated as failures.
   - **Manual Attachment & Submission Boundary:** Only fills form fields; never auto-attaches files or clicks ODeX's `Save` / `Send To Liner` buttons.

3. **Shared-Model SOLAS Annexure-1 PDF & DOCX Generators (`src/domain/vgmDocument.ts`, `src/pdf/`)**
   - Renders both **PDF** (`jsPDF` + `jspdf-autotable`) and editable **DOCX** (`docx`) from a single shared document model in **portrait A4** for both single and multi-container VGM sheets.
   - Styled with `#1F3864` navy headers, `#215F9A` container table header, `#D9E2F3` alternating rows, `#E8EFF7` cargo totals footer, `DECLARATION & SIGNATURE` box, 24-hour timestamps, and embedded logo/seal images while keeping PDFs under ODeX's **2 MB (`1.9 MB` safe budget)** upload ceiling.

4. **Search Results PDF Export (`loadPyrVGMRequest.do`)**
   - Captures the unclipped ODeX Search view (`.navbar`, heading, `#srchAdvDtlsId`, `#vgmSerachTable` with 24-hour timestamps, and `#vgmSerachTable_info`) using `modern-screenshot` (`prepareSearchExportElement` + `renderElementToPdf`) so the PDF matches ODeX's live screen UI.

5. **Activity History (`src/storage/history.ts`, `src/ui/HistoryView.tsx`)**
   - Tracks ODeX autofills, VGM PDF/DOCX exports, and Search Report exports in `localStorage` with 24-hour timestamps, search/filter controls, one-click batch reload into VGM Entry, single-entry removal, and confirmed **Clear History**.

6. **Customer & Weighbridge Masters + Atomic Backup (`src/storage/`)**
   - Persistent Shipper/Customer directory (with duplicate checks and confirmation deletes) and Weighbridges (live `3×35` ODeX address wrapping + overflow warning).
   - Validated versioned (`version: 1`) JSON export/import with confirmation counts and atomic rollback on `localStorage` quota errors.

---

## Architecture

```text
src/
├── main.tsx               # Host mount + entity normalizer + Shadow DOM root
├── domain/                # Pure TS (zero DOM / browser storage)
│   ├── types.ts
│   ├── constants.ts
│   ├── formatters.ts
│   ├── validators.ts
│   ├── batch.ts
│   ├── vgmDocument.ts     # Shared SOLAS Annexure-1 single/multi document model
│   └── vgmImport.ts       # Word VGM sheet text -> containers, plus master matching
├── storage/               # localStorage / sessionStorage / image compression
│   ├── history.ts         # Persistent activity history log & clear helpers
│   ├── masters.ts         # Customer/Weighbridge CRUD + validated backup restore
│   ├── session.ts
│   └── images.ts
├── odex/                  # ODeX DOM, DWR, Search table & normalizer adapters
│   ├── selectors.ts
│   ├── autofill.ts
│   ├── promoPopup.ts
│   ├── searchExport.ts
│   └── normalizer.ts
├── pdf/                   # Portrait A4 SOLAS Annexure-1 PDF/DOCX & search table PDFs
│   ├── engine.ts
│   ├── vgm.ts
│   ├── vgmDocx.ts
│   └── docxRead.ts        # .docx (zip + WordprocessingML) -> table/paragraph text
├── styles/
│   ├── pageStyles.ts
│   └── workspaceStyles.ts
└── ui/
    ├── App.tsx
    ├── WorkspacePanel.tsx
    ├── ConfirmDeleteButton.tsx
    ├── ContainerForm.tsx
    ├── HistoryView.tsx
    ├── VgmEntryView.tsx
    ├── CustomersView.tsx
    ├── WeighbridgesView.tsx
    └── icons.tsx
```

---

## Development & Verification

```bash
bun install
bun run check   # tsc --noEmit, bun test, biome check, knip, and vp build
```

Output bundle: `dist/better-odex.user.js`.

---

## License

GPL-3.0-or-later
