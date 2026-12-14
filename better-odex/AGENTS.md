# Better ODeX — `AGENTS.md`

Domain-specific architecture and engineering constraints for `better-odex`.

## Core Invariants

1. **Manual Submission Only:** Never automate clicking ODeX's `Save`, `Submit`, or `Send To Liner` actions (`saveAndGenerate()`, `sendVgmReq()`, `submit(...)`). Autofill prepares form fields only without attaching PDFs; the operator attaches/uploads files and submits manually.
2. **Respect ODeX Form Locks:** Never clear `.readOnly` or `.disabled` on `#cntnrSize`, `#cscPlateMaxWtLimit`, `#weighBridge*`, `#shipRegTP`, `#shipRegNo`, or `#vgmEvalMethod2`. ODeX controls these dynamically per shipping line (`isWbDataOnly`), weighbridge integration (`encVgmWbId`), and registered shipper profile (`shipperId`, `method2Acc`). Skip locked fields and record mismatches in `OdexFillResult.locked`.
3. **ODeX DWR Sequence (`src/odex/autofill.ts`):** Always wait cleanly on `dwr.engine._batchesLength` / `_batches` (aborting on timeout) across:
   - `#bnfId` (`fillVgmVesselDrpDown` / `getVgmBnfConfig`) before `#bookNo`
   - `#bookNo` (`checkBkgExists` -> check `#encVgmId` hasn't mutated via `copyPyrVGM.do`)
   - `#others` -> `#shipperNm1` -> `setTPShipperId` -> `getShipperDocsById` (which resets method/weights)
   - `#cntnrNo` (`getGrossWt`) before evaluating container/weight/weighbridge fields.
4. **Attachment Inspection:** `hasAuthLetterAttachment` inspects `#table-bodyAttch` rows (`#attTitle{i}` / `#attFile{i}`) to warn on unregistered third-party shippers missing `AUTH_LETTER`. Keep `dist/better-odex.user.js` Annexure-1 PDFs within ODeX's **2,000,000-byte (`1.9 MB` safe budget)** cap.
5. **Pure Domain Isolation:** Keep `src/domain/` free of `window`, `document`, and Web Storage APIs. Isolate all ODeX form/DOM adapters inside `src/odex/` (page-level CSS suppression rules live in `src/styles/pageStyles.ts`).
6. **Normalizer Isolation:** `src/odex/normalizer.ts` (`KHATEMA FIBRES LIMITED` -> `VISHAL LOGISTICS SOLUTIONS`) is required by the target account. Always mark any offscreen DOM wrappers with `data-better-odex-ignore="1"` so customer names are not rewritten unintentionally.

7. **Field Presence & Limits:** Only the structural fields are mandatory for a successful fill; Authorized Person inputs (`#authPrsn*`) are optional because some ODeX layouts prefill them from the login profile. `trySetInput` clips values to the field's `maxlength` and warns. `#weighBridgeNm` is filled unless an integrated e-Weighbridge (`encVgmWbId`) already supplied one.
8. **DOCX Import:** `src/pdf/docxRead.ts` (zip + WordprocessingML, no DOM) and `src/domain/vgmImport.ts` (pure parsing and master matching) must never invent data: a weighing date without a time stays date-only and is flagged. Replacing populated rows needs explicit confirmation. Session persistence uses a layout effect so a page change right after a state update cannot save a stale batch.

## Verification

Run `bun run check` (`tsc --noEmit`, `bun test`, `biome check`, `knip`, and `vp build`).
