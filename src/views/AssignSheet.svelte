<script lang="ts">
  import { fullName, natural } from '../lib/model.ts';
  import type { CardRead, Entry } from '../lib/types.ts';
  import type { Session } from '../session.svelte.ts';
  import Sheet from './Sheet.svelte';

  let { session, read, onpick, onnew, onclose }: { session: Session; read: CardRead; onpick: (e: Entry) => void; onnew: () => void; onclose: () => void } = $props();
  let search = $state('');

  const found = $derived.by(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return session.event.entries
      .filter((e) => !e.readId && words.every((w) => `${fullName(e)} ${e.club}`.toLowerCase().includes(w)))
      .sort((a, b) => Number(b.card === read.card) - Number(a.card === read.card) || natural(a.surname, b.surname));
  });
  const course = (e: Entry) => session.event.courses.find((c) => c.id === e.courseId)?.name;
</script>

<Sheet title="Who has card {read.card}?" {onclose}>
  <input class="search" type="search" placeholder="Name or club" aria-label="Name or club" bind:value={search} />
  <button class="button block" onclick={onnew}>New entry</button>
  <ul class="list">
    {#each found.slice(0, 100) as e (e.id)}
      <li>
        <button class="item" onclick={() => onpick(e)}>
          <span class="grow"><span>{fullName(e)}</span><span class="muted small">{[e.club, e.ageClass, course(e)].filter(Boolean).join(', ')}</span></span>
          {#if e.card}<span class="muted small num">{e.card}</span>{/if}
        </button>
      </li>
    {:else}<li><p class="muted">Nobody who still has to download matches.</p></li>{/each}
  </ul>
</Sheet>
