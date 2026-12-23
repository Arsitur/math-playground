import Question from '@lucide/svelte/icons/circle-question-mark';
import True from '@lucide/svelte/icons/circle-check';
import False from '@lucide/svelte/icons/circle-x';
import Insight from '@lucide/svelte/icons/lightbulb';
import type { Component } from 'svelte';
import type { Color, IdeaObject } from '../../board/types';

export type Mood = IdeaObject['mood'];

/** What an idea can be marked as. Each has its own colour, because it says something. */
export const MOODS: readonly {
  value: Exclude<Mood, 'none'>;
  label: string;
  icon: Component<{ size?: number | string; strokeWidth?: number | string }>;
  color: Color;
}[] = [
  { value: 'question', label: 'Open question', icon: Question, color: 'blue' },
  { value: 'insight', label: 'Insight', icon: Insight, color: 'yellow' },
  { value: 'true', label: 'Turned out true', icon: True, color: 'green' },
  { value: 'false', label: 'Turned out false', icon: False, color: 'red' }
];
