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
import './lib/theme/prefs.svelte';
import './app.css';
import { mount } from 'svelte';
import './lib/objects';
import { keepOffline } from './lib/offline';
import { attachGlobalApi } from './lib/plugins/registry';
import { mendLeaving } from './lib/ui/leaving';
import App from './App.svelte';

attachGlobalApi();
if (import.meta.env.DEV) void import('./lib/dev').then((dev) => Object.assign(window, dev));
else keepOffline();

mendLeaving();
mount(App, { target: document.getElementById('app')! });
