<script lang="ts">
  import { printer } from '../device/printer.svelte.ts';
  import { fullName, normaliseCard } from '../lib/model.ts';
  import { computeResult } from '../lib/results.ts';
  import { formatClock, parseTime } from '../lib/time.ts';
  import type { Entry, StatusOverride } from '../lib/types.ts';
  import type { Session } from '../session.svelte.ts';
  import Sheet from './Sheet.svelte';
  import Splits from './Splits.svelte';

  /** `readId`: a download to give to the new entry. */
  let { session, entry, readId = null, onclose }: { session: Session; entry: Entry; readId?: string | null; onclose: () => void } = $props();

  // A copy, so that nothing changes until it is saved.
  // svelte-ignore state_referenced_locally
  let draft = $state($state.snapshot(entry) as Entry);
  // svelte-ignore state_referenced_locally
  let times = $state({ startTime: formatClock(entry.startTime), manualStart: formatClock(entry.manualStart), manualFinish: formatClock(entry.manualFinish) });
  let error = $state<string | null>(null);

  const exists = $derived(session.event.entries.some((e) => e.id === draft.id));
  const read = $derived(session.event.reads.find((r) => r.id === (readId ?? draft.readId)) ?? null);
  const preview = $derived({
    ...$state.snapshot(draft),
    startTime: parseTime(times.startTime),
    manualStart: parseTime(times.manualStart),
    manualFinish: parseTime(times.manualFinish),
  } as Entry);
  const result = $derived(read ? computeResult(session.event, preview, read) : null);
  const suggestions = (field: 'club' | 'ageClass') => [...new Set(session.event.entries.map((e) => e[field]).filter(Boolean))].sort();

  const STATUSES: [StatusOverride, string][] = [
    ['auto', 'From the card'],
    ['ok', 'OK, even if controls are missing'],
    ['mp', 'Mispunched'],
    ['dnf', 'Did not finish'],
    ['dns', 'Did not start'],
    ['dsq', 'Disqualified'],
  ];

  function save(e: SubmitEvent) {
    e.preventDefault();
    for (const value of Object.values(times)) {
      if (value.trim() && parseTime(value) === null) return void (error = `"${value}" is not a time. Use 24 hour time, like 18:05:30.`);
    }
    const card = normaliseCard(draft.card);
    const other = card && session.event.entries.find((x) => x.id !== draft.id && !x.readId && normaliseCard(x.card) === card);
    if (other && !confirm(`${fullName(other)} is also entered with card ${card}. Save anyway?`)) return;
    const saved: Entry = { ...preview, card, firstName: draft.firstName.trim(), surname: draft.surname.trim(), club: draft.club.trim(), ageClass: draft.ageClass.trim() };
    if (readId) session.assign(readId, saved);
    else {
      // An early download may be waiting for exactly this card.
      const waiting = card && !saved.readId ? session.unclaimed.find((r) => r.card === card) : undefined;
      void session.change((event) => {
        const i = event.entries.findIndex((x) => x.id === saved.id);
        if (i >= 0) event.entries[i] = saved;
        else event.entries.push(saved);
      });
      if (waiting && confirm(`Card ${card} has already been downloaded. Use it for ${fullName(saved)}?`)) session.assign(waiting.id, saved);
    }
    onclose();
  }

  function remove() {
    if (!confirm(`Delete ${fullName(draft)}?${draft.readId ? ' Their download will go back to the cards without an entry.' : ''}`)) return;
    void session.change((event) => (event.entries = event.entries.filter((e) => e.id !== draft.id)));
    if (session.last?.entryId === draft.id) session.last = null;
    onclose();
  }

  function detach() {
    if (!confirm('Take this download away from them? It will go back to the cards without an entry.')) return;
    void session.change((event) => (event.entries.find((e) => e.id === draft.id)!.readId = null));
    if (session.last?.entryId === draft.id) session.last = null;
    onclose();
  }
</script>

<Sheet title={exists ? fullName(entry) : 'New entry'} {onclose}>
  <form onsubmit={save}>
    <div class="two">
      <label class="field"><span>First name</span><input bind:value={draft.firstName} autocomplete="off" /></label>
      <label class="field"><span>Surname</span><input bind:value={draft.surname} autocomplete="off" required /></label>
      <label class="field"><span>Club</span><input bind:value={draft.club} list="clubs" autocomplete="off" /></label>
      <label class="field"><span>Age class</span><input bind:value={draft.ageClass} list="classes" autocomplete="off" autocapitalize="characters" /></label>
      <label class="field">
        <span>Course</span>
        <select bind:value={draft.courseId}>
          <option value={null}>None</option>
          {#each session.event.courses as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
        </select>
      </label>
      <label class="field"><span>SI card</span><input bind:value={draft.card} inputmode="numeric" autocomplete="off" readonly={!!read} /></label>
      <label class="field"><span>Membership number</span><input bind:value={draft.fedId} autocomplete="off" /></label>
      <label class="field"><span>Allocated start</span><input bind:value={times.startTime} placeholder="hh:mm:ss" autocomplete="off" /></label>
    </div>
    <datalist id="clubs">{#each suggestions('club') as c}<option value={c}></option>{/each}</datalist>
    <datalist id="classes">{#each suggestions('ageClass') as c}<option value={c}></option>{/each}</datalist>
    <label class="toggle"><input type="checkbox" bind:checked={draft.nonCompetitive} /> Non-competitive (listed without a position)</label>

    <details open={draft.status !== 'auto' || draft.manualStart !== null || draft.manualFinish !== null}>
      <summary>Correct the result</summary>
      <label class="field">
        <span>Status</span>
        <select bind:value={draft.status}>{#each STATUSES as [value, label]}<option {value}>{label}</option>{/each}</select>
      </label>
      <div class="two">
        <label class="field"><span>Actual start, instead of the card</span><input bind:value={times.manualStart} placeholder="hh:mm:ss" autocomplete="off" /></label>
        <label class="field"><span>Actual finish, instead of the card</span><input bind:value={times.manualFinish} placeholder="hh:mm:ss" autocomplete="off" /></label>
      </div>
    </details>

    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button class="button primary block">Save</button>
  </form>
  {#if result}
    <h2>Splits</h2>
    <Splits {result} />
  {/if}
  {#if exists}
    <div class="row wrap">
      {#if draft.readId && printer.chosen}<button class="button" onclick={() => session.print(draft.id)}>Print slip</button>{/if}
      {#if draft.readId}<button class="button" onclick={detach}>Wrong person</button>{/if}
      <button class="button danger" onclick={remove}>Delete entry</button>
    </div>
  {/if}
</Sheet>
