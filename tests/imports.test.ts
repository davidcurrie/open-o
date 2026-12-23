// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { exportBackup, importBackup } from '../src/lib/backup.ts';
import { courseChoices, matchCourse, mergeEntries, parseCsv, readEntries, splitName } from '../src/lib/entriesImport.ts';
import { mergeCourses, parseCourseData } from '../src/lib/iofCourses.ts';
import { newCourse } from '../src/lib/model.ts';
import { sampleEvent } from './fixtures.ts';

const V3 = (courses: string) => `<?xml version="1.0" encoding="UTF-8"?>
<CourseData xmlns="http://www.orienteering.org/datastandard/3.0" iofVersion="3.0">
  <Event><Name>Forest</Name><StartTime><Date>2026-06-10</Date></StartTime></Event>
  <RaceCourseData>
    <Control type="Start"><Id>S1</Id></Control><Control><Id>101</Id></Control><Control type="Finish"><Id>F1</Id></Control>
    ${courses}
    <ClassCourseAssignment><ClassName>M21</ClassName><CourseName>Blue</CourseName></ClassCourseAssignment>
  </RaceCourseData>
</CourseData>`;
const BLUE = `<Course><Name>Blue</Name><Length>5200</Length><Climb>150</Climb>
  <CourseControl><Control>S1</Control></CourseControl>
  <CourseControl type="Control"><Control>101</Control></CourseControl>
  <CourseControl type="Control"><Control>102</Control><Control>103</Control></CourseControl>
  <CourseControl type="CrossingPoint"><Control>X1</Control></CourseControl>
  <CourseControl type="Finish"><Control>F1</Control></CourseControl></Course>`;
const SCORE = `<Course><Name>Long</Name>
  <CourseControl type="Start"><Control>S1</Control></CourseControl>
  <CourseControl type="Control" randomOrder="true"><Control>31</Control><Score>10</Score></CourseControl>
  <CourseControl type="Control" randomOrder="true"><Control>32</Control><Score>25</Score></CourseControl>
  <CourseControl type="Finish"><Control>F1</Control></CourseControl></Course>`;

describe('course files', () => {
  it('reads line and score courses from version 3', () => {
    const result = parseCourseData(V3(BLUE + SCORE));
    expect(result).toMatchObject({ eventName: 'Forest', date: '2026-06-10' });
    const [blue, score] = result.courses;
    expect(blue).toMatchObject({ name: 'Blue', kind: 'line', length: 5200, climb: 150, controls: ['101', '102/103'] });
    expect(result.classCourses).toEqual({ M21: blue.id });
    expect(score).toMatchObject({ kind: 'score', controls: ['31', '32'], score: { points: { '31': 10, '32': 25 } } });
  });
  it('reads version 2, putting controls in sequence', () => {
    const [course] = parseCourseData(`<CourseData><IOFVersion version="2.0.3"/><Course><CourseName>Yellow</CourseName><CourseVariation>
      <StartPointCode>STA1</StartPointCode>
      <CourseControl><Sequence>2</Sequence><ControlCode>38</ControlCode></CourseControl>
      <CourseControl><Sequence>1</Sequence><ControlCode>36</ControlCode></CourseControl>
      <CourseLength>1800</CourseLength></CourseVariation></Course></CourseData>`).courses;
    expect(course).toMatchObject({ name: 'Yellow', kind: 'line', controls: ['36', '38'], length: 1800 });
  });
  it('explains what is wrong with other files', () => {
    expect(() => parseCourseData('hello')).toThrow('not a valid XML');
    expect(() => parseCourseData('<ResultList/>')).toThrow('ResultList');
    expect(() => parseCourseData(V3(''))).toThrow('no courses');
  });
  it('keeps ids and score rules when a newer file is imported', () => {
    const old = sampleEvent().courses;
    old[1].name = 'Long';
    old[1].score.timeLimit = 45;
    const { courses, classCourses } = mergeCourses(old, parseCourseData(V3(BLUE + SCORE)));
    expect(courses.map((c) => c.id)).toEqual(['blue', 'score']);
    expect(courses[1].score).toMatchObject({ timeLimit: 45, points: { '32': 25 } });
    expect(classCourses).toEqual({ M21: 'blue' });
  });
});

