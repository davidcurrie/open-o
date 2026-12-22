<script lang="ts">
  import { useRegisterSW } from 'virtual:pwa-register/svelte';
  import { route } from './router.svelte.ts';
  import CreateEvent from './views/CreateEvent.svelte';
  import EventPage from './views/EventPage.svelte';
  import Home from './views/Home.svelte';

  const { needRefresh, updateServiceWorker } = useRegisterSW();
</script>

{#if route.parts[0] === 'e' && route.parts[1]}
  {#key route.parts[1]}
    <EventPage id={route.parts[1]} tab={route.parts[2] ?? 'download'} />
  {/key}
{:else}
  {#if $needRefresh}
    <p class="banner ok">
      <span class="grow">A new version of the app is ready.</span>
      <button class="button" onclick={() => updateServiceWorker(true)}>Update now</button>
    </p>
  {/if}
  {#if route.parts[0] === 'new'}<CreateEvent />{:else}<Home />{/if}
{/if}
