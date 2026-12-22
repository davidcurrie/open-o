import { crc16 } from '../src/lib/sportident.ts';
import { newCourse, newEntry, newEvent } from '../src/lib/model.ts';
import type { CardRead, OEvent, TimeOfDay } from '../src/lib/types.ts';

const EE = (n: number) => new Array<number>(n).fill(0xee);
export const hex = (s: string) => s.trim().split(/\s+/).map((h) => parseInt(h, 16));

export interface CardSpec {
  card: number;
  start: TimeOfDay | null;
  finish: TimeOfDay | null;
  punches: [code: number, time: TimeOfDay][];
  holder?: string;
}

const rec = (code: number, t: TimeOfDay | null) => {
  if (t === null) return EE(4);
  const seconds = t % 43200;
  return [(t >= 43200 ? 1 : 0) | ((code >> 8) << 6), code & 0xff, seconds >> 8, seconds & 0xff];
};

/** The memory of an SI-Card 8 (0x02), 9 (0x01), pCard (0x04) or 10/11/SIAC (0x0f), as 128 byte blocks. */
export function modernCard(series: number, spec: CardSpec): number[][] {
  const punchesAt = { 1: 0x38, 2: 0x88, 4: 0xb0, 15: 0x200 }[series]!;
  const data = EE(series === 15 ? 1024 : 256);
  const put = (at: number, bytes: number[]) => bytes.forEach((b, i) => (data[at + i] = b));
  put(0x08, EE(4));
  put(0x0c, rec(1, spec.start));
  put(0x10, rec(2, spec.finish));
  put(0x14, [0x0f, 0x7f, spec.punches.length, 0x09, series, spec.card >> 16, (spec.card >> 8) & 0xff, spec.card & 0xff]);
  put(0x20, [...(spec.holder ?? '')].map((c) => c.charCodeAt(0)));
  spec.punches.forEach(([code, t], i) => put(punchesAt + i * 4, rec(code, t)));
  return Array.from({ length: data.length / 128 }, (_, i) => data.slice(i * 128, (i + 1) * 128));
}

export const message = (command: number, params: number[]) => {
  const body = [command, params.length, ...params];
  const crc = crc16(body);
  return [0x02, ...body, crc >> 8, crc & 0xff, 0x03];
};

const T = (h: number, m: number, s = 0) => h * 3600 + m * 60 + s;

function read(id: string, card: string, start: number | null, finish: number | null, punches: [number, number | null][]): CardRead {
  return { id, readAt: 0, ignored: false, card, start, finish, check: null, holder: null, punches: punches.map(([code, time]) => ({ code, time })) };
}

/** A line course and a score course, with one of everything that can go wrong. */
export function sampleEvent(): OEvent {
  const event = newEvent('Club Night & Social', '2026-06-10');
  const blue = { ...newCourse('Blue'), id: 'blue', controls: ['101', '102', '103', '101'], length: 5200, climb: 150 };
  const score = { ...newCourse('Score'), id: 'score', kind: 'score' as const, controls: ['31', '45', '52'] };
  score.score = { timeLimit: 60, penaltyPerMinute: 10, allowNegative: false, points: { '31': 10, '45': 40 } };
  event.courses = [blue, score];
  const person = (id: string, name: string, club: string, ageClass: string, courseId: string, card: string, readId: string | null, more = {}) =>
    newEntry({ id, firstName: name.split(' ')[0], surname: name.split(' ')[1], club, ageClass, courseId, card, readId, ...more });
  event.entries = [
    person('ann', 'Ann Archer', 'SOC', 'W55', 'blue', '1001', 'r1', { fedId: '12345' }),
    person('bob', 'Bob Baker', 'LOK', 'M21', 'blue', '1002', 'r2'),
    person('cat', 'Cat Cole', 'SOC', 'W21', 'blue', '1003', 'r3'),
    person('dan', 'Dan D<ean>', '', 'M21', 'blue', '1004', 'r4', { startTime: T(18, 5) }),
    person('eve', 'Eve East', 'BOK', 'W55', 'blue', '1005', null),
    person('fay', 'Zoë Fox', 'BOK', 'W21', 'score', '1006', 'r6'),
    person('gus', 'Gus Green', 'SOC', 'M40', 'score', '1007', 'r7'),
    person('hal', 'Hal Hill', 'SOC', 'M40', 'blue', '1008', null, { status: 'dns' }),
  ];
  event.reads = [
    read('r1', '1001', T(18, 0), T(18, 40), [[101, T(18, 10)], [102, T(18, 20)], [103, T(18, 30)], [101, T(18, 38)]]),
    read('r2', '1002', T(18, 1), T(18, 36, 30), [[101, T(18, 9)], [150, T(18, 10)], [102, T(18, 18)], [103, T(18, 27)], [101, T(18, 35)]]),
    read('r3', '1003', T(18, 2), T(18, 30), [[101, T(18, 9)], [103, T(18, 18)], [101, T(18, 28)]]),
    read('r4', '1004', null, T(18, 45), [[101, T(18, 9)], [102, T(18, 18)], [103, T(18, 28)], [101, T(18, 40)]]),
    read('r6', '1006', T(18, 0), T(19, 1, 30), [[45, T(18, 20)], [31, T(18, 40)], [45, T(18, 50)], [52, T(19, 0)]]),
    read('r7', '1007', T(18, 0), T(18, 50), [[52, T(18, 20)], [31, T(18, 40)]]),
  ];
  return event;
}
