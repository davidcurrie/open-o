import { describe, expect, it } from 'vitest';
import { CMD, SiDecoder, crc16, isCardDetected, readCard, type SiMessage } from '../src/lib/sportident.ts';
import { hex, message, modernCard } from './fixtures.ts';

const EVENING = 20 * 3600;

const unit = (blocks: Record<number, number[]> | number[][]) => {
  const asked: number[] = [];
  return {
    asked,
    readBlock: async (_command: number, params: number[]) => {
      asked.push(params[0] ?? 0);
      return (blocks as Record<number, number[]>)[params[0] ?? 0];
    },
  };
};
const detected = (command: number): SiMessage => ({ command, params: [0, 1, 0, 0, 0, 0] });

describe('protocol', () => {
  it('matches a CRC published by SPORTident', () => {
    // From SPORTident's PC programmer's guide: a transmit record from an SI-Card 9.
    expect(crc16(hex('53 00 05 01 0F B5 00 00 1E 08'))).toBe(0x2c12);
  });
  it('puts split messages back together and drops noise', () => {
    const decoder = new SiDecoder();
    const bytes = [0xff, 0x15, ...message(CMD.SI8_DETECTED, [0, 1, 2, 0x23, 0xca, 0xce])];
    expect(decoder.feed(bytes.slice(0, 7), 0)).toEqual([]);
    const [found] = decoder.feed(bytes.slice(7), 10);
    expect(isCardDetected(found)).toBe(true);
  });
});

describe('SI-Card 5', () => {
  // A memory dump from the sportident package's examples (MIT).
  const dump = hex(`
    AA 29 00 01 19 02 04 00 00 00 00 00 00 00 00 00
    65 19 02 1D DB 1E 2F 11 56 EE EE 28 04 1F 00 07
    00 1F 1F 1F 20 20 20 21 21 21 22 22 22 23 23 23
    00 24 24 24 25 25 25 26 26 26 27 27 27 28 28 28
    00 29 29 29 2A 2A 2A 2B 2B 2B 2C 2C 2C 2D 2D 2D
    00 2E 2E 2E 00 EE EE 00 EE EE 00 EE EE 00 EE EE
    00 00 EE EE 00 EE EE 00 EE EE 00 EE EE 00 EE EE
    00 00 EE EE 00 EE EE 00 EE EE 00 EE EE 00 EE EE`);
  it('reads the number and punches, on whichever half of the day it is', async () => {
    const morning = await readCard(detected(CMD.SI5_DETECTED), unit({ 0: dump }).readBlock, 11 * 3600);
    expect(morning).toMatchObject({ card: '406402', start: 7643, finish: 7727, check: null });
    expect(morning.punches).toHaveLength(16);
    expect(morning.punches[0]).toEqual({ code: 31, time: 7967 });
    expect(morning.punches[15]).toEqual({ code: 46, time: 11822 });
    const evening = await readCard(detected(CMD.SI5_DETECTED), unit({ 0: dump }).readBlock, EVENING);
    expect(evening.start).toBe(7643 + 43200);
  });
  it('reads the last six punches, which have no times', async () => {
    const full = dump.map((b, i) => (i < 0x20 ? b : 0x20));
    full[0x17] = 37;
    const { punches } = await readCard(detected(CMD.SI5_DETECTED), unit({ 0: full }).readBlock, 11 * 3600);
    expect(punches).toHaveLength(36);
    expect(punches[29]).toEqual({ code: 32, time: 8224 });
    expect(punches[35]).toEqual({ code: 32, time: null });
  });
});

