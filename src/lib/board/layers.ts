import type { Component } from 'svelte';

/**
 * Where an extra layer goes:
 * - `under`: with the objects, in board units, above ideas and below everything else (threads)
 * - `over`: with the objects, in board units, above all of them
 * - `screen`: on top of the board and its selection, in CSS pixels
 *
 * A layer lets the pointer through unless its own elements ask for it with `pointer-events`.
 */
export type LayerPlace = 'under' | 'over' | 'screen';

const layers: Record<LayerPlace, Component[]> = { under: [], over: [], screen: [] };

/** Adds a component to the board itself. Call it when the module loads, before the board shows. */
export function registerLayer(place: LayerPlace, component: Component): void {
  layers[place].push(component);
}

export const layersAt = (place: LayerPlace): readonly Component[] => layers[place];
