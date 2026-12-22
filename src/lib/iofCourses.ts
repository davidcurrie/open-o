import { newCourse, randomId } from './model.ts';
import type { Course } from './types.ts';

export interface CourseImport {
  eventName: string | null;
  date: string | null;
  courses: Course[];
  /** Course id for each class name. */
  classCourses: Record<string, string>;
}

const children = (parent: Element, tag: string) => [...parent.children].filter((c) => c.localName === tag);
const child = (parent: Element | undefined, tag: string) => (parent ? children(parent, tag)[0] : undefined);
const text = (parent: Element | undefined, tag: string) => child(parent, tag)?.textContent?.trim() || null;
const number = (parent: Element, tag: string) => {
  const n = parseFloat(text(parent, tag) ?? '');
  return Number.isFinite(n) ? n : null;
};

/** Reads the course file exported by Condes, Purple Pen, OCAD and so on: IOF XML version 3 or 2. */
export function parseCourseData(xml: string): CourseImport {
  const doc = new DOMParser().parseFromString(xml.replace(/^\uFEFF/, ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('This is not a valid XML file.');
  const root = doc.documentElement;
  if (root.localName !== 'CourseData') {
    throw new Error(`This is not a course file: expected CourseData, but it contains ${root.localName}.`);
  }
  const race = child(root, 'RaceCourseData');
  const result = race ? version3(root, race) : version2(root);
  if (!result.courses.length) throw new Error('There are no courses in this file.');
  return result;
}

function version3(root: Element, race: Element): CourseImport {
  const types = new Map(children(race, 'Control').map((c) => [text(c, 'Id'), c.getAttribute('type') ?? 'Control']));
  const courses = children(race, 'Course').map((el) => {
    const course = newCourse(text(el, 'Name') ?? 'Course');
    course.length = number(el, 'Length');
    course.climb = number(el, 'Climb');
    let scored = false;
    let anyOrder = true;
    for (const cc of children(el, 'CourseControl')) {
      const codes = children(cc, 'Control').map((c) => c.textContent!.trim()).filter(Boolean);
      if ((cc.getAttribute('type') ?? types.get(codes[0]) ?? 'Control') !== 'Control' || !codes.length) continue;
      course.controls.push(codes.join('/'));
      if (!/^(true|1)$/.test(cc.getAttribute('randomOrder') ?? '')) anyOrder = false;
      const score = number(cc, 'Score');
      if (score === null) continue;
      // Some programs give every control of a line course a score of zero.
      if (score) scored = true;
      for (const code of codes) course.score.points[code] = score;
    }
    finish(course, scored || anyOrder);
    return course;
  });

  const classCourses: Record<string, string> = {};
  for (const el of children(race, 'ClassCourseAssignment')) {
    const course = courses.find((c) => c.name === text(el, 'CourseName'));
    const className = text(el, 'ClassName');
    if (course && className) classCourses[className] = course.id;
  }
  const event = child(root, 'Event');
  return { eventName: text(event, 'Name'), date: text(child(event, 'StartTime'), 'Date'), courses, classCourses };
}

function version2(root: Element): CourseImport {
  const classCourses: Record<string, string> = {};
  const courses = children(root, 'Course').flatMap((el) => {
    const variations = children(el, 'CourseVariation');
    return variations.map((v, i) => {
      const name = text(el, 'CourseName') ?? 'Course';
      const course = newCourse(variations.length > 1 ? `${name} ${text(v, 'Name') ?? i + 1}` : name);
      course.length = number(v, 'CourseLength');
      course.climb = number(v, 'CourseClimb');
      const controls = children(v, 'CourseControl');
      const ordered = controls.some((c) => text(c, 'Sequence'));
      if (ordered) controls.sort((a, b) => (number(a, 'Sequence') ?? 0) - (number(b, 'Sequence') ?? 0));
      course.controls = controls.flatMap((c) => text(c, 'ControlCode') ?? []);
      finish(course, !ordered);
      if (variations.length === 1) for (const c of children(el, 'ClassShortName')) classCourses[c.textContent!.trim()] = course.id;
      return course;
    });
  });
  return { eventName: null, date: null, courses, classCourses };
}

function finish(course: Course, looksLikeScore: boolean): void {
  if (course.controls.length && (looksLikeScore || /\b(score|rogaine?)\b/i.test(course.name))) course.kind = 'score';
}

/** Replaces the courses with those in a newer file, keeping entries on courses with the same name. */
export function mergeCourses(existing: readonly Course[], imported: CourseImport): { courses: Course[]; classCourses: Record<string, string> } {
  const ids = new Map<string, string>();
  const courses = imported.courses.map((c) => {
    const old = existing.find((e) => e.name.toLowerCase() === c.name.toLowerCase());
    const id = old?.id ?? randomId();
    ids.set(c.id, id);
    // Time limit and penalty are set here, not in the course file. Points are too, if the file has none.
    const points = Object.keys(c.score.points).length ? c.score.points : (old?.score.points ?? {});
    return { ...c, id, kind: old?.kind ?? c.kind, score: { ...(old?.score ?? c.score), points } };
  });
  const kept = existing.filter((e) => !courses.some((c) => c.id === e.id));
  const classCourses = Object.fromEntries(Object.entries(imported.classCourses).map(([name, id]) => [name, ids.get(id)!]));
  return { courses: [...courses, ...kept], classCourses };
}
