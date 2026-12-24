/** The board through time: everything that ever happened on it. */
import Clock from '@lucide/svelte/icons/history';
import { board } from '../../board/current.svelte';
import { registerCommand, type Command } from '../../ui/commands';
import { film } from './film.svelte';

/** With shift, so many steps at once. */
const MANY = 10;

const keys = (
  [
    ['back', 'left', () => film.step(-1)],
    ['on', 'right', () => film.step(1)],
    ['back.far', 'shift+left', () => film.step(-MANY)],
    ['on.far', 'shift+right', () => film.step(MANY)],
    ['start', 'home', () => film.step(-film.length)],
    ['end', 'end', () => film.step(film.length)],
    ['play', 'space', () => (film.playing ? film.pause() : film.play())]
  ] as const
).map(
  ([id, keys, run]): Command => ({
    id: `time.${id}`,
    label: `Time: ${id}`,
    group: 'Trail',
    keys,
    quiet: true,
    when: () => film.on,
    run: () => void run()
  })
);

registerCommand(
  {
    id: 'time',
    label: 'The board through time',
    hint: 'how it came about, step by step',
    group: 'Trail',
    keys: 'shift+t',
    icon: Clock,
    menu: 'board',
    when: () => film.on || (board.past === null && board.log.length > 0),
    run: () => (film.on ? film.close() : film.open())
  },
  ...keys
);
