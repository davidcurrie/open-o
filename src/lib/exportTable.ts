import { formatDate, formatElapsed } from './time.ts';
import { STATUS_SHORT, type Grouping, type Placed, type ResultGroup } from './results.ts';
import type { OEvent } from './types.ts';

/** What results look like on paper and on a page: shared by the HTML and PDF exports, and the results screen. */

export interface TableOptions {
  grouping: Grouping;
  splits: boolean;
}

export const positionText = (r: Placed): string => (r.position !== null ? String(r.position) : r.status === 'ok' ? 'n/c' : '');

/** The time, or why there isn't one. */
export const timeText = (r: Placed): string => (r.status === 'ok' ? formatElapsed(r.time) : STATUS_SHORT[r.status]);

export const behindText = (r: Placed): string => (r.behind ? `+${formatElapsed(r.behind)}` : '');

export const scoreText = (r: Placed): string => (r.status === 'ok' && r.score !== null ? String(r.score) : '');
export const penaltyText = (r: Placed): string => (r.status === 'ok' && r.penalty ? `-${r.penalty}` : '');

/** "7 people, 5.2 km, 150 m climb, 18 controls" */
export function describeGroup(g: ResultGroup): string {
  const { length, climb, kind, controls, score } = g.course;
  return [
    `${g.results.length} ${g.results.length === 1 ? 'person' : 'people'}`,
    length && kind === 'line' && `${(length / 1000).toFixed(1)} km`,
    climb && kind === 'line' && `${climb} m climb`,
    kind === 'line' ? `${controls.length} controls` : `${score.timeLimit} minutes`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** The columns before any splits. The class is left out when it is already the heading. */
export function columns(g: ResultGroup): { title: string; numeric: boolean; value: (r: Placed) => string }[] {
  const scored = g.course.kind === 'score';
  return [
    { title: 'Pos', numeric: true, value: positionText },
    { title: 'Name', numeric: false, value: (r) => `${r.entry.firstName} ${r.entry.surname}`.trim() },
    { title: 'Club', numeric: false, value: (r) => r.entry.club },
    ...(g.className === null ? [{ title: 'Class', numeric: false, value: (r: Placed) => r.entry.ageClass }] : []),
    ...(scored
      ? [
          { title: 'Score', numeric: true, value: scoreText },
          { title: 'Penalty', numeric: true, value: penaltyText },
        ]
      : []),
    { title: 'Time', numeric: true, value: timeText },
    ...(scored ? [] : [{ title: 'Behind', numeric: true, value: behindText }]),
  ];
}

export interface SplitCell {
  /** Control code, with points on a score course. */
  label: string;
  total: string;
  leg: string;
  missing: boolean;
}

/** One cell for each control and the finish. */
export function splitCells(r: Placed): SplitCell[] {
  if (!r.read) return [];
  const scored = r.course?.kind === 'score';
  const cells = r.splits.map((s) => ({
    label: scored ? `${s.code} (${s.points})` : s.code,
    total: s.state === 'missing' ? '-----' : formatElapsed(s.time),
    leg: formatElapsed(s.leg),
    missing: s.state === 'missing',
  }));
  if (r.time !== null) cells.push({ label: 'F', total: formatElapsed(r.time), leg: formatElapsed(r.finishLeg), missing: false });
  return cells;
}

/** "1 (101)" for each control of a line course. Empty for a score course, where everyone's route is different. */
export function splitHeader(g: ResultGroup): string[] {
  return g.course.kind === 'score' ? [] : [...g.course.controls.map((c, i) => `${i + 1} (${c})`), 'F'];
}

export const additionalText = (r: Placed): string =>
  r.additional.map((s) => `*${s.code}${s.time === null ? '' : ` ${formatElapsed(s.time)}`}`).join('  ');

export const subtitle = (event: OEvent): string => formatDate(event.date);

/** "Club-Night-splits.pdf" */
export function fileName(event: OEvent, extension: string, splits: boolean): string {
  const name = event.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'event';
  return `${name}-${splits ? 'splits' : 'results'}.${extension}`;
}