describe('SI-Card 6', () => {
  // Also from the sportident package.
  const first = hex(`
    01 01 01 01 ED ED ED ED 55 AA 00 07 A1 3D 6E 8B
    00 2E 04 05 00 0A 28 0A 03 0A 95 99 03 0A 95 8B
    03 0A 95 76 FF FF FF FF 00 00 00 01 20 20 20 20
    62 20 20 20 20 20 20 20 20 20 20 20 20 20 20 20
    20 20 20 20 61 20 20 20 20 20 20 20 20 20 20 20
    20 20 20 20 20 20 20 20 6B 20 20 20 65 20 20 20
    20 20 20 20 20 20 20 20 20 20 20 20 20 20 20 20
    20 20 20 20 20 20 20 20 20 20 20 20 20 20 20 20`);
  it('reads the number, times, owner and punches', async () => {
    const block6 = [...hex('00 20 00 01 01 21 00 02 40 05 00 03 00 23 00 04'), ...new Array(112).fill(0xee)];
    const { readBlock, asked } = unit({ 0: first, 6: block6 });
    const card = await readCard(detected(CMD.SI6_DETECTED), readBlock, EVENING);
    expect(card).toMatchObject({ card: '500029', finish: 10250, start: 38297 + 43200, check: 38283 + 43200, holder: { firstName: 'a', surname: 'b', club: 'e' } });
    expect(card.punches).toEqual([{ code: 32, time: 1 }, { code: 33, time: 43202 }, { code: 261, time: 3 }, { code: 35, time: 4 }]);
    expect(asked).toEqual([0, 6]);
  });
});

describe('later cards', () => {
  const punches = (n: number): [number, number][] => Array.from({ length: n }, (_, i) => [31 + i * 5, 64800 + i * 60]);
  it.each([
    ['SI-Card 8', 0x02, 2345678, 30, [0, 1]],
    ['SI-Card 9', 0x01, 1234567, 50, [0, 1]],
    ['SI-Card 9 with few punches', 0x01, 1234567, 18, [0]],
    ['pCard', 0x04, 4567890, 20, [0, 1]],
    ['SIAC', 0x0f, 8123456, 33, [0, 4, 5]],
    ['SI-Card 10', 0x0f, 7050892, 128, [0, 4, 5, 6, 7]],
    ['an empty SI-Card 10', 0x0f, 7050892, 0, [0]],
  ])('reads %s, asking only for the blocks it needs', async (_, series, number, count, blocks) => {
    const { readBlock, asked } = unit(modernCard(series, { card: number, start: 64000, finish: 70000, punches: punches(count) }));
    const card = await readCard(detected(CMD.SI8_DETECTED), readBlock, EVENING);
    expect(card).toMatchObject({ card: String(number), start: 64000, finish: 70000, check: null, holder: null });
    expect(card.punches).toEqual(punches(count).map(([code, time]) => ({ code, time })));
    expect(asked).toEqual(blocks);
  });
  it('agrees with the example dump in the sportident package', async () => {
    const block0 = hex(`
      77 2A 42 99 EA EA EA EA 37 02 22 1F 07 03 22 11
      EE EE EE EE 0F 7F 02 09 0F 6B 96 8C 06 0F 61 53
      61 3B 62 3B 63 3B 64 3B 65 3B 66 3B 67 3B 68 3B
      69 3B 6A 3B 6B 3B ${'EE '.repeat(74)}`);
    const card = await readCard(detected(CMD.SI8_DETECTED), unit({ 0: block0, 4: hex(`1E 1F 1F 1F 20 20 20 20 ${'EE '.repeat(120)}`) }).readBlock, 0);
    expect(card).toMatchObject({ card: '7050892', start: 8721 + 43200, check: 8735 + 43200, finish: null });
    expect(card.punches.map((p) => p.time)).toEqual([7967, 8224]);
    expect(card.holder).toEqual({ firstName: 'a', surname: 'b', club: 'e' });
  });
  it('says so when the type of card is unknown', async () => {
    const blocks = modernCard(0x01, { card: 6000001, start: null, finish: null, punches: [] });
    blocks[0][0x18] = 6;
    await expect(readCard(detected(CMD.SI8_DETECTED), unit(blocks).readBlock, 0)).rejects.toThrow('not supported');
  });
});
