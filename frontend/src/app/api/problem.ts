import { HttpErrorResponse } from '@angular/common/http';

/** How long to wait for an answer before the server counts as not answering. */
export const REQUEST_TIMEOUT = 10_000;

/** The error codes of the backend, see "Errors" in docs/architecture.md. */
const CODES = new Set([
  'validation_failed',
  'malformed_request',
  'quiz_not_found',
  'question_not_found',
  'question_type_not_found',
  'not_found',
  'method_not_allowed',
  'quiz_changed',
  'internal_error',
  'database_unavailable',
  'not_allowed',
  'player_removed',
  'game_not_found',
  'no_players',
  'quiz_not_playable',
  'nickname_taken',
  'game_full',
  'game_locked',
  'game_finished',
  'game_moved_on',
  'question_closed',
  'already_answered',
  'not_playing',
  'too_many_attempts',
  'login_required',
  'csrf_failed',
  'login_unavailable',
  'result_not_found',
  'answers_waiting',
  'too_many_connections',
  'too_many_games',
  'too_many_question_types',
  'too_many_quizzes',
  'too_many_uploads',
  'own_storage_full',
  'share_not_found',
  'share_closed',
  'share_full',
  'quiz_not_shareable',
  'too_many_shares',
  'question_too_large',
  'quiz_too_large',
  'server_full',
  'too_many_joins',
  'request_too_large',
  'server_busy',
]);

const FIELD_CODES = new Set([
  'required',
  'too_long',
  'out_of_range',
  'too_few',
  'too_many',
  'duplicate',
  'unknown',
  'invalid',
  'mismatch',
]);

/** A fault in one field of a request; `kind` is the server's code. */
export interface FieldError {
  pointer: string;
  kind: string;
  params: Record<string, number>;
}

export interface Problem {
  /** Translation key of the text to show. */
  key: string;
  code?: string;
  fields: FieldError[];
  /** The request may have been carried out although it failed. */
  outcomeUnknown: boolean;
}

export function toProblem(error: unknown): Problem {
  const problem = (key: string, outcomeUnknown = true): Problem => ({
    key: `errors.${key}`,
    fields: [],
    outcomeUnknown,
  });
  if (!(error instanceof HttpErrorResponse)) {
    return problem('unexpected');
  }
  // Only here is the connection to blame: nothing came back at all.
  if (error.status === 0) {
    return problem('noAnswer');
  }
  const body = error.error as { code?: unknown; errors?: unknown } | null;
  const code = body?.code;
  if (typeof code !== 'string') {
    // No code: the answer is not from the backend, for example nginx's 502.
    return problem(error.status >= 500 ? 'unavailable' : 'unexpected');
  }
  if (!CODES.has(code)) {
    return problem('unexpected');
  }
  return {
    // The database may have been lost after it saved.
    ...problem(code, code === 'internal_error' || code === 'database_unavailable'),
    code,
    fields: fieldErrors(body?.errors),
  };
}

/**
 * Whether to ask for a reload after a refused save: what was refused is no field of the form, as
 * when the page is older than the server. `unmatched` are the faults that no field stands for.
 */
export function asksForReload(problem: Problem, unmatched = problem.fields): boolean {
  if (problem.code !== 'validation_failed') {
    return problem.code === 'malformed_request';
  }
  // A full quiz is no field either, but stays full after a reload.
  return (
    !unmatched.length ||
    unmatched.some(({ pointer, kind }) => pointer !== '' || kind !== 'too_many')
  );
}

export function fieldErrorKey(kind: string): string {
  return `errors.field.${FIELD_CODES.has(kind) ? kind : 'invalid'}`;
}

function fieldErrors(errors: unknown): FieldError[] {
  if (!Array.isArray(errors)) {
    return [];
  }
  return errors.map((error) => ({
    pointer: String(error?.pointer ?? ''),
    kind: String(error?.code ?? 'invalid'),
    params: error?.params ?? {},
  }));
}