describe('entries', () => {
  // The columns of a Racesignup start list, as in the start-list project.
  const header = ['Phase', 'Start Lane', 'Selected Start Time', 'Actual Start Time', 'Course', 'Predicted', 'Name', 'Firstname', 'Surname', 'Fed ID', 'Age Category', 'Category', 'Class', 'Team', 'Leg', 'Affiliated Club', 'Bib', 'Chip'];
  const row = (start: string | null, actual: string | null, course: number, first: string, last: string, fed: number, age: string, cls: string, club: string, chip: number | null) =>
    [null, null, start, actual, course, null, `${first} ${last}`, first, last, fed, age, null, cls, null, null, club, null, chip];
  const rows = [
    header,
    row(null, null, 7, 'Lisa', 'James', 1, 'W55', 'Short Green', 'SOC', 8203963),
    row('09:39', '09:39:00', 1, 'Luis', 'Slyfield', 2, 'M50', 'M21', 'LOK', 8207029),
    row('10:30 - 10:59', '10:30:00', 1, 'Sam', 'Marsden', 3, 'M12', 'White', '', null),
    row('10:30 - 10:59', '10:42:00', 1, 'Tim', 'Tee', 4, 'M14', 'White', '', null),
  ];
  const imported = readEntries(rows);

  it('keeps club and age class, and tells a class from a colour-coded course', () => {
    expect(imported.map(({ entry }) => [entry.surname, entry.club, entry.ageClass, entry.card, entry.fedId])).toEqual([
      ['James', 'SOC', 'W55', '8203963', '1'],
      ['Slyfield', 'LOK', 'M21', '8207029', '2'],
      ['Marsden', '', 'M12', '', '3'],
      ['Tee', '', 'M14', '', '4'],
    ]);
    expect(imported.map(({ entry }) => entry.startTime)).toEqual([null, 34740, null, 38520]);
  });
  it('reads a start lane report, leaving out vacant times', () => {
    const report = readEntries([['Start Time', 'Course', 'Name', 'Class', 'Club', 'SI'], ['09:30', 'Course 1', 'Vacant', null, null, null], ['09:30', 'Course 4', 'Jan van Dyke', 'W55', 'SOC', 123]]);
    expect(report).toHaveLength(1);
    expect(report[0]).toMatchObject({ course: 'Course 4', entry: { firstName: 'Jan', surname: 'van Dyke', card: '123' } });
  });
  it('finds courses by number, name or class', () => {
    const event = { courses: [{ ...newCourse('7 Short Green'), id: 'sg' }, { ...newCourse('Course 1'), id: 'c1' }, { ...newCourse('White'), id: 'w' }], classCourses: { M21: 'c1' } };
    expect(matchCourse(['7', ''], event)).toBe('sg');
    expect(matchCourse(['99', 'Short Green'], event)).toBe('sg');
    expect(matchCourse(['1'], event)).toBe('c1');
    expect(matchCourse(['', 'M21'], event)).toBe('c1');
    expect(matchCourse(['Green'], event)).toBe('sg');
    expect(matchCourse(['Brown'], event)).toBeNull();
    expect(courseChoices(imported, event).map((c) => [c.label, c.count, c.courseId])).toEqual([['1', 3, 'c1'], ['7 (Short Green)', 1, 'sg']]);
  });
  it('updates people when imported again, but not once they have downloaded', () => {
    const first = mergeEntries([], imported, { 'course:7': 'sg' });
    expect(first).toMatchObject({ added: 4, updated: 0 });
    first.entries[1].readId = 'r';
    first.entries[2].card = '555';
    const again = readEntries([...rows, row(null, null, 1, 'New', 'Person', 5, 'M21', '', '', null)]);
    again[0].entry.club = 'BOK';
    again[1].entry.club = 'BOK';
    const second = mergeEntries(first.entries, again, {});
    expect(second).toMatchObject({ added: 1, updated: 3, skipped: 1 });
    expect(second.entries.map((e) => e.club)).toEqual(['BOK', 'LOK', '', '', '']);
    expect(second.entries.map((e) => e.id).slice(0, 4)).toEqual(first.entries.map((e) => e.id));
    expect(second.entries[0].courseId).toBe('sg');
    expect(second.entries[2].card).toBe('555');
  });
  it('splits names and CSV', () => {
    expect(splitName('Ann de la Cruz')).toEqual({ firstName: 'Ann', surname: 'de la Cruz' });
    expect(parseCsv('\uFEFFName,Club\r\n"Smith, Jo","A ""B"""\r\n')).toEqual([['Name', 'Club'], ['Smith, Jo', 'A "B"'], [null]]);
  });
});

it('restores a backup exactly, and refuses anything else', () => {
  const event = sampleEvent();
  expect(importBackup(exportBackup(event))).toEqual(event);
  expect(() => importBackup('{}')).toThrow('not a backup');
  expect(() => importBackup('<?xml version="1.0"?><CourseData/>')).toThrow('tap New event');
  expect(() => importBackup('{"format":"open-o-event","version":1,"event":{"id":"x"}}')).toThrow('damaged');
});
