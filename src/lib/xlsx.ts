import { strFromU8, unzipSync } from 'fflate';

const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function parseXml(text: string): Document {
  return new DOMParser().parseFromString(text, 'application/xml');
}

function byTag(parent: Document | Element, tag: string): Element[] {
  return [...parent.getElementsByTagNameNS('*', tag)];
}

function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Reads the first worksheet of an .xlsx file as rows of raw cell values (strings or numbers). */
export function readFirstSheet(data: Uint8Array): (string | number | null)[][] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch {
    throw new Error('This does not look like an Excel (.xlsx) file.');
  }
  const text = (path: string) => (files[path] ? strFromU8(files[path]) : null);

  const workbook = text('xl/workbook.xml');
  if (!workbook) throw new Error('This does not look like an Excel (.xlsx) file.');
  const firstSheet = byTag(parseXml(workbook), 'sheet')[0];
  const relId = firstSheet?.getAttributeNS(REL_NS, 'id') ?? firstSheet?.getAttribute('r:id');
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const rels = text('xl/_rels/workbook.xml.rels');
  if (rels && relId) {
    const target = byTag(parseXml(rels), 'Relationship')
      .find((r) => r.getAttribute('Id') === relId)
      ?.getAttribute('Target');
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  }
  const sheet = text(sheetPath);
  if (!sheet) throw new Error('Could not find a worksheet in the file.');

  const shared = text('xl/sharedStrings.xml');
  const strings = shared ? byTag(parseXml(shared), 'si').map((si) => byTag(si, 't').map((t) => t.textContent).join('')) : [];

  return byTag(parseXml(sheet), 'row').map((row) => {
    const values: (string | number | null)[] = [];
    for (const cell of byTag(row, 'c')) {
      const ref = cell.getAttribute('r');
      const index = ref ? columnIndex(ref) : values.length;
      const type = cell.getAttribute('t');
      const v = byTag(cell, 'v')[0]?.textContent ?? null;
      let value: string | number | null;
      if (type === 'inlineStr') value = byTag(cell, 't').map((t) => t.textContent).join('');
      else if (type === 's') value = v === null ? null : (strings[Number(v)] ?? null);
      else if (type === 'str' || type === 'b' || type === 'e') value = v;
      else value = v === null ? null : Number(v);
      while (values.length < index) values.push(null);
      values[index] = value;
    }
    return values;
  });
}
