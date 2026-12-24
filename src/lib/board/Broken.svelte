<!--
@component Stands where an object would be whose view failed, so that one mistake does not take
the whole board along. The object itself is as it was: it can be moved, copied and deleted, and
its view gets another chance as soon as something about it changes.
-->
<script lang="ts">
  import { findKind } from '../objects/registry';
  import { surface } from './surface';
  import type { BoardObject } from './types';

  let { object, retry }: { object: BoardObject; retry: () => void } = $props();

  // svelte-ignore state_referenced_locally
  const failed = object;
  const name = $derived((findKind(object.type)?.label ?? 'thing').toLowerCase());

  $effect(() => {
    // not on every frame while it is dragged somewhere else
    if (object !== failed && !surface()?.dragging) retry();
  });
</script>

<div class="broken"><span>This {name} cannot be shown, but it is still here.</span></div>

<style>
  .broken {
    display: flex;
    align-items: center;
    height: 100%;
    padding: 0 10px;
    border: 1px dashed var(--line-strong);
    border-radius: var(--r-m);
    color: var(--muted);
    font: 14px/1.35 var(--font-ui);
  }

  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
