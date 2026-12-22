import { jsPDF } from 'jspdf';
import { autoTable, type RowInput } from 'jspdf-autotable';
import { additionalText, columns, describeGroup, splitCells, splitHeader, subtitle, type TableOptions } from './exportTable.ts';
import { groupResults, type Placed, type ResultGroup } from './results.ts';
import { toLatin1 } from './latin.ts';
import type { OEvent } from './types.ts';

const MARGIN = 12;
const SPLITS_PER_LINE = 14;

/** A4: portrait for results, landscape with splits. */
export function exportPdf(event: OEvent, { grouping, splits }: TableOptions): ArrayBuffer {
  const doc = new jsPDF({ orientation: splits ? 'landscape' : 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: toLatin1(event.name) });
  const { width, height } = doc.internal.pageSize;
  doc.setFontSize(16).text(toLatin1(event.name), MARGIN, 16);
  doc.setFontSize(10).setTextColor(90).text(toLatin1(subtitle(event)), MARGIN, 22);
  let y = 31;
  for (const group of groupResults(event, grouping)) {
    // Keep a heading with at least the first few results.
    if (y > height - 45) {
      doc.addPage();
      y = 16;
    }
    doc.setFontSize(12).setTextColor(0).setFont('helvetica', 'bold').text(toLatin1(group.title), MARGIN, y);
    doc.setFontSize(9).setTextColor(90).setFont('helvetica', 'normal').text(toLatin1(describeGroup(group)), MARGIN, y + 4.5);
    const { head, body, numeric } = splits ? splitTable(group) : plainTable(group);
    autoTable(doc, {
      startY: y + 7,
      margin: { left: MARGIN, right: MARGIN, top: 14, bottom: 14 },
      head,
      body,
      theme: 'plain',
      rowPageBreak: 'avoid',
      styles: { fontSize: splits ? 7 : 9, cellPadding: splits ? 0.7 : 1.1, lineColor: 215, lineWidth: { bottom: 0.1 }, textColor: 20, valign: 'top' },
      headStyles: { fillColor: [240, 240, 242], fontStyle: 'bold' },
      columnStyles: Object.fromEntries(numeric.map((i) => [i, { halign: 'right' as const }])),
      didParseCell: ({ section, column, cell }) => {
        if (section === 'head' && numeric.includes(column.index)) cell.styles.halign = 'right';
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 11;
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8).setTextColor(120).text(`${i} / ${pages}`, width - MARGIN, height - 7, { align: 'right' });
  }
  return doc.output('arraybuffer');
}

interface Table {
  head: RowInput[];
  body: RowInput[];
  /** Which columns line up on the right. */
  numeric: number[];
}

function plainTable(group: ResultGroup): Table {
  const cols = columns(group);
  return {
    head: [cols.map((c) => c.title)],
    body: group.results.map((r) => cols.map((c) => toLatin1(c.value(r)))),
    numeric: cols.flatMap((c, i) => (c.numeric ? [i] : [])),
  };
}

const chunk = <T>(items: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** Who they are takes up three columns, then splits wrap onto as many lines as they need. */
function splitTable(group: ResultGroup): Table {
  const scored = group.course.kind === 'score';
  const header = chunk(splitHeader(group), SPLITS_PER_LINE);
  const across = scored ? SPLITS_PER_LINE : Math.max(1, header[0]?.length ?? 0);
  const fill = (cells: string[]) => [...cells, ...Array<string>(across - cells.length).fill('')];
  const head = (header.length ? header : [[]]).map((line, i) => [...(i ? ['', '', ''] : ['Pos', 'Name', scored ? 'Score' : 'Time']), ...fill(line)]);
  const values = Object.fromEntries(columns(group).map((c) => [c.title, c.value]));
  const body = group.results.flatMap((r: Placed) => {
    const lines = chunk(
      splitCells(r).map((c) => (scored ? `${c.label}\n${c.total}\n${c.leg}` : `${c.total}\n${c.leg}`)),
      SPLITS_PER_LINE,
    );
    const about = [r.entry.club, group.className === null ? r.entry.ageClass : ''].filter(Boolean).join(', ');
    const result = scored && r.status === 'ok' ? `${values.Score(r)}\n${values.Time(r)}` : values.Time(r);
    const rows: RowInput[] = (lines.length ? lines : [[]]).map((line, i) => [
      ...(i ? ['', '', ''] : [values.Pos(r), toLatin1(`${values.Name(r)}\n${about}`), result]),
      ...fill(line),
    ]);
    if (r.additional.length) rows.push(['', { content: `Other punches: ${additionalText(r)}`, colSpan: across + 2, styles: { textColor: 110 } }]);
    return rows;
  });
  return { head, body, numeric: [0, ...Array.from({ length: across + 1 }, (_, i) => i + 2)] };
}
