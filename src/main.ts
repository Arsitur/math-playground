import '@fontsource/cmu-serif/latin-500.css';
import '@fontsource/cmu-serif/latin-500-italic.css';
import '@fontsource/cmu-serif/latin-700.css';
import '@fontsource/cmu-serif/latin-700-italic.css';
import '@fontsource-variable/instrument-sans';
import '@fontsource/patrick-hand';
import 'mathlive/fonts.css';
import 'mathlive/static.css';
import './lib/theme/tokens.css';
import './app.css';
import { mount } from 'svelte';
import './lib/objects';
import App from './App.svelte';
import { board, live } from './lib/board/current.svelte';
import { theme } from './lib/theme/theme.svelte';

if (import.meta.env.DEV) Object.assign(window, { playground: { board, live, theme } });

/** What an iPad needs to put the board on its home screen as an app of its own. */
for (const [rel, href] of [
  ['manifest', '/manifest.webmanifest'],
  ['apple-touch-icon', '/icon-180.png']
]) {
  if (document.querySelector(`link[rel="${rel}"]`)) continue;
  document.head.append(Object.assign(document.createElement('link'), { rel, href }));
}

mount(App, { target: document.getElementById('app')! });
