import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FieldTree, validate } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { LoginLink } from '../../account/login-link';
import { Icon } from '../../ui/icon';
import { FilePicker } from '../media/file-picker';
import { MediaApi, MediaFile, formatBytes } from '../media/media-api';
import { MediaPreview } from '../media/media-preview';
import { UploadFault, Uploads } from '../media/upload';
import { ContentBlock } from './block';
import { FieldErrors } from './field-errors';

export interface MediaValue {
  /** The server's name of the file, or empty before one is chosen. */
  file: string;
}

/**
 * The picture, sound or video of a question. What depends on the upload or the file is shown in a
 * box of one size, above the buttons, so that nothing moves under a finger when it changes.
 */
@Component({
  selector: 'app-media-content',
  imports: [FieldErrors, FilePicker, Icon, LoginLink, MediaPreview, TranslatePipe],
  template: `
    @let file = field().file().value();
    @let upload = this.upload();
    @let state = upload.state();
    <div class="field" role="group" [attr.aria-labelledby]="id() + '-label'">
      <p class="label" [id]="id() + '-label'">
        {{
          (part() === null ? 'editor.media.label' : 'editor.media.labelPart')
            | translate: { number: part() }
        }}
      </p>
      <div class="box">
        @if (state?.phase === 'failed') {
          <div class="banner error" role="alert">
            <app-icon name="alert" />
            <div class="stack tight">
              <p class="small">{{ state!.fault!.key | translate: faultParams(state!.fault!) }}</p>
              @if (state!.fault!.login) {
                <a class="button" appLogin [newTab]="true">
                  {{ 'account.logInNewTab' | translate }}
                </a>
              }
              @if (
                state!.fault!.key === 'editor.media.spaceFull' ||
                state!.fault!.key === 'errors.own_storage_full'
              ) {
                <a class="button" href="/files" target="_blank">
                  {{ 'editor.media.openFiles' | translate }}
                </a>
              }
              <div class="row">
                <button type="button" class="button" (click)="upload.retry()">
                  {{ 'errors.retry' | translate }}
                </button>
                <button type="button" class="button quiet" (click)="dismiss()">
                  {{ 'editor.media.dismiss' | translate }}
                </button>
              </div>
            </div>
          </div>
        } @else if (state) {
          <div class="stack tight progress">
            <p class="verbatim">{{ state.file.name }}</p>
            @if (state.phase === 'sending') {
              <progress
                max="100"
                [value]="state.percent"
                [attr.aria-label]="'editor.media.uploading' | translate"
              ></progress>
              <p>{{ 'editor.media.percent' | translate: { percent: state.percent } }}</p>
            } @else {
              <progress [attr.aria-label]="'editor.media.uploading' | translate"></progress>
              <p>{{ waitingKey() | translate }}</p>
            }
            <button type="button" class="button" (click)="dismiss()">
              {{ 'editor.media.cancelUpload' | translate }}
            </button>
          </div>
        } @else if (file) {
          <div class="shown">
            <div class="preview">
              <app-media-preview [file]="file" />
            </div>
            <p class="soft small name">{{ name() }}</p>
          </div>
        } @else {
          <p class="soft">{{ 'editor.media.none' | translate }}</p>
        }
      </div>

      <div class="buttons">
        <button
          type="button"
          class="button"
          [id]="id()"
          [attr.aria-disabled]="upload.busy()"
          [attr.aria-invalid]="errors().length > 0"
          [attr.aria-describedby]="
            errors().length ? id() + '-help ' + id() + '-error' : id() + '-help'
          "
          (click)="browse()"
        >
          <app-icon name="plus" />{{
            (file ? 'editor.media.replace' : 'editor.media.upload') | translate
          }}
        </button>
        <button
          #chooser
          type="button"
          class="button"
          [attr.aria-disabled]="upload.busy()"
          (click)="openPicker()"
        >
          {{ 'editor.media.choose' | translate }}
        </button>
      </div>
      <input
        #picker
        hidden
        type="file"
        accept="image/*,audio/*,video/*"
        [id]="id() + '-input'"
        (change)="chosen($event)"
      />
      <p class="soft small" [id]="id() + '-help'">
        {{ 'editor.media.help' | translate: limits() }}
      </p>
      <app-field-errors [errors]="otherErrors()" [errorId]="id() + '-error'" />
      @if (ownError(); as key) {
        <p class="field-error" role="alert" [id]="id() + '-error'">
          <app-icon name="alert" /><span>{{ key | translate }}</span>
        </p>
      }
      <p class="visually-hidden" role="status">
        @if (upload.busy()) {
          {{ 'editor.media.uploading' | translate }}
        } @else if (uploaded()) {
          {{ 'editor.media.uploaded' | translate }}
        }
      </p>
    </div>
    @if (picking()) {
      <app-file-picker (picked)="use($event)" (closed)="picking.set(false)" />
    }
  `,
  styles: `
    .box {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: safe center;
      height: 17rem;
      overflow-y: auto;
      border: var(--border-width) dashed var(--color-line);
      border-radius: var(--radius-medium);
      padding: var(--space-2);
      text-align: center;
    }
    .box > .banner {
      width: 100%;
      text-align: start;
    }
    /* A narrow screen needs more lines for what went wrong, and all the width. */
    @media (max-width: 24rem) {
      .box {
        height: 22rem;
      }
      .box > .banner > app-icon {
        display: none;
      }
    }
    .progress {
      align-items: center;
      width: 100%;
    }
    progress {
      width: min(20rem, 100%);
      accent-color: var(--color-accent);
    }
    .shown {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
    }
    .preview {
      flex: 1;
      min-height: 0;
    }
    .name {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      min-height: 1lh;
    }
    .buttons {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(13rem, 100%), 1fr));
      gap: var(--space-2);
    }
  `,
})
export class MediaContentEditor {
  readonly field = input.required<FieldTree<MediaValue>>();
  readonly submitted = input.required<boolean>();
  readonly idPrefix = input.required<string>();
  /** Which file this is, from 1; null when the question has only one. */
  readonly part = input.required<number | null>();
  /** Its place among the content blocks. */
  readonly slot = input.required<number>();

