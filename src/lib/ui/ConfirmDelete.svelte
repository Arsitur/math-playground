<!-- @component Asks before a board goes away for good. -->
<script lang="ts">
  import { board } from '../board/current.svelte';
  import { deleteBoard } from '../board/library';
  import { attempt, saveAsFile, showPage } from './actions';
  import Button from './Button.svelte';
  import Dialog from './Dialog.svelte';
  import { shell } from './shell.svelte';
  import { toast } from './toasts.svelte';

  let { id, name }: { id: string; name: string } = $props();

  const close = () => (shell.deleting = null);

  function remove() {
    // both come from what `close` clears
    const gone = { id, name };
    const open = id === board.id;
    close();
    void attempt(async () => {
      await deleteBoard(gone.id);
      // another board that looks alike would seem to say that nothing happened
      if (open) showPage('boards');
      toast(`Deleted "${gone.name}".`);
    });
  }
</script>

<Dialog title="Delete board" onclose={close}>
  <p>
    "{name}" and everything on it will be gone for good. To keep a copy, export it first.
  </p>
  {#snippet actions()}
    <Button onclick={() => void attempt(() => saveAsFile(id))}>Export</Button>
    <Button onclick={close}>Cancel</Button>
    <Button tone="danger" onclick={remove}>Delete board</Button>
  {/snippet}
</Dialog>

<style>
  p {
    margin: 4px 0 0;
    color: var(--muted);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
</style>
