import { strFromU8, unzipSync } from 'fflate';
import type { DocxTextContent } from '../domain/vgmImport';

/** Word documents for a handful of containers are tiny; anything near these limits is not a VGM sheet. */
const MAX_DOCX_BYTES = 10 * 1024 * 1024;
const MAX_DOCUMENT_XML_BYTES = 30 * 1024 * 1024;

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const code = body[1].toLowerCase() === 'x' ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return XML_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function cleanLine(line: string): string {
  return line.replace(/[   \t]/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanLines(lines: string[]): string {
  return lines
    .flatMap((l) => l.split('\n'))
    .map(cleanLine)
    .filter(Boolean)
    .join('\n');
}

// Text runs, structural start/end tags (tbl/tr/tc/p), and soft breaks. `w:tblPr`, `w:pPr`, `w:tcPr`... never match
// because the tag name must be followed by whitespace, `/` or `>`.
const TOKEN =
  /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<(\/?)w:(tbl|tr|tc|p)(?=[\s/>])[^>]*?(\/?)>|<w:(tab|br|cr)(?=[\s/>])[^>]*?\/?>/g;

/** Extracts tables (rows -> cells -> text) and free paragraphs from WordprocessingML without needing a DOM. */
export function parseWordXml(xml: string): DocxTextContent {
  const tables: string[][][] = [];
  const paragraphs: string[] = [];

  let depth = 0;
  let table: string[][] = [];
  let row: string[] = [];
  let cellLines: string[] = [];
  let para = '';

  const endParagraph = () => {
    if (depth > 0) cellLines.push(para);
    else if (para.trim()) paragraphs.push(cleanLine(para));
    para = '';
  };

  for (const m of xml.matchAll(TOKEN)) {
    const [, text, closing, tag, selfClosing, soft] = m;
    if (text !== undefined) {
      para += decodeXml(text);
    } else if (soft) {
      para += soft === 'tab' ? ' ' : '\n';
    } else if (tag === 'p') {
      if (closing || selfClosing) endParagraph();
    } else if (tag === 'tbl') {
      if (closing) {
        depth = Math.max(0, depth - 1);
        if (depth === 0) {
          if (table.length > 0) tables.push(table);
          table = [];
        }
      } else if (!selfClosing) {
        depth += 1;
        if (depth === 1) table = [];
      }
    } else if (depth === 1 && tag === 'tr') {
      if (closing) {
        if (row.length > 0) table.push(row);
        row = [];
      } else {
        row = [];
      }
    } else if (depth === 1 && tag === 'tc') {
      if (closing) {
        row.push(cleanLines([...cellLines, para]));
        cellLines = [];
        para = '';
      } else {
        cellLines = [];
        para = '';
      }
    }
  }
  if (para.trim()) endParagraph();
  return { tables, paragraphs };
}

/** Reads the text content of a `.docx` (Open XML) file. Throws a readable error for anything else. */
export function readDocxText(bytes: Uint8Array): DocxTextContent {
  if (bytes.length > MAX_DOCX_BYTES) throw new Error('The file is too large to be a VGM sheet (over 10 MB).');
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('This is not a .docx file. Legacy .doc files must be re-saved as .docx first.');
  }
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => f.name === 'word/document.xml' && f.originalSize <= MAX_DOCUMENT_XML_BYTES,
    });
  } catch {
    throw new Error('The .docx file is damaged or password protected and could not be opened.');
  }
  const xml = files['word/document.xml'];
  if (!xml) throw new Error('The .docx file has no readable document body.');
  return parseWordXml(strFromU8(xml));
}
