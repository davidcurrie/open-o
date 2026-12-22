<script lang="ts">
  import { courseChoices, mergeEntries, parseCsv, readEntries, type ImportedEntry } from '../lib/entriesImport.ts';
  import { fullName, natural, newEntry } from '../lib/model.ts';
  import { STATUS_SHORT } from '../lib/results.ts';
  import { formatClock, formatElapsed } from '../lib/time.ts';
  import type { Entry } from '../lib/types.ts';
  import { readFirstSheet } from '../lib/xlsx.ts';
  import type { Session } from '../session.svelte.ts';
  import { describe } from '../ui.ts';
  import EntryEditor from './EntryEditor.svelte';
  import Sheet from './Sheet.svelte';

  let { session }: { session: Session } = $props();

  let search = $state('');
  let show = $state<'all' | 'out'>('all');
  let editing = $state<Entry | null>(null);
  let error = $state<string | null>(null);
  let message = $state<string | null>(null);
  let imported = $state.raw<ImportedEntry[] | null>(null);
  let choices = $state<ReturnType<typeof courseChoices>>([]);

  const out = $derived(session.event.entries.filter((e) => session.results.get(e.id)!.status === 'out'));
  const listed = $derived.by(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return (show === 'out' ? out : [...session.event.entries])
      .filter((e) => words.every((w) => `${fullName(e)} ${e.club} ${e.ageClass} ${e.card}`.toLowerCase().includes(w)))
      .sort((a, b) => natural(a.surname, b.surname) || natural(a.firstName, b.firstName));
  });

  async function onFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    error = message = null;
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // An .xlsx file is a zip, which starts with "PK".
      const rows = bytes[0] === 0x50 && bytes[1] === 0x4b ? readFirstSheet(bytes) : parseCsv(new TextDecoder().decode(bytes));
      imported = readEntries(rows);
      choices = courseChoices(imported, session.event);
    } catch (err) {
      error = describe(err);
    }
  }

  function finishImport() {
    const result = mergeEntries($state.snapshot(session.event.entries) as Entry[], imported!, Object.fromEntries(choices.map((c) => [c.key, c.courseId])));
    void session.change((event) => (event.entries = result.entries));
    message = [`${result.added} added`, result.updated && `${result.updated} updated`, result.skipped && `${result.skipped} left alone because they have a result`].filter(Boolean).join(', ');
    imported = null;
  }
</script>

<div class="row">
  <div class="segments grow" role="group" aria-label="Show">
    <button aria-pressed={show === 'all'} onclick={() => (show = 'all')}>All ({session.event.entries.length})</button>
    <button aria-pressed={show === 'out'} onclick={() => (show = 'out')}>Still out ({out.length})</button>
  </div>
  <button class="button primary" onclick={() => (editing = newEntry())}>Add</button>
</div>
<p><input class="search" type="search" placeholder="Name, club, class or card" aria-label="Search entries" bind:value={search} /></p>
{#if message}<p class="banner ok" role="status">{message}</p>{/if}
<ul class="list">
  {#each listed as e (e.id)}
    {const r = $derived(session.results.get(e.id)!)}
    <li>
      <button class="item" onclick={() => (editing = e)}>
        <span class="grow">
          <span>{fullName(e)}</span>
          <span class="muted small">{[e.club, e.ageClass, r.course?.name ?? 'No course', e.card || 'No card', formatClock(e.startTime)].filter(Boolean).join(', ')}</span>
        </span>
        {#if r.status === 'ok'}<span class="num">{r.score !== null ? `${r.score} pts` : formatElapsed(r.time)}</span>
        {:else if r.status !== 'out'}<span class="tag bad">{STATUS_SHORT[r.status]}</span>{/if}
      </button>
    </li>
  {:else}
    <li><p class="muted">{session.event.entries.length ? 'Nobody matches.' : 'No entries yet. Import them below, add them by hand, or just download cards and fill in the names.'}</p></li>
  {/each}
</ul>
<label class="field">
  <span>Import from Racesignup (.xlsx or .csv)</span>
  <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onchange={onFile} />
</label>
{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if imported}
  <Sheet title="Import {imported.length} entries" onclose={() => (imported = null)}>
    <p>Check which course each one in the file means.</p>
    {#each choices as choice (choice.key)}
      <label class="field">
        <span>{choice.label}, {choice.count} {choice.count === 1 ? 'entry' : 'entries'}</span>
        <select bind:value={choice.courseId}>
          <option value={null}>No course</option>
          {#each session.event.courses as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
        </select>
      </label>
    {/each}
    <button class="button primary block" onclick={finishImport}>Import</button>
  </Sheet>
{/if}
{#if editing}<EntryEditor {session} entry={editing} onclose={() => (editing = null)} />{/if}
