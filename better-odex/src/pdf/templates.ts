import {
  CARGO_TYPE_DOC_LABEL,
  CONTAINER_SIZES,
  CONTAINER_TYPES,
  IGNORE_NORMALIZE_ATTR,
} from '../domain/constants';
import {
  formatDateDDMMYYYY,
  formatWeight,
  hasMatchingMethodBreakdown,
  summarizeContainerSizes,
} from '../domain/formatters';
import type { CustomerRecord, VgmBatch, VgmContainerRow, WeighbridgeRecord } from '../domain/types';

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function mountOffscreen(html: string, widthPx: number): HTMLElement {
  const host = document.createElement('div');
  host.setAttribute(IGNORE_NORMALIZE_ATTR, '1');
  host.style.cssText = [
    'position:fixed',
    'left:-10000px',
    'top:0',
    `width:${widthPx}px`,
    'background:#ffffff',
    'z-index:-1',
    'pointer-events:none',
  ].join(';');
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}

function buildHeaderHtml(customer: CustomerRecord | null, compact = false): string {
  const logoHtml = customer?.logoDataUrl
    ? `<div style="margin-bottom:${compact ? '6px' : '8px'};text-align:left;">
         <img src="${customer.logoDataUrl}" alt="Shipper Letterhead" style="max-width:100%;max-height:${compact ? '76px' : '86px'};width:auto;height:auto;object-fit:contain;display:block;" />
       </div>`
    : `<div style="font-size:15px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;color:#0f172a;margin-bottom:6px;">
         ${esc(customer?.name || 'SHIPPER VGM DECLARATION')}
       </div>`;

  return `
    ${logoHtml}
    <div style="text-align:center;font-size:${compact ? '12.5px' : '13px'};font-weight:700;text-transform:uppercase;letter-spacing:0.35px;border-bottom:2px solid #0f172a;padding-bottom:6px;margin-bottom:${compact ? '8px' : '10px'};">
      INFORMATION ABOUT VERIFIED GROSS MASS OF CONTAINER
    </div>
  `;
}

function buildFooterHtml(customer: CustomerRecord | null, sealWidthPx: number, sealHeightPx: number, compact = false): string {
  const regFooter = customer?.footerText.trim()
    ? `<div style="margin-top:${compact ? '8px' : '10px'};border-top:1px solid #cbd5e1;padding-top:5px;font-size:8.5px;color:#475569;white-space:pre-line;line-height:1.3;">${esc(customer.footerText.trim())}</div>`
    : '';

  const remarksHtml = `
    <div style="font-size:${compact ? '10px' : '10.5px'};line-height:1.4;">
      <div style="margin-bottom:6px;"><strong>Date:</strong> ${esc(formatDateDDMMYYYY())}</div>
      <strong>Remarks:</strong><br/>
      * Indicates mandatory fields.<br/>
      ** Shippers not having IEC No. or CIN No. may provide:<br/>
      <span style="padding-left:10px;">Company &ndash; PAN No.</span><br/>
      <span style="padding-left:10px;">Individuals / Indian National &ndash; Aadhaar No. / Passport No.</span>
    </div>
  `;

  const sealHtml = `
    <div style="text-align:center;font-size:${compact ? '10px' : '10.5px'};min-width:225px;">
      ${
        customer?.sealDataUrl
          ? `<img src="${customer.sealDataUrl}" alt="Authorized Seal" style="max-width:${sealWidthPx}px;max-height:${sealHeightPx}px;object-fit:contain;display:block;margin:0 auto 4px;" />`
          : `<div style="height:48px;"></div>`
      }
      <div style="font-weight:700;border-top:1px solid #334155;padding-top:4px;">
        Signature &amp; Seal of Authorized Official
      </div>
    </div>
  `;

  return `
    <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:${compact ? '12px' : '14px'};gap:16px;">
      ${remarksHtml}
      ${sealHtml}
    </div>
    ${regFooter}
  `;
}

function formatMethodCell(batch: VgmBatch, row: VgmContainerRow): string {
  const methodHeader =
    batch.method === '2'
      ? 'Method-2 (Calculated: Cargo + Tare)'
      : 'Method-1 (Weighed Packed Container)';
  if (!hasMatchingMethodBreakdown(row)) {
    return methodHeader;
  }
  const cargoStr = formatWeight(row.cargoWt);
  const tareStr = formatWeight(row.tareWt);
  const vgmStr = formatWeight(row.vgmWt);
  return `${methodHeader}<br/><span style="font-weight:600;">${esc(cargoStr)} + ${esc(tareStr)} = ${esc(vgmStr)}</span>`;
}

