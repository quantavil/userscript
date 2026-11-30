# Better ODeX (`v1.5.0`)

Docked eVGM workspace, Customer directory, DWR-safe ODeX auto-fill, Search Report PDF exporter, and SOLAS Annexure-1 PDF generator for **ODeX** (`odexglobal.com` / `odex.co`).

> Built with **Preact + TypeScript + Vite+ (`vite-plugin-monkey`)** and bundled for Tampermonkey / Violentmonkey.

---

## Features

1. **Docked Slide-Over eVGM Workspace** (`newPyrVGM.do`, `editPyrVGM.do`, `copyPyrVGM.do`)
   - **Compact / Expanded Width Toggle:** Switch cleanly between `540px` and `820px` (persisted via `localStorage`).
   - **Multi-Container Batch Roster:** Manage single or multiple containers under one booking, duplicate container specifications cleanly without carrying over weights/slips, confirm-guard deletions on populated rows, toggle explicit `Saved` (`done`) marks, and auto-advance to the next `Pending` container on fresh `newPyrVGM.do` forms.
   - **Saved-Form Overwrite Guard:** Detects populated `#encVgmId` forms and prompts to open a fresh `/newPyrVGM.do` before risking unintended overwrites.

2. **DWR-Safe ODeX Auto-Fill & PDF Attachment (`src/odex/autofill.ts`)**
   - Awaits ODeX's asynchronous DWR callbacks (`fillVgmVesselDrpDown`, `getVgmBnfConfig`, `checkBkgExists`, `getShipperByShipperType`, `getShipperDocsById`, `getGrossWt`) and aborts on timeout or unexpected `#encVgmId` changes.
   - **Respects ODeX Locks:** Never forces `readOnly` or `disabled` fields; reports skipped locks (integrated e-Weighbridge `encVgmWbId`, `isWbDataOnly`, registered `#shipperId`, disabled Method 2) and blocks attaching conflicting PDFs when e-Weighbridge values disagree.
   - **Optional PDF Attachment (`Attach Annexure-1 PDF`):** Toggle whether filling ODeX auto-attaches a `WT_DECLARATION` PDF or fills form fields only (`Combined multi-PDF` appears when attaching across 2+ containers).
   - **Clean Attachment Handling:** Targets live `#table-bodyAttch` rows (`#attFile0`, etc.), reuses existing client `WT_DECLARATION` slots on re-fill, warns on `AUTH_LETTER` (unregistered third-party shippers) or missing Booking Line / Vessel fields, and verifies attachment acceptance against ODeX's **2 MB per-file / 4 MB total** caps.
   - **Manual Submission Boundary:** Never clicks ODeX's `Save` or `Send To Liner` buttons automatically.

3. **SOLAS Annexure-1 PDF Generator & Compression (`src/pdf/`)**
   - Draws real, selectable text and tables with `jsPDF` + `jspdf-autotable` (single and multi-container), staying under ODeX's **2 MB (`1.9 MB` safe budget)** upload ceiling. Text must be Latin script (built-in PDF fonts). The search report PDF is still a screenshot.
   - Supports full-width letterhead banners (`maxWidth = 960` upload compression), transparent PNG or white-backed JPEG seals (`maxWidth = 420`), conditional Method-1 `Cargo + Tare = VGM` breakdown, and entity normalizer isolation via `data-better-odex-ignore="1"`.

4. **Search Results PDF Export (`loadPyrVGMRequest.do`)**
   - Exports a clean unclipped capture of `#vgmSerachTable` with report header, active filters, checkbox column stripped, and no ODeX navbar/footer clutter.

5. **Customer & Weighbridge Masters + Atomic Backup (`src/storage/`)**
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
│   └── batch.ts
├── storage/               # localStorage / sessionStorage / image compression
│   ├── masters.ts         # Customer/Weighbridge CRUD + validated atomic backup
│   ├── session.ts
│   └── images.ts
├── odex/                  # ODeX DOM, DWR, Search table & normalizer adapters
│   ├── selectors.ts
│   ├── autofill.ts
│   ├── searchExport.ts
│   └── normalizer.ts
├── pdf/                   # SOLAS Annexure-1 text PDFs & search-page screenshot PDF
│   ├── engine.ts
│   └── templates.ts
├── styles/
│   ├── pageStyles.ts
│   └── workspaceStyles.ts
└── ui/
    ├── App.tsx
    ├── WorkspacePanel.tsx
    ├── ConfirmDeleteButton.tsx
    ├── ContainerForm.tsx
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
