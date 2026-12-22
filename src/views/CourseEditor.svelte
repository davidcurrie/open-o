<script lang="ts">
  import { defaultPoints, parseControls, pointsFor } from '../lib/model.ts';
  import type { Course } from '../lib/types.ts';
  import type { Session } from '../session.svelte.ts';
  import Sheet from './Sheet.svelte';

  let { session, course, onclose }: { session: Session; course: Course; onclose: () => void } = $props();

  // svelte-ignore state_referenced_locally
  let draft = $state($state.snapshot(course) as Course);
  // svelte-ignore state_referenced_locally
  let controls = $state(course.controls.join(', '));
  let error = $state<string | null>(null);

  const list = $derived(parseControls(controls));
  const codes = $derived([...new Set(list.flatMap((c) => c.split('/')))]);
  const exists = $derived(session.event.courses.some((c) => c.id === draft.id));
  const people = $derived(session.event.entries.filter((e) => e.courseId === draft.id).length);

  function save(e: SubmitEvent) {
    e.preventDefault();
    const wrong = codes.find((c) => !/^\d+$/.test(c));
    if (wrong !== undefined) return void (error = `"${wrong}" is not a control number.`);
    const name = draft.name.trim();
    if (session.event.courses.some((c) => c.id !== draft.id && c.name.toLowerCase() === name.toLowerCase())) return void (error = `There is already a course called ${name}.`);
    const numbers = { timeLimit: draft.score.timeLimit || 0, penaltyPerMinute: draft.score.penaltyPerMinute || 0 };
    const saved = { ...($state.snapshot(draft) as Course), name, controls: list };
    saved.score = { ...saved.score, ...numbers };
    void session.change((event) => {
      const i = event.courses.findIndex((c) => c.id === saved.id);
      if (i >= 0) event.courses[i] = saved;
      else event.courses.push(saved);
    });
    onclose();
  }

  function setPoints(code: string, value: string) {
    const points = Number(value);
    if (value.trim() === '' || Number.isNaN(points)) delete draft.score.points[code];
    else draft.score.points[code] = points;
  }

  function remove() {
    if (!confirm(`Delete ${draft.name}?${people ? ` ${people} people are entered on it.` : ''}`)) return;
    void session.change((event) => {
      event.courses = event.courses.filter((c) => c.id !== draft.id);
      for (const e of event.entries) if (e.courseId === draft.id) e.courseId = null;
    });
    onclose();
  }
</script>

<Sheet title={exists ? course.name : 'New course'} {onclose}>
  <form onsubmit={save}>
    <label class="field"><span>Name</span><input bind:value={draft.name} required /></label>
    <div class="segments" role="group" aria-label="Kind of course">
      <button type="button" aria-pressed={draft.kind === 'line'} onclick={() => (draft.kind = 'line')}>Line</button>
      <button type="button" aria-pressed={draft.kind === 'score'} onclick={() => (draft.kind = 'score')}>Score</button>
    </div>
    <label class="field">
      <span>{draft.kind === 'line' ? 'Controls in order' : 'Controls'} ({list.length}). For either of two controls, write 101/102.</span>
      <textarea bind:value={controls} inputmode="text"></textarea>
    </label>
    {#if draft.kind === 'line'}
      <div class="two">
        <label class="field"><span>Length (metres)</span><input type="number" min="0" bind:value={draft.length} /></label>
        <label class="field"><span>Climb (metres)</span><input type="number" min="0" bind:value={draft.climb} /></label>
      </div>
    {:else}
      <div class="two">
        <label class="field"><span>Time limit (minutes)</span><input type="number" min="0" step="any" bind:value={draft.score.timeLimit} /></label>
        <label class="field"><span>Points lost per minute late</span><input type="number" min="0" step="any" bind:value={draft.score.penaltyPerMinute} /></label>
      </div>
      <p class="muted small">Part of a minute counts as a whole one.</p>
      <label class="toggle"><input type="checkbox" bind:checked={draft.score.allowNegative} /> Scores can go below zero</label>
      {#if codes.length}
        <h2>Points</h2>
        <div class="two">
          {#each codes as code (code)}
            <label class="field"><span>Control {code}</span><input type="number" step="any" value={pointsFor(draft.score, code)} placeholder={String(defaultPoints(code))} oninput={(e) => setPoints(code, e.currentTarget.value)} /></label>
          {/each}
        </div>
      {/if}
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button class="button primary block">Save</button>
  </form>
  {#if exists}<button class="button danger" onclick={remove}>Delete course</button>{/if}
</Sheet>
