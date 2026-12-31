import { HttpErrorResponse } from '@angular/common/http';
import en from '../../../public/i18n/en.json';
import { toProblem } from './problem';

/** The codes of "Errors" in docs/architecture.md, field codes left out. */
const CODES = [
  'validation_failed',
  'malformed_request',
  'not_allowed',
  'player_removed',
  'quiz_not_found',
  'question_not_found',
  'not_found',
  'game_not_found',
  'quiz_changed',
  'no_players',
  'quiz_not_playable',
  'nickname_taken',
  'game_full',
  'game_finished',
  'game_moved_on',
  'question_closed',
  'already_answered',
  'not_playing',
  'method_not_allowed',
  'too_many_attempts',
  'internal_error',
  'database_unavailable',
  'question_too_large',
  'quiz_too_large',
  'server_full',
  'too_many_joins',
  'request_too_large',
  'server_busy',
];

describe('toProblem', () => {
  it.each(CODES)('has a message of its own for %s', (code) => {
    const problem = toProblem(new HttpErrorResponse({ status: 400, error: { code } }));

    expect(problem.key).toBe(`errors.${code}`);
    expect((en.errors as Record<string, unknown>)[code]).toEqual(expect.any(String));
  });
});
