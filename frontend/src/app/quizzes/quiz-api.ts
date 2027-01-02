import { HttpClient, httpResource } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import { Design } from '../game/design/design';
import { Timing } from '../game/game-state';

export interface QuizSummary {
  id: string;
  title: string;
  version: number;
  updatedAt: string;
  questionCount: number;
}

export interface Question {
  id: string;
  design: Design;
  /** Null, or missing in a request, while the question follows its quiz. */
  timing?: Timing | null;
  /** Unused without a time limit, but always there. Missing, as the next two, in an info page. */
  timeLimitSeconds?: number;
  /** How long the question is shown before its answers; 0 shows them at once. */
  readingTimeSeconds?: number;
  maxPoints?: number;
}

/** An info page stands among the questions and asks nothing (docs/contracts/pages.md). */
export const isPage = ({ design }: Pick<Question, 'design'>) => !design.asks.length;

/** The number of each entry: questions are counted without the pages, which have null. */
export function questionNumbers(entries: Question[]): (number | null)[] {
  let number = 0;
  return entries.map((entry) => (isPage(entry) ? null : ++number));
}

export const questionCount = (entries: Question[]) =>
  entries.filter((entry) => !isPage(entry)).length;

/**
 * A question as it is sent, with the id the client chose for a new one. The numbers are only null
 * in a question that fails validation.
 */
export type QuestionBody = Pick<Question, 'design' | 'timing'> & {
  id?: string;
  /** Missing, as the next two, for an info page. */
  timeLimitSeconds?: number | null;
  readingTimeSeconds?: number | null;
  maxPoints?: number | null;
};

export const MAX_TYPE_NAME = 60;

/** A layout that questions can be begun from, see "Types" in docs/contracts/studio.md. */
export interface QuestionType {
  id: string;
  name: string;
  design: Design;
  /** The user made it, and so may rename and hide it. */
  own: boolean;
  /** Its maker has taken it from the choices. Questions that have it go on as before. */
  hidden: boolean;
}

/** Whose devices play the sound and video of a quiz. */
export const PLAYBACKS = ['host', 'players'] as const;
export type Playback = (typeof PLAYBACKS)[number];

export interface Quiz {
  id: string;
  title: string;
  version: number;
  updatedAt: string;
  /** What the questions without a timing of their own follow. */
  timing: Timing;
  playback: Playback;
  questions: Question[];
}

const URL = '/api/quizzes';
const TYPES_URL = '/api/question-types';

/** The quiz endpoints of docs/contracts/authoring.md. No request is ever sent again by itself. */
@Service()
export class QuizApi {
  private readonly http = inject(HttpClient);

  /**
   * Call from an injection context; the request ends with that context.
   * A new `generation` drops a fetch under way and starts another.
   */
  list(generation: () => number) {
    return httpResource<QuizSummary[]>(
      () => {
        generation();
        return { url: URL, timeout: REQUEST_TIMEOUT };
      },
      { parse: parseList },
    );
  }

  /** Call from an injection context. */
  questionTypes() {
    return httpResource<QuestionType[]>(() => ({ url: TYPES_URL, timeout: REQUEST_TIMEOUT }), {
      parse: parseQuestionTypes,
    });
  }

  /** `existed`: an equal type was there already, and is what is answered. */
  makeType(
    type: Pick<QuestionType, 'name' | 'design'>,
  ): Observable<{ type: QuestionType; existed: boolean }> {
    return this.http.post(TYPES_URL, type, { timeout: REQUEST_TIMEOUT, observe: 'response' }).pipe(
      map((response) => ({
        type: parseQuestionType(response.body),
        existed: response.status === 200,
      })),
    );
  }

  changeType(id: string, change: { name: string } | { hidden: boolean }): Observable<QuestionType> {
    return this.http
      .patch(`${TYPES_URL}/${encodeURIComponent(id)}`, change, { timeout: REQUEST_TIMEOUT })
      .pipe(map(parseQuestionType));
  }

  /** No question changes: each holds its whole design. */
  deleteType(id: string): Observable<unknown> {
    return this.http.delete(`${TYPES_URL}/${encodeURIComponent(id)}`, { timeout: REQUEST_TIMEOUT });
  }

