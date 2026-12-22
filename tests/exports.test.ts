// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exportHtml } from '../src/lib/exportHtml.ts';
import { exportPdf } from '../src/lib/exportPdf.ts';
import { exportXml } from '../src/lib/exportXml.ts';
import { toAscii, toLatin1 } from '../src/lib/latin.ts';
import { escPos, receipt } from '../src/lib/receipt.ts';
import { groupResults } from '../src/lib/results.ts';
import { sampleEvent } from './fixtures.ts';

const event = sampleEvent();
const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');

describe('IOF XML', () => {
  it('has club, class, positions and splits', () => {
    const doc = parse(exportXml(event, { grouping: 'course', splits: true }));
    expect(doc.documentElement.getAttribute('status')).toBe('Snapshot');
    const people = [...doc.getElementsByTagName('PersonResult')];
    const get = (i: number, tag: string) => people[i].getElementsByTagName(tag)[0]?.textContent;
    expect(['Family', 'Position', 'Time', 'Status', 'AgeClass', 'ControlCard'].map((t) => get(0, t))).toEqual(['Baker', '1', '2130', 'OK', 'M21', '1002']);
    expect(people[0].getElementsByTagName('Organisation')[0].textContent!.trim()).toBe('LOK');
    expect([...people[0].getElementsByTagName('SplitTime')].map((s) => s.getAttribute('status') ?? s.textContent!.trim().replace(/\s+/g, ' '))).toEqual(['101 480', '102 1020', '103 1560', '101 2040', 'Additional']);
    expect(people.map((p) => p.getElementsByTagName('Status')[0].textContent)).toEqual(['OK', 'OK', 'OK', 'MissingPunch', 'DidNotStart', 'OK', 'OK']);
    expect(people[5].getElementsByTagName('Score')[0].textContent).toBe('80');
  });
  it('can use age classes, and leave out splits', () => {
    const doc = parse(exportXml(event, { grouping: 'class', splits: false }));
    expect([...doc.getElementsByTagName('Class')].map((c) => c.textContent!.trim())).toEqual(['M21', 'M40', 'M40', 'W21', 'W21', 'W55']);
    expect(doc.getElementsByTagName('SplitTime')).toHaveLength(0);
    expect(doc.getElementsByTagName('Extensions')).toHaveLength(0);
  });
  // Not included here, as it isn't ours: https://github.com/international-orienteering-federation/datastandard-v3
  const schema = process.env.IOF_XSD ?? '';
  it.runIf(existsSync(schema))('is valid according to the IOF schema', () => {
    for (const grouping of ['course', 'class'] as const) {
      for (const splits of [true, false]) {
        execFileSync('xmllint', ['--noout', '--schema', schema, '-'], { input: exportXml(event, { grouping, splits }), stdio: ['pipe', 'pipe', 'pipe'] });
      }
    }
  });
});

describe('HTML', () => {
  it('has club, class and splits, with names escaped', () => {
    const html = exportHtml(event, { grouping: 'course', splits: true });
    expect(html).toContain('D&lt;ean&gt;');
    expect(html).not.toContain('<ean>');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const [blue, score] = doc.querySelectorAll('table');
    expect([...blue.querySelectorAll('th')].map((t) => t.textContent)).toEqual(['Pos', 'Name', 'Club', 'Class', 'Time', 'Behind', '1 (101)', '2 (102)', '3 (103)', '4 (101)', 'F', 'Other punches']);
    expect([...blue.querySelectorAll('tbody tr:nth-child(2) td')].slice(0, 6).map((t) => t.textContent)).toEqual(['2', 'Ann Archer', 'SOC', 'W55', '40:00', '+4:30']);
    expect(score.textContent).toContain('45 (40)');
  });
  it('leaves out splits', () => {
    expect(exportHtml(event, { grouping: 'class', splits: false })).not.toContain('1 (101)');
  });
});

describe('PDF', () => {
  it.each([true, false])('is made with splits %s', (splits) => {
    const pdf = new Uint8Array(exportPdf(event, { grouping: 'course', splits }));
    expect(new TextDecoder('latin1').decode(pdf.slice(0, 5))).toBe('%PDF-');
  });
});

describe('receipt', () => {
  const placed = (id: string) => groupResults(event, 'course').flatMap((g) => g.results).find((r) => r.entry.id === id)!;
  it.each([32, 48])('fits %i characters', (width) => {
    for (const id of ['ann', 'bob', 'cat', 'dan', 'fay']) {
      for (const line of receipt(event, placed(id), width, 3)) expect(line.text.length).toBeLessThanOrEqual(line.large ? width / 2 : width);
    }
  });
  it('shows the result', () => {
    const text = (id: string) => receipt(event, placed(id), 32, 3).map((l) => l.text).join('\n');
    expect(text('ann')).toContain('Position so far: 2 of 3');
    expect(text('cat')).toContain('Missing: 2 (102)');
    expect(text('fay')).toContain('Zoe Fox');
    expect(text('fay')).toContain('Score 80');
  });
  it('is sent as plain bytes', () => {
    expect([...escPos([{ text: 'Hi' }])]).toEqual([27, 64, 27, 97, 0, 27, 69, 0, 29, 33, 0, 72, 105, 10, 29, 33, 0, 27, 69, 0, 27, 100, 4]);
  });
});

it('copes with letters that printers and PDFs do not have', () => {
  expect(toAscii('Zoë Łukasz O’Neil 愛')).toBe('Zoe Lukasz O\'Neil ?');
  expect(toLatin1('Zoë Łukasz')).toBe('Zoë Lukasz');
});
