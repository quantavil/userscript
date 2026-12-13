# Better ODeX — `AGENTS.md`

Domain-specific architecture and engineering constraints for `better-odex`.

## Core Invariants

1. **Manual Submission Only:** Never automate clicking ODeX's `Save`, `Submit`, or `Send To Liner` actions (`saveAndGenerate()`, `sendVgmReq()`, `submit(...)`). Autofill prepares form fields and attaches the Annexure-1 PDF; the operator always verifies and submits manually.
2. **Respect ODeX Form Locks:** Never clear `.readOnly` or `.disabled` on `#cntnrSize`, `#cscPlateMaxWtLimit`, `#weighBridge*`, `#shipRegTP`, `#shipRegNo`, or `#vgmEvalMethod2`. ODeX controls these dynamically per shipping line (`isWbDataOnly`), weighbridge integration (`encVgmWbId`), and registered shipper profile (`shipperId`, `method2Acc`). Skip locked fields, record mismatches in `OdexFillResult.locked`, and do not attach a conflicting PDF when `encVgmWbId` overrides weight or weighbridge values.
3. **ODeX DWR Sequence (`src/odex/autofill.ts`):** Always wait cleanly on `dwr.engine._batchesLength` / `_batches` (aborting on timeout) across:
   - `#bnfId` (`fillVgmVesselDrpDown` / `getVgmBnfConfig`) before `#bookNo`
   - `#bookNo` (`checkBkgExists` -> check `#encVgmId` hasn't mutated via `copyPyrVGM.do`)
   - `#others` -> `#shipperNm1` -> `setTPShipperId` -> `getShipperDocsById` (which resets method/weights)
   - `#cntnrNo` (`getGrossWt`) before evaluating container/weight/weighbridge fields.
4. **Live Attachment Rows:** Template `#attachmentRowId` (`#ref_attFile0`) must never be targeted directly; live cloned rows in `#table-bodyAttch` use `#attTitle{i}` / `#attFile{i}` with potential numeric gaps. Reuse client-owned `WT_DECLARATION` rows on re-fill, stay within ODeX's **2,000,000-byte per-file** (`validateFileSizeAndTp`) and **4,000,000-byte total** (`validateAttDiv`) limits, and verify `input.files.length === 1` after `change`.
5. **Pure Domain Isolation:** Keep `src/domain/` free of `window`, `document`, and Web Storage APIs. Isolate all ODeX selectors/DOM mutations inside `src/odex/`.
6. **Normalizer Isolation:** `src/odex/normalizer.ts` (`KHATEMA FIBRES LIMITED` -> `VISHAL LOGISTICS SOLUTIONS`) is required by the target account. Always mark generated PDF / search-export offscreen DOM wrappers with `data-better-odex-ignore="1"` so customer names in PDFs are not rewritten.

## Verification

Run `bun run check` (`tsc --noEmit`, `bun test`, `biome check`, `knip`, and `vp build`).
