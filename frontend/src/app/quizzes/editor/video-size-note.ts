import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { MediaApi, formatBytes, kindOf } from '../media/media-api';
import { Question } from '../quiz-api';

/** The files of the videos that the questions hold, each once. */
export function videosOf(questions: readonly Question[]): string[] {
  const files = questions.flatMap((question) =>
    (question.design?.rows.flat().flatMap((area) => area.blocks) ?? question.content ?? []).map(
      (block) => (block as { file?: unknown }).file,
    ),
  );
  return [
    ...new Set(
      files.filter((file) => typeof file === 'string' && file && kindOf(file) === 'video'),
    ),
  ] as string[];
}

/** What playing on phones costs: a video is large, and each phone fetches it for itself. */
@Component({
  selector: 'app-video-size-note',
  imports: [Icon, TranslatePipe],
  template: `@if (size(); as size) {
    <p class="banner">
      <app-icon name="alert" /><span>{{ 'editor.videoSize' | translate: { size } }}</span>
    </p>
  }`,
})
export class VideoSizeNote {
  readonly files = input.required<string[]>();
  private readonly library = inject(MediaApi).list();
  private readonly language = inject(TranslateService).currentLang;
  protected readonly size = computed(() => {
    if (!this.library.hasValue()) {
      return null;
    }
    const bytes = this.library
      .value()
      .files.filter(({ file }) => this.files().includes(file))
      .reduce((sum, file) => sum + file.bytes, 0);
    return bytes ? formatBytes(bytes, this.language() ?? 'en') : null;
  });
}
