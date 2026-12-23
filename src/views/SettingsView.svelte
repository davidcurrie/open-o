<script lang="ts">
  import { printer } from '../device/printer.svelte.ts';
  import { exportBackup } from '../lib/backup.ts';
  import { fileName } from '../lib/exportTable.ts';
  import type { OEvent } from '../lib/types.ts';
  import { navigate } from '../router.svelte.ts';
  import type { Session } from '../session.svelte.ts';
  import { removeEvent } from '../store.ts';
  import { canShareFiles, describe, download, share } from '../ui.ts';

  let { session }: { session: Session } = $props();
  const event = $derived(session.event);
  let error = $state<string | null>(null);

  async function backup(deliver: typeof download | typeof share) {
    const snapshot = $state.snapshot(event) as OEvent;
    error = null;
    try {
      await deliver(fileName(snapshot, 'json', false).replace('-results.', '-backup.'), 'application/json', exportBackup(snapshot));
    } catch (e) {
      error = describe(e);
    }
  }

  function testPage() {
    void printer.print([{ text: event.name.replace(/[^\x20-\x7e]/g, '?').slice(0, printer.settings.width), bold: true }, { text: '-'.repeat(printer.settings.width) }, { text: 'If that line fits exactly,' }, { text: 'the paper width is right.' }]);
  }

  async function remove() {
    if (!confirm(`Delete "${event.name}" with its ${event.entries.length} entries and ${event.reads.length} downloads? This can't be undone.`)) return;
    await session.close();
    await removeEvent(event.id);
    navigate('/');
  }
</script>

<label class="field"><span>Event name</span><input value={event.name} onchange={(e) => { const name = e.currentTarget.value.trim(); if (name) void session.change((ev) => (ev.name = name)); }} /></label>
<label class="field"><span>Date</span><input type="date" value={event.date} onchange={(e) => { const date = e.currentTarget.value; if (date) void session.change((ev) => (ev.date = date)); }} /></label>
<label class="field">
  <span>If someone has both a start punch and an allocated start</span>
  <select value={event.startFrom} onchange={(e) => { const from = e.currentTarget.value as OEvent['startFrom']; void session.change((ev) => (ev.startFrom = from)); }}>
    <option value="punch">Use the start punch</option>
    <option value="allocated">Use the allocated start</option>
  </select>
</label>

<h2>Printer</h2>
{#if printer.supported}
  <p class="muted">Pair a Bluetooth receipt printer in Android's settings first, then choose it here.</p>
  <div class="row wrap">
    <button class="button" onclick={() => printer.choose()}>{printer.chosen ? 'Choose another printer' : 'Choose printer'}</button>
    {#if printer.chosen}<button class="button" disabled={printer.busy} onclick={testPage}>Print a test</button>{/if}
  </div>
  <label class="field">
    <span>Paper width</span>
    <select bind:value={printer.settings.width} onchange={() => printer.saveSettings()}>
      <option value={32}>58 mm (32 characters)</option>
      <option value={42}>80 mm (42 characters)</option>
      <option value={48}>80 mm (48 characters)</option>
    </select>
  </label>
  <label class="toggle"><input type="checkbox" bind:checked={printer.settings.auto} onchange={() => printer.saveSettings()} /> Print a slip after each download</label>
{:else}
  <p class="error">This browser can't use a Bluetooth printer. Use Chrome 138 or later on Android.</p>
{/if}

<h2>Backup</h2>
<p class="muted">The event is only on this device. Make a backup after the event, or to move it to another device.</p>
<div class="row wrap">
  <button class="button" onclick={() => backup(download)}>Save backup</button>
  {#if canShareFiles()}<button class="button" onclick={() => backup(share)}>Share backup</button>{/if}
</div>
{#if error}<p class="error" role="alert">{error}</p>{/if}

<h2>Delete</h2>
<button class="button danger" onclick={remove}>Delete event</button>
