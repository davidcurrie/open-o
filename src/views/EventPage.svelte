<script lang="ts">
  import { onDestroy } from 'svelte';
  import { printer } from '../device/printer.svelte.ts';
  import { siReader } from '../device/siReader.svelte.ts';
  import { fullName } from '../lib/model.ts';
  import { STATUS_TEXT } from '../lib/results.ts';
  import { formatElapsed } from '../lib/time.ts';
  import { Session } from '../session.svelte.ts';
  import { describe } from '../ui.ts';
  import CoursesView from './CoursesView.svelte';
  import DownloadView from './DownloadView.svelte';
  import EntriesView from './EntriesView.svelte';
  import ResultsView from './ResultsView.svelte';
  import SettingsView from './SettingsView.svelte';

  let { id, tab }: { id: string; tab: string } = $props();

  let session = $state.raw<Session | null>(null);
  let problem = $state<string | null>(null);
  let gone = false;
  /** The download already seen, so that it isn't announced again on other tabs. */
  let seen = $state<unknown>(null);

  // svelte-ignore state_referenced_locally
  Session.open(id).then(
    (opened) => {
      if (gone) return void opened?.close();
      if (!opened) return void (problem = 'This event is not on this device.');
      session = opened;
      siReader.start((card) => opened.download(card));
    },
    (e) => (problem = describe(e)),
  );
  onDestroy(() => {
    gone = true;
    if (!session) return;
    siReader.stop();
    void session.close();
  });

  $effect(() => {
    if (tab === 'download') seen = session?.last;
  });
  const news = $derived(session?.last && session.last !== seen ? session.last : null);
  const newsResult = $derived(news?.entryId ? session!.placed(news.entryId) : null);

  const TABS = [
    ['download', 'Download'],
    ['entries', 'Entries'],
    ['results', 'Results'],
    ['courses', 'Courses'],
    ['event', 'Event'],
  ];
</script>

<header class="bar">
  <a class="icon-button" href="#/" aria-label="All events">‹</a>
  <h1>{session?.event.name ?? ''}</h1>
</header>
{#if session}
  {#if session.saveProblem}<p class="banner error" role="alert">{session.saveProblem}</p>{/if}
  {#if siReader.problem && tab !== 'download'}<p class="banner error" role="alert">{siReader.problem}</p>{/if}
  {#if printer.problem}
    <p class="banner error" role="alert"><span class="grow">{printer.problem}</span><button class="button" onclick={() => (printer.problem = null)}>OK</button></p>
  {/if}
  {#if tab !== 'download' && (news || siReader.cardProblem)}
    <p class="banner {newsResult?.status === 'ok' && news?.kind !== 'conflict' && !siReader.cardProblem ? 'ok' : 'warn'}" role="status">
      <span class="grow">
        {#if siReader.cardProblem}{siReader.cardProblem}
        {:else if newsResult && news?.kind !== 'conflict'}
          <strong>{fullName(newsResult.entry)}</strong> {newsResult.status === 'ok' ? formatElapsed(newsResult.time) : STATUS_TEXT[newsResult.status]}
        {:else}A card was downloaded that needs your attention.{/if}
      </span>
      <a class="button" href="#/e/{id}/download">Show</a>
    </p>
  {/if}
  <main class="page with-tabs">
    {#if tab === 'entries'}<EntriesView {session} />
    {:else if tab === 'results'}<ResultsView {session} />
    {:else if tab === 'courses'}<CoursesView {session} />
    {:else if tab === 'event'}<SettingsView {session} />
    {:else}<DownloadView {session} />{/if}
  </main>
  <nav class="tabs">
    {#each TABS as [key, label] (key)}
      <a href="#/e/{id}/{key}" class={{ active: tab === key }} aria-current={tab === key ? 'page' : undefined}>{label}</a>
    {/each}
  </nav>
{:else if problem}
  <main class="page"><p class="error" role="alert">{problem}</p></main>
{/if}
