import type { CardData, CardHolder, Punch, TimeOfDay } from './types.ts';

/** The parts of the SPORTident extended serial protocol needed to download cards. */

export const WAKEUP = 0xff;
/** Sent to the unit once a card is downloaded, makes it beep and flash. */
export const ACK = 0x06;
const STX = 0x02;
const ETX = 0x03;

export const CMD = {
  GET_SYSTEM_VALUE: 0x83,
  GET_SI5: 0xb1,
  GET_SI6: 0xe1,
  SI5_DETECTED: 0xe5,
  SI6_DETECTED: 0xe6,
  CARD_REMOVED: 0xe7,
  SI8_DETECTED: 0xe8,
  GET_SI8: 0xef,
  SET_MASTER_MODE: 0xf0,
} as const;

export interface SiMessage {
  command: number;
  params: number[];
}

/** SPORTident's own CRC-16 (polynomial 0x8005), over the command, length and parameters. */
export function crc16(bytes: readonly number[]): number {
  if (bytes.length < 2) return (bytes[0] ?? 0) << 8;
  const at = (i: number) => bytes[i] ?? 0;
  let crc = (at(0) << 8) | at(1);
  if (bytes.length === 2) return crc;
  // Always ends with a pair containing at least one zero byte.
  for (let i = 2; i <= bytes.length; i += 2) {
    const pair = (at(i) << 8) | at(i + 1);
    for (let bit = 15; bit >= 0; bit--) {
      const carry = crc & 0x8000;
      crc = ((crc << 1) & 0xffff) | ((pair >> bit) & 1);
      if (carry) crc ^= 0x8005;
    }
  }
  return crc;
}

export function encodeMessage(command: number, params: readonly number[]): number[] {
  const body = [command, params.length, ...params];
  const crc = crc16(body);
  return [STX, ...body, crc >> 8, crc & 0xff, ETX];
}

/** Turns the byte stream from the unit into messages. USB splits messages across packets arbitrarily. */
export class SiDecoder {
  private buffer: number[] = [];
  private lastAt = 0;

  feed(bytes: Iterable<number>, now = Date.now()): SiMessage[] {
    // The rest of a message follows immediately, so anything left from earlier is noise.
    if (now - this.lastAt > 1000) this.buffer = [];
    this.lastAt = now;
    this.buffer.push(...bytes);
    const messages: SiMessage[] = [];
    for (;;) {
      const start = this.buffer.indexOf(STX);
      if (start < 0) {
        this.buffer = [];
        return messages;
      }
      this.buffer.splice(0, start);
      if (this.buffer.length < 3) return messages;
      const end = this.buffer[2] + 5;
      if (this.buffer.length <= end) return messages;
      const crc = (this.buffer[end - 2] << 8) | this.buffer[end - 1];
      if (this.buffer[end] !== ETX || crc !== crc16(this.buffer.slice(1, end - 2))) {
        this.buffer.shift(); // Not really the start of a message: look for the next one.
        continue;
      }
      messages.push({ command: this.buffer[1], params: this.buffer.slice(3, end - 2) });
      this.buffer.splice(0, end + 1);
    }
  }
}

/** Whether the unit's settings let it download cards. `params` is the reply to GET_SYSTEM_VALUE [0x00, 0x80]. */
export function canDownload(params: readonly number[]): boolean {
  const setting = (address: number) => params[3 + address] ?? 0;
  const readout = setting(0x71) === 0x05;
  const protocol = setting(0x74);
  const extended = (protocol & 1) !== 0;
  const autoSend = (protocol & 2) !== 0;
  const handshake = (protocol & 4) !== 0;
  return extended && readout && handshake && !autoSend;
}

/** Whether a message says a card was put in the unit. */
export const isCardDetected = ({ command, params }: SiMessage): boolean =>
  (command === CMD.SI5_DETECTED || command === CMD.SI6_DETECTED || command === CMD.SI8_DETECTED) && params.length >= 6;

/** The number printed on the card. SI-Card 5 series 2 to 4 are printed first (series 2, 12345 is 212345), 0 and 1 are not. */
function cardNumber(series: number, high: number, low: number): string {
  const within = (high << 8) | low;
  const all = (series << 16) | within;
  if (all >= 500_000) return String(all);
  return String(series < 2 ? within : series * 100_000 + within);
}

const BLOCK = 128;
const NO_TIME = 0xeeee;
const HALF_DAY = 43200;

/** Asks the unit for part of the card, giving back the 128 bytes. */
export type ReadBlock = (command: number, params: number[]) => Promise<number[]>;

