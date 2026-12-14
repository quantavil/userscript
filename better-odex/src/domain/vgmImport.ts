import { createEmptyRow } from './batch';
import { normalizeTime24Hour, parseWeighingTimestamp, parseWeight, sanitizeContainerNo } from './formatters';
import type { CustomerRecord, VgmBatch, VgmContainerRow, VgmMethod, WeighbridgeRecord } from './types';

/** Plain text of a Word document: tables as rows of cell text, plus paragraphs outside any table. */
export interface DocxTextContent {
  tables: string[][][];
  paragraphs: string[];
}

export interface ParsedVgmDocument {
  bookingNo: string;
  method: VgmMethod | null;
  shipperName: string;
  shipperRegNo: string;
  weighbridgeText: string;
  rows: VgmContainerRow[];
  warnings: string[];
}

export interface VgmImportResult {
  batch: VgmBatch;
  /** One line per thing that was imported or matched, for the operator's confirmation. */
  notes: string[];
  warnings: string[];
}

type Column = 'booking' | 'container' | 'size' | 'csc' | 'tare' | 'cargo' | 'vgm' | 'date' | 'slip';

interface Pair {
  label: string;
  value: string;
}

interface ContainerSpec {
  size?: string;
  type?: string;
  /** Set when the document used a non-standard name (e.g. "HD") that was mapped to a known ODeX type. */
  alias?: string;
}

const SIZE_CODES: Record<string, string> = { '20': '1X20', '40': '1X40', '45': '1X45', '53': '1X53' };

// Exact ODeX/Annexure names first, then common trade aliases (flagged so the operator double-checks them).
const TYPE_PATTERNS: Array<{ re: RegExp; type: string; alias: boolean }> = [
  { re: /general purpose|(?<![a-z])(?:gpc|gp)(?![a-z])/i, type: 'GPC', alias: false },
  { re: /high cube|(?<![a-z])hc(?![a-z])/i, type: 'HC', alias: false },
  { re: /reefer|(?<![a-z])(?:rc|rf)(?![a-z])/i, type: 'RC', alias: false },
  { re: /open top|(?<![a-z])(?:otp|ot)(?![a-z])/i, type: 'OTP', alias: false },
  { re: /flat rack|(?<![a-z])(?:frc|fr)(?![a-z])/i, type: 'FRC', alias: false },
  { re: /(?<![a-z])tank(?![a-z])|(?<![a-z])(?:tc|tk)(?![a-z])/i, type: 'TC', alias: false },
  { re: /(?<![a-z])(?:hd|dc|std|dry)(?![a-z])/i, type: 'GPC', alias: true },
  { re: /(?<![a-z])hq(?![a-z])/i, type: 'HC', alias: true },
];

const isBlankCell = (text: string) => /^[-–—\s]*$/.test(text) || /^n\.?\s?a\.?$/i.test(text.trim());

const squash = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

function classifyHeader(raw: string): Column | null {
  const t = raw.toLowerCase().replace(/\s+/g, ' ');
  if (/tare/.test(t)) return 'tare';
  if (/cargo/.test(t)) return 'cargo';
  if (/max|csc|permissible/.test(t)) return 'csc';
  if (/verified|vgm|gross/.test(t)) return 'vgm';
  if (/slip/.test(t)) return 'slip';
  if (/date|time/.test(t)) return 'date';
  if (/booking/.test(t)) return 'booking';
  if (/\bsize\b/.test(t)) return 'size';
  if (/container/.test(t)) return 'container';
  return null;
}

function parseContainerSpec(text: string): ContainerSpec {
  const sizes = new Set<string>();
  for (const m of text.matchAll(/(?<!\d)(20|40|45|53)(?!\d)/g)) sizes.add(m[1]);

  const types = new Map<string, { alias: boolean; word: string }>();
  for (const { re, type, alias } of TYPE_PATTERNS) {
    const word = text.match(re)?.[0];
    if (word && !types.has(type)) types.set(type, { alias, word });
  }

  const spec: ContainerSpec = {};
  // A mixed summary ("2 X 20' GP, 3 X 40' HC") cannot be assigned to rows; the per-row columns decide instead.
  if (sizes.size === 1) spec.size = SIZE_CODES[[...sizes][0]];
  if (types.size === 1) {
    const [[type, hit]] = [...types];
    spec.type = type;
    if (hit.alias) spec.alias = hit.word;
  }
  return spec;
}

