<script lang="ts">
  import { importBackup } from '../lib/backup.ts';
  import { formatDate } from '../lib/time.ts';
  import type { OEvent } from '../lib/types.ts';
  import { navigate } from '../router.svelte.ts';
  import { listEvents, loadEvent, saveEvent } from '../store.ts';
  import { describe } from '../ui.ts';

  let events = $state.raw<OEvent[] | null>(null);
  let error = $state<string | null>(null);

  listEvents().then(
    (all) => (events = all.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)),
    (e) => (error = `Could not open the events on this device: ${describe(e)}`),
  );

  async function restore(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    error = null;
    try {
      const event = importBackup(await file.text());
      const existing = await loadEvent(event.id);
      if (existing && !confirm(`"${existing.name}" is already on this device, with ${existing.reads.length} downloads. Replace it with the backup, which has ${event.reads.length}?`)) return;
      await saveEvent(event);
      navigate(`/e/${event.id}`);
    } catch (err) {
      error = describe(err);
    }
  }
</script>

<header class="bar"><h1>Open-O</h1></header>
<main class="page">
  <a class="button primary block" href="#/new">New event</a>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if events?.length}
    <ul class="list">
      {#each events as e (e.id)}
        <li>
          <a class="item" href="#/e/{e.id}">
            <span class="grow">
              <strong>{e.name}</strong>
              <span class="muted small">{formatDate(e.date)}, {e.entries.length} entries, {e.reads.length} downloads</span>
            </span>
          </a>
        </li>
      {/each}
    </ul>
  {:else if events}
    <p class="muted">Tap New event, then choose the course file (IOF XML) from Condes or Purple Pen. Everything is kept on this device and works without a signal.</p>
  {/if}
  <details>
    <summary>Restore an event from a backup</summary>
    <label class="field">
      <span>Backup file saved from the Event tab of this app (.json)</span>
      <input type="file" onchange={restore} />
    </label>
  </details>
</main>
