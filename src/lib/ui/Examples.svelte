<!--
@component The boards that come with the app (plus user-saved examples).
Opening an example runs in sandbox mode so it never clutters Boards; use the menu to duplicate or move.
-->
<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy-plus';
  import More from '@lucide/svelte/icons/ellipsis';
  import FolderOutput from '@lucide/svelte/icons/folder-output';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { onMount } from 'svelte';
  import type { Example } from '../examples';
  import { exampleHere } from '../examples/open';
  import { deleteUserExample, duplicateExampleToBoards, isUserExampleId } from '../examples/user';
  import { attempt, showExample, showPage } from './actions';
  import { linkTo } from './address';
  import { fuzzy, plain } from './fuzzy';
  import IconButton from './IconButton.svelte';
  import { markup } from './math/render';
  import Menu, { type MenuItem } from './Menu.svelte';
  import { toast } from './toasts.svelte';

  let { query }: { query: string } = $props();

  type Shelf = { title: string; examples: readonly Example[] };
  /** Null until they have arrived. */
  let shelves = $state.raw<readonly Shelf[] | null>(null);
  let menu = $state.raw<{ example: Example; anchor: Element } | null>(null);

  onMount(() => {
    let stop: (() => void) | undefined;
    void attempt(async () => {
      const mod = await import('../examples');
      shelves = mod.allShelves();
      stop = mod.onShelvesChange(() => (shelves = mod.allShelves()));
    });
    return () => stop?.();
  });

  const found = $derived.by(() => {
    if (!shelves || !query.trim()) return shelves ?? [];
    return shelves.flatMap(({ title, examples }) => {
      const some = examples.filter((example) => scoreOf(example, title) !== null);
      return some.length ? [{ title, examples: some }] : [];
    });
  });

  /** What it is called says more than what is told about it. */
  function scoreOf({ title, topic, about }: Example, shelf: string): number | null {
    const [byTitle, byTopic] = [fuzzy(query, title), fuzzy(query, topic)];
    if (byTitle || byTopic) return Math.max(byTitle?.score ?? -Infinity, byTopic?.score ?? -Infinity);
    const text = plain(`${shelf} ${title} ${topic} ${about}`);
    return plain(query).trim().split(/\s+/).every((word) => text.includes(word)) ? -1000 : null;
  }

  /** Opens the one that fits best. */
  export function openFirst() {
    const all = found.flatMap(({ title, examples }) =>
      examples.map((example) => ({ id: example.id, score: scoreOf(example, title) ?? 0 }))
    );
    const [best] = all.sort((a, b) => b.score - a.score);
    if (best) void showExample(best.id);
  }

  function itemsFor(example: Example): (MenuItem | 'line')[] {
    const custom = isUserExampleId(example.id);
    return [
      {
        label: 'Duplicate to Boards',
        icon: Copy,
        run: () =>
          void attempt(async () => {
            const id = await duplicateExampleToBoards(example.id, { open: true });
            if (id) {
              showPage(null);
              toast(`Copied "${example.title}" to Boards.`);
            }
          })
      },
      ...(custom
        ? [
            {
              label: 'Move to Boards',
              icon: FolderOutput,
              run: () =>
                void attempt(async () => {
                  const id = await duplicateExampleToBoards(example.id, {
                    removeExample: true,
                    open: true
                  });
                  if (id) {
                    showPage(null);
                    toast(`Moved "${example.title}" to Boards.`);
                  }
                })
            },
            'line' as const,
            {
              label: 'Delete',
              icon: Trash,
              danger: true,
              run: () =>
                void attempt(async () => {
                  await deleteUserExample(example.id);
                  toast(`Deleted "${example.title}".`);
                })
            }
          ]
        : [])
    ];
  }

  /** Makes a formula smaller until there is room for it. */
  function fitted(card: HTMLElement) {
    const formula = card.querySelector<HTMLElement>('.formula')!;
    const watch = new ResizeObserver(() => {
      const [w, h] = [card.clientWidth * 0.86, card.clientHeight * 0.6];
      const k = Math.min(1, w / formula.offsetWidth, h / formula.offsetHeight);
      formula.style.scale = k < 1 ? String(k) : '';
    });
    watch.observe(card);
    watch.observe(formula);
    return () => watch.disconnect();
  }
</script>

{#if shelves && found.length === 0}
  <p class="empty">No example is about "{query.trim()}".</p>
{/if}

{#each found as { title, examples } (title)}
  <section>
    <h2>{title}</h2>
    <ul>
      {#each examples as example (example.id)}
        <li>
          <a
            href={linkTo({ k: 'example', id: example.id })}
            aria-label={example.title}
            class={{ current: exampleHere() === example.id }}
          >
            <span class="face" {@attach fitted}>
              <span class="topic">{example.topic}</span>
              <span class="formula">{@html markup(example.face, true)}</span>
            </span>
          </a>
          <div class="meta">
            <div class="words">
              <span class="title">{example.title}</span>
              <span class="about">{example.about}</span>
            </div>
            <IconButton
              icon={More}
              label="More about {example.title}"
              small
              expanded={menu?.example.id === example.id}
              onclick={(e) => (menu = menu ? null : { example, anchor: e.currentTarget })}
            />
          </div>
        </li>
      {/each}
    </ul>
  </section>
{/each}

{#if menu}
  <Menu
    items={itemsFor(menu.example)}
    anchor={menu.anchor}
    align="end"
    label={menu.example.title}
    onclose={() => (menu = null)}
  />
{/if}

<style>
  .empty {
    margin: 12vh 0;
    color: var(--muted);
    font-size: 15px;
    text-align: center;
  }

  section + section {
    margin-top: 44px;
  }

  h2 {
    margin: 0 0 14px;
    font: 500 20px/1.3 var(--font-board);
  }

  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 28px 20px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    position: relative;
  }

  a {
    display: block;
    border-radius: var(--r-m);
    color: inherit;
    text-decoration: none;
  }

  .face {
    position: relative;
    display: grid;
    /* a formula that is too wide sticks out on both sides, until it is made smaller */
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    margin-bottom: 9px;
    padding-top: 14px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: radial-gradient(circle, var(--dot) 0.7px, transparent 0.9px) 50% 50% / 20px 20px var(--paper);
    aspect-ratio: 2 / 1;
    transition: border-color var(--fast);
  }

  @media (hover: hover) {
    a:hover .face {
      border-color: var(--line-strong);
    }
  }

  .current .face {
    border-color: var(--accent);
  }

  .topic {
    position: absolute;
    top: 9px;
    left: 12px;
    color: var(--muted);
    font-size: 12px;
  }

  .formula {
    font-size: 23px;
    white-space: nowrap;
  }

  .meta {
    display: flex;
    gap: 6px;
    align-items: flex-start;
  }

  .words {
    flex: 1;
    min-width: 0;
  }

  .title,
  .about {
    display: block;
    padding: 0 2px;
  }

  .title {
    font-weight: 500;
  }

  .about {
    margin-top: 2px;
    color: var(--muted);
    font-size: 12.5px;
    text-wrap: pretty;
  }

  @media (max-width: 640px) {
    ul {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px 12px;
    }
  }
</style>
