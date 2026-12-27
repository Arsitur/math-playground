// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Input } from '../../../src/lib/board/input';
import { LONG } from '../../../src/lib/board/input/gestures';
import type { Desk } from '../../../src/lib/board/desk';
import type { Toolbox } from '../../../src/lib/board/tools';
import type { Tool } from '../../../src/lib/board/tools/tool';

function makeHarness(initialTool: 'pen' | 'select' = 'pen') {
  const root = document.createElement('div');
  const grab = document.createElement('div');
  grab.setAttribute('data-grab', '');
  root.appendChild(grab);
  document.body.appendChild(root);

  const panBy = vi.fn();
  const zoomTo = vi.fn();
  const menu = vi.fn();
  const board = {
    tool: initialTool,
    still: false,
    inside: null as string | null,
    selection: [] as string[],
    objects: new Map(),
    camera: {
      z: 1,
      flights: 0,
      screen: { w: 800, h: 600 },
      panBy,
      zoomTo,
      toBoard: (p: { x: number; y: number }) => ({ x: p.x, y: p.y })
    },
    leave: vi.fn()
  };

  const makeTool = (name: string): Tool => ({
    name,
    cursor: name === 'pen' ? 'crosshair' : 'default',
    down: vi.fn(),
    move: vi.fn(),
    up: vi.fn(),
    cancel: vi.fn(),
    hover: vi.fn()
  });

  const penTool = makeTool('pen');
  const selectTool = makeTool('select');
  const eraserTool = makeTool('eraser');

  const tools = {
    get: (name: string) =>
      name === 'select' ? selectTool : name === 'eraser' ? eraserTool : penTool
  } as unknown as Toolbox;

  const desk = { board, ask: vi.fn() } as unknown as Desk;
  const input = new Input(root, desk, tools, {
    menu,
    tap: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn()
  });

  const dispatchPointer = (
    target: HTMLElement,
    type: string,
    init: Partial<PointerEventInit> = {}
  ) => {
    const evt = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: 1,
      pointerType: 'pen',
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: 100,
      clientY: 100,
      pressure: 0.5,
      ...init
    });
    target.dispatchEvent(evt);
    return evt;
  };

  return {
    root,
    grab,
    board,
    input,
    penTool,
    selectTool,
    panBy,
    menu,
    dispatchPointer,
    cleanup: () => {
      input.destroy();
      root.remove();
    }
  };
}

describe('Input Wacom pen Spacebar pan', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    vi.useRealTimers();
    while (cleanups.length > 0) cleanups.pop()!();
  });

  it('pans camera with pen while Space is held without invoking Pen tool, and resumes Pen on release', () => {
    const h = makeHarness('pen');
    cleanups.push(h.cleanup);

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true }));
    expect(h.input.pans).toBe(true);
    expect(h.penTool.hover).toHaveBeenCalledWith(null);
    expect(h.root.style.cursor).toBe('grab');

    h.dispatchPointer(h.root, 'pointerdown', { clientX: 100, clientY: 100 });
    expect(h.root.style.cursor).toBe('grabbing');
    h.dispatchPointer(h.root, 'pointermove', { clientX: 145, clientY: 120 });
    h.dispatchPointer(h.root, 'pointerup', { clientX: 145, clientY: 120 });

    expect(h.panBy).toHaveBeenCalledWith(45, 20);
    expect(h.penTool.down).not.toHaveBeenCalled();

    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', bubbles: true, cancelable: true }));
    expect(h.input.pans).toBe(false);
    expect(h.root.style.cursor).toBe('crosshair');

    h.dispatchPointer(h.root, 'pointerdown', { clientX: 200, clientY: 200 });
    h.dispatchPointer(h.root, 'pointerup', { clientX: 220, clientY: 210 });
    expect(h.penTool.down).toHaveBeenCalledTimes(1);
  });

  it('pans over [data-grab] elements in Select mode without triggering long-press menu', () => {
    vi.useFakeTimers();
    const h = makeHarness('select');
    cleanups.push(h.cleanup);

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true }));
    h.dispatchPointer(h.grab, 'pointerdown', { clientX: 50, clientY: 50 });

    vi.advanceTimersByTime(LONG + 100);
    expect(h.menu).not.toHaveBeenCalled();

    h.dispatchPointer(h.grab, 'pointermove', { clientX: 80, clientY: 90 });
    h.dispatchPointer(h.grab, 'pointerup', { clientX: 80, clientY: 90 });
    expect(h.panBy).toHaveBeenCalledWith(30, 40);
    expect(h.selectTool.down).not.toHaveBeenCalled();
  });

  it('always clears Space pan on keyup even when focus moved to a button', () => {
    const h = makeHarness('pen');
    cleanups.push(h.cleanup);
    const btn = document.createElement('button');
    document.body.appendChild(btn);

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true }));
    expect(h.input.pans).toBe(true);

    btn.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', bubbles: true, cancelable: true }));
    expect(h.input.pans).toBe(false);
    expect(h.root.style.cursor).toBe('crosshair');
    btn.remove();
  });
});
