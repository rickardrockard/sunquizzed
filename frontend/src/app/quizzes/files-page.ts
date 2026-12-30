import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AccountGuard } from '../account/account-guard';
import { LoginLink } from '../account/login-link';
import { LoginPrompt } from '../account/login-prompt';
import { LoadError } from '../api/load-error';
import { Problem, toProblem } from '../api/problem';
import { focusIsElsewhere } from '../focus';
import { Icon } from '../ui/icon';
import { Shell } from '../ui/shell';
import { MediaApi, MediaFile, formatBytes } from './media/media-api';
import { MediaPreview } from './media/media-preview';
import { useQuizTexts } from './texts';

/** The files the host has uploaded: which quizzes use them, and deleting the others. */
@Component({
  selector: 'app-files-page',
  imports: [
    AccountGuard,
    Icon,
    LoadError,
    LoginLink,
    LoginPrompt,
    MediaPreview,
    RouterLink,
    Shell,
    TranslatePipe,
  ],
  template: `
    <app-account-guard (back)="library.reload()" (unsure)="library.reload()">
      <app-shell>
        <a shellTop class="button quiet" routerLink="/quizzes">
          <app-icon name="back" />{{ 'quiz.back' | translate }}
        </a>

        <ng-container shellStatus>
          @if (pending()) {
            <span>{{ 'files.deleting' | translate }}</span>
          } @else if (library.isLoading()) {
            <span>{{ 'files.loading' | translate }}</span>
          } @else if (deleted(); as name) {
            <app-icon name="check" /><span>{{ 'files.deleted' | translate: { name } }}</span>
          }
        </ng-container>

        <h1 tabindex="-1">{{ 'files.title' | translate }}</h1>

        @if (needsLogin()) {
          <app-login-prompt />
        } @else if (library.error(); as error) {
          <app-load-error role="alert" [error]="error" (retry)="library.reload()" />
        } @else if (library.hasValue()) {
          @let list = library.value();
          <div class="stack tight">
            @if (list.ownUsed !== undefined && list.ownMax !== undefined) {
              <p class="strong">
                {{ 'files.own' | translate: { used: size(list.ownUsed), max: size(list.ownMax) } }}
              </p>
            }
            <p>{{ 'files.used' | translate: { used: size(list.used), max: size(list.max) } }}</p>
          </div>
          <ul class="stack">
            @for (file of list.files; track file.file) {
              <li class="card stack tight" [attr.data-file]="file.file">
                <div class="file">
                  <div class="preview">
                    <app-media-preview [file]="file.file" preload="none" />
                  </div>
                  <div class="stack tight about">
                    <h2 class="verbatim" tabindex="-1">{{ file.name }}</h2>
                    <p class="soft small">{{ size(file.bytes) }}</p>
                  </div>
                </div>
                @if (file.quizzes.length) {
                  <div>
                    <p class="small strong">{{ 'files.usedBy' | translate }}</p>
                    <ul>
                      @for (quiz of file.quizzes; track quiz.id) {
                        <li>
                          <a class="quiz" [routerLink]="['/quizzes', quiz.id]">{{ quiz.title }}</a>
                        </li>
                      }
                    </ul>
                  </div>
                } @else if (!file.inUse) {
                  <p class="tag"><app-icon name="alert" />{{ 'files.unused' | translate }}</p>
                }

                @if (asked() === file.file) {
                  <div
                    class="stack tight"
                    role="group"
                    [attr.aria-labelledby]="'deleting-' + file.file"
                    (keydown.escape)="keep(file)"
                  >
                    <p class="strong" [id]="'deleting-' + file.file">
                      {{ 'files.confirm' | translate: { name: file.name } }}
                    </p>
                    @if (problem(); as problem) {
                      <div class="banner error" role="alert">
                        <app-icon name="alert" />
                        <div class="stack tight">
                          <p>{{ problem.key | translate }}</p>
                          @if (problem.code === 'login_required') {
                            <a class="button" appLogin [newTab]="true">
                              {{ 'account.logInNewTab' | translate }}
                            </a>
                          }
                        </div>
                      </div>
                    }
                    <div class="row">
                      <button
                        type="button"
                        class="button"
                        [id]="'keep-' + file.file"
                        [attr.aria-disabled]="pending()"
                        (click)="keep(file)"
                      >
                        {{ 'editor.cancel' | translate }}
                      </button>
                      <button
                        type="button"
                        class="button"
                        [attr.aria-disabled]="pending()"
                        (click)="delete(file)"
                      >
                        <app-icon name="trash" />{{ 'files.confirmDelete' | translate }}
                      </button>
                    </div>
                  </div>
                } @else {
                  <div class="row">
                    <button
                      type="button"
                      class="button"
                      [id]="'delete-' + file.file"
                      [attr.aria-label]="'files.deleteNamed' | translate: { name: file.name }"
                      [attr.aria-describedby]="file.inUse ? 'why-' + file.file : null"
                      [attr.aria-disabled]="file.inUse || pending()"
                      (click)="ask(file)"
                    >
                      <app-icon name="trash" />{{ 'editor.delete' | translate }}
                    </button>
                  </div>
                  @if (file.inUse) {
                    <p class="soft small" [id]="'why-' + file.file">
                      {{ (file.quizzes.length ? 'files.inUse' : 'files.inUseByGame') | translate }}
                    </p>
                  }
                }
              </li>
            } @empty {
              <li class="card stack center">
                <p class="strong">{{ 'files.empty' | translate }}</p>
                <p class="soft">{{ 'files.emptyHint' | translate }}</p>
              </li>
            }
          </ul>
        }
      </app-shell>
    </app-account-guard>
  `,
  styles: `
    .file {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
    }
    .preview {
      flex: 0 1 12rem;
      height: 7rem;
    }
    .about {
      flex: 1 1 10rem;
      min-width: 0;
    }
    h2 {
      font-family: var(--font-body);
    }
    .quiz {
      display: inline-flex;
      align-items: center;
      min-height: var(--size-target);
    }
    .tag {
      display: flex;
      gap: var(--space-2);
      align-items: center;
      font-weight: var(--font-weight-strong);
    }
  `,
})
export class FilesPage {
  private readonly api = inject(MediaApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly language = inject(TranslateService).currentLang;

  protected readonly library = this.api.list();
  protected readonly needsLogin = computed(() => {
    const error = this.library.error();
    return !!error && toProblem(error).code === 'login_required';
  });
  /** The file the host is asked about deleting. */
  protected readonly asked = signal<string | null>(null);
  protected readonly pending = signal(false);
  protected readonly problem = signal<Problem | null>(null);
  protected readonly deleted = signal<string | null>(null);

  constructor() {
    useQuizTexts();
  }

  protected size(bytes: number): string {
    return formatBytes(bytes, this.language() ?? 'en');
  }

  protected ask(file: MediaFile): void {
    if (file.inUse || this.pending()) {
      return;
    }
    this.problem.set(null);
    this.deleted.set(null);
    this.asked.set(file.file);
    this.focus(`#${CSS.escape(`keep-${file.file}`)}`);
  }

  protected keep(file: MediaFile): void {
    if (this.pending()) {
      return;
    }
    this.asked.set(null);
    this.focus(`#${CSS.escape(`delete-${file.file}`)}`);
  }

  protected delete({ file, name, bytes }: MediaFile): void {
    if (this.pending()) {
      return;
    }
    this.pending.set(true);
    this.problem.set(null);
    this.api
      .delete(file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          const item = this.host.nativeElement.querySelector(`[data-file="${CSS.escape(file)}"]`);
          const move = !focusIsElsewhere(item);
          const list = this.library.value()!;
          const place = list.files.findIndex((other) => other.file === file);
          const files = list.files.filter((other) => other.file !== file);
          const less = (used: number) => Math.max(0, used - bytes);
          const ownUsed = list.ownUsed === undefined ? undefined : less(list.ownUsed);
          this.library.set({ ...list, files, used: less(list.used), ownUsed });
          this.pending.set(false);
          this.asked.set(null);
          this.deleted.set(name);
          // On to the file that took its place.
          if (move) {
            const next = files[Math.min(place, files.length - 1)];
            this.focus(next ? `[data-file="${CSS.escape(next.file)}"] h2` : 'h1');
          }
        },
        error: (error: unknown) => {
          this.pending.set(false);
          // Taken into use since the list was fetched: the new list says by what.
          if ((error as { error?: { code?: unknown } }).error?.code === 'media_in_use') {
            this.asked.set(null);
            this.library.reload();
            this.focus(`[data-file="${CSS.escape(file)}"] h2`);
          } else {
            this.problem.set(toProblem(error));
          }
        },
      });
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
