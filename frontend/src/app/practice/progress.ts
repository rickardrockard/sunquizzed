import type { Design, DesignAnswer, FixedParts, JudgedParts } from '../game/design/design';
import { markId } from '../map/map';
import { isWritten, judgedByPart, marksOf, partsOf } from '../game/design/parts';
import type { Given, Judged, Kept, PracticeQuiz, Which } from './practice-api';

/** Where one question stands. */
export interface Entry {
  step: number;
  /** What a right answer gives at a later clue. */
  points?: number;
  answer: DesignAnswer | null;
  rulings?: Record<string, boolean>;
  /** Filled in from the start, as it was right before. */
  fixed?: FixedParts;
  /** The parts that were answered with right or wrong told at once: they cannot be changed. */
  answered?: FixedParts;
  /** What was told of those. */
  judged?: JudgedParts;
  /** The server has been asked how it went. */
  sent?: boolean;
  /** How it went, once judged. */
  result?: Judged;
}

/**
 * Where someone is in a quiz that they practise. It is kept in this browser only: a reload loses
 * nothing, and the server keeps nothing but the best result.
 */
export interface Progress {
  version: number;
  /** The numbers, from 1, of the questions of this round. */
  round: number[];
  /** All questions, begun empty: such a round counts for the best result. */
  all: boolean;
  /** Where in `round`; its length once the round is over. */
  at: number;
  /** How many of the quiz's pages, from the first, have been gone past. Missing for none. */
  passed?: number;
  /** By question, in the quiz's order. */
  entries: Entry[];
  /** What the server said of the latest full round. */
  kept?: Kept;
  /** The result of this round is kept by the server: it is not sent again. */
  saved?: boolean;
}

const fresh = (): Entry => ({ step: 1, answer: null });

export function begin(quiz: PracticeQuiz): Progress {
  return {
    version: quiz.version,
    round: quiz.questions.map((_, index) => index + 1),
    all: true,
    at: 0,
    entries: quiz.questions.map(fresh),
  };
}

/**
 * The page that stands where one is, and its place among the pages: before the question at `at`,
 * or after the last. A round of what was wrong has none.
 */
export function pageAt(quiz: PracticeQuiz, { all, at, passed = 0 }: Progress) {
  const index = quiz.pages.findIndex((page, place) => place >= passed && page.after === at);
  return all && index >= 0 ? { index, design: quiz.pages[index].design } : null;
}

/** How many parts of a question were right, and how many it has. */
export function tallyOf(design: Design, entry: Entry): { right: number; parts: number } {
  const { count } = partsOf(design, null);
  const result = entry.result;
  const right = count > 1 ? (result?.right ?? 0) : Number((result?.share ?? 0) > 0);
  return { right, parts: count };
}

/** The questions of which something was wrong or missed. */
export function wrongIn(quiz: PracticeQuiz, progress: Progress): number[] {
  return quiz.questions.flatMap(({ design }, index) => {
    const { right, parts } = tallyOf(design, progress.entries[index]);
    return right < parts ? [index + 1] : [];
  });
}

/**
 * A question to do again: what was right is filled in and fixed. Not in a question with one part,
 * nor in `click` with `many` or a scale in order, where the parts depend on each other.
 */
function again(design: Design, entry: Entry): Entry {
  const fixed: FixedParts = {};
  const answer: DesignAnswer = {};
  const rulings: Record<string, boolean> = {};
  if (partsOf(design, null).count > 1) {
    for (const ask of design.asks) {
      const share = entry.result?.shares?.[ask.id] as number | Record<string, number> | undefined;
      const value = entry.answer?.[ask.id];
      if (
        value === undefined ||
        share === undefined ||
        ask.pick === 'many' ||
        ask.rule === 'order'
      ) {
        continue;
      }
      if (typeof share === 'number') {
        if (share > 0) {
          fixed[ask.id] = true;
          answer[ask.id] = value;
          if (entry.rulings?.[ask.id] !== undefined) {
            rulings[ask.id] = entry.rulings[ask.id];
          }
        }
        continue;
      }
      const right = Object.keys(share).filter((id) => share[id] > 0);
      if (right.length) {
        fixed[ask.id] = right;
        answer[ask.id] = Object.fromEntries(
          Object.entries(value as Record<string, unknown>).filter(([id]) => right.includes(id)),
        ) as Record<string, string>;
      }
    }
  }
  return {
    step: 1,
    answer: Object.keys(answer).length ? answer : null,
    fixed,
    rulings,
  };
}

/**
 * What is by the ids of marks, in one design's names, in those of the other. Marks that are places
 * have stand-ins while a question is open (docs/contracts/alone.md): the two are tied by a mark's
 * place among the marks, which is the same in both.
 */