  /** Call from an injection context; fetches again when the id changes. */
  quiz(id: () => string | undefined) {
    return httpResource<Quiz>(
      () => {
        const quizId = id();
        return quizId === undefined
          ? undefined
          : { url: quizUrl(quizId), timeout: REQUEST_TIMEOUT };
      },
      { parse: parseQuiz },
    );
  }

  /** One quiz, once. */
  latest(id: string): Observable<Quiz> {
    return this.http.get(quizUrl(id), { timeout: REQUEST_TIMEOUT }).pipe(map(parseQuiz));
  }

  create(title: string): Observable<Quiz> {
    return this.http.post(URL, { title }, { timeout: REQUEST_TIMEOUT }).pipe(map(parseQuiz));
  }

  rename(id: string, version: number, title: string): Observable<Quiz> {
    return this.http
      .patch(quizUrl(id), { title }, { params: { version }, timeout: REQUEST_TIMEOUT })
      .pipe(map(parseQuiz));
  }

  setTiming(id: string, version: number, timing: Timing): Observable<Quiz> {
    return this.http
      .patch(quizUrl(id), { timing }, { params: { version }, timeout: REQUEST_TIMEOUT })
      .pipe(map(parseQuiz));
  }

  setPlayback(id: string, version: number, playback: Playback): Observable<Quiz> {
    return this.http
      .patch(quizUrl(id), { playback }, { params: { version }, timeout: REQUEST_TIMEOUT })
      .pipe(map(parseQuiz));
  }

  delete(id: string, version: number): Observable<unknown> {
    return this.http.delete(quizUrl(id), { params: { version }, timeout: REQUEST_TIMEOUT });
  }

  /** Last, or before the entry `before`. */
  addQuestion(
    id: string,
    version: number,
    question: QuestionBody,
    before?: string,
  ): Observable<Quiz> {
    const params = { version, ...(before && { before }) };
    return this.http
      .post(`${quizUrl(id)}/questions`, question, { params, timeout: REQUEST_TIMEOUT })
      .pipe(map(parseQuiz));
  }

  replaceQuestion(
    id: string,
    version: number,
    questionId: string,
    question: QuestionBody,
  ): Observable<Quiz> {
    return this.http
      .put(questionUrl(id, questionId), question, options(version))
      .pipe(map(parseQuiz));
  }

  deleteQuestion(id: string, version: number, questionId: string): Observable<Quiz> {
    return this.http.delete(questionUrl(id, questionId), options(version)).pipe(map(parseQuiz));
  }

  orderQuestions(id: string, version: number, questionIds: string[]): Observable<Quiz> {
    return this.http
      .put(`${quizUrl(id)}/question-order`, { questionIds }, options(version))
      .pipe(map(parseQuiz));
  }
}

function options(version: number) {
  return { params: { version }, timeout: REQUEST_TIMEOUT };
}

function questionUrl(id: string, questionId: string): string {
  return `${quizUrl(id)}/questions/${encodeURIComponent(questionId)}`;
}

function isQuestionType(type: Partial<QuestionType> | null): boolean {
  return typeof type?.id === 'string' && typeof type.name === 'string' && !!type.design?.rows;
}

export function parseQuestionTypes(body: unknown): QuestionType[] {
  const types = (body as { questionTypes?: unknown } | null)?.questionTypes;
  if (!Array.isArray(types) || !types.every(isQuestionType)) {
    throw new Error('Unexpected response from /api/question-types');
  }
  return types;
}

export function parseQuestionType(body: unknown): QuestionType {
  if (!isQuestionType(body as QuestionType | null)) {
    throw new Error('Unexpected response for a question type');
  }
  return body as QuestionType;
}

function quizUrl(id: string): string {
  return `${URL}/${encodeURIComponent(id)}`;
}

function parseList(body: unknown): QuizSummary[] {
  const quizzes = (body as { quizzes?: unknown } | null)?.quizzes;
  if (!Array.isArray(quizzes)) {
    throw new Error('Unexpected response from /api/quizzes');
  }
  return quizzes;
}

export function parseQuiz(body: unknown): Quiz {
  const quiz = body as Partial<Quiz> | null;
  if (
    typeof quiz?.id !== 'string' ||
    typeof quiz.title !== 'string' ||
    typeof quiz.version !== 'number' ||
    !Array.isArray(quiz.questions) ||
    !quiz.questions.every((question) => !!question?.design?.rows && !!question.design.asks)
  ) {
    throw new Error('Unexpected response for a quiz');
  }
  return quiz as Quiz;
}
