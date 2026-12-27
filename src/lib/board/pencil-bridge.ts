import { prefs } from '../theme/prefs.svelte';
import { isTauriApp } from './autosave';
import { board } from './current.svelte';
import type { BoardStore, ToolName } from './store.svelte';
import type { Color } from './types';

export type SqueezeSlotMode = 'colors' | 'tools';

export interface PencilSqueezeEvent {
  phase: 'began' | 'changed' | 'ended' | 'cancelled';
  x?: number;
  y?: number;
  angle?: number;
}

export interface SqueezeSlot {
  id: string;
  label: string;
  kind: 'color' | 'tool';
}

const SQUEEZE_TOOLS: readonly ToolName[] = ['pen', 'marker', 'eraser', 'lasso', 'select'];
const TWO_PI = Math.PI * 2;
const lastDrawingTools = new WeakMap<BoardStore, 'pen' | 'marker'>();

function capitalize(value: string): string {
  return value.length > 0 ? value[0].toUpperCase() + value.slice(1) : value;
}

/**
 * Toggles between the eraser and the last drawing tool (`pen` or `marker`).
 * Defaults to `pen` when switching from non-drawing tools or before any drawing tool was used.
 */
export function handlePencilDoubleTap(boardStore: BoardStore = board): ToolName {
  const current = boardStore.tool;
  let next: ToolName;

  if (current === 'eraser') {
    next = lastDrawingTools.get(boardStore) ?? 'pen';
  } else if (current === 'pen' || current === 'marker') {
    lastDrawingTools.set(boardStore, current === 'marker' ? 'marker' : 'pen');
    next = 'eraser';
  } else {
    next = lastDrawingTools.get(boardStore) ?? 'pen';
  }

  boardStore.tool = next;
  return next;
}

/**
 * Resolves radial Apple Pencil Pro Squeeze slots from user preferences (`colors`, default)
 * or the quick tool wheel (`tools`).
 */
export function resolveSqueezeSlots(mode: SqueezeSlotMode = 'colors'): readonly SqueezeSlot[] {
  if (mode === 'tools') {
    return SQUEEZE_TOOLS.map((tool) => ({
      id: tool,
      label: capitalize(tool),
      kind: 'tool' as const
    }));
  }

  const count = Math.max(prefs.toolbarColorCount, 5);
  return prefs.colorOrder.slice(0, count).map((color: Color) => ({
    id: color,
    label: capitalize(color),
    kind: 'color' as const
  }));
}

/**
 * Maps an angle in radians to a radial sector index in `0..count-1`.
 * Handles negative angles and multi-turn wrap-around cleanly.
 */
export function selectSqueezeSlotByAngle(angleRad: number, count: number): number {
  const total = Math.floor(count);
  if (total <= 0 || !Number.isFinite(angleRad)) return 0;
  const normalized = ((angleRad % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.min(total - 1, Math.floor((normalized / TWO_PI) * total));
}

function applySqueezeSelection(event: PencilSqueezeEvent): void {
  if (event.phase !== 'ended' || typeof event.angle !== 'number' || !Number.isFinite(event.angle)) {
    return;
  }
  const slots = resolveSqueezeSlots('colors');
  if (slots.length === 0) return;
  const slot = slots[selectSqueezeSlotByAngle(event.angle, slots.length)];
  if (!slot) return;

  if (slot.kind === 'color') {
    const color = slot.id as Color;
    if (board.tool === 'marker') {
      board.inks.marker.color = color;
    } else {
      board.inks.pen.color = color;
    }
  } else {
    board.tool = slot.id as ToolName;
  }
}

/**
 * Subscribes to native Tauri Apple Pencil events inside the iPadOS shell.
 * Safe no-op on web browsers and Node test environments.
 */
export function initPencilBridge(): () => void {
  if (!isTauriApp()) {
    return () => {};
  }

  let disposed = false;
  const unlisteners: Array<() => void> = [];

  void import('@tauri-apps/api/event')
    .then(async ({ listen }) => {
      if (disposed) return;

      const unlistenTap = await listen('pencil://double-tap', () => {
        handlePencilDoubleTap(board);
      });
      if (disposed) {
        unlistenTap();
        return;
      }
      unlisteners.push(unlistenTap);

      const unlistenSqueeze = await listen<PencilSqueezeEvent>('pencil://squeeze', (event) => {
        if (!event.payload) return;
        applySqueezeSelection(event.payload);
      });
      if (disposed) {
        unlistenSqueeze();
        return;
      }
      unlisteners.push(unlistenSqueeze);
    })
    .catch(() => {
      // Event bridge unavailable in this runtime; ignore gracefully.
    });

  return () => {
    disposed = true;
    while (unlisteners.length > 0) {
      unlisteners.pop()?.();
    }
  };
}
