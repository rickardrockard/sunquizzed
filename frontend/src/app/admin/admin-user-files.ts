import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { MediaFile, formatBytes } from '../quizzes/media/media-api';
import { MediaPreview } from '../quizzes/media/media-preview';
import { Icon } from '../ui/icon';
import { AdminApi, AdminProblem, adminProblem } from './admin-api';
import { AdminPanel } from './admin-panel';
import { Confirm } from './confirm';

/** A user's files: what they take and what uses them. One that is not in use can be deleted. */
@Component({
  selector: 'app-admin-user-files',
  imports: [Confirm, Icon, MediaPreview, TranslatePipe],
  template: `
    <ul class="stack tight">
      @for (file of files(); track file.file) {
        @let gone = deleted().has(file.file);
        <li class="stack tight" [attr.data-file]="file.file">
          <div class="file">
            <div class="preview" [class.unseen]="gone">
              <app-media-preview [file]="file.file" preload="none" />
            </div>
            <div class="about">
              <p class="verbatim strong">{{ file.name }}</p>
              <p class="soft small">{{ size(file.bytes) }}</p>
            </div>
          </div>
          <!-- Keeps its room when the file is gone, so that the next one does not move up. -->
          <div [class.unseen]="gone">
            @if (file.quizzes.length) {
              <p class="small">
                <span class="strong">{{ 'files.usedBy' | translate }}:</span>
                @for (quiz of file.quizzes; track quiz.id; let last = $last) {
                  &ngsp;<span class="verbatim">{{ quiz.title }}{{ last ? '' : ',' }}</span>
                }
              </p>
            } @else if (!file.inUse) {
              <p class="small strong">{{ 'files.unused' | translate }}</p>
            }
          </div>

          @if (asked() === file.file) {
            <div class="stack tight" role="group" [attr.aria-labelledby]="'deleting-' + file.file">
              <p class="strong" [id]="'deleting-' + file.file">
                {{ 'files.confirm' | translate: { name: file.name } }}
              </p>
              <app-confirm
                yes="files.confirmDelete"
                [busy]="busy()"
                (cancelled)="keep(file)"
                (confirmed)="remove(file)"
              />
              <p class="soft" role="status">
                @if (busy()) {
                  {{ 'admin.user.saving' | translate }}
                }
              </p>
              @if (problem(); as problem) {
                <div class="banner error" role="alert">
                  <app-icon name="alert" />
                  <div class="stack tight">
                    <p>{{ problem.key | translate }}</p>
                    @if (problem.outcomeUnknown) {
                      <p>{{ 'admin.errors.unknownOutcome' | translate }}</p>
                    }
                  </div>
                </div>
              }
            </div>
          } @else {
            <div class="actions">
              <div class="row" [class.unseen]="gone">
                <button
                  type="button"
                  class="button delete"
                  [attr.aria-label]="'files.deleteNamed' | translate: { name: file.name }"
                  [attr.aria-describedby]="file.inUse ? 'why-' + file.file : null"
                  [attr.aria-disabled]="file.inUse || busy()"
                  (click)="ask(file)"
                >
                  <app-icon name="trash" />{{ 'editor.delete' | translate }}
                </button>
              </div>
              @if (gone) {
                <p class="outcome" tabindex="-1">
                  <app-icon name="cross" />{{ 'admin.users.deleted' | translate }}
                </p>
              }
            </div>
            @if (file.inUse) {
              <p class="soft small" [class.unseen]="gone" [id]="'why-' + file.file">
                {{ (file.quizzes.length ? 'admin.file.inUse' : 'files.inUseByGame') | translate }}
              </p>
            }
          }
        </li>
      } @empty {
        <li class="soft none">{{ 'admin.user.noFiles' | translate }}</li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    li:not(.none) {
      padding: var(--space-3);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
    }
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
    .actions {
      position: relative;
    }
    .outcome {
      position: absolute;
      inset: 0 0 auto;
      display: flex;
      gap: var(--space-2);
      align-items: center;
      min-height: var(--size-target);
      font-weight: var(--font-weight-strong);
    }
    [role='status']:empty {
      position: absolute;
    }
  `,
})
export class AdminUserFiles {
  readonly files = input.required<MediaFile[]>();
  /** Those that are gone keep their place in the list. */
  readonly deleted = input.required<ReadonlySet<string>>();
  /** A deletion is under way. */
  readonly busy = model(false);
  readonly removed = output<string>();
  /** What is listed no longer holds. */
  readonly outdated = output();

  private readonly api = inject(AdminApi);
  private readonly panel = inject(AdminPanel);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly language = inject(TranslateService).currentLang;

  protected readonly asked = signal<string | null>(null);
  protected readonly problem = signal<AdminProblem | null>(null);

  protected size(bytes: number): string {
    return formatBytes(bytes, this.language() ?? 'en');
  }

  protected ask(file: MediaFile): void {
    if (file.inUse || this.busy()) {
      return;
    }
    this.problem.set(null);
    this.asked.set(file.file);
    this.focus(file.file, '.cancel');
  }

  protected keep({ file }: MediaFile): void {
    if (!this.busy()) {
      this.asked.set(null);
      this.focus(file, '.delete');
    }
  }

  protected remove({ file }: MediaFile): void {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.problem.set(null);
    this.api
      .deleteFile(file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.asked.set(null);
          this.removed.emit(file);
          this.focus(file, '.outcome');
        },
        error: (error: unknown) => {
          this.busy.set(false);
          // Taken into use since the list was fetched: the new one says by what.
          if (adminProblem(error).code === 'media_in_use') {
            this.asked.set(null);
            this.outdated.emit();
            this.focus(file, '.delete');
          } else if (!this.panel.left(error)) {
            this.problem.set(adminProblem(error));
          }
        },
      });
  }

  private focus(file: string, selector: string): void {
    const within = `[data-file="${CSS.escape(file)}"] ${selector}`;
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(within)?.focus(), {
      injector: this.injector,
    });
  }
}
