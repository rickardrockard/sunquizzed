// Where an info page is suggested on a quiz's page, and what it would say: "The suggestion to add
// a page" in docs/contracts/pages.md. The server knows nothing of it.
import { Design, DesignBlock } from '../../game/design/design';
import { askParts } from '../../game/design/parts';
import { Timing } from '../../game/game-state';
import { stepsOf } from '../studio/clues';
import { Question, isPage } from '../quiz-api';

/** A line of the page: the key of its text, and what the text takes. */
export interface Line {
  key: string;
  params?: { points: number };
}

export interface Suggestion {
  /** The page's heading, and then what differs. */
  lines: Line[];
  /** What the page would say, in no language: kept with "No thanks". */
  said: string;
}

interface Rules {
  /** What is set: the question's own timing, or else the quiz's. */
  set: Timing;
  /** What is played. */
  played: Timing;
  wrong: number;
  missed: number;
}

/** The rules that players have been told, if the host's pages say what the lines would. */
interface Told {
  timing: Timing;
  wrong: number;
  missed: number;
}

function several({ rows, asks }: Design): boolean {
  const blocks: (DesignBlock & { set?: unknown })[] = rows.flat().flatMap((area) => area.blocks);
  // The marks of a set are not in the design: a set is always of several.
  return (
    asks.length > 1 ||
    asks.some(
      (ask) =>
        askParts({ rows, asks }, ask) > 1 ||
        (ask.do === 'name' && !!blocks.find((block) => block.id === ask.blocks[0])?.set),
    )
  );
}

function rulesOf({ design, timing }: Question, quizTiming: Timing): Rules {
  const set = timing ?? quizTiming;
  const parts = several(design);
  return {
    set,
    played: set === 'speed' && (parts || stepsOf(design) > 1) ? 'limit' : set,
    wrong: parts ? (design.minus?.wrong ?? 0) : 0,
    missed: parts ? (design.minus?.missed ?? 0) : 0,
  };
}

/**
 * The lines about what differs between what players were told last and what a question does, and
 * what they have then been told.
 */
function linesOf(now: Rules, told: Told, first: boolean): { lines: Line[]; told: Told } {
  // Speed that gives nothing for several parts or clues, where speed was the rule: the question is
  // an exception, and the rule still holds for those that follow.
  const exception = now.set === 'speed' && now.played === 'limit' && told.timing === 'speed';
  const timing = exception ? told.timing : now.played;
  const minus = now.wrong !== told.wrong || now.missed !== told.missed;
  const next = { timing, wrong: now.wrong, missed: now.missed };
  if (timing === told.timing && !minus) {
    return { lines: [], told: next };
  }
  const lines: Line[] = [{ key: first ? 'editor.rules.how' : 'editor.rules.new' }];
  if (timing !== told.timing) {
    lines.push({
      key: { speed: 'editor.rules.speed', limit: 'editor.rules.limit', none: 'editor.rules.none' }[
        timing
      ],
    });
  }
  if (minus) {
    if (now.wrong) {
      lines.push({ key: 'editor.rules.wrong', params: { points: now.wrong } });
    }
    if (now.missed) {
      lines.push({ key: 'editor.rules.missed', params: { points: now.missed } });
    }
    if (!now.wrong && !now.missed) {
      lines.push({ key: 'editor.rules.noMinus' });
    }
  }
  return { lines, told: next };
}

/** For each entry of the quiz, what is suggested before it, or null. */
export function suggestions(entries: Question[], quizTiming: Timing): (Suggestion | null)[] {
  // What the first question is compared with.
  let told: Told = { timing: quizTiming, wrong: 0, missed: 0 };
  let first = true;
  return entries.map((entry, i) => {
    if (isPage(entry)) {
      return null;
    }
    const made = linesOf(rulesOf(entry, quizTiming), told, first);
    const { lines } = made;
    told = made.told;
    first = false;
    return lines.length && !(i && isPage(entries[i - 1]))
      ? { lines, said: JSON.stringify(lines) }
      : null;
  });
}

/** The page: one area, with a block for each line. */
export function suggestedPage(
  { lines }: Suggestion,
  text: (line: Line) => string,
  id: () => string,
): Design {
  return {
    rows: [
      [
        {
          id: id(),
          blocks: lines.map((line) => ({ id: id(), block: 'text', text: text(line) })),
        },
      ],
    ],
    asks: [],
  };
}

/**
 * What the pages would have said that "No thanks" was said to, by user and quiz. Without storage
 * there is nothing here, and the editor remembers while it is open.
 */
export function declinedPages(key: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(stored) ? stored.filter((said) => typeof said === 'string') : [];
  } catch {
    return [];
  }
}

export function keepDeclined(key: string, declined: Iterable<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify([...declined]));
  } catch {
    // Blocked or full.
  }
}
