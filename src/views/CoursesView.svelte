<script lang="ts">
  import { mergeCourses, parseCourseData } from '../lib/iofCourses.ts';
  import { newCourse } from '../lib/model.ts';
  import type { Course } from '../lib/types.ts';
  import type { Session } from '../session.svelte.ts';
  import { describe } from '../ui.ts';
  import CourseEditor from './CourseEditor.svelte';

  let { session }: { session: Session } = $props();
  let editing = $state<Course | null>(null);
  let error = $state<string | null>(null);
  let message = $state<string | null>(null);

  const people = (id: string) => session.event.entries.filter((e) => e.courseId === id).length;

  async function onFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    error = message = null;
    if (!file) return;
    try {
      const imported = parseCourseData(await file.text());
      void session.change((event) => Object.assign(event, mergeCourses($state.snapshot(event.courses) as Course[], imported)));
      message = `${imported.courses.length} courses imported`;
    } catch (err) {
      error = describe(err);
    }
  }
</script>

<button class="button primary block" onclick={() => (editing = newCourse(''))}>Add course</button>
{#if message}<p class="banner ok" role="status">{message}</p>{/if}
<ul class="list">
  {#each session.event.courses as c (c.id)}
    <li>
      <button class="item" onclick={() => (editing = c)}>
        <span class="grow">
          <strong>{c.name}</strong>
          <span class="muted small">
            {c.controls.length} controls, {people(c.id)} entered{c.kind === 'score' ? `, ${c.score.timeLimit} minutes, ${c.score.penaltyPerMinute} points a minute late` : c.length ? `, ${(c.length / 1000).toFixed(1)} km` : ''}
          </span>
        </span>
        <span class="tag">{c.kind === 'score' ? 'Score' : 'Line'}</span>
      </button>
    </li>
  {/each}
</ul>
<label class="field">
  <span>Import a course file (IOF XML). Courses with the same name are replaced.</span>
  <input type="file" accept=".xml,text/xml,application/xml" onchange={onFile} />
</label>
{#if error}<p class="error" role="alert">{error}</p>{/if}
<label class="field">
  <span>Controls that failed, which nobody mispunches for missing</span>
  <input
    value={session.event.voidControls.join(', ')}
    placeholder="None"
    inputmode="numeric"
    onchange={(e) => {
      const codes = e.currentTarget.value.split(/[\s,]+/).filter(Boolean);
      void session.change((event) => (event.voidControls = codes));
    }}
  />
</label>
{#if editing}<CourseEditor {session} course={editing} onclose={() => (editing = null)} />{/if}
