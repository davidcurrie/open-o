import type { Course, Entry, OEvent, ScoreRules } from './types.ts';

/** 12 characters, 72 bits. */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

export const defaultScoreRules = (): ScoreRules => ({ timeLimit: 60, penaltyPerMinute: 10, allowNegative: false, points: {} });

/** The usual convention when the course file has no scores: 45 is worth 40, 101 is worth 100. */
export function defaultPoints(code: string): number {
  const n = parseInt(code, 10);
  return Number.isNaN(n) ? 0 : Math.floor(n / 10) * 10;
}

export const pointsFor = (rules: ScoreRules, code: string): number => rules.points[code] ?? defaultPoints(code);

export function newCourse(name: string): Course {
  return { id: randomId(), name, kind: 'line', controls: [], length: null, climb: null, score: defaultScoreRules() };
}

export function newEntry(fields: Partial<Entry> = {}): Entry {
  return {
    id: randomId(),
    firstName: '',
    surname: '',
    club: '',
    ageClass: '',
    fedId: '',
    card: '',
    courseId: null,
    startTime: null,
    manualStart: null,
    manualFinish: null,
    status: 'auto',
    nonCompetitive: false,
    readId: null,
    ...fields,
  };
}

export function newEvent(name: string, date: string): OEvent {
  return {
    id: randomId(),
    name,
    date,
    createdAt: Date.now(),
    courses: [],
    classCourses: {},
    entries: [],
    reads: [],
    startFrom: 'punch',
    voidControls: [],
  };
}

export const fullName = (e: Pick<Entry, 'firstName' | 'surname'>): string => `${e.firstName} ${e.surname}`.trim() || '(no name)';

export const normaliseCard = (card: string): string => card.replace(/\s+/g, '').replace(/^0+/, '');

/** Sorts "2" before "10", and "Blue" before "Green". */
export const natural = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

/** Accepts "101, 102/103 104". */
export const parseControls = (text: string): string[] => text.split(/[\s,;>-]+/).filter(Boolean);
