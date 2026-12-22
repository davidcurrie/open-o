import { newEntry, normaliseCard } from './model.ts';
import { parseTime } from './time.ts';
import type { Entry, OEvent } from './types.ts';

export type Row = (string | number | null)[];

const COLUMNS = {
  selectedStart: ['selected start time', 'start time', 'start'],
  actualStart: ['actual start time'],
  course: ['course'],
  firstName: ['firstname', 'first name', 'forename'],
  surname: ['surname', 'last name', 'lastname'],
  name: ['name'],
  className: ['class'],
  ageCategory: ['age category', 'age class'],
  club: ['affiliated club', 'club'],
  card: ['chip', 'si card', 'si', 'si number', 'card'],
  fedId: ['fed id', 'bof number', 'membership number'],
} as const;

export interface ImportedEntry {
  entry: Entry;
  /** As written in the file. */
  course: string;
  className: string;
}

const text = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(v).trim());

/** Words that start a surname: "John van Rooyen", "Ann de la Cruz". */
const PARTICLES = new Set(['al', 'ap', 'bin', 'da', 'das', 'de', 'del', 'della', 'den', 'der', 'di', 'dos', 'du', 'el', 'ibn', 'la', 'le', 'st', 'st.', 'ten', 'ter', 'van', 'von']);

/** The surname is the last word, extended back over particles. "Surname, First" is also understood. */
export function splitName(full: string): { firstName: string; surname: string } {
  const comma = full.indexOf(',');
  if (comma > 0) return { firstName: full.slice(comma + 1).trim(), surname: full.slice(0, comma).trim() };
  const words = full.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { firstName: '', surname: words[0] ?? '' };
  let start = words.length - 1;
  while (start > 1 && PARTICLES.has(words[start - 1].toLowerCase())) start--;
  return { firstName: words.slice(0, start).join(' '), surname: words.slice(start).join(' ') };
}

/** M21, W55, M14B, M/W10: what someone entered, rather than a colour-coded course name. */
const isAgeClass = (name: string) => /^[MWDH](\/[MWDH])?\s?\d/i.test(name);

/** Reads a Racesignup start list or start lane report. Rows for vacant start times are left out. */
export function readEntries(rows: readonly Row[]): ImportedEntry[] {
  const isHeader = (r: Row) => {
    const names = r.map((v) => text(v).toLowerCase());
    return ['name', 'surname', 'last name', 'lastname'].some((n) => names.includes(n));
  };
  const headerIndex = rows.findIndex(isHeader);
  if (headerIndex < 0) throw new Error('Could not find a header row with a "Name" or "Surname" column.');
  const header = rows[headerIndex].map((v) => text(v).toLowerCase());
  const index = (names: readonly string[]) => names.map((n) => header.indexOf(n)).find((i) => i >= 0) ?? -1;

  const result: ImportedEntry[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const raw = (key: keyof typeof COLUMNS) => row[index(COLUMNS[key])] ?? null;
    const get = (key: keyof typeof COLUMNS) => text(raw(key));
    let firstName = get('firstName');
    let surname = get('surname');
    if (!firstName && !surname) ({ firstName, surname } = splitName(get('name')));
    if ((!firstName && !surname) || (!firstName && surname.toLowerCase() === 'vacant')) continue;
    const className = get('className');
    result.push({
      entry: newEntry({
        firstName,
        surname,
        club: get('club'),
        // At colour-coded events "Class" is the course name, and the age class is only in "Age Category".
        ageClass: isAgeClass(className) ? className : get('ageCategory') || className,
        fedId: get('fedId'),
        card: normaliseCard(get('card')),
        startTime: startTime(raw('selectedStart'), raw('actualStart')),
      }),
      course: get('course'),
      className,
    });
  }
  if (!result.length) throw new Error('No competitors found in the file.');
  return result;
}

/** Racesignup fills in the start of a block ("10:30 - 10:59") as everyone's actual start, so that isn't a real one. */
function startTime(selected: string | number | null, actual: string | number | null) {
  const [from, to] = text(selected).split(/\s*[-–—]\s*/).map((p) => (p.includes(':') ? parseTime(p) : null));
  const actualTime = parseTime(actual);
  if (from !== null && from !== undefined && to !== null && to !== undefined) return actualTime === from ? null : actualTime;
  return parseTime(selected) ?? actualTime;
}

