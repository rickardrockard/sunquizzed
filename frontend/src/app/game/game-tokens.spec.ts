import { TestBed } from '@angular/core/testing';
import { GameTokens, tokenKey } from './game-tokens';

describe('GameTokens', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('keeps a newer token when an older one is refused', () => {
    const tokens = TestBed.inject(GameTokens);
    tokens.set('player', '482913', 'old');
    // Another tab joins again.
    localStorage.setItem(tokenKey('player', '482913'), 'new');

    tokens.forget('player', '482913', 'old');

    expect(tokens.get('player', '482913')).toBe('new');
  });

  it('lasts as long as the page when the browser refuses to store', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
    }
    const tokens = TestBed.inject(GameTokens);

    tokens.set('host', '482913', 'secret');
    expect(tokens.get('host', '482913')).toBe('secret');
    tokens.forget('host', '482913', 'secret');
    expect(tokens.get('host', '482913')).toBeNull();
  });
});
