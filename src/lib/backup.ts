import { defaultScoreRules, newCourse, newEntry, newEvent } from './model.ts';
import type { OEvent } from './types.ts';

const FORMAT = 'open-o-event';

export const exportBackup = (event: OEvent): string => JSON.stringify({ format: FORMAT, version: 1, event }, null, 1);

/** Reads a backup, filling in anything added to the app since it was made. */
export function importBackup(json: string): OEvent {
  let data: { format?: unknown; version?: unknown; event?: Partial<OEvent> };
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(/^\uFEFF?\s*</.test(json) ? 'This is not a backup file. If it is a course file, tap New event and choose it there.' : 'This is not a backup file.');
  }
  const event = data?.event;
  if (data?.format !== FORMAT || !event) throw new Error('This is not a backup file.');
  if (data.version !== 1) throw new Error('This backup was made by a newer version of the app.');
  const { id, name, date, courses, entries, reads } = event;
  if (typeof id !== 'string' || typeof name !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(String(date)) || ![courses, entries, reads].every(Array.isArray)) {
    throw new Error('This backup file is damaged.');
  }
  return {
    ...newEvent(name, date!),
    ...event,
    courses: courses!.map((c) => ({ ...newCourse(c.name), ...c, score: { ...defaultScoreRules(), ...c.score } })),
    entries: entries!.map((e) => newEntry(e)),
  };
}