const simplify = (name: string) => name.toLowerCase().replace(/\bcourse\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Finds the course that a name in the file means: "7", "Course 7" and "Short Green" all find "7 Short Green". */
export function matchCourse(names: readonly string[], event: Pick<OEvent, 'courses' | 'classCourses'>): string | null {
  const wanted = names.map(simplify).filter(Boolean);
  const find = (test: (course: string, name: string) => boolean) => {
    for (const name of wanted) {
      const found = event.courses.filter((c) => test(simplify(c.name), name));
      if (found.length === 1) return found[0].id;
    }
    return null;
  };
  const byClass = Object.entries(event.classCourses).find(([name]) => wanted.includes(simplify(name)));
  return find((course, name) => course === name) ?? byClass?.[1] ?? find((course, name) => course.startsWith(`${name} `) || course.endsWith(` ${name}`));
}

/** What the person importing is asked about: each course in the file, with our guess. */
export function courseChoices(imported: readonly ImportedEntry[], event: Pick<OEvent, 'courses' | 'classCourses'>) {
  const choices = new Map<string, { key: string; label: string; count: number; courseId: string | null }>();
  for (const { course, className, entry } of imported) {
    const key = choiceKey(course, className);
    const choice = choices.get(key) ?? {
      key,
      label: course && className && !isAgeClass(className) && simplify(course) !== simplify(className) ? `${course} (${className})` : course || className || '(none)',
      count: 0,
      courseId: matchCourse([course, className, entry.ageClass], event),
    };
    choice.count++;
    choices.set(key, choice);
  }
  return [...choices.values()].sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
}

/** The course if there is one. Otherwise it has to be worked out from the class. */
const choiceKey = (course: string, className: string) => (course ? `course:${course}` : `class:${className}`);

/**
 * Adds imported people to an event. Importing a newer file updates those already there, unless they have
 * downloaded, and never removes anyone.
 */
export function mergeEntries(
  existing: Entry[],
  imported: readonly ImportedEntry[],
  courseFor: Readonly<Record<string, string | null>>,
): { entries: Entry[]; added: number; updated: number; skipped: number } {
  const entries = [...existing];
  const unclaimed = new Set(existing);
  const name = (e: Entry) => `${e.firstName} ${e.surname}`.toLowerCase().replace(/\s+/g, ' ');
  let added = 0;
  let updated = 0;
  let skipped = 0;
  for (const { entry, course, className } of imported) {
    const next = { ...entry, courseId: courseFor[choiceKey(course, className)] ?? null };
    const same = [...unclaimed].filter((e) => name(e) === name(next));
    const old = same.find((e) => e.fedId && e.fedId === next.fedId) ?? same.find((e) => e.ageClass === next.ageClass) ?? (same.length === 1 ? same[0] : undefined);
    if (!old) {
      entries.push(next);
      added++;
      continue;
    }
    unclaimed.delete(old);
    if (old.readId || old.status !== 'auto' || old.manualFinish !== null) {
      skipped++;
      continue;
    }
    const { firstName, surname, club, ageClass, fedId, card, courseId, startTime } = next;
    entries[entries.indexOf(old)] = {
      ...old, firstName, surname, club, ageClass, fedId, startTime,
      // Someone may have been given a card or course since the last import.
      card: card || old.card,
      courseId: courseId ?? old.courseId,
    };
    updated++;
  }
  return { entries, added, updated, skipped };
}

/** Comma, semicolon or tab separated, with quotes. */
export function parseCsv(csv: string): Row[] {
  const source = csv.replace(/^\uFEFF/, '');
  const firstLine = source.slice(0, source.search(/\r|\n|$/));
  const separator = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows: Row[] = [[]];
  let field = '';
  let quoted = false;
  const endField = () => {
    rows.at(-1)!.push(field || null);
    field = '';
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (source[i + 1] === '"') field += source[++i];
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === separator) endField();
    else if (ch === '\n') {
      endField();
      rows.push([]);
    } else if (ch !== '\r') field += ch;
  }
  endField();
  return rows;
}
