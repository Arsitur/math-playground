<!-- @component Installed community plugins status list. -->
<script lang="ts">
  import { listPlugins } from '../../plugins/registry';

  const plugins = $derived(listPlugins());
</script>

<div class="block">
  <div class="row-label">Installed plugins</div>
  <div class="row-desc">
    Community extensions can register commands, <code>Ctrl+V</code> diagram importers, and example shelves via <code>window.MathPlayground</code>.
  </div>
  {#if plugins.length === 0}
    <div class="empty-plugins">
      No external plugins loaded yet. Check <code>docs/PLUGINS.md</code> to write your first plugin in under 40 lines.
    </div>
  {:else}
    <div class="shortcuts-list">
      {#each plugins as p (p.id)}
        <div class="sc-row">
          <div>
            <strong>{p.name}</strong> <span class="ver">v{p.version}</span>
            {#if p.error}<div class="err">{p.error}</div>{/if}
          </div>
          <span class={['badge', { ok: p.enabled }]}>{p.enabled ? 'Enabled' : 'Error'}</span>
        </div>
      {/each}
    </div>
  {/if}
</div>
