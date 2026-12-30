import { HttpClient, httpResource } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import { GameTokens } from '../game/game-tokens';
import { Question, Quiz, parseQuiz } from './quiz-api';

export interface ReadyQuiz {
  id: string;
  title: string;
  questionCount: number;
  /** How many are to be named, with the small island countries. */
  parts: number;
  /** Missing if the quiz has none of them. */
  partsWithoutSmallIslands?: number;
}

/** Sent only to leave them out: the server has them if not told. */
const leftOut = (smallIslands: boolean): Record<string, boolean> =>
  smallIslands ? {} : { smallIslands: false };

const URL = '/api/ready-quizzes';

/** The quizzes that come with the app (docs/contracts/studio.md), in the app's language. */
@Service()
export class ReadyApi {
  private readonly http = inject(HttpClient);
  private readonly translate = inject(TranslateService);
  private readonly tokens = inject(GameTokens);
  private readonly router = inject(Router);

  private language(): string {
    return this.translate.currentLang() === 'sv' ? 'sv' : 'en';
  }

  /** Call from an injection context; fetches again when the language changes. */
  list() {
    return httpResource<ReadyQuiz[]>(
      () => ({ url: URL, params: { language: this.language() }, timeout: REQUEST_TIMEOUT }),
      { parse: (body) => (body as { quizzes: ReadyQuiz[] }).quizzes },
    );
  }

  questions(id: string, smallIslands: boolean): Observable<Question[]> {
    return this.http
      .get<{ questions: Question[] }>(`${URL}/${encodeURIComponent(id)}`, {
        params: { language: this.language(), ...leftOut(smallIslands) },
        timeout: REQUEST_TIMEOUT,
      })
      .pipe(map(({ questions }) => questions));
  }

  /** The host's own copy of the quiz. */
  copy(readyId: string, smallIslands: boolean): Observable<Quiz> {
    const body = { readyId, language: this.language(), ...leftOut(smallIslands) };
    return this.http.post('/api/quizzes', body, { timeout: REQUEST_TIMEOUT }).pipe(map(parseQuiz));
  }

  /** Opens a game of the quiz as it is, and takes the host to it. */
  play(readyId: string, smallIslands: boolean): Observable<void> {
    return this.http
      .post<{ pin: string; token: string }>(
        '/api/games',
        { readyId, language: this.language(), ...leftOut(smallIslands) },
        { timeout: REQUEST_TIMEOUT },
      )
      .pipe(
        map(({ pin, token }) => {
          this.tokens.set('host', pin, token);
          void this.router.navigate(['/host', pin]);
        }),
      );
  }
}
