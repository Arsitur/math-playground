<!--
  @component A line of math being written. Behaves as described in `docs/LANGUAGE.md`: everything
  can be typed on a plain keyboard, and space lets go of the exponent or fraction you are in.

  It takes the keyboard when `focus` is called, and no key is lost from that moment on. Takes the
  size, the colour and the place of the text around it, exactly like the same formula at rest.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { Field, type Caret, type FieldEvents } from './field';
  import { knownLetters, knownNames } from './known';

  interface Props {
    /** LaTeX. */
    value: string;
    /** On a line of its own, or inside a sentence. */
    display?: boolean;
    /** What a screen reader calls it. */
    label?: string;
    onchange?: FieldEvents['change'];
    onenter?: FieldEvents['enter'];
    /** Past the ends with the arrows, Tab, or Escape. */
    onexit?: FieldEvents['exit'];
    /** Backspace when there is nothing left to take away. */
    ondeleteempty?: FieldEvents['deleteEmpty'];
    /** More than one line was pasted. The first is in the field; these are the others. */
    onlines?: FieldEvents['lines'];
    /** Ctrl+A when all of it is selected already. */
    onselectmore?: FieldEvents['selectMore'];
    /** With these, undo is up to the owner. Without, the field takes back its own typing. */
    onundo?: FieldEvents['undo'];
    onredo?: FieldEvents['redo'];
    onfocus?: FieldEvents['focus'];
    onblur?: FieldEvents['blur'];
  }
  let {
    value,
    display = true,
    label = 'Formula',
    onchange,
    onenter,
    onexit,
    ondeleteempty,
    onlines,
    onselectmore,
    onundo,
    onredo,
    onfocus,
    onblur
  }: Props = $props();

  let host: HTMLElement;
  let field: Field | undefined;

  onMount(() => {
    field = new Field(host, {
      latex: value,
      label,
      display,
      known: knownNames,
      letters: knownLetters,
      change: (latex) => onchange?.(latex),
      enter: (atStart) => onenter?.(atStart),
      exit: (way, x) => onexit?.(way, x),
      deleteEmpty: () => ondeleteempty?.(),
      lines: (rest) => onlines?.(rest),
      selectMore: onselectmore && (() => onselectmore()),
      undo: onundo && (() => onundo()),
      redo: onredo && (() => onredo()),
      focus: () => onfocus?.(),
      blur: () => onblur?.()
    });
    return () => field?.destroy();
  });

  $effect(() => {
    if (field) field.latex = value;
  });

  /** Puts the caret at an end, at a point of the screen, or selects everything. */
  export function focus(at?: Caret): void {
    field?.focus(at);
  }

  /** Types this, as if it came from the keyboard. */
  export function type(text: string): void {
    field?.type(text);
  }

  /** Presses one key by its name: a character, `Backspace`, `Delete`, `Enter` … */
  export function press(key: string): void {
    field?.key(key);
  }

  /** Where the caret is on the screen. */
  export function caretBox(): DOMRect | undefined {
    return field?.caretBox;
  }

  /** Reads the last word and closes what is still open, as leaving the field does. */
  export function finish(): void {
    field?.finish();
  }
</script>

<span bind:this={host}></span>