export function buildSingleVgmHtml(
  batch: VgmBatch,
  row: VgmContainerRow,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
): string {
  const sizeLabel = CONTAINER_SIZES[row.containerSize] || row.containerSize;
  const typeLabel = CONTAINER_TYPES[row.containerType] || row.containerType;
  const cargoLabel = CARGO_TYPE_DOC_LABEL[row.cargoType] || row.cargoType;
  const hazText = row.cargoType === 'HAZ' ? `UN No: ${row.unNo || '-'} / IMDG: ${row.imdgClass || '-'}` : 'NA';

  const authDisplay = [customer?.authorizedOfficial?.trim() || '', customer?.contactNo?.trim() || '']
    .filter(Boolean)
    .join(' | ');

  const wbFull = [weighbridge?.regNo, weighbridge?.name, weighbridge?.address].filter(Boolean).join(', ');
  const tdIdx = 'border:1px solid #1e293b;padding:4px 7px;text-align:center;font-weight:600;width:48px;';
  const tdKey = 'border:1px solid #1e293b;padding:4px 8px;font-weight:600;width:44%;';
  const tdVal = 'border:1px solid #1e293b;padding:4px 8px;font-weight:600;width:50%;word-break:break-word;';

  const rows: Array<[string, string, string]> = [
    ['1*', 'Booking No.', esc(batch.bookingNo.trim().toUpperCase() || '-')],
    ['1A*', 'Name of the Shipper', esc(customer?.name || '-')],
    ['2*', `Shipper Registration (${esc(customer?.regType || 'IEC No')}) **`, esc(customer?.regNo || '-')],
    [
      '3*',
      'Name, Designation &amp; 24x7 Contact of Authorized Official',
      esc(authDisplay || '-'),
    ],
    ['4*', 'Container No.', esc(row.containerNo.trim().toUpperCase() || '-')],
    ['5*', 'Container Size &amp; Type (TEU / FEU / Other)', esc(`1 x ${sizeLabel} — ${typeLabel}`)],
    ['6*', 'Maximum permissible weight of container as per CSC plate', esc(formatWeight(row.cscMaxWt) || '-')],
    ['7*', 'Verified Gross Mass Weight (VGM)', esc(formatWeight(row.vgmWt) || '-')],
    ['8*', 'Weighing Method (SOLAS Method-1 / Method-2)', formatMethodCell(batch, row)],
    ['9*', 'Date &amp; Time of Weighing', esc(row.weighingDateTime || '-')],
    ['10*', 'Weighing Slip No.', esc(row.weighBridgeSlip || '-')],
    ['11*', 'Weighbridge Registration No., Name &amp; Address', esc(wbFull || '-')],
    ['12', 'Cargo Type (Normal / Reefer / Hazardous / Others)', esc(cargoLabel)],
    ['13', 'If Hazardous, UN No. &amp; IMDG Class', esc(hazText)],
  ];

  return `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;background:#fff;padding:18px 24px;box-sizing:border-box;">
      ${buildHeaderHtml(customer, true)}
      <table style="width:100%;border-collapse:collapse;font-size:11px;line-height:1.3;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="border:1px solid #1e293b;padding:5px 7px;width:48px;">Sr.</th>
            <th style="border:1px solid #1e293b;padding:5px 8px;text-align:left;">Details of Information</th>
            <th style="border:1px solid #1e293b;padding:5px 8px;text-align:left;">Particulars</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              ([num, label, value]) =>
                `<tr><td style="${tdIdx}">${num}</td><td style="${tdKey}">${label}</td><td style="${tdVal}">${value}</td></tr>`,
            )
            .join('')}
        </tbody>
      </table>
      ${buildFooterHtml(customer, 190, 84, true)}
    </div>
  `;
}

export function buildSingleVgmElement(
  batch: VgmBatch,
  row: VgmContainerRow,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
): HTMLElement {
  return mountOffscreen(buildSingleVgmHtml(batch, row, customer, weighbridge), 780);
}