function parseCargoType(text: string): { type?: string; mixed: boolean } {
  if (isBlankCell(text)) return { mixed: false };
  const t = text.toLowerCase();
  const found = new Set<string>();
  if (/haz/.test(t)) found.add('HAZ');
  if (/reefer|refrigerat/.test(t)) found.add('REF');
  if (/onion/.test(t)) found.add('ONION');
  if (/odc|over.?dimension/.test(t)) found.add('ODC');
  if (/normal|general|(?<![a-z])gen(?![a-z])/.test(t)) found.add('GEN');
  if (found.size === 0 && /others?/.test(t)) found.add('ODC');
  return found.size === 1 ? { type: [...found][0], mixed: false } : { mixed: found.size > 1 };
}

function parseHazDetails(text: string, containerNo: string): { unNo: string; imdgClass: string } {
  const segments = text.split(';');
  const mine = segments.find((s) => containerNo && squash(s).includes(containerNo)) ?? (segments.length === 1 ? text : '');
  const un = mine.match(/UN\s*(?:No\.?)?\s*[:#-]?\s*(\d{4})/i)?.[1] ?? '';
  const imdg = mine.match(/IMDG\s*(?:Class)?\s*[:#-]?\s*(\d(?:\.\d)?)/i)?.[1] ?? '';
  return { unNo: un, imdgClass: imdg };
}

function parseMethod(text: string): VgmMethod | null {
  const m = text.match(/method\s*[-–:]?\s*([12])(?!\d)/i);
  return m ? (m[1] as VgmMethod) : null;
}

/** Reads a plain weight such as `21530`, `21,530.5 KG` or `23750 Kgs`; text like "AS PER DETAIL" yields ''. */
function parseWeightText(text: string): string {
  const m = text.replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  return m ? m[0] : '';
}

/** Returns `DD-MM-YYYY HH:MM`, or only `DD-MM-YYYY` when the document has no time of day. */
function parseDateTimeText(raw: string): string {
  const text = normalizeTime24Hour(raw);
  let dd = '';
  let mm = '';
  let yyyy = '';
  const dmy = text.match(/(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/);
  const ymd = text.match(/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/);
  if (dmy) [, dd, mm, yyyy] = dmy;
  else if (ymd) [, yyyy, mm, dd] = ymd;
  else return '';
  const date = `${dd.padStart(2, '0')}-${mm.padStart(2, '0')}-${yyyy}`;
  if (!parseWeighingTimestamp(date).isoDate) return '';
  const time = text.match(/(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/);
  return time ? `${date} ${time[1].padStart(2, '0')}:${time[2]}` : date;
}

const oneLine = (text: string) => text.replace(/\s*\n\s*/g, ' ').trim();

interface ContainerTable {
  table: string[][];
  rows: string[][];
  columns: Map<Column, number>;
}

function findContainerTables(tables: string[][][]): ContainerTable[] {
  const found: ContainerTable[] = [];
  for (const table of tables) {
    for (let r = 0; r < table.length; r += 1) {
      const columns = new Map<Column, number>();
      table[r].forEach((cell, idx) => {
        const col = classifyHeader(cell);
        if (col && !columns.has(col)) columns.set(col, idx);
      });
      if (columns.has('container') && columns.has('vgm')) {
        found.push({ table, rows: table.slice(r + 1), columns });
        break;
      }
    }
  }
  return found;
}

function collectPairs(tables: string[][][], skip: ReadonlySet<string[][]>): Pair[] {
  const pairs: Pair[] = [];
  for (const table of tables) {
    if (skip.has(table)) continue;
    for (const cells of table) {
      if (cells.length < 2 || cells.length > 3) continue;
      pairs.push({ label: oneLine(cells[cells.length - 2]).toLowerCase(), value: cells[cells.length - 1] });
    }
  }
  return pairs;
}

/**
 * Reads a VGM sheet written either by this tool (single or multi layout) or by hand in Word,
 * as long as it keeps the usual Annexure-1 labels and a "VGM CONTAINER DETAILS" table.
 */
export function parseVgmDocument(content: DocxTextContent): ParsedVgmDocument {
  const warnings: string[] = [];
  const containerTables = findContainerTables(content.tables);
  const pairs = collectPairs(content.tables, new Set(containerTables.map((t) => t.table)));
  const pick = (test: (label: string) => boolean): string => pairs.find((p) => test(p.label))?.value ?? '';

  const shipperName = oneLine(pick((l) => /^name of (the )?shipper/.test(l)));
  const shipperRegNo = oneLine(pick((l) => /shipper registration|registration \/ licen[cs]e/.test(l) && !/weighbridge/.test(l)));
  const weighbridgeText = pick((l) => /weighbridge registration|address of weighbridge/.test(l));
  const methodCell = pick((l) => /^weighing method/.test(l));
  const common = {
    booking: oneLine(pick((l) => /^booking no/.test(l))),
    containerNo: sanitizeContainerNo(pick((l) => /^container no/.test(l))),
    spec: parseContainerSpec(pick((l) => /^container size/.test(l))),
    csc: parseWeightText(pick((l) => /maximum permissible|csc plate/.test(l))),
    vgm: parseWeightText(pick((l) => /^verified gross mass/.test(l))),
    date: parseDateTimeText(pick((l) => /date\s*&?\s*time of weighing/.test(l))),
    slip: oneLine(pick((l) => /^weighing slip/.test(l))),
    cargo: parseCargoType(pick((l) => /^type\b/.test(l))),
    haz: pick((l) => /^if hazardous/.test(l)),
  };
  if (common.cargo.mixed) {
    warnings.push('The sheet lists mixed cargo types; check Cargo Type on each container.');
  }

  let method = parseMethod(methodCell);
  if (!method) {
    const everything = [...content.paragraphs, ...content.tables.flat(2)].join('\n');
    method = parseMethod(everything.match(/weighing method used[\s\S]{0,40}/i)?.[0] ?? '');
  }

  const rows: VgmContainerRow[] = [];
  const bookings = new Set<string>();
  const aliases = new Set<string>();
  let missingTime = 0;

  const buildRow = (cell: (col: Column) => string): VgmContainerRow => {
    const containerNo = sanitizeContainerNo(cell('container'));
    const own = parseContainerSpec(cell('size'));
    const spec: ContainerSpec = { ...common.spec, ...Object.fromEntries(Object.entries(own).filter(([, v]) => v)) };
    if (spec.alias) aliases.add(spec.alias.toUpperCase());
    const tare = parseWeightText(cell('tare'));
    const cargo = parseWeightText(cell('cargo'));
    let vgm = parseWeightText(cell('vgm')) || common.vgm;
    if (!vgm && tare && cargo) vgm = String(Number((parseWeight(tare) + parseWeight(cargo)).toFixed(2)));
    const date = parseDateTimeText(cell('date')) || common.date;
    if (date && !/\d:\d/.test(date)) missingTime += 1;
    const haz = common.cargo.type === 'HAZ' ? parseHazDetails(common.haz, containerNo) : { unNo: '', imdgClass: '' };
    const booking = oneLine(cell('booking')).toUpperCase() || common.booking.toUpperCase();
    if (booking && !isBlankCell(booking)) bookings.add(booking);
    return createEmptyRow({
      containerNo,
      ...(spec.size ? { containerSize: spec.size } : {}),
      ...(spec.type ? { containerType: spec.type } : {}),
      ...(common.cargo.type ? { cargoType: common.cargo.type } : {}),
      cscMaxWt: parseWeightText(cell('csc')) || common.csc || '32500',
      cargoWt: cargo,
      tareWt: tare,
      vgmWt: vgm,
      weighBridgeSlip: isBlankCell(cell('slip')) ? common.slip : oneLine(cell('slip')),
      weighingDateTime: date,
      unNo: haz.unNo,
      imdgClass: haz.imdgClass,
    });
  };

  for (const { rows: dataRows, columns } of containerTables) {
    for (const cells of dataRows) {
      const at = (col: Column) => {
        const idx = columns.get(col);
        return idx === undefined ? '' : (cells[idx] ?? '');
      };
      const serial = /^\d+$/.test((cells[0] ?? '').trim());
      const rawNo = sanitizeContainerNo(at('container'));
      if (/^[A-Z]{4}\d{7}$/.test(rawNo) || (serial && rawNo)) rows.push(buildRow(at));
    }
  }

  // Single-container sheets carry everything in the particulars table instead of a detail table.
  if (rows.length === 0 && common.containerNo) {
    rows.push(buildRow((col) => (col === 'container' ? common.containerNo : '')));
  }
  if (rows.length === 0) {
    throw new Error('No containers were found. The document needs a "Container Number" table with VGM weights.');
  }

  // "Cargo + Tare = VGM" breakdown on a single-container sheet fills the method-2 weights.
  const breakdown = methodCell.match(/([\d,.]+)\s*kgs?\s*\+\s*([\d,.]+)\s*kgs?\s*=\s*([\d,.]+)/i);
  if (breakdown && rows.length === 1 && !rows[0].cargoWt && !rows[0].tareWt) {
    rows[0].cargoWt = parseWeightText(breakdown[1]);
    rows[0].tareWt = parseWeightText(breakdown[2]);
  }

  if (bookings.size > 1) {
    warnings.push(`Several booking numbers found (${[...bookings].join(', ')}); only the first was used.`);
  }
  if (aliases.size > 0) {
    warnings.push(`Container type ${[...aliases].map((a) => `"${a}"`).join(', ')} was read as its closest ODeX type; verify it.`);
  }
  if (missingTime > 0) {
    warnings.push(`The sheet gives a weighing date but no time for ${missingTime} container(s); add the time before filling.`);
  }

  return {
    bookingNo: [...bookings][0] ?? '',
    method,
    shipperName,
    shipperRegNo,
    weighbridgeText: oneLine(weighbridgeText),
    rows,
    warnings,
  };
}

function matchCustomer(customers: CustomerRecord[], name: string, regNo: string): CustomerRecord | null {
  const sName = squash(name);
  const sReg = squash(regNo);
  if (sName) {
    const exact = customers.find((c) => squash(c.name) === sName);
    if (exact) return exact;
  }
  if (sReg.length >= 5) {
    const byReg = customers.find((c) => squash(c.regNo) === sReg);
    if (byReg) return byReg;
  }
  if (sName.length >= 6) {
    return customers.find((c) => squash(c.name).length >= 6 && (sName.includes(squash(c.name)) || squash(c.name).includes(sName))) ?? null;
  }
  return null;
}

function matchWeighbridge(weighbridges: WeighbridgeRecord[], text: string): WeighbridgeRecord | null {
  const sText = squash(text);
  if (!sText) return null;
  const hits = weighbridges.filter((w) => {
    const sName = squash(w.name);
    const sReg = squash(w.regNo);
    return (sName.length >= 3 && sText.includes(sName)) || (sReg.length >= 4 && sText.includes(sReg));
  });
  hits.sort((a, b) => squash(b.name).length - squash(a.name).length);
  return hits[0] ?? null;
}

/** Applies a parsed sheet to the current batch, selecting the matching Customer and Weighbridge when known. */
export function applyParsedVgm(
  prev: VgmBatch,
  parsed: ParsedVgmDocument,
  customers: CustomerRecord[],
  weighbridges: WeighbridgeRecord[],
): VgmImportResult {
  const notes: string[] = [];
  const warnings = [...parsed.warnings];
  const next: VgmBatch = { ...prev, rows: parsed.rows, activeIndex: 0 };

  notes.push(`${parsed.rows.length} container${parsed.rows.length === 1 ? '' : 's'}`);
  if (parsed.bookingNo) {
    next.bookingNo = parsed.bookingNo;
    notes.push(`booking ${parsed.bookingNo}`);
  } else {
    warnings.push('No booking number found in the sheet; enter it manually.');
  }
  if (parsed.method) {
    next.method = parsed.method;
    notes.push(`Method-${parsed.method}`);
  }

  if (parsed.shipperName || parsed.shipperRegNo) {
    const customer = matchCustomer(customers, parsed.shipperName, parsed.shipperRegNo);
    if (customer) {
      next.customerId = customer.id;
      notes.push(`shipper ${customer.name}`);
    } else {
      warnings.push(`Shipper "${parsed.shipperName || parsed.shipperRegNo}" is not in Customers; the selected customer was kept.`);
    }
  }
  if (parsed.weighbridgeText) {
    const wb = matchWeighbridge(weighbridges, parsed.weighbridgeText);
    if (wb) {
      next.weighbridgeId = wb.id;
      notes.push(`weighbridge ${wb.name}`);
    } else {
      warnings.push(
        `Weighbridge "${parsed.weighbridgeText.slice(0, 60)}" is not in Weighbridges; the selected weighbridge was kept.`,
      );
    }
  }
  if (!next.shippingLineId) warnings.push('Choose the Shipping Line; the sheet does not carry it.');

  return { batch: next, notes, warnings };
}
