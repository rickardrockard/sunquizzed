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
}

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

  questions(id: string): Observable<Question[]> {
    return this.http
      .get<{ questions: Question[] }>(`${URL}/${encodeURIComponent(id)}`, {
        params: { language: this.language() },
        timeout: REQUEST_TIMEOUT,
      })
      .pipe(map(({ questions }) => questions));
  }

  /** The host's own copy of the quiz. */
  copy(readyId: string): Observable<Quiz> {
    return this.http
      .post('/api/quizzes', { readyId, language: this.language() }, { timeout: REQUEST_TIMEOUT })
      .pipe(map(parseQuiz));
  }

  /** Opens a game of the quiz as it is, and takes the host to it. */
  play(readyId: string): Observable<void> {
    return this.http
      .post<{ pin: string; token: string }>(
        '/api/games',
        { readyId, language: this.language() },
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
