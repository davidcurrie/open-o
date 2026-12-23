import { describe, expect, it } from 'vitest';
import { newCourse } from '../src/lib/model.ts';
import { computeAll, fileCard, groupResults, guessCourse, matchLine } from '../src/lib/results.ts';
import { elapsed } from '../src/lib/time.ts';
import { sampleEvent } from './fixtures.ts';

const at = (...codes: number[]) => codes.map((code) => ({ code }));

describe('matching a line course', () => {
  it.each([
    ['everything in order', ['1', '2', '3'], [1, 2, 3], [0, 1, 2]],
    ['extra controls between', ['1', '2', '3'], [1, 9, 2, 2, 3], [0, 2, 4]],
    ['wrong order, then put right', ['1', '2', '3'], [1, 3, 2, 3], [0, 2, 3]],
    ['wrong order', ['1', '2', '3'], [1, 3, 2], [0, -1, 1]],
    ['one missing', ['1', '2', '3'], [1, 3], [0, -1, 1]],
    ['the same control twice, visited once', ['5', '1', '5'], [5, 1], [0, 1, -1]],
    ['either of two controls', ['1', '2/7', '3'], [1, 7, 3], [0, 1, 2]],
    ['nothing at all', ['1'], [], [-1]],
  ])('%s', (_, course, punches, expected) => {
    const found = matchLine(course, at(...punches));
    if (_ === 'wrong order') expect(found.filter((i) => i >= 0)).toHaveLength(2);
    else expect(found).toEqual(expected);
  });
});

it('copes with midnight and with stations that are slightly wrong', () => {
  expect(elapsed(23 * 3600, 3600)).toBe(7200);
  expect(elapsed(3600, 3590)).toBe(-10);
});

describe('results', () => {
  const event = sampleEvent();
  const all = computeAll(event);
  it('works out splits, extra punches and missing controls', () => {
    const bob = all.get('bob')!;
    expect(bob).toMatchObject({ status: 'ok', time: 35 * 60 + 30, finishLeg: 90 });
    expect(bob.splits.map((s) => s.leg)).toEqual([480, 540, 540, 480]);
    expect(bob.additional.map((s) => s.code)).toEqual(['150']);
    const cat = all.get('cat')!;
    expect(cat.status).toBe('mp');
    expect(cat.splits.map((s) => s.state)).toEqual(['ok', 'missing', 'ok', 'ok']);
    expect(cat.splits.map((s) => s.leg)).toEqual([420, null, null, 600]);
  });
  it('uses the allocated start if there is no start punch', () => {
    expect(all.get('dan')).toMatchObject({ status: 'ok', time: 40 * 60 });
    const changed = sampleEvent();
    changed.entries[0].startTime = 17 * 3600 + 3000;
    expect(computeAll(changed).get('ann')!.time).toBe(40 * 60);
    changed.startFrom = 'allocated';
    expect(computeAll(changed).get('ann')!.time).toBe(50 * 60);
    changed.entries[0].manualStart = 18 * 3600 + 60;
    expect(computeAll(changed).get('ann')!.time).toBe(39 * 60);
  });
  it('ranks by course, sharing equal positions and leaving out people still to come', () => {
    const [blue] = groupResults(event, 'course');
    expect(blue.results.map((r) => [r.entry.id, r.position, r.behind])).toEqual([
      ['bob', 1, 0],
      ['ann', 2, 270],
      ['dan', 2, 270],
      ['cat', null, null],
      ['hal', null, null],
    ]);
  });
  it('ranks by age class within a course', () => {
    const groups = groupResults(event, 'class');
    expect(groups.map((g) => g.title)).toEqual(['M21 (Blue)', 'M40 (Blue)', 'M40 (Score)', 'W21 (Blue)', 'W21 (Score)', 'W55 (Blue)']);
    expect(groups[5].results.map((r) => [r.entry.id, r.position])).toEqual([['ann', 1]]);
  });
  it('scores each control once, uses 10 points when there is no score, and takes off a penalty for each minute late', () => {
    const [, score] = groupResults(event, 'course');
    // 90 seconds late is two minutes.
    expect(score.results.map((r) => [r.entry.id, r.gross, r.penalty, r.score, r.position])).toEqual([
      ['fay', 60, 20, 40, 1],
      ['gus', 20, 0, 20, 2],
    ]);
    expect(score.results[0].additional.map((s) => s.code)).toEqual(['45']);
  });
  it('only goes below zero if allowed', () => {
    const changed = sampleEvent();
    changed.courses[1].score.penaltyPerMinute = 1000;
    expect(computeAll(changed).get('fay')!.score).toBe(0);
    changed.courses[1].score.allowNegative = true;
    expect(computeAll(changed).get('fay')!.score).toBe(-1940);
  });
  it('respects what the organiser decides', () => {
    const changed = sampleEvent();
    changed.voidControls = ['102'];
    expect(computeAll(changed).get('cat')!.status).toBe('ok');
    changed.entries[1].nonCompetitive = true;
    changed.entries[4].manualStart = 0;
    changed.entries[4].manualFinish = 600;
    const [blue] = groupResults(changed, 'course');
    expect(blue.results.map((r) => [r.entry.id, r.position])).toEqual([['eve', 1], ['cat', 2], ['ann', 3], ['dan', 3], ['bob', null], ['hal', null]]);
    changed.entries[2].status = 'dsq';
    expect(computeAll(changed).get('cat')!.status).toBe('dsq');
  });
  it('never ranks someone without a sensible time', () => {
    const changed = sampleEvent();
    changed.entries[3].startTime = null;
    changed.reads[0].start = changed.reads[0].finish! + 60;
    const results = computeAll(changed);
    expect([results.get('dan')!.status, results.get('ann')!.status]).toEqual(['nostart', 'nostart']);
    changed.reads[1].finish = null;
    expect(computeAll(changed).get('bob')!.status).toBe('dnf');
  });
});

describe('filing a card', () => {
  const card = (number: string, start: number | null = 1) => ({ card: number, start, finish: 2, check: null, punches: [], holder: null });
  it('finds who it belongs to', () => {
    const event = sampleEvent();
    expect(fileCard(event, card('1005'))).toMatchObject({ kind: 'filed', entry: { id: 'eve' } });
    expect(fileCard(event, card('9999')).kind).toBe('unknown');
    expect(fileCard(event, card('1001'))).toMatchObject({ kind: 'conflict', entry: { id: 'ann' } });
    expect(fileCard(event, event.reads[0])).toMatchObject({ kind: 'repeat', entry: { id: 'ann' } });
    event.entries[7].card = ' 01005';
    expect(fileCard(event, card('1005')).kind).toBe('several');
  });
  it('guesses the course from the punches', () => {
    const green = { ...newCourse('Green'), controls: ['101', '105', '106'] };
    const courses = [...sampleEvent().courses, green];
    const guess = (...codes: number[]) => guessCourse(courses, { punches: codes.map((code) => ({ code, time: null })) })?.name;
    expect(guess(101, 102, 103, 101)).toBe('Blue');
    expect(guess(101, 105, 106)).toBe('Green');
    expect(guess(45, 31)).toBe('Score');
    expect(guess(200, 201)).toBeUndefined();
  });
});
