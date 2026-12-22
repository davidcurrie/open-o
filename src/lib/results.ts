import { elapsed } from './time.ts';
import { natural, normaliseCard, pointsFor } from './model.ts';
import type { CardData, CardRead, Course, Entry, OEvent, Punch } from './types.ts';

export type Status =
  | 'ok'
  | 'mp'
  | 'dnf'
  | 'dns'
  | 'dsq'
  /** Downloaded, but the start time is missing or after the finish. */
  | 'nostart'
  | 'nocourse'
  /** Not downloaded yet. */
  | 'out';

export interface Split {
  code: string;
  state: 'ok' | 'missing' | 'additional';
  /** Seconds since the start. */
  time: number | null;
  /** Seconds since the control before, or null if that has no time. */
  leg: number | null;
  /** Score courses only. */
  points: number;
}

export interface Result {
  entry: Entry;
  course: Course | null;
  read: CardRead | null;
  status: Status;
  start: number | null;
  finish: number | null;
  /** Seconds taken, whenever there is a start and finish. */
  time: number | null;
  /** The controls of a line course in course order, or those visited on a score course in the order visited. */
  splits: Split[];
  /** Other punches, including repeats. */
  additional: Split[];
  finishLeg: number | null;
  /** Score courses only. */
  gross: number;
  penalty: number;
  score: number | null;
}

export interface Placed extends Result {
  /** Null unless they finished correctly and are competitive. */
  position: number | null;
  /** Seconds behind the winner; line courses only. */
  behind: number | null;
}

export const STATUS_TEXT: Record<Status, string> = {
  ok: 'OK',
  mp: 'Mispunched',
  dnf: 'Did not finish',
  dns: 'Did not start',
  dsq: 'Disqualified',
  nostart: 'Start time missing or wrong',
  nocourse: 'No course',
  out: 'Not downloaded',
};
export const STATUS_SHORT: Record<Status, string> = { ok: '', mp: 'mp', dnf: 'dnf', dns: 'dns', dsq: 'dsq', nostart: 'no time', nocourse: 'no course', out: '' };

/**
 * Lines punches up with the course, finding as many controls in the right order as possible. Gives the index
 * of the punch for each control, or -1 if it is missing. Extra punches between controls don't matter.
 */
export function matchLine(controls: readonly string[], punches: readonly Pick<Punch, 'code'>[]): number[] {
  const n = controls.length;
  const m = punches.length;
  const wanted = controls.map((c) => new Set(c.split('/').map(Number)));
  // best[i][j]: how many controls from i on can be found in the punches from j on.
  const best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], wanted[i].has(punches[j].code) ? 1 + best[i + 1][j + 1] : 0);
    }
  }
  const found = new Array<number>(n).fill(-1);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (wanted[i].has(punches[j].code) && best[i][j] === 1 + best[i + 1][j + 1]) found[i++] = j++;
    else if (best[i][j + 1] === best[i][j]) j++;
    else i++;
  }
  return found;
}

export function computeResult(event: OEvent, entry: Entry, read: CardRead | null): Result {
  const course = event.courses.find((c) => c.id === entry.courseId) ?? null;
  const times = event.startFrom === 'punch' ? [read?.start, entry.startTime] : [entry.startTime, read?.start];
  const start = entry.manualStart ?? times[0] ?? times[1] ?? null;
  const finish = entry.manualFinish ?? read?.finish ?? null;
  const time = start !== null && finish !== null ? elapsed(start, finish) : null;
  const punches = read?.punches ?? [];
  const since = (t: number | null) => (t === null || start === null ? null : elapsed(start, t));

  let splits: Split[];
  const additional: Split[] = [];
  const extra = (p: Punch) => additional.push({ code: String(p.code), state: 'additional', time: since(p.time), leg: null, points: 0 });
  let missing = false;
  let gross = 0;

  if (course?.kind === 'score') {
    const available = new Map(course.controls.flatMap((c) => c.split('/').map((code) => [Number(code), c] as const)));
    const visited = new Set<string>();
    splits = [];
    for (const p of punches) {
      const control = available.get(p.code);
      if (control === undefined || visited.has(control)) {
        extra(p);
        continue;
      }
      visited.add(control);
      const points = pointsFor(course.score, String(p.code));
      gross += points;
      splits.push({ code: String(p.code), state: 'ok', time: since(p.time), leg: null, points });
    }
  } else {
    const controls = course?.controls ?? [];
    const found = matchLine(controls, punches);
    const used = new Set(found);
    splits = controls.map((code, i) => {
      if (found[i] >= 0) return { code: String(punches[found[i]].code), state: 'ok', time: since(punches[found[i]].time), leg: null, points: 0 };
      if (!code.split('/').some((c) => event.voidControls.includes(c))) missing = true;
      return { code, state: 'missing', time: null, leg: null, points: 0 };
    });
    if (read) punches.forEach((p, i) => used.has(i) || extra(p));
  }

  let previous: number | null = 0;
  for (const split of splits) {
    split.leg = split.time !== null && previous !== null ? split.time - previous : null;
    previous = split.time;
  }
  const finishLeg = time !== null && previous !== null && read ? time - previous : null;

  let penalty = 0;
  let score: number | null = null;
  if (course?.kind === 'score' && time !== null) {
    const late = Math.max(0, time - course.score.timeLimit * 60);
    penalty = Math.ceil(late / 60) * course.score.penaltyPerMinute;
    score = gross - penalty;
    if (!course.score.allowNegative) score = Math.max(0, score);
  }

  const status = (): Status => {
    if (entry.status !== 'auto' && entry.status !== 'ok') return entry.status;
    if (!read && entry.manualFinish === null) return 'out';
    if (!course) return 'nocourse';
    if (finish === null) return 'dnf';
    if (time === null || time < 0) return 'nostart';
    // Without a card there is nothing to check: the organiser typed in the finish time.
    return missing && read && entry.status !== 'ok' ? 'mp' : 'ok';
  };
  return { entry, course, read, status: status(), start, finish, time, splits, additional, finishLeg, gross, penalty, score };
}

