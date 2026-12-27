import { describe, expect, it, vi } from 'vitest';
import {
  createContact,
  dropPalms,
  FAT,
  isPalmContact,
  liveFingers,
  PALM,
  purgeStaleContacts,
  type Contact
} from '../../../src/lib/board/input/contacts';
import {
  ClickTracker,
  DOUBLE,
  PALM_PINCH_COOLDOWN,
  PinchState
} from '../../../src/lib/board/input/gestures';
import { FlickSwing, WheelGlide } from '../../../src/lib/board/input/inertia';

describe('input/contacts', () => {
  it('detects palms by active pen, recent pen, or large contact area', () => {
    const contacts = new Map<number, Contact>();
    const pen = createContact({ pointerId: 1, target: null }, 'pen', 'tool', { x: 10, y: 10 }, 100);
    contacts.set(pen.id, pen);
    expect(isPalmContact(contacts, { width: 10, height: 10 }, 120, true, 100)).toBe(true);

    contacts.clear();
    expect(isPalmContact(contacts, { width: 10, height: 10 }, 100 + PALM - 1, true, 100)).toBe(true);
    expect(isPalmContact(contacts, { width: 10, height: 10 }, 100 + PALM + 50, true, 100)).toBe(false);
    expect(isPalmContact(contacts, { width: FAT + 2, height: 20 }, 1000, true, 100)).toBe(true);
    expect(isPalmContact(contacts, { width: FAT + 20, height: 20 }, 1000, false, 100)).toBe(false);
  });

  it('excludes palms from liveFingers and drops palms with tool cancellation', () => {
    const contacts = new Map<number, Contact>();
    const f1 = createContact({ pointerId: 1, target: null }, 'touch', 'tool', { x: 0, y: 0 }, 950);
    const f2 = createContact({ pointerId: 2, target: null }, 'touch', 'ignored', { x: 20, y: 20 }, 960);
    f2.palm = true;
    const m = createContact({ pointerId: 3, target: null }, 'mouse', 'pan', { x: 5, y: 5 }, 970);
    contacts.set(1, f1);
    contacts.set(2, f2);
    contacts.set(3, m);

    expect(liveFingers(contacts)).toEqual([f1]);

    const cancelTool = vi.fn();
    const hadRecent = dropPalms(contacts, 1000, cancelTool);
    expect(hadRecent).toBe(true);
    expect(cancelTool).toHaveBeenCalledTimes(1);
    expect(f1.role).toBe('ignored');
    expect(f1.palm).toBe(true);
    expect(liveFingers(contacts)).toEqual([]);
  });

  it('purges only stale contacts based on last seen timestamp', () => {
    const contacts = new Map<number, Contact>();
    const old = createContact({ pointerId: 1, target: null }, 'touch', 'pan', { x: 0, y: 0 }, 0);
    const active = createContact({ pointerId: 2, target: null }, 'touch', 'tool', { x: 0, y: 0 }, 0);
    active.seen = 35_000;
    contacts.set(1, old);
    contacts.set(2, active);

    const removed = purgeStaleContacts(contacts, 40_000, 30_000);
    expect(removed).toEqual([1]);
    expect(contacts.has(1)).toBe(false);
    expect(contacts.has(2)).toBe(true);
  });
});

describe('input/gestures', () => {
  it('tracks double/triple clicks within time and distance windows', () => {
    const tracker = new ClickTracker();
    expect(tracker.count({ x: 10, y: 10 }, 'mouse', 100)).toBe(1);
    tracker.record({ x: 10, y: 10 }, 'mouse', 1, 100, true);
    expect(tracker.count({ x: 12, y: 11 }, 'mouse', 100 + DOUBLE - 10)).toBe(2);
    tracker.record({ x: 12, y: 11 }, 'mouse', 2, 100 + DOUBLE - 10, true);
    expect(tracker.count({ x: 12, y: 11 }, 'mouse', 200 + DOUBLE)).toBe(3);
    expect(tracker.count({ x: 100, y: 100 }, 'mouse', 200 + DOUBLE)).toBe(1);
    expect(tracker.count({ x: 12, y: 11 }, 'mouse', 1000 + DOUBLE * 2)).toBe(1);
  });

  it('enforces palm-pinch cooldown and applies two-finger pinch zoom', () => {
    const pinch = new PinchState();
    pinch.notePalm(500);
    expect(pinch.inCooldown(500 + PALM_PINCH_COOLDOWN - 1)).toBe(true);
    expect(pinch.inCooldown(500 + PALM_PINCH_COOLDOWN + 1)).toBe(false);

    const set = vi.fn();
    const camera = {
      z: 1,
      toBoard: (p: { x: number; y: number }) => ({ x: p.x, y: p.y }),
      set
    };
    const a = createContact({ pointerId: 1, target: null }, 'touch', 'pan', { x: 0, y: 0 }, 0);
    const b = createContact({ pointerId: 2, target: null }, 'touch', 'pan', { x: 100, y: 0 }, 0);
    const contacts = new Map<number, Contact>([
      [1, a],
      [2, b]
    ]);
    pinch.start(a, b, camera);
    expect(a.role).toBe('pinch');
    expect(b.role).toBe('pinch');

    b.now = { x: 200, y: 0 };
    expect(pinch.moved(contacts)).toBe(true);
    pinch.begin(contacts, camera);
    b.now = { x: 200, y: 0 };
    pinch.markDirty();
    // Reset baseline via fresh start to double distance cleanly
    pinch.clear();
    a.now = { x: 0, y: 0 };
    b.now = { x: 100, y: 0 };
    pinch.start(a, b, camera);
    pinch.begin(contacts, camera);
    b.now = { x: 200, y: 0 };
    pinch.markDirty();
    expect(pinch.apply(contacts, camera)).toBe(true);
    expect(set).toHaveBeenCalledWith({ x: 0, y: 0, z: 2 });
  });
});

describe('input/inertia', () => {
  it('smoothly drains WheelGlide and cancels when camera flight counter changes', () => {
    const queue: FrameRequestCallback[] = [];
    const apply = vi.fn();
    let flights = 1;
    const glide = new WheelGlide({
      apply,
      flights: () => flights,
      raf: (cb) => queue.push(cb)
    });

    glide.addPan(100, 0);
    expect(glide.active).toBe(true);
    queue.shift()!(16);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0][0]).toBeCloseTo(32, 4);

    flights = 2;
    queue.shift()!(32);
    expect(glide.active).toBe(false);
    expect(queue.length).toBe(0);
  });

  it('undoes recent palm pan trail and runs FlickSwing momentum on release', () => {
    const queue: FrameRequestCallback[] = [];
    const panBy = vi.fn();
    const flick = new FlickSwing({ panBy, raf: (cb) => queue.push(cb) });

    flick.reset({ x: 10, y: 20 }, 0);
    flick.push({ x: 35, y: 50 }, 20);
    flick.undoTrail();
    expect(panBy).toHaveBeenCalledWith(-25, -30);

    panBy.mockClear();
    flick.reset({ x: 0, y: 0 }, 100);
    flick.push({ x: 60, y: 0 }, 140);
    flick.release(150);
    expect(queue.length).toBe(1);
    queue.shift()!(170);
    expect(panBy).toHaveBeenCalledTimes(1);
    expect(panBy.mock.calls[0][0]).toBeGreaterThan(0);

    flick.cancel();
    panBy.mockClear();
    queue.shift()?.(190);
    expect(panBy).not.toHaveBeenCalled();
  });
});
