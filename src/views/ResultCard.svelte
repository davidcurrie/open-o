<script lang="ts">
  import { fullName } from '../lib/model.ts';
  import { STATUS_TEXT, type Placed } from '../lib/results.ts';
  import { formatElapsed } from '../lib/time.ts';

  let { result: r }: { result: Placed } = $props();
  const missing = $derived(r.splits.filter((s) => s.state === 'missing').map((s) => s.code));
</script>

<div class="who">{fullName(r.entry)}</div>
<p class="muted">{[r.entry.club, r.entry.ageClass, r.course?.name ?? 'No course'].filter(Boolean).join(', ')}</p>
<p class="outcome">
  {#if r.status !== 'ok'}{STATUS_TEXT[r.status]}
  {:else if r.score !== null}{r.score} points in {formatElapsed(r.time)}
  {:else}{formatElapsed(r.time)}{/if}
</p>
{#if r.status === 'mp'}<p>Missing {missing.join(', ')}</p>{/if}
{#if r.status === 'ok' && r.penalty}<p>{r.gross} points, less {r.penalty} for being late</p>{/if}
{#if r.status === 'ok'}<p>{r.position === null ? 'Non-competitive' : `Position so far: ${r.position}`}</p>{/if}