export function buildMultiVgmHtml(
  batch: VgmBatch,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
): string {
  const wbFull = [weighbridge?.regNo, weighbridge?.name, weighbridge?.address].filter(Boolean).join(', ');
  const totalVgm = batch.rows.reduce((sum, r) => sum + (Number(r.vgmWt.replace(/,/g, '')) || 0), 0);
  const firstRow = batch.rows[0];
  const anyMatchingBreakdown = batch.rows.some(hasMatchingMethodBreakdown);
  const methodSummary =
    batch.method === '2'
      ? 'Method-2 (Calculated: Cargo Wt. + Tare Cont. Wt.)'
      : anyMatchingBreakdown
        ? 'Method-1 (Weighed Packed Container — Cargo Wt. + Tare Cont. Wt. breakdown below)'
        : 'Method-1 (Weighed Packed Container)';

  const hazSummary = batch.rows
    .filter((r) => r.cargoType === 'HAZ')
    .map((r) => `${r.containerNo || 'Row'}: UN ${r.unNo || '-'} / IMDG ${r.imdgClass || '-'}`)
    .join('; ');

  const summaryCell = 'border:1px solid #1e293b;padding:4px 7px;font-weight:600;vertical-align:top;';
  const gridHeader =
    'border:1px solid #1e293b;padding:5px 6px;text-align:center;font-weight:700;background:#f1f5f9;font-size:10.5px;';
  const gridCell = 'border:1px solid #1e293b;padding:4px 6px;text-align:center;font-size:10.5px;';

  return `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;background:#fff;padding:18px 24px;box-sizing:border-box;">
      ${buildHeaderHtml(customer)}
      <table style="width:100%;border-collapse:collapse;font-size:11px;line-height:1.35;margin-bottom:10px;">
        <tbody>
          <tr>
            <td style="${summaryCell};width:18%;">1* Booking No.</td>
            <td style="${summaryCell};width:32%;">${esc(batch.bookingNo.trim().toUpperCase() || '-')}</td>
            <td style="${summaryCell};width:20%;">2* Shipper Reg. (${esc(customer?.regType || 'IEC No')}) **</td>
            <td style="${summaryCell};width:30%;">${esc(customer?.regNo || '-')}</td>
          </tr>
          <tr>
            <td style="${summaryCell}">1A* Shipper Name</td>
            <td style="${summaryCell}" colspan="3">${esc(customer?.name || '-')}</td>
          </tr>
          <tr>
            <td style="${summaryCell}">3* Authorized Official</td>
            <td style="${summaryCell}">${esc(customer?.authorizedOfficial || '-')}</td>
            <td style="${summaryCell}">4* 24x7 Contact No.</td>
            <td style="${summaryCell}">${esc(customer?.contactNo || '-')}</td>
          </tr>
          <tr>
            <td style="${summaryCell}">5* Container Summary</td>
            <td style="${summaryCell}">${esc(summarizeContainerSizes(batch.rows))} (Total: ${batch.rows.length})</td>
            <td style="${summaryCell}">6* Total Batch VGM</td>
            <td style="${summaryCell}">${esc(`${Number.isInteger(totalVgm) ? totalVgm : totalVgm.toFixed(2)} Kgs`)}</td>
          </tr>
          <tr>
            <td style="${summaryCell}">7* Weighbridge</td>
            <td style="${summaryCell}" colspan="3">${esc(wbFull || '-')}</td>
          </tr>
          <tr>
            <td style="${summaryCell}">8* Method</td>
            <td style="${summaryCell}" colspan="3">${esc(methodSummary)}</td>
          </tr>
          <tr>
            <td style="${summaryCell}">9 Cargo Type</td>
            <td style="${summaryCell}">${esc(firstRow ? CARGO_TYPE_DOC_LABEL[firstRow.cargoType] || firstRow.cargoType : 'Normal')}</td>
            <td style="${summaryCell}">10 If Hazardous</td>
            <td style="${summaryCell}">${esc(hazSummary || 'NA')}</td>
          </tr>
        </tbody>
      </table>

      <table style="width:100%;border-collapse:collapse;">
        <thead>
          <tr>
            <th style="${gridHeader};width:36px;">Sr.</th>
            <th style="${gridHeader}">Container No.</th>
            <th style="${gridHeader}">Size &amp; Type</th>
            <th style="${gridHeader}">CSC Max (Kg)</th>
            <th style="${gridHeader}">Cargo Wt (Kg)</th>
            <th style="${gridHeader}">Tare Wt (Kg)</th>
            <th style="${gridHeader}">VGM Weight (Kg)</th>
            <th style="${gridHeader}">Slip No.</th>
            <th style="${gridHeader}">Weighing Date &amp; Time</th>
          </tr>
        </thead>
        <tbody>
          ${batch.rows
            .map(
              (r, idx) => `
              <tr>
                <td style="${gridCell}">${idx + 1}</td>
                <td style="${gridCell};font-weight:700;">${esc(r.containerNo.trim().toUpperCase() || '-')}</td>
                <td style="${gridCell}">${esc(`${CONTAINER_SIZES[r.containerSize] || r.containerSize} ${r.containerType}`)}</td>
                <td style="${gridCell}">${esc(r.cscMaxWt || '-')}</td>
                <td style="${gridCell}">${esc(r.cargoWt || '-')}</td>
                <td style="${gridCell}">${esc(r.tareWt || '-')}</td>
                <td style="${gridCell};font-weight:700;">${esc(r.vgmWt || '-')}</td>
                <td style="${gridCell}">${esc(r.weighBridgeSlip || '-')}</td>
                <td style="${gridCell}">${esc(r.weighingDateTime || '-')}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>
      ${buildFooterHtml(customer, 175, 74)}
    </div>
  `;
}

export function buildMultiVgmElement(
  batch: VgmBatch,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
): HTMLElement {
  return mountOffscreen(buildMultiVgmHtml(batch, customer, weighbridge), 1040);
}
