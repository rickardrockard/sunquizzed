import { Service } from '@angular/core';
import { randomUuid } from '../uuid';

const KEY = 'sunquizzed.joinDraft';
/** In `localStorage`, so that every tab sees it: a new value at each logout. */
export const LOGOUT_KEY = 'sunquizzed.loggedOut';

/** The nickname that a game was last joined with here. */
const LAST_KEY = 'sunquizzed.nickname';

/** A nickname as the server compares and stores it. */
export function asStored(nickname: string): string {
  return nickname.trim().normalize('NFC');
}

interface Draft {
  pin: string;
  nickname: string;
  /** Of an attempt whose answer has not said that the game was joined: see `JoinForm`. */
  joinId?: string;
  /** The last logout before it was kept. A later one makes it another person's. */
  logout: string | null;
}

/**
 * A nickname typed for a game that the page was left before joining: for a game that this browser
 * seemed to be in already and that turns out to be over, or to log in first. It is kept in the tab,
 * so that it is there after the login.
 */
@Service()
export class JoinDraft {
  private kept: Draft | null = read();

  keep(pin: string, nickname: string, joinId?: string): void {
    this.kept = { pin, nickname, joinId, logout: lastLogout() };
    write(this.kept);
  }

  /** The nickname kept for this game. It stays until the game is joined. */
  nickname(pin: string): string {
    return this.of(pin)?.nickname ?? '';
  }

  /** The attempt kept for this game, to be made again as the same player. */
  attempt(pin: string): { pin: string; nickname: string; joinId: string } | null {
    const kept = this.of(pin);
    return kept?.joinId ? { pin, nickname: asStored(kept.nickname), joinId: kept.joinId } : null;
  }

  /** The nickname of the last game joined, for the next one. */
  last(): string {
    try {
      return localStorage.getItem(LAST_KEY) ?? '';
    } catch {
      return '';
    }
  }

  joined(nickname: string): void {
    this.clear();
    try {
      localStorage.setItem(LAST_KEY, nickname);
    } catch {
      // Forbidden: it is typed again next time.
    }
  }

  clear(): void {
    this.kept = null;
    write(null);
  }

  /** At logout. Other tabs cannot be reached, so each checks when it reads. */
  forgetInEveryTab(): void {
    this.clear();
    try {
      localStorage.removeItem(LAST_KEY);
      localStorage.setItem(LOGOUT_KEY, randomUuid());
    } catch {
      // Storage is forbidden: there is nothing that tabs share.
    }
  }

  private of(pin: string): Draft | null {
    return this.kept?.pin === pin && this.kept.logout === lastLogout() ? this.kept : null;
  }
}

/** Differs after every logout, in any tab: what was asked for before one is not to be used. */
export function lastLogout(): string | null {
  try {
    return localStorage.getItem(LOGOUT_KEY);
  } catch {
    return null;
  }
}

function read(): Draft | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<Draft> | null;
    return typeof draft?.pin === 'string' && typeof draft.nickname === 'string'
      ? {
          pin: draft.pin,
          nickname: draft.nickname,
          joinId: typeof draft.joinId === 'string' ? draft.joinId : undefined,
          logout: draft.logout ?? null,
        }
      : null;
  } catch {
    return null;
  }
}

function write(draft: Draft | null): void {
  try {
    if (draft) {
      sessionStorage.setItem(KEY, JSON.stringify(draft));
    } else {
      sessionStorage.removeItem(KEY);
    }
  } catch {
    // Forbidden: the page still has it.
  }
}