  private readonly uploads = inject(Uploads);
  protected readonly upload = computed(() => this.uploads.of(this.slot()));
  /** For the limits, and the names of the files. */
  private readonly library = inject(MediaApi).list();
  private readonly language = inject(TranslateService).currentLang;
  private readonly fileInput = viewChild.required<ElementRef<HTMLInputElement>>('picker');
  private readonly chooser = viewChild.required<ElementRef<HTMLButtonElement>>('chooser');
  protected readonly picking = signal(false);
  /** Taken into this question since it was opened, so with names the list may not have. */
  private readonly taken = signal<MediaFile | null>(null);

  protected readonly id = computed(() => `${this.idPrefix()}-file`);
  protected readonly errors = computed(() => {
    const state = this.field().file();
    return this.submitted() || state.dirty() ? state.errors() : [];
  });
  /** The two faults that have a text of their own here. */
  protected readonly ownError = computed(() => {
    const kind = this.errors()[0]?.kind;
    return kind === 'required'
      ? this.upload().busy()
        ? null
        : 'editor.media.required'
      : kind === 'unknown'
        ? 'editor.media.gone'
        : null;
  });
  protected readonly otherErrors = computed(() =>
    this.ownError() || this.errors()[0]?.kind === 'required' ? [] : this.errors(),
  );
  protected readonly uploaded = computed(
    () => this.taken() !== null && this.taken()!.file === this.field().file().value(),
  );
  protected readonly name = computed(() => {
    const file = this.field().file().value();
    const taken = this.taken();
    if (taken?.file === file) {
      return taken.name;
    }
    const listed = this.library.hasValue() ? this.library.value().files : [];
    return listed.find((other) => other.file === file)?.name ?? '';
  });
  protected readonly waitingKey = computed(() =>
    this.upload().state()?.phase === 'shrinking'
      ? 'editor.media.shrinking'
      : 'editor.media.checking',
  );
  /** The limits for the help text; a dash until the server has said them. */
  protected readonly limits = computed(() => {
    const limits = this.library.hasValue() ? this.library.value().limits : null;
    const size = (bytes: number | undefined) =>
      bytes === undefined ? '–' : formatBytes(bytes, this.language() ?? 'en');
    return { sound: size(limits?.sound), video: size(limits?.video) };
  });

  constructor() {
    effect(() => {
      const file = this.upload().result();
      if (file) {
        untracked(() => {
          this.upload().reset();
          this.take(file);
        });
      }
    });
  }

  protected faultParams({ size, limit }: UploadFault) {
    const language = this.language() ?? 'en';
    return {
      size: formatBytes(size ?? 0, language),
      limit: formatBytes(limit ?? 0, language),
    };
  }

  protected browse(): void {
    if (!this.upload().busy()) {
      this.fileInput().nativeElement.click();
    }
  }

  protected chosen(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // So that the same file can be chosen again.
    input.value = '';
    if (file) {
      this.upload().start(file, this.library.hasValue() ? this.library.value().limits : undefined);
    }
  }

  protected openPicker(): void {
    if (!this.upload().busy()) {
      // The form keeps a press from moving the focus: the dialog gives it back here.
      this.chooser().nativeElement.focus();
      this.picking.set(true);
    }
  }

  protected use(file: MediaFile): void {
    this.upload().reset();
    this.take(file);
  }

  protected dismiss(): void {
    this.upload().reset();
    // The button that was pressed is gone.
    this.chooser().nativeElement.parentElement!.querySelector('button')!.focus();
  }

  private take(file: MediaFile): void {
    this.taken.set(file);
    const state = this.field().file();
    state.value.set(file.file);
    state.markAsDirty();
  }
}

export const mediaContent: ContentBlock<MediaValue> = {
  editor: MediaContentEditor,
  empty: () => ({ file: '' }),
  read: (value) => ({ file: (value as MediaValue | null | undefined)?.file ?? '' }),
  // The server adds the size of a picture itself.
  write: ({ file }) => ({ file }),
  schema(path, refused) {
    validate(path.file, ({ value }) => (value() ? refused('file') : { kind: 'required' }));
  },
  faultKey: (pointer) => (pointer === '' || pointer === '/file' ? 'file' : null),
  valueOf: ({ file }) => file,
  describe: () => '',
  file: ({ file }) => file || null,
};
