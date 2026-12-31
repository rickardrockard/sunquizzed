import { Component, computed, inject, input, output, viewChild } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { LoadError } from '../../api/load-error';
import { Dialog } from '../../ui/dialog';
import { MediaApi, MediaFile, formatBytes, kindOf } from './media-api';
import { MediaPreview } from './media-preview';

/** The host's own files, to choose one of for a question. */
@Component({
  selector: 'app-file-picker',
  imports: [Dialog, LoadError, MediaPreview, TranslatePipe],
  template: `
    <!-- Escape closes the dialog, and must not reach the question behind it. -->
    <app-dialog
      labelledBy="picker-heading"
      [tall]="true"
      (closed)="closed.emit()"
      (keydown.escape)="$event.stopPropagation()"
    >
      <h2 id="picker-heading">
        {{
          (forPicture()
            ? 'studio.choosePicture'
            : forPlaying()
              ? 'studio.playable.choose'
              : 'editor.media.choose'
          ) | translate
        }}
      </h2>
      @if (forPicture()) {
        <div class="row">
          <button type="button" class="button primary" (click)="device.click()">
            {{ 'studio.fromDevice' | translate }}
          </button>
          <span class="soft">{{ 'studio.orOwn' | translate }}</span>
          <input #device hidden type="file" accept="image/*" (change)="fromDevice($event)" />
        </div>
      }
      <div class="list">
        @if (library.error(); as error) {
          <app-load-error role="alert" [error]="error" (retry)="library.reload()" />
        } @else if (library.hasValue()) {
          <ul class="stack">
            @for (file of files(); track file.file) {
              <li>
                <div class="preview">
                  <app-media-preview [file]="file.file" preload="none" />
                </div>
                <p class="name">
                  {{ file.name }} <span class="soft small">{{ size(file) }}</span>
                </p>
                <button
                  type="button"
                  class="button"
                  [attr.aria-label]="'editor.media.useNamed' | translate: { name: file.name }"
                  (click)="pick(file)"
                >
                  {{ 'editor.media.use' | translate }}
                </button>
              </li>
            } @empty {
              <li>{{ 'editor.media.noFiles' | translate }}</li>
            }
          </ul>
        } @else {
          <p role="status">{{ 'editor.media.loadingFiles' | translate }}</p>
        }
      </div>
      <div class="row end">
        <button type="button" class="button" data-first-focus (click)="close()">
          {{ 'editor.cancel' | translate }}
        </button>
      </div>
    </app-dialog>
  `,
  styles: `
    .list {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: var(--space-1);
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }
    .preview {
      width: 9rem;
      max-width: 100%;
      height: 5rem;
    }
    .name {
      flex: 1 1 8rem;
      min-width: 0;
    }
  `,
})
export class FilePicker {
  /** For a picture: only pictures are listed, and one can also be taken from the device. */
  readonly forPicture = input(false);
  /** For sound and video: pictures are left out. */
  readonly forPlaying = input(false);
  /** A file of the device, not yet uploaded. */
  readonly chosen = output<File>();
  readonly picked = output<MediaFile>();
  readonly closed = output();
  protected readonly library = inject(MediaApi).list();
  private readonly dialog = viewChild.required(Dialog);
  private readonly language = inject(TranslateService).currentLang;
  protected readonly files = computed(() => {
    const files = this.library.hasValue() ? this.library.value().files : [];
    if (this.forPlaying()) {
      return files.filter(({ file }) => kindOf(file) !== 'image');
    }
    return this.forPicture() ? files.filter(({ file }) => kindOf(file) === 'image') : files;
  });

  protected fromDevice(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.chosen.emit(file);
      this.close();
    }
  }

  protected size({ bytes }: MediaFile): string {
    return formatBytes(bytes, this.language() ?? 'en');
  }

  protected pick(file: MediaFile): void {
    this.picked.emit(file);
    this.close();
  }

  protected close(): void {
    this.dialog().close();
  }
}
