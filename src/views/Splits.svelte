<script lang="ts">
  import { formatClock, formatElapsed } from '../lib/time.ts';
  import type { Result } from '../lib/results.ts';

  let { result: r }: { result: Result } = $props();
  const scored = $derived(r.course?.kind === 'score');
</script>

<table class="table">
  <thead>
    <tr>
      {#if !scored}<th class="num">No</th>{/if}
      <th>Control</th>
      {#if scored}<th class="num">Points</th>{/if}
      <th class="num">Time</th><th class="num">Leg</th>
    </tr>
  </thead>
  <tbody>
    {#each r.splits as s, i}
      <tr class={{ missing: s.state === 'missing' }}>
        {#if !scored}<td class="num">{i + 1}</td>{/if}
        <td>{s.code}</td>
        {#if scored}<td class="num">{s.points}</td>{/if}
        <td class="num">{s.state === 'missing' ? 'missing' : formatElapsed(s.time)}</td>
        <td class="num">{formatElapsed(s.leg)}</td>
      </tr>
    {/each}
    {#if r.time !== null}
      <tr>
        {#if !scored}<td></td>{/if}<td>Finish</td>{#if scored}<td></td>{/if}
        <td class="num">{formatElapsed(r.time)}</td><td class="num">{formatElapsed(r.finishLeg)}</td>
      </tr>
    {/if}
  </tbody>
</table>
<p class="muted small">
  Start {r.start === null ? 'unknown' : formatClock(r.start)}, finish {r.finish === null ? 'not punched' : formatClock(r.finish)}.
  {#if r.additional.length}Other punches: {r.additional.map((s) => s.code).join(', ')}.{/if}
</p>
