import { isoDateTime } from './time.ts';
import { groupResults, type Grouping, type Placed, type ResultGroup, type Split } from './results.ts';
import type { Course, OEvent } from './types.ts';

/** Ours, for the one thing that IOF XML has no place for: the age class when results are by course. */
const EXTENSION_NS = 'https://github.com/davidcurrie/open-o';

// Control characters aren't allowed in XML at all, even escaped.
export const escapeXml = (s: string): string =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

type Node = string | false | null | undefined | Node[];

const el = (name: string, content: Node | number, attributes: Record<string, string> = {}): string => {
  const attrs = Object.entries(attributes).map(([k, v]) => ` ${k}="${escapeXml(v)}"`).join('');
  if (typeof content !== 'object') return `<${name}${attrs}>${escapeXml(String(content))}</${name}>`;
  const inner = [content].flat(9).filter(Boolean).join('\n');
  return `<${name}${attrs}>\n${inner.replace(/^/gm, '  ')}\n</${name}>`;
};

export interface XmlOptions {
  grouping: Grouping;
  splits: boolean;
}

/** An IOF XML 3.0 ResultList. */
export function exportXml(event: OEvent, { grouping, splits }: XmlOptions, now = new Date()): string {
  const groups = groupResults(event, grouping);
  const waiting = event.entries.some((e) => !e.readId && e.status === 'auto' && e.manualFinish === null);
  const seconds = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n${el(
    'ResultList',
    [
      el('Event', [el('Name', event.name), el('StartTime', [el('Date', event.date)])]),
      groups.map((g) => classResult(event, g, splits)),
    ],
    {
      xmlns: 'http://www.orienteering.org/datastandard/3.0',
      iofVersion: '3.0',
      createTime: isoDateTime(today, seconds),
      creator: 'Open-O',
      status: waiting ? 'Snapshot' : 'Complete',
    },
  )}\n`;
}

function classResult(event: OEvent, group: ResultGroup, splits: boolean): string {
  return el('ClassResult', [
    el('Class', [el('Name', group.className ?? group.course.name)]),
    course(group.course),
    group.results.map((r) => personResult(event, r, group, splits)),
  ]);
}

const course = (c: Course) =>
  el('Course', [
    el('Name', c.name),
    c.length !== null && el('Length', c.length),
    c.climb !== null && el('Climb', c.climb),
    c.kind === 'line' && el('NumberOfControls', c.controls.length),
  ]);

function status(r: Placed): string {
  if (r.status === 'ok') return r.entry.nonCompetitive ? 'NotCompeting' : 'OK';
  return ({ mp: 'MissingPunch', dnf: 'DidNotFinish', dns: 'DidNotStart', dsq: 'Disqualified', nostart: 'Finished', nocourse: 'Finished', out: 'Inactive' } as const)[r.status];
}

function personResult(event: OEvent, r: Placed, group: ResultGroup, splits: boolean): string {
  const { entry } = r;
  const showTime = r.time !== null && r.time >= 0 && r.status !== 'dns';
  const split = (s: Split) =>
    el('SplitTime', [el('ControlCode', s.code), s.time !== null && s.time >= 0 && el('Time', s.time)], s.state === 'ok' ? {} : { status: s.state === 'missing' ? 'Missing' : 'Additional' });
  return el('PersonResult', [
    el('EntryId', entry.id),
    el('Person', [entry.fedId && el('Id', entry.fedId), el('Name', [el('Family', entry.surname), el('Given', entry.firstName)])]),
    entry.club && el('Organisation', [el('Name', entry.club)]),
    el('Result', [
      r.start !== null && r.status !== 'dns' && el('StartTime', isoDateTime(event.date, r.start)),
      // From the start, so that it is on the next day if they finished after midnight.
      showTime && el('FinishTime', isoDateTime(event.date, r.start! + r.time!)),
      showTime && el('Time', r.time!),
      r.behind !== null && el('TimeBehind', r.behind),
      r.position !== null && el('Position', r.position),
      el('Status', status(r)),
      r.score !== null && showTime && el('Score', r.score, { type: 'Total' }),
      r.score !== null && showTime && r.penalty > 0 && el('Score', r.penalty, { type: 'Penalty' }),
      splits && r.read && [...r.splits, ...r.additional].map(split),
      entry.card && el('ControlCard', entry.card, { punchingSystem: 'SI' }),
    ]),
    // By course, the class isn't in <Class>. Other programs ignore this, but it isn't lost.
    group.className === null &&
      entry.ageClass &&
      el('Extensions', [el('AgeClass', entry.ageClass, { xmlns: EXTENSION_NS })]),
  ]);
}
