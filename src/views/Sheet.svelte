<script lang="ts">
  import type { Snippet } from 'svelte';

  let { title, onclose, children }: { title: string; onclose: () => void; children: Snippet } = $props();
  const show = (dialog: HTMLDialogElement) => dialog.showModal();
</script>

<dialog class="sheet" {@attach show} {onclose} aria-label={title}>
  <header class="bar">
    <h2>{title}</h2>
    <button type="button" class="icon-button" aria-label="Close" onclick={onclose}>×</button>
  </header>
  <div class="page">{@render children()}</div>
</dialog>
