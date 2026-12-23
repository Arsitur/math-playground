<!-- @component A picture from the picture store. -->
<script lang="ts">
  import { pictureUrl } from '../../board/pictures';
  import type { ImageObject } from '../../board/types';

  let { object }: { object: ImageObject } = $props();

  /** Undefined while it is being read, null when it is not there any more. */
  const url = $derived(pictureUrl(object.picture));
</script>

{#if url}
  <img src={url} alt="" draggable="false" decoding="async" />
{:else}
  <div class="waiting">
    {#if url === null}<span>This picture is missing.</span>{/if}
  </div>
{/if}

<style>
  img {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 3px;
    -webkit-touch-callout: none;
  }

  .waiting {
    display: grid;
    width: 100%;
    height: 100%;
    place-items: center;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 3px;
    color: var(--muted);
    font: 14px/1.4 var(--font-ui);
    text-align: center;
  }
</style>
