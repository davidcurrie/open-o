<script lang="ts">
  import { parseCourseData, type CourseImport } from '../lib/iofCourses.ts';
  import { newEvent } from '../lib/model.ts';
  import { localDate } from '../lib/time.ts';
  import { navigate } from '../router.svelte.ts';
  import { saveEvent } from '../store.ts';
  import { describe } from '../ui.ts';

  let name = $state('');
  let date = $state(localDate(new Date()));
  let imported = $state.raw<CourseImport | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);

  async function onFile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    imported = null;
    error = null;
    if (!file) return;
    try {
      imported = parseCourseData(await file.text());
      name ||= imported.eventName ?? file.name.replace(/\.[^.]+$/, '');
      if (imported.date && /^\d{4}-\d\d-\d\d/.test(imported.date)) date = imported.date.slice(0, 10);
    } catch (err) {
      error = describe(err);
    }
  }

  async function create(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    try {
      const event = newEvent(name.trim() || 'Event', date);
      if (imported) Object.assign(event, { courses: imported.courses, classCourses: imported.classCourses });
      await saveEvent(event);
      // Asks the browser not to clear events when the device is short of space.
      void navigator.storage?.persist?.().catch(() => {});
      navigate(`/e/${event.id}/${imported ? 'entries' : 'courses'}`);
    } catch (err) {
      error = describe(err);
      busy = false;
    }
  }
</script>

<header class="bar">
  <a class="icon-button" href="#/" aria-label="Back">‹</a>
  <h1>New event</h1>
</header>
<main class="page">
  <form onsubmit={create}>
    <label class="field">
      <span>Course file (IOF XML from Condes, Purple Pen or OCAD)</span>
      <input type="file" accept=".xml,text/xml,application/xml" onchange={onFile} />
    </label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if imported}
      <ul class="card list">
        {#each imported.courses as c (c.id)}
          <li class="row"><span class="grow">{c.name}</span><span class="tag">{c.kind === 'score' ? 'Score' : 'Line'}</span><span class="muted small">{c.controls.length} controls</span></li>
        {/each}
      </ul>
    {/if}
    <label class="field"><span>Event name</span><input bind:value={name} required maxlength="200" /></label>
    <label class="field"><span>Date</span><input type="date" bind:value={date} required /></label>
    <button class="button primary block" disabled={busy}>{imported ? 'Create event' : 'Create event without a course file'}</button>
  </form>
</main>
