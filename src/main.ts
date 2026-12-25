import '@fontsource/cmu-serif/latin-500.css';
import '@fontsource/cmu-serif/latin-500-italic.css';
import '@fontsource/cmu-serif/latin-700.css';
import '@fontsource/cmu-serif/latin-700-italic.css';
import '@fontsource-variable/instrument-sans';
import '@fontsource/patrick-hand';
import 'mathlive/fonts.css';
import 'mathlive/static.css';
import './lib/theme/fonts.css';
import './lib/theme/tokens.css';
import './app.css';
import { mount } from 'svelte';
import './lib/objects';
import { mendLeaving } from './lib/ui/leaving';
import App from './App.svelte';

if (import.meta.env.DEV) void import('./lib/dev').then((dev) => Object.assign(window, dev));

/** What an iPad needs to put the board on its home screen as an app of its own. */
for (const [rel, href] of [
  ['manifest', '/manifest.webmanifest'],
  ['apple-touch-icon', '/icon-180.png']
]) {
  if (document.querySelector(`link[rel="${rel}"]`)) continue;
  document.head.append(Object.assign(document.createElement('link'), { rel, href }));
}

mendLeaving();
mount(App, { target: document.getElementById('app')! });
