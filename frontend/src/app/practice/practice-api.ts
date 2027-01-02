import { HttpClient, HttpParams } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import type {
  Design,
  DesignAnswer,
  DesignSolution,
  JudgedParts,
  Scored,
} from '../game/design/design';
import type { LiveQuestion } from '../game/game-state';

/** Which quiz is practised: an own one, or one that comes with the app. */
export type Which =
  { quizId: string } | { readyId: string; language: string; smallIslands: boolean };

export interface Result {
  right: number;
  parts: number;
  points: number;
  maxPoints: number;
  at: string;
}

/** A best result in the list of them, with the quiz that it is of. */
export type Best = Result & { quizId?: string; readyId?: string; smallIslands?: boolean };

/** A question as in a live game while it is open. All are designs. */
export type PracticeQuestion = LiveQuestion & { design: Design };

/** An info page, see docs/contracts/pages.md. */
export interface PageAmong {
  /** How many questions come before it. */
  after: number;
  design: Design;
}

export interface PracticeQuiz {
  version: number;
  title: string;
  best?: Result;
  questions: PracticeQuestion[];
  /** In the order that they are shown. */
  pages: PageAmong[];
}

export interface Judged extends Scored {
  share: number;
  points: number;
  right?: number;
  wrong?: number;
  missed?: number;
  maxPoints?: number;
}

/** How one answer went. With a typed text that is not listed, `unruled` in place of `result`. */
export interface Check {
  design: Design;
  solution: DesignSolution;
  result?: Judged;
  unruled?: string[];
}

/** How some parts of a question went: nothing is said of the others. */
export interface PartsCheck extends JudgedParts {
  unruled?: string[];
}

/** One question's answer, as it is judged. */
export interface Given {
  step: number;
  answer?: DesignAnswer;
  rulings?: Record<string, boolean>;
}

export interface Kept {
  latest: Result;
  best: Result;
  better: boolean;
}

const URL = '/api/practice';

/** Practising alone, see docs/contracts/alone.md. The server keeps only the best result. */
@Service()
export class PracticeApi {
  private readonly http = inject(HttpClient);

  quiz(which: Which): Observable<PracticeQuiz> {
    return this.http.get<PracticeQuiz>(URL, this.options(which));
  }

  question(which: Which, version: number, number: number, step: number) {
    return this.http.get<PracticeQuestion>(
      `${URL}/question`,
      this.options(which, { version, number, step }),
    );
  }

  check(which: Which, version: number, number: number, given: Given): Observable<Check> {
    const body = { ...fields(which), version, number, ...given };
    return this.http.post<Check>(`${URL}/check`, body, { timeout: REQUEST_TIMEOUT });
  }

  /** `given.answer` holds only the parts to be told right or wrong. */
  checkParts(which: Which, version: number, number: number, given: Given): Observable<PartsCheck> {
    const body = { ...fields(which), version, number, part: true, ...given };
    return this.http.post<PartsCheck>(`${URL}/check`, body, { timeout: REQUEST_TIMEOUT });
  }

  keep(which: Which, version: number, answers: (Given | null)[]): Observable<Kept> {
    const body = { ...fields(which), version, answers };
    return this.http.post<Kept>(`${URL}/results`, body, { timeout: REQUEST_TIMEOUT });
  }

  best(): Observable<Best[]> {
    return this.http
      .get<{ best: Best[] }>(`${URL}/best`, { timeout: REQUEST_TIMEOUT })
      .pipe(map(({ best }) => best));
  }

  private options(which: Which, more: Record<string, number> = {}) {
    const params = new HttpParams({ fromObject: { ...fields(which), ...more } });
    return { params, timeout: REQUEST_TIMEOUT };
  }
}

/** Small islands are said only to leave them out. */
function fields(which: Which): Record<string, string | boolean> {
  if ('quizId' in which) {
    return { quizId: which.quizId };
  }
  const { readyId, language, smallIslands } = which;
  return { readyId, language, ...(smallIslands ? {} : { smallIslands: false }) };
}
