<script lang="ts">
  import { printer } from '../device/printer.svelte.ts';
  import { siReader } from '../device/siReader.svelte.ts';
  import { fullName, newEntry } from '../lib/model.ts';
  import { STATUS_SHORT, guessCourse } from '../lib/results.ts';
  import { formatElapsed } from '../lib/time.ts';
  import type { CardRead, Entry } from '../lib/types.ts';
  import type { Session } from '../session.svelte.ts';
  import AssignSheet from './AssignSheet.svelte';
  import EntryEditor from './EntryEditor.svelte';
  import ResultCard from './ResultCard.svelte';
  import Splits from './Splits.svelte';

  let { session }: { session: Session } = $props();

  let editing = $state<Entry | null>(null);
  let assigning = $state<CardRead | null>(null);
  /** The download that a new entry is for. */
  let newFor = $state<string | null>(null);

  const event = $derived(session.event);
  const last = $derived(session.last);
  const placed = $derived(last?.entryId ? session.placed(last.entryId) : null);
  const lastRead = $derived(event.reads.find((r) => r.id === last?.readId));
  const tone = $derived(placed && last?.kind !== 'conflict' ? (placed.status === 'ok' ? 'good' : ['mp', 'dnf', 'dsq'].includes(placed.status) ? 'bad' : '') : '');
  const recent = $derived.by(() => {
    const owners = new Map(event.entries.flatMap((e) => (e.readId ? [[e.readId, e] as const] : [])));
    return event.reads.slice(-40).reverse().flatMap((read) => (owners.has(read.id) ? [{ read, entry: owners.get(read.id)! }] : []));
  });
  const waiting = $derived(session.unclaimed);

  function addNew(read: CardRead) {
    assigning = null;
    newFor = read.id;
    editing = newEntry({ ...(read.holder ?? {}), card: read.card, courseId: guessCourse(event.courses, read)?.id ?? null });
  }
  function ignore(read: CardRead) {
    void session.change((e) => (e.reads.find((r) => r.id === read.id)!.ignored = true));
    if (session.last?.readId === read.id) session.last = null;
  }
  const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
</script>

<div class="row wrap">
  {#if !siReader.supported}
    <p class="error">This browser can't use an SI unit. Use Chrome on Android.</p>
  {:else if siReader.status === 'off'}
    <button class="button primary" onclick={() => siReader.choose()}>Connect SI unit</button>
  {:else}
    <span class="tag {siReader.problem ? 'warn' : 'ok'}">
      {siReader.problem ? 'SI unit has a problem' : { connecting: 'Connecting to SI unit', ready: 'SI unit ready', reading: 'Reading card' }[siReader.status]}
    </span>
  {/if}
  {#if printer.supported}
    {#if printer.chosen}
      <label class="toggle"><input type="checkbox" bind:checked={printer.settings.auto} onchange={() => printer.saveSettings()} /> Print each download</label>
      {#if printer.busy}<span class="tag">Printing</span>{/if}
    {:else}
      <button class="button" onclick={() => printer.choose()}>Choose printer</button>
    {/if}
  {/if}
</div>
{#if siReader.problem}<p class="error" role="alert">{siReader.problem}</p>{/if}
{#if siReader.cardProblem}<p class="card result bad" role="alert"><strong>{siReader.cardProblem}</strong></p>{/if}

<div aria-live="polite">
  {#if last && lastRead}
    <section class="card result {tone}">
      {#if last.kind === 'unknown' || last.kind === 'several'}
        <div class="who">Card {lastRead.card}</div>
        <p>{last.kind === 'several' ? 'More than one person is entered with this card.' : 'Nobody is entered with this card.'}</p>
        <div class="row wrap">
          <button class="button primary" onclick={() => (assigning = lastRead)}>Find their entry</button>
          <button class="button" onclick={() => addNew(lastRead)}>New entry</button>
        </div>
      {:else if last.kind === 'conflict' && placed}
        <div class="who">Card {lastRead.card}</div>
        <p>{fullName(placed.entry)} already has a result with this card, with different punches.</p>
        <div class="row wrap">
          <button class="button primary" onclick={() => session.assign(lastRead.id, placed.entry)}>Replace their result</button>
          <button class="button" onclick={() => (assigning = lastRead)}>Someone else</button>
          <button class="button" onclick={() => ignore(lastRead)}>Ignore</button>
        </div>
      {:else if placed}
        {#if last.kind === 'repeat'}<p class="muted">Already downloaded</p>{/if}
        <ResultCard result={placed} />
        <div class="row wrap">
          {#if printer.chosen}<button class="button" onclick={() => session.print(placed.entry.id)}>Print</button>{/if}
          <button class="button" onclick={() => (editing = placed.entry)}>Edit</button>
        </div>
        <details><summary>Splits</summary><Splits result={placed} /></details>
      {/if}
    </section>
  {:else if siReader.status === 'ready' && !siReader.problem}
    <p class="muted">Put a card in the unit.</p>
  {/if}
</div>

{#if waiting.some((r) => r.id !== last?.readId)}
  <h2>Cards without an entry</h2>
  <ul class="list">
    {#each waiting.filter((r) => r.id !== last?.readId) as read (read.id)}
      <li class="row">
        <button class="item" onclick={() => (assigning = read)}>
          <span class="grow"><span>Card {read.card}</span><span class="muted small">Downloaded {clock(read.readAt)}, {read.punches.length} punches</span></span>
        </button>
        <button class="button" onclick={() => ignore(read)}>Ignore</button>
      </li>
    {/each}
  </ul>
{/if}

{#if recent.length}
  <h2>Recent downloads</h2>
  <ul class="list">
    {#each recent as { read, entry } (read.id)}
      {const r = $derived(session.results.get(entry.id)!)}
      <li>
        <button class="item" onclick={() => (editing = entry)}>
          <span class="muted num">{clock(read.readAt)}</span>
          <span class="grow"><span>{fullName(entry)}</span><span class="muted small">{r.course?.name ?? 'No course'}</span></span>
          {#if r.status === 'ok'}<span class="num">{r.score !== null ? `${r.score} pts` : formatElapsed(r.time)}</span>
          {:else}<span class="tag bad">{STATUS_SHORT[r.status]}</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
{/if}

{#if assigning}
  {const read = $derived(assigning)}
  <AssignSheet
    {session}
    {read}
    onpick={(entry) => {
      session.assign(read.id, entry);
      assigning = null;
    }}
    onnew={() => addNew(read)}
    onclose={() => (assigning = null)}
  />
{/if}
{#if editing}
  <EntryEditor {session} entry={editing} readId={newFor} onclose={() => (editing = newFor = null)} />
{/if}
