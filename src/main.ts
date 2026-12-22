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
import App from './App.svelte';

mount(App, { target: document.getElementById('app')! });
