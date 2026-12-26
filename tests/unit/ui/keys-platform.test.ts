import { afterEach, describe, expect, it, vi } from 'vitest';
import { isIPad, onApple, shown, written } from '../../../src/lib/ui/keys';

describe('platform-aware shortcuts', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('formats Mac and Windows modifier symbols cleanly', () => {
    expect(shown('mod+shift+z', true)).toEqual(['⌘', '⇧', 'Z']);
    expect(written('mod+d', true)).toBe('⌘D');
    expect(written('mod+d', false)).toBe('Ctrl+D');
    expect(shown('alt+enter', true)).toEqual(['⌥', '↩']);
    expect(shown('mod+,', true)).toEqual(['⌘', ',']);
  });

  it('detects macOS and iPad (including desktop-mode iPadOS Safari)', () => {
    vi.stubGlobal('navigator', {
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      maxTouchPoints: 5
    });
    expect(onApple()).toBe(true);
    expect(isIPad()).toBe(true);

    vi.stubGlobal('navigator', {
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)',
      maxTouchPoints: 0
    });
    expect(onApple()).toBe(true);
    expect(isIPad()).toBe(false);

    vi.stubGlobal('navigator', {
      platform: 'Win32',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      maxTouchPoints: 0
    });
    expect(onApple()).toBe(false);
    expect(isIPad()).toBe(false);
  });
});