export function computeAll(event: OEvent): Map<string, Result> {
  const reads = new Map(event.reads.map((r) => [r.id, r]));
  return new Map(event.entries.map((e) => [e.id, computeResult(event, e, (e.readId && reads.get(e.readId)) || null)]));
}

const ORDER: Record<Status, number> = { ok: 0, nostart: 2, nocourse: 2, mp: 3, dnf: 4, dsq: 5, dns: 6, out: 7 };

/** Puts people on the same course in order and gives them positions. Equal results share a position. */
export function rank(results: readonly Result[]): Placed[] {
  const order = (r: Result) => (r.status === 'ok' && r.entry.nonCompetitive ? 1 : ORDER[r.status]);
  const scored = results[0]?.course?.kind === 'score';
  const compare = (a: Result, b: Result) =>
    order(a) - order(b) ||
    (a.status !== 'ok' ? 0 : (scored ? b.score! - a.score! : 0) || a.time! - b.time!);
  const sorted = [...results].sort((a, b) => compare(a, b) || natural(a.entry.surname, b.entry.surname) || natural(a.entry.firstName, b.entry.firstName));
  const winner = sorted[0];
  let position = 0;
  return sorted.map((r, i) => {
    if (order(r) !== 0) return { ...r, position: null, behind: null };
    if (i === 0 || compare(sorted[i - 1], r) !== 0) position = i + 1;
    return { ...r, position, behind: scored ? null : r.time! - winner.time! };
  });
}

export type Grouping = 'course' | 'class';

export interface ResultGroup {
  title: string;
  /** Null when grouped by course. */
  className: string | null;
  course: Course;
  results: Placed[];
}

/**
 * Results by course, or by age class within each course (people of one class can be on different courses, and
 * those can't be compared). People still to download are left out, as are those without a course.
 */
export function groupResults(event: OEvent, grouping: Grouping, all = computeAll(event)): ResultGroup[] {
  const known = [...all.values()].filter((r) => r.status !== 'out' && r.course);
  const groups: ResultGroup[] = [];
  for (const course of event.courses) {
    const onCourse = known.filter((r) => r.course!.id === course.id);
    if (!onCourse.length) continue;
    if (grouping === 'course') {
      groups.push({ title: course.name, className: null, course, results: rank(onCourse) });
      continue;
    }
    for (const className of new Set(onCourse.map((r) => r.entry.ageClass))) {
      const results = rank(onCourse.filter((r) => r.entry.ageClass === className));
      const name = className || 'No class';
      groups.push({ title: name === course.name ? name : `${name} (${course.name})`, className: name, course, results });
    }
  }
  return grouping === 'class' ? groups.sort((a, b) => natural(a.className!, b.className!) || natural(a.course.name, b.course.name)) : groups;
}

/** The course that best explains the punches, for someone who isn't entered. */
export function guessCourse(courses: readonly Course[], card: Pick<CardData, 'punches'>): Course | null {
  let best: Course | null = null;
  let bestFit = 0;
  for (const course of courses) {
    if (!course.controls.length) continue;
    const codes = new Set(card.punches.map((p) => p.code));
    const visited = course.controls.filter((c) => c.split('/').some((code) => codes.has(Number(code)))).length;
    // A score course includes nearly every control, so count how much of the card it explains instead.
    const fit =
      course.kind === 'score'
        ? (visited / Math.max(1, codes.size)) * 0.9
        : matchLine(course.controls, card.punches).filter((i) => i >= 0).length / Math.max(course.controls.length, codes.size);
    if (fit > bestFit) [best, bestFit] = [course, fit];
  }
  return bestFit >= 0.5 ? best : null;
}

export type Filing =
  /** The download now belongs to this entry. */
  | { kind: 'filed'; entry: Entry }
  /** This card was already downloaded with exactly the same punches. */
  | { kind: 'repeat'; entry: Entry | null; read: CardRead }
  /** The entry already has a different download, so someone has to decide. */
  | { kind: 'conflict'; entry: Entry }
  | { kind: 'several' | 'unknown'; entry: null };

/** Works out who a card belongs to. Changes nothing. */
export function fileCard(event: OEvent, card: CardData): Filing {
  const content = (c: CardData) => JSON.stringify([c.start, c.finish, c.punches.map((p) => [p.code, p.time])]);
  const repeat = event.reads.findLast((r) => r.card === card.card && content(r) === content(card));
  if (repeat) return { kind: 'repeat', entry: event.entries.find((e) => e.readId === repeat.id) ?? null, read: repeat };
  const owners = event.entries.filter((e) => normaliseCard(e.card) === card.card);
  const waiting = owners.filter((e) => !e.readId);
  if (waiting.length === 1) return { kind: 'filed', entry: waiting[0] };
  if (waiting.length > 1) return { kind: 'several', entry: null };
  return owners.length ? { kind: 'conflict', entry: owners.at(-1)! } : { kind: 'unknown', entry: null };
}
