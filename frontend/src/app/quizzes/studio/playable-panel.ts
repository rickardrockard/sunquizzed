import {
  Component,
  Injectable,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PartsPlayer } from '../../game/media/parts-player';
import { LoginLink } from '../../account/login-link';
import { Icon } from '../../ui/icon';
import { Limits, MediaApi, MediaFile, formatBytes } from '../media/media-api';
import { Upload, UploadFault, faultParams } from '../media/upload';
import { MAX_PLAYED_PARTS, Model, WrittenPart, blocks, playedParts } from './model';
import { StepSelect } from './step-select';
import { StudioLink } from './studio-link';
import { LATEST, SHORTEST, formatTime, parseTime } from './times';
import { Help } from '../../help/help';

/** How long a new part is, and how much one press moves an end of one, in seconds. */
const NEW_PART = 10;
const NUDGE = 0.1;

const tenth = (seconds: number) => Math.round(seconds * 10) / 10;

/** The host's own files, asked for once for all the sounds and videos of a question. */
@Injectable()
export class StudioFiles {
  readonly list = inject(MediaApi).list();
}

/** A sound or video of the question: its file, and the parts of it that are played. */
@Component({
  selector: 'app-studio-playable',
  imports: [Help, Icon, LoginLink, PartsPlayer, StepSelect, StudioLink, TranslatePipe],
  templateUrl: './playable-panel.html',
  styleUrl: './playable-panel.css',
})
export class StudioPlayable {
  readonly design = model.required<Model>();
  readonly blockId = input.required<string>();
  readonly upload = input<Upload>();
  /** Whether the quiz plays sound and video on the players' phones. */
  readonly onPhones = input(false);
  /** How many steps the clues have. */
  readonly steps = input(1);
  /** A file is to be chosen among the host's own. */
  readonly own = output();
  /** A file of the device, to upload. A third way, a link, is to stand beside these two. */
  readonly chosen = output<{ file: File; limits?: Limits }>();
  readonly measured = output<{ file: string; seconds: number }>();
  /** A file that is among the host's own already, for the block: what a link gives. */
  readonly fetched = output<MediaFile>();

  private readonly library = inject(StudioFiles).list;
  private readonly language = inject(TranslateService).currentLang;
  private readonly player = viewChild(PartsPlayer);

  protected readonly block = computed(() =>
    blocks(this.design()).find((block) => block.id === this.blockId())!,
  );
  protected readonly parts = computed(() => this.block().parts ?? []);
  protected readonly state = computed(() => this.upload()?.state());

  protected faultParams(fault: UploadFault) {
    return faultParams(fault, this.language() ?? 'en');
  }
  private readonly file = computed(() => this.block().file);
  protected readonly video = computed(() => this.block().kind === 'video' && !!this.file());
  private readonly known = computed(() =>
    this.library.hasValue()
      ? this.library.value().files.find(({ file }) => file === this.file())
      : undefined,
  );
  protected readonly name = computed(() => this.known()?.name ?? '');
  protected readonly size = computed(() => {
    const bytes = this.known()?.bytes;
    return bytes === undefined ? null : formatBytes(bytes, this.language() ?? 'en');
  });
  /** Whether the server takes links, which is where the third way comes. */
  protected readonly links = computed(
    () => this.library.hasValue() && !!this.library.value().links,
  );
  protected readonly mp3 = computed(() => this.file().endsWith('.mp3'));
  protected readonly most = MAX_PLAYED_PARTS;
  private readonly step = computed(() =>
    new Intl.NumberFormat(this.language() ?? 'en').format(NUDGE),
  );
  protected readonly less = computed(() => `−${this.step()}`);
  protected readonly more = computed(() => `+${this.step()}`);

  constructor() {
    effect(() => {
      // The length is asked for; nothing more is fetched before the host plays it.
      const player = this.player();
      if (player && this.file()) {
        untracked(() => player.load());
      }
    });
    // A file that was uploaded just now is not in the list yet.
    const asked = new Set<string>();
    effect(() => {
      const file = this.file();
      if (file && this.library.hasValue() && !this.known() && !asked.has(file)) {
        asked.add(file);
        untracked(() => this.library.reload());
      }
    });
  }

  protected time(seconds: number | null): string {
    return seconds === null ? '–' : formatTime(seconds, this.language() ?? 'en');
  }

  /** While listening a tenth is exact enough. */
  protected clock(seconds: number | null): string {
    return this.time(seconds === null ? null : tenth(seconds));
  }

  protected firstStep(): number {
    return this.block().step ?? 1;
  }

