<script lang="ts">
  import { columns, describeGroup, fileName } from '../lib/exportTable.ts';
  import { exportHtml } from '../lib/exportHtml.ts';
  import { exportXml } from '../lib/exportXml.ts';
  import { groupResults, type Grouping } from '../lib/results.ts';
  import type { Entry, OEvent } from '../lib/types.ts';
  import type { Session } from '../session.svelte.ts';
  import { canShareFiles, describe, download, share } from '../ui.ts';
  import EntryEditor from './EntryEditor.svelte';

  type Format = 'xml' | 'html' | 'pdf';

  let { session }: { session: Session } = $props();

  let grouping = $state<Grouping>('course');
  let splits = $state(true);
  let problem = $state<{ format: Format; text: string } | null>(null);
  let busy = $state(false);
  let editing = $state<Entry | null>(null);
  const groups = $derived(groupResults(session.event, grouping, session.results));
  const out = $derived([...session.results.values()].filter((r) => r.status === 'out').length);
  const lost = $derived([...session.results.values()].filter((r) => r.status === 'nocourse').length);

  const TYPES: Record<Format, string> = { xml: 'application/xml', html: 'text/html', pdf: 'application/pdf' };

  // Loaded early, because sharing only works for a few seconds after a tap. It's large, so it's kept out of the main app.
  const pdf = () => import('../lib/exportPdf.ts');
  void pdf().catch(() => {});

  async function make(format: Format, deliver: typeof download | typeof share) {
    problem = null;
    busy = true;
    try {
      const event = $state.snapshot(session.event) as OEvent;
      const options = { grouping, splits };
      const content = format === 'xml' ? exportXml(event, options) : format === 'html' ? exportHtml(event, options) : (await pdf()).exportPdf(event, options);
      await deliver(fileName(event, format, splits), TYPES[format], content);
    } catch (e) {
      problem = { format, text: describe(e) };
    }
    busy = false;
  }
</script>

<div class="segments" role="group" aria-label="Group results by">
  <button aria-pressed={grouping === 'course'} onclick={() => (grouping = 'course')}>By course</button>
  <button aria-pressed={grouping === 'class'} onclick={() => (grouping = 'class')}>By age class</button>
</div>
{#if out}<p class="muted">{out} not downloaded yet.</p>{/if}
{#if lost}<p class="error">{lost} downloaded without a course, so not listed here. Look for "no course" under Entries.</p>{/if}

{#each groups as g (`${g.className}/${g.course.id}`)}
  {const cols = $derived(columns(g))}
  <h2>{g.title}</h2>
  <p class="muted small">{describeGroup(g)}</p>
  <div class="scroll">
    <table class="table">
      <thead><tr>{#each cols as c}<th class={{ num: c.numeric }}>{c.title}</th>{/each}</tr></thead>
      <tbody>
        {#each g.results as r (r.entry.id)}
          <tr>
            {#each cols as c}
              <td class={{ num: c.numeric }}>
                {#if c.title === 'Name'}<button class="link-button" onclick={() => (editing = r.entry)}>{c.value(r)}</button>{:else}{c.value(r)}{/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else}<p class="muted">No results yet.</p>{/each}

{#if groups.length}
  <h2>Export</h2>
  <label class="toggle"><input type="checkbox" bind:checked={splits} /> Include splits</label>
  {#each [['pdf', 'PDF'], ['html', 'Web page'], ['xml', 'IOF XML']] as [format, label] (format)}
    <div class="row">
      <span class="grow">{label}</span>
      <button class="button" disabled={busy} aria-label="Save {label}" onclick={() => make(format as Format, download)}>Save</button>
      {#if canShareFiles()}<button class="button" disabled={busy} aria-label="Share {label}" onclick={() => make(format as Format, share)}>Share</button>{/if}
    </div>
    {#if problem?.format === format}<p class="error" role="alert">{problem.text}</p>{/if}
  {/each}
  <p class="muted small">Results are grouped as shown above, by {grouping === 'course' ? 'course' : 'age class'}.</p>
{/if}
{#if editing}<EntryEditor {session} entry={editing} onclose={() => (editing = null)} />{/if}
