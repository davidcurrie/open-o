/** Seconds since local midnight, 0 to 86399. */
export type TimeOfDay = number;

export interface ScoreRules {
  /** Minutes allowed. */
  timeLimit: number;
  /** Points lost for each minute, or part of a minute, over the limit. */
  penaltyPerMinute: number;
  /** Whether penalties can take someone below zero. */
  allowNegative: boolean;
  /** Points by control code. */
  points: Record<string, number>;
}

export interface Course {
  id: string;
  name: string;
  kind: 'line' | 'score';
  /** Control codes, in order for a line course. "101/102" means either control will do. */
  controls: string[];
  /** Metres. */
  length: number | null;
  climb: number | null;
  /** Kept when switching to a line course, so that switching back loses nothing. */
  score: ScoreRules;
}

/** What the organiser decided. "auto" leaves it to the card. */
export type StatusOverride = 'auto' | 'ok' | 'mp' | 'dnf' | 'dns' | 'dsq';

export interface Entry {
  id: string;
  firstName: string;
  surname: string;
  club: string;
  ageClass: string;
  /** National federation number, e.g. British Orienteering. */
  fedId: string;
  card: string;
  courseId: string | null;
  /** Allocated start. */
  startTime: TimeOfDay | null;
  /** Typed in by the organiser: used instead of anything on the card. */
  manualStart: TimeOfDay | null;
  manualFinish: TimeOfDay | null;
  status: StatusOverride;
  nonCompetitive: boolean;
  /** The card download that counts. */
  readId: string | null;
}

export interface Punch {
  code: number;
  /** Null when the card had no room for the time (the last six punches of an SI-Card 5). */
  time: TimeOfDay | null;
}

export interface CardHolder {
  firstName: string;
  surname: string;
  club: string;
}

export interface CardData {
  card: string;
  start: TimeOfDay | null;
  finish: TimeOfDay | null;
  check: TimeOfDay | null;
  punches: Punch[];
  holder: CardHolder | null;
}

export interface CardRead extends CardData {
  id: string;
  /** When it was downloaded, milliseconds since 1970. */
  readAt: number;
  /** Not wanted, or replaced by another download. Kept in case that was a mistake. */
  ignored: boolean;
}

export interface OEvent {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  createdAt: number;
  courses: Course[];
  /** Course for each class, if the course file says. */
  classCourses: Record<string, string>;
  entries: Entry[];
  reads: CardRead[];
  /** Which start time wins when someone has both a start punch and an allocated start. */
  startFrom: 'punch' | 'allocated';
  /** Controls that failed: nobody mispunches for missing them. */
  voidControls: string[];
}
