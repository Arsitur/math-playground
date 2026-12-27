<!-- @component All shortcuts, platform-aware for Mac symbols and iPad gestures. -->
<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { allCommands, effectiveKeysOf } from './commands';
  import Dialog from './Dialog.svelte';
  import { isIPad, onApple, shown } from './keys';

  let { onclose }: { onclose: () => void } = $props();

  const coarse = new MediaQuery('any-pointer: coarse');
  const apple = onApple();
  const ipad = isIPad();
  let showKeyboard = $state(!ipad);

  interface Row {
    label: string;
    keys: string[][];
  }

  /** Small ones that only differ in direction are told in one line. */
  const EXTRA: Record<string, Row[]> = {
    Edit: [
      { label: 'Move by one', keys: [['arrows']] },
      { label: 'Move by ten', keys: [[...shown('shift+x', apple).slice(0, 1), 'arrows']] },
      { label: 'Go inside, come out', keys: [shown('enter', apple), shown('esc', apple)] }
    ],
    View: [
      { label: 'Pan (mouse & tablet pen)', keys: [['Space', 'drag'], ['wheel']] },
      { label: 'Zoom', keys: [[...shown('mod+x', apple).slice(0, 1), 'wheel']] }
    ]
  };
  const TOUCH: Row[] = [
    { label: 'Undo', keys: [['two-finger tap']] },
    { label: 'Redo', keys: [['three-finger tap']] },
    { label: 'Pan and zoom', keys: [['two fingers']] },
    { label: 'Pan when Pencil is active', keys: [['one finger']] },
    { label: 'Menu', keys: [['long press']] },
    { label: 'Clean shape', keys: [['hold still at the end of a stroke']] }
  ];

  const groups = $derived.by(() => {
    const map = new Map<string, Row[]>();
    if (showKeyboard) {
      for (const command of allCommands()) {
        if (!command.keys || command.quiet) continue;
        const name = command.group ?? 'Other';
        const all = effectiveKeysOf(command);
        if (all.length === 0) continue;
        const rows = map.get(name) ?? [];
        rows.push({ label: command.label, keys: all.slice(0, 2).map((k) => shown(k, apple)) });
        map.set(name, rows);
      }
      for (const [name, rows] of Object.entries(EXTRA)) map.get(name)?.push(...rows);
      map.get('View')?.unshift({ label: 'Find anything', keys: [['/'], shown('mod+k', apple)] });
    }
    if (coarse.current || ipad) map.set('Fingers and pencil', TOUCH);
    return [...map];
  });
</script>

<Dialog title={ipad && !showKeyboard ? 'iPad & Pencil gestures' : 'Keyboard shortcuts'} width={760} {onclose}>
  {#if ipad}
    <div class="ipad-toggle">
      <button type="button" onclick={() => (showKeyboard = !showKeyboard)}>
        {showKeyboard ? 'Show iPad gestures only' : 'Show external keyboard shortcuts'}
      </button>
    </div>
  {/if}
  <div class={['groups', { single: ipad && !showKeyboard }]}>
    {#each groups as [name, rows] (name)}
      <section>
        <h3>{name}</h3>
        <dl>
          {#each rows as row (row.label)}
            <div>
              <dt>{row.label}</dt>
              <dd>
                {#each row.keys as keys, i (i)}
                  {#if i > 0}<span class="or">or</span>{/if}
                  {#each keys as key, k (k)}<kbd>{key}</kbd>{/each}
                {/each}
              </dd>
            </div>
          {/each}
        </dl>
      </section>
    {/each}
  </div>
</Dialog>

<style>
  .ipad-toggle {
    margin: 0 0 12px;
  }

  .ipad-toggle button {
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: var(--raised);
    color: var(--muted);
    font-size: 12.5px;
    font-weight: 500;
  }

  .groups {
    columns: 2 300px;
    column-gap: 40px;
  }

  .groups.single {
    columns: 1;
  }

  section {
    margin-bottom: 20px;
    break-inside: avoid;
  }

  h3 {
    margin: 0 0 6px;
    color: var(--muted);
    font-size: 13px;
    font-weight: 500;
  }

  dl {
    margin: 0;
  }

  dl div {
    display: flex;
    gap: 16px;
    align-items: center;
    justify-content: space-between;
    min-height: 30px;
  }

  dt {
    min-width: 0;
  }

  dd {
    display: flex;
    flex: none;
    gap: 3px;
    align-items: center;
    margin: 0;
  }

  .or {
    margin: 0 4px;
    color: var(--faint);
    font-size: 12.5px;
  }

  kbd {
    min-width: 22px;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: 5px;
    background: var(--raised);
    color: var(--muted);
    font: 12px/20px var(--font-ui);
    text-align: center;
  }
</style>
