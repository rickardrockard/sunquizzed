import { TestBed } from '@angular/core/testing';
import { useFakeSockets } from '../testing/live-server';
import { GameSession } from './game-session';

describe('GameSession', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('has the token that commands need while it is in a game', () => {
    useFakeSockets();
    TestBed.configureTestingModule({ providers: [GameSession] });
    const session = TestBed.inject(GameSession);

    session.follow('player', '482913', 'secret');
    expect(session.token()).toBe('secret');

    session.reset();
    expect(session.token()).toBeNull();
  });
});