/** Downloads the card that a message says is in the unit. `now` is needed for SI-Card 5, which has a 12 hour clock. */
export async function readCard(detected: SiMessage, readBlock: ReadBlock, now: TimeOfDay): Promise<CardData> {
  if (detected.command === CMD.SI5_DETECTED) return parseSi5(await readBlock(CMD.GET_SI5, []), now);
  if (detected.command === CMD.SI6_DETECTED) {
    const first = await readBlock(CMD.GET_SI6, [0]);
    const blocks: number[] = [];
    // An SI-Card 6* set up for 192 punches carries on in blocks 2 to 5.
    const numbers = [6, 7, 2, 3, 4, 5].slice(0, Math.ceil(first[0x12] / 32));
    for (const n of numbers) blocks.push(...(await readBlock(CMD.GET_SI6, [n])));
    return parseSi6(first, blocks);
  }
  const first = await readBlock(CMD.GET_SI8, [0]);
  const layout = LAYOUTS[first[0x18] & 0x0f];
  if (!layout) throw new Error('This type of SI card is not supported.');
  const count = Math.min(first[0x16], layout.max);
  const memory = [...first];
  // Only the blocks that are needed, so that people don't have to leave their card in for long.
  for (let n = layout.punches >> 7; count > 0 && n <= (layout.punches + count * 4 - 1) >> 7; n++) {
    if (n === 0) continue;
    const block = await readBlock(CMD.GET_SI8, [n]);
    for (let i = 0; i < BLOCK; i++) memory[n * BLOCK + i] = block[i];
  }
  return parseSi8(memory, count, layout);
}

/** SI-Card 8 and later: where the punches start, how many fit, and how much room there is for the owner's details. */
interface Layout {
  punches: number;
  max: number;
  holder: number;
}
const LAYOUTS: Record<number, Layout | undefined> = {
  1: { punches: 0x38, max: 50, holder: 0x18 }, // SI-Card 9
  2: { punches: 0x88, max: 30, holder: 0x60 }, // SI-Card 8
  4: { punches: 0xb0, max: 20, holder: 0x60 }, // pCard
  15: { punches: 0x200, max: 128, holder: 0x60 }, // SI-Card 10, 11 and SIAC
};

/** Four bytes: flags (afternoon, day of the week, high part of the code), code, and seconds since midnight or noon. */
function record(data: readonly number[], at: number): { code: number; time: TimeOfDay | null } | null {
  const [flags, code, high, low] = [data[at], data[at + 1], data[at + 2], data[at + 3]];
  const seconds = (high << 8) | low;
  if (seconds === NO_TIME || flags === undefined) return null;
  return { code: code | ((flags & 0xc0) << 2), time: seconds < HALF_DAY ? seconds + (flags & 1) * HALF_DAY : null };
}

function punchList(data: readonly number[], at: number, count: number): Punch[] {
  return Array.from({ length: count }, (_, i) => record(data, at + i * 4)).filter((p) => p !== null);
}

function parseSi8(data: readonly number[], count: number, layout: Layout): CardData {
  return {
    card: cardNumber(data[0x19], data[0x1a], data[0x1b]),
    check: record(data, 0x08)?.time ?? null,
    start: record(data, 0x0c)?.time ?? null,
    finish: record(data, 0x10)?.time ?? null,
    punches: punchList(data, layout.punches, count),
    holder: parseHolder(data.slice(0x20, 0x20 + layout.holder)),
  };
}

/** "First;Last;sex;born;club;..." */
function parseHolder(bytes: readonly number[]): CardHolder | null {
  const end = bytes.indexOf(0xee);
  const parts = decode(end < 0 ? bytes : bytes.slice(0, end)).split(';');
  if (parts.length < 3) return null;
  // The last part has been cut off unless there is a separator after it.
  return named({ firstName: parts[0].trim(), surname: parts[1].trim(), club: parts.length > 5 ? parts[4].trim() : '' });
}

function parseSi6(first: readonly number[], punches: readonly number[]): CardData {
  const field = (at: number, length: number) => decode(first.slice(at, at + length)).trim();
  return {
    card: cardNumber(first[0x0b], first[0x0c], first[0x0d]),
    finish: record(first, 0x14)?.time ?? null,
    start: record(first, 0x18)?.time ?? null,
    check: record(first, 0x1c)?.time ?? null,
    punches: punchList(punches, 0, Math.min(first[0x12], punches.length / 4)),
    holder: named({ surname: field(0x30, 20), firstName: field(0x44, 20), club: field(0x5c, 36) }),
  };
}

const decode = (bytes: readonly number[]) => new TextDecoder('latin1').decode(new Uint8Array(bytes)).replace(/[^\p{L}\p{N}\p{P} ;]/gu, '');
const named = (holder: CardHolder) => (holder.firstName || holder.surname ? holder : null);

function parseSi5(data: readonly number[], now: TimeOfDay): CardData {
  // The latest time that isn't after now, allowing for the clocks being up to ten minutes out.
  const latest = now + 600;
  const time = (at: number): TimeOfDay | null => {
    const seconds = (data[at] << 8) | data[at + 1];
    if (seconds >= HALF_DAY) return null;
    return (((seconds + Math.floor((latest - seconds) / HALF_DAY) * HALF_DAY) % 86400) + 86400) % 86400;
  };
  const punches = Array.from({ length: Math.min(Math.max(data[0x17] - 1, 0), 36) }, (_, i): Punch => {
    if (i >= 30) return { code: data[0x20 + (i - 30) * 16], time: null };
    const at = 0x21 + Math.floor(i / 5) + i * 3;
    return { code: data[at], time: time(at + 1) };
  });
  return {
    card: cardNumber(data[0x06], data[0x04], data[0x05]),
    start: time(0x13),
    finish: time(0x15),
    check: time(0x19),
    punches,
    holder: null,
  };
}
