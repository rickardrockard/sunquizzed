import { Service } from '@angular/core';
import { Role } from './game-state';

const PREFIX = 'sunquizzed.token.';

export function tokenKey(role: Role, pin: string): string {
  return `${PREFIX}${role}.${pin}`;
}

/**
 * The proof of being the host or a player of a game, kept by PIN and role, so that a reload or a
 * second tab is the same participant. If the browser refuses to store, it lasts as long as the page.
 * What was stored is only read from the store, so that a logout in another tab takes it from here too.
 */
@Service()
export class GameTokens {
  /** Only what could not be stored. */
  private readonly memory = new Map<string, string>();

  get(role: Role, pin: string): string | null {
    const key = tokenKey(role, pin);
    try {
      return (
        localStorage.getItem(key) ?? sessionStorage.getItem(key) ?? this.memory.get(key) ?? null
      );
    } catch {
      return this.memory.get(key) ?? null;
    }
  }

  /** The games that this browser hosts or has hosted, as far as it still has the proof of it. */
  hosted(): { pin: string; token: string }[] {
    const prefix = tokenKey('host', '');
    const keys = new Set([...this.memory.keys()].filter((key) => key.startsWith(prefix)));
    try {
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (key?.startsWith(prefix)) {
          keys.add(key);
        }
      }
    } catch {
      // Only those of this page are known.
    }
    return [...keys].sort().flatMap((key) => {
      const pin = key.slice(prefix.length);
      const token = this.get('host', pin);
      return token ? [{ pin, token }] : [];
    });
  }

  set(role: Role, pin: string, token: string): void {
    const key = tokenKey(role, pin);
    try {
      localStorage.setItem(key, token);
      this.memory.delete(key);
    } catch {
      // Storage is full or forbidden: the page still has it.
      this.memory.set(key, token);
    }
  }

  /**
   * A trial's: kept for this tab, which its frames share, and seen by no other tab and by no list of
   * running games. False if the browser refuses to store it, as the frames then cannot have it.
   */
  setForTab(role: Role, pin: string, token: string): boolean {
    try {
      sessionStorage.setItem(tokenKey(role, pin), token);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Every token, of hosts and players: at logout, the next person here gets none of them. Gives back
   * what was removed, for a logout that the server then refuses.
   */
  forgetAll(): () => void {
    const removed = new Map(this.memory);
    this.memory.clear();
    try {
      // A trial's are not given back after a refused logout: it is started anew.
      Object.keys(sessionStorage)
        .filter((key) => key.startsWith(PREFIX))
        .forEach((key) => sessionStorage.removeItem(key));
    } catch {
      // Nothing stored that could be removed.
    }
    try {
      for (let index = localStorage.length - 1; index >= 0; index--) {
        const key = localStorage.key(index);
        if (key?.startsWith(PREFIX)) {
          removed.set(key, localStorage.getItem(key)!);
          localStorage.removeItem(key);
        }
      }
    } catch {
      // Nothing stored that could be removed.
    }
    return () => {
      for (const [key, token] of removed) {
        try {
          localStorage.setItem(key, token);
        } catch {
          this.memory.set(key, token);
        }
      }
    };
  }

  /** Only the token that was refused: another tab may have stored a new one meanwhile. */
  forget(role: Role, pin: string, token: string): void {
    const key = tokenKey(role, pin);
    if (this.memory.get(key) === token) {
      this.memory.delete(key);
    }
    try {
      for (const storage of [localStorage, sessionStorage]) {
        if (storage.getItem(key) === token) {
          storage.removeItem(key);
        }
      }
    } catch {
      // Nothing stored that could be removed.
    }
  }
}