  protected bad(part: WrittenPart): boolean {
    return playedParts({ ...this.block(), parts: [part] }).length === 0;
  }

  protected fromDevice(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      this.give(file);
    }
  }

  protected give(file: File): void {
    const limits = this.library.hasValue() ? this.library.value().limits : undefined;
    this.chosen.emit({ file, limits });
  }

  protected drop(event: DragEvent): void {
    event.preventDefault();
    const file = event.dataTransfer?.files[0];
    if (file && /^(audio|video)\//.test(file.type)) {
      this.give(file);
    }
  }

  protected toggle(player: PartsPlayer): void {
    if (player.playing()) {
      player.stop();
    } else {
      void player.play(null, player.done() ? 0 : player.time());
    }
  }

  protected playAll(player: PartsPlayer): void {
    if (player.playing()) {
      player.stop();
    } else {
      void player.play(playedParts(this.block()));
    }
  }

  protected playPart(player: PartsPlayer, part: WrittenPart): void {
    void player.play(playedParts({ ...this.block(), parts: [part] }));
  }

  /** From where the host is listening, and after the last part's clue. */
  protected addPart(): void {
    if (this.parts().length >= this.most) {
      return;
    }
    const length = this.player()?.duration() ?? LATEST;
    const at = this.player()?.time() ?? 0;
    const from = at < length - SHORTEST ? tenth(at) : 0;
    const last = this.parts().at(-1);
    const step = !this.design().clues
      ? undefined
      : last
        ? Math.min(8, (last.step ?? this.firstStep()) + 1)
        : undefined;
    this.changeParts((parts) =>
      parts.push({
        from: this.time(from),
        to: this.time(Math.min(tenth(length), from + NEW_PART)),
        ...(step ? { step } : {}),
      }),
    );
  }

  /** "Start here" and "End here": the time being heard. The other end gives way if it must. */
  protected here(index: number, end: 'from' | 'to'): void {
    const at = tenth(this.player()?.time() ?? 0);
    const length = this.player()?.duration() ?? LATEST;
    this.changeParts((parts) => {
      const part = parts[index];
      const from = parseTime(part.from) ?? 0;
      const to = parseTime(part.to) ?? from + NEW_PART;
      const long = Math.max(SHORTEST, to - from);
      part[end] = this.time(at);
      if (end === 'from' && to - at < SHORTEST) {
        part.to = this.time(Math.min(tenth(length), at + long));
      } else if (end === 'to' && at - from < SHORTEST) {
        part.from = this.time(Math.max(0, at - long));
      }
    });
  }

  protected nudge(index: number, end: 'from' | 'to', way: -1 | 1): void {
    this.changeParts((parts) => {
      const at = parseTime(parts[index][end]) ?? 0;
      parts[index][end] = this.time(Math.max(0, Math.min(LATEST, at + way * NUDGE)));
    });
  }

  protected write(index: number, end: 'from' | 'to', event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.changeParts((parts) => (parts[index][end] = text));
  }

  protected setStep(index: number, step: number): void {
    this.changeParts((parts) => (parts[index].step = step));
  }

  protected moveUp(index: number): void {
    if (index > 0) {
      this.move(index, index - 1);
    }
  }

  protected moveDown(index: number): void {
    if (index < this.parts().length - 1) {
      this.move(index, index + 1);
    }
  }

  /** If no other part comes with its clue, the later ones come a clue earlier. */
  protected removePart(index: number): void {
    const first = this.firstStep();
    this.changeParts((parts) => {
      const [gone] = parts.splice(index, 1);
      const step = gone.step ?? first;
      if (parts.every((part) => (part.step ?? first) !== step)) {
        for (const part of parts.filter((part) => (part.step ?? first) > step)) {
          part.step = part.step! - 1;
        }
      }
    });
  }

  /** The clues stay in their order: the part takes the clue of the place that it comes to. */
  private move(from: number, to: number): void {
    this.changeParts((parts) => {
      const steps = parts.map((part) => part.step);
      parts.splice(to, 0, ...parts.splice(from, 1));
      parts.forEach((part, at) => {
        if (steps[at] === undefined) {
          delete part.step;
        } else {
          part.step = steps[at];
        }
      });
    });
  }

  private changeParts(edit: (parts: WrittenPart[]) => unknown): void {
    const design = structuredClone(this.design());
    const block = blocks(design).find((block) => block.id === this.blockId())!;
    const parts = block.parts ?? [];
    edit(parts);
    if (parts.length) {
      block.parts = parts;
    } else {
      delete block.parts;
    }
    this.design.set(design);
  }
}
