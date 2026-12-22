import { toAscii } from './latin.ts';
import { fullName } from './model.ts';
import { STATUS_TEXT, type Placed } from './results.ts';
import { formatClock, formatDate, formatElapsed } from './time.ts';
import type { OEvent } from './types.ts';

export interface ReceiptLine {
  text: string;
  bold?: boolean;
  /** Double height and width, so half as many characters fit. */
  large?: boolean;
  centre?: boolean;
}

function wrap(text: string, width: number): string[] {
  const lines = [''];
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (lines.at(-1) && lines.at(-1)!.length + 1 + word.length <= width) {
      lines[lines.length - 1] += ` ${word}`;
      continue;
    }
    for (; word.length > width; word = word.slice(width)) lines.push(word.slice(0, width));
    lines.push(word);
  }
  return lines.filter(Boolean);
}

/** The splits slip. `width` is how many normal characters fit on a line: 32 on 58 mm paper, 48 on 80 mm. */
export function receipt(event: OEvent, r: Placed, width: number, finishers: number): ReceiptLine[] {
  const lines: ReceiptLine[] = [];
  const add = (text: string, style: Omit<ReceiptLine, 'text'> = {}) =>
    lines.push(...wrap(toAscii(text), style.large ? Math.floor(width / 2) : width).map((t) => ({ text: t, ...style })));
  const rule = () => lines.push({ text: '-'.repeat(width) });
  const pair = (left: string, right: string, style = {}) => {
    const l = toAscii(left).slice(0, width - right.length - 1);
    lines.push({ text: l + right.padStart(width - l.length), ...style });
  };
  const scored = r.course?.kind === 'score';

  add(event.name, { bold: true, centre: true });
  add(formatDate(event.date), { centre: true });
  rule();
  add(fullName(r.entry), { large: true });
  add([r.entry.club, r.entry.ageClass].filter(Boolean).join(', '));
  add(`${r.course?.name ?? 'No course'}  Card ${r.read?.card || r.entry.card || '-'}`);
  rule();

  if (scored) {
    // Points in the middle: "45   40    12:34     2:10"
    table(['Ctrl', 'Pts', 'Time', 'Leg'], r.splits.map((s) => [s.code, String(s.points), formatElapsed(s.time), formatElapsed(s.leg)]));
  } else {
    table(['No', 'Ctrl', 'Time', 'Leg'], r.splits.map((s, i) => [String(i + 1), s.code, s.state === 'missing' ? 'missing' : formatElapsed(s.time), formatElapsed(s.leg)]));
  }
  if (r.time !== null) row(['', 'F', formatElapsed(r.time), formatElapsed(r.finishLeg)]);
  if (r.additional.length) add(`Other punches: ${r.additional.map((s) => s.code).join(' ')}`);
  rule();

  if (r.start !== null) pair('Start', formatClock(r.start));
  if (r.finish !== null) pair('Finish', formatClock(r.finish));
  if (scored && r.score !== null) {
    pair('Points', String(r.gross));
    if (r.penalty) pair(`Late (limit ${r.course!.score.timeLimit} min)`, `-${r.penalty}`);
    pair('Time', formatElapsed(r.time));
    add(`Score ${r.score}`, { large: true });
  } else if (r.time !== null) add(`Time ${formatElapsed(r.time)}`, { large: true });
  if (r.status !== 'ok') {
    add(STATUS_TEXT[r.status], { large: true });
    const missing = r.splits.flatMap((s, i) => (s.state === 'missing' ? [`${i + 1} (${s.code})`] : []));
    if (r.status === 'mp') add(`Missing: ${missing.join(', ')}`);
  } else if (r.position !== null) add(`Position so far: ${r.position} of ${finishers}`, { bold: true });
  else add('Non-competitive');
  return lines;

  function row(cells: string[]) {
    const last = Math.floor((width - 10) / 2);
    lines.push({ text: cells[0].padEnd(5).slice(0, 5) + cells[1].padEnd(5).slice(0, 5) + cells[2].padStart(last) + cells[3].padStart(last) });
  }
  function table(header: string[], body: string[][]) {
    row(header);
    body.forEach(row);
  }
}

/** Commands understood by nearly every receipt printer (ESC/POS). */
export function escPos(lines: readonly ReceiptLine[]): Uint8Array<ArrayBuffer> {
  const ESC = 0x1b;
  const GS = 0x1d;
  const bytes: number[] = [ESC, 0x40]; // Start afresh.
  for (const { text, bold, large, centre } of lines) {
    bytes.push(ESC, 0x61, centre ? 1 : 0, ESC, 0x45, bold ? 1 : 0, GS, 0x21, large ? 0x11 : 0);
    for (const ch of text) bytes.push(ch.charCodeAt(0));
    bytes.push(0x0a);
  }
  bytes.push(GS, 0x21, 0, ESC, 0x45, 0, ESC, 0x64, 4); // Feed past the tear-off bar.
  return new Uint8Array(bytes);
}