export function renamed<T extends object>(values: T, from: Design, to: Design): T {
  const result: Record<string, unknown> = { ...(values as Record<string, unknown>) };
  for (const ask of from.asks.filter((ask) => ask.do === 'name')) {
    const of = result[ask.id];
    if (typeof of !== 'object' || !of) {
      continue;
    }
    const others = marksOf(to, ask).map(markId);
    const names = new Map(marksOf(from, ask).map((mark, index) => [markId(mark), others[index]]));
    const name = (id: string) => names.get(id) ?? id;
    result[ask.id] = Array.isArray(of)
      ? of.map(name)
      : Object.fromEntries(Object.entries(of).map(([id, value]) => [name(id), value]));
  }
  return result as T;
}

/** A round with only what was wrong or missed. */
export function beginWrong(quiz: PracticeQuiz, progress: Progress): Progress {
  const round = wrongIn(quiz, progress);
  return {
    ...progress,
    round,
    all: false,
    at: 0,
    entries: progress.entries.map((entry, index) =>
      round.includes(index + 1) ? again(quiz.questions[index].design, entry) : entry,
    ),
  };
}

/**
 * With what is now filled in among the parts that are judged one by one. A written field is
 * answered only once it is done, which `written` says.
 */
export function answeredIn(design: Design, entry: Entry, written?: string): FixedParts {
  const answered: FixedParts = { ...entry.answered };
  for (const ask of judgedByPart(design)) {
    const value = entry.answer?.[ask.id];
    if (value === undefined || entry.fixed?.[ask.id] === true) {
      continue;
    }
    if (ask.do === 'name' || ask.do === 'drag') {
      const before = entry.fixed?.[ask.id] ?? [];
      const parts = Object.keys(value as Record<string, string>).filter(
        (part) => !(before as string[]).includes(part),
      );
      if (parts.length) {
        answered[ask.id] = parts;
      }
    } else if (!isWritten(design, ask) || ask.id === written) {
      answered[ask.id] = true;
    }
  }
  return answered;
}

/** The answered parts that nothing has been told of yet: what to ask about. */
export function untold(entry: Entry): DesignAnswer {
  const answer: DesignAnswer = {};
  for (const [ask, parts] of Object.entries(entry.answered ?? {})) {
    const share = entry.judged?.shares[ask];
    const value = entry.answer![ask];
    if (parts === true) {
      if (share === undefined) {
        answer[ask] = value;
      }
      continue;
    }
    const left = parts.filter((part) => (share as Record<string, number>)?.[part] === undefined);
    if (left.length) {
      const all = value as Record<string, string>;
      answer[ask] = Object.fromEntries(left.map((part) => [part, all[part]]));
    }
  }
  return answer;
}

/** With what was now told added. */
export function toldWith(before: JudgedParts | undefined, told: JudgedParts): JudgedParts {
  const merged = <T>(old: Record<string, T> = {}, more: Record<string, T>): Record<string, T> => {
    const result: Record<string, unknown> = { ...old };
    for (const [ask, value] of Object.entries(more)) {
      result[ask] =
        typeof value === 'object' && value && !Array.isArray(value)
          ? { ...(result[ask] as object), ...value }
          : value;
    }
    return result as Record<string, T>;
  };
  return {
    solution: merged(before?.solution, told.solution),
    shares: merged(before?.shares, told.shares),
  };
}

const INSTANT = 'sunquizzed.practice.instant';

/** Whether right or wrong is told at once: on, until it is turned off in this browser. */
export function readInstant(): boolean {
  try {
    return localStorage.getItem(INSTANT) !== 'false';
  } catch {
    return true;
  }
}

export function writeInstant(instant: boolean): void {
  try {
    localStorage.setItem(INSTANT, String(instant));
  } catch {
    // Then it holds until the page is left.
  }
}

/** What is sent to be judged: what is not set is left out. */
export function givenOf({ step, answer, rulings }: Entry): Given {
  return {
    step,
    ...(answer && Object.keys(answer).length ? { answer } : {}),
    ...(rulings && Object.keys(rulings).length ? { rulings } : {}),
  };
}

/** One for each user and quiz, a ready-made one with and without small islands apart. */
export function storageKey(user: string, which: Which): string {
  const quiz =
    'quizId' in which ? which.quizId : `${which.readyId}.${which.smallIslands ? 'all' : 'large'}`;
  return `sunquizzed.practice.${user}.${quiz}`;
}

export function read(key: string): Progress | null {
  try {
    const found = JSON.parse(localStorage.getItem(key) ?? 'null') as Progress | null;
    return found && Array.isArray(found.round) && Array.isArray(found.entries) ? found : null;
  } catch {
    return null;
  }
}

/** Without storage, practice goes on until the page is left. */
export function write(key: string, progress: Progress): void {
  try {
    localStorage.setItem(key, JSON.stringify(progress));
  } catch {
    // Nothing to do about it.
  }
}
