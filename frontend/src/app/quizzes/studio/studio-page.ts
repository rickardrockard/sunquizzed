import { Location } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  runInInjectionContext,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form, hidden, validate } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { AccountGuard } from '../../account/account-guard';
import { LoginLink } from '../../account/login-link';
import { LoginPrompt } from '../../account/login-prompt';
import { LoadError } from '../../api/load-error';
import { FieldError, Problem, asksForReload, fieldErrorKey, toProblem } from '../../api/problem';
import { Design, DesignBlock } from '../../game/design/design';
import { Timing } from '../../game/game-state';
import { Dialog } from '../../ui/dialog';
import { Icon } from '../../ui/icon';
import { LanguageChoice } from '../../ui/language-choice';
import { stepsOf } from './clues';
import { StudioClues } from './clues-card';
import { randomUuid } from '../../uuid';
import { FieldErrors } from '../blocks/field-errors';
import { numberFaults, wholeNumber } from '../blocks/validators';
import { TimingChoice, defaultPoints } from '../editor/timing-choice';
import { mediaKind } from '../../game/blocks/media';
import { playingSeconds } from '../../game/blocks/parts-player';
import { FilePicker } from '../media/file-picker';
import { Limits, MediaFile } from '../media/media-api';
import { Upload } from '../media/upload';
import { NewQuestion } from '../new-question';
import { DesignQuestionBody, Question, QuestionType, Quiz, QuizApi } from '../quiz-api';
import { useQuizTexts } from '../texts';
import { MAX_TYPE_NAME } from '../types/type-form';
import { StudioAreas } from './areas';
import {
  Expand,
  Model,
  areas,
  askedMaps,
  blocks,
  canOpen,
  emptyModel,
  fields,
  fromDesign,
  lines,
  playable,
  playedParts,
  parts,
  previewDesign,
  questionDesign,
  ruleOf,
  scaleJudging,
  scales,
  shape,
  shapeParts,
  solutionOf,
  todo,
  typeDesign,
} from './model';
import { StudioPreview } from './preview';
import { Sets } from './sets';
import { StudioFiles } from './playable-panel';
import { StudioStarts } from './starts';

const TIME = { min: 5, max: 600, suggested: 20 };
const READING = { min: 0, max: 300, suggested: 3, withMedia: 5 };
const POINTS = { min: 0, max: 2000 };
/** How long a removal can be undone, as in the prototype. */
export const UNDO_FOR = 8000;

interface Settings {
  timing: Timing | 'quiz';
  timeLimitSeconds: string;
  readingTimeSeconds: string;
  maxPoints: string;
  /** With several parts, what a wrong and a missed one cost. */
  minusWrong: string;
  minusMissed: string;
}

/** What each right part is worth at first: what a question is worth, shared out. */
function perRight(points: number, count: number): number {
  if (count < 2 || points < 10) {
    return points;
  }
  const share = points / count;
  const step = share >= 100 ? 50 : share >= 20 ? 10 : 5;
  return Math.max(1, Math.floor(share / step) * step);
}

/** Long enough for this many names, or as for any question. */
const timeFor = (names: number) =>
  names * 4 > TIME.suggested
    ? Math.min(TIME.max, Math.ceil((names * 6) / 30) * 30)
    : TIME.suggested;

/** What came of sharing the layout, told once the question is saved. */
interface Saved {
  shared?: { name: string; existed: boolean };
  failed?: Problem;
}

const hasPictures = (model: Model) => blocks(model).some((block) => block.block === 'media');
const suggestedReading = (model: Model) =>
  String(hasPictures(model) ? READING.withMedia : READING.suggested);

function newSettings(model: Model, quizTiming: Timing): Settings {
  return {
    timing: 'quiz',
    timeLimitSeconds: String(TIME.suggested),
    readingTimeSeconds: suggestedReading(model),
    maxPoints: String(defaultPoints(quizTiming)),
    minusWrong: '0',
    minusMissed: '0',
  };
}

export function settingsOf(question: Question): Settings {
  return {
    timing: question.timing ?? 'quiz',
    timeLimitSeconds: String(question.timeLimitSeconds),
    readingTimeSeconds: String(question.readingTimeSeconds),
    maxPoints: String(question.maxPoints),
    minusWrong: String(question.design?.minus?.wrong ?? 0),
    minusMissed: String(question.design?.minus?.missed ?? 0),
  };
}

/** The question as it is sent. */
export function bodyOf(
  model: Model,
  settings: Settings,
  expand: Expand,
  language: string,
): DesignQuestionBody {
  const number = (text: string, { min, max, suggested }: typeof TIME) =>
    // Without a limit a time is hidden, and what is wrong in it must not stop the save.
    numberFaults(text, min, max) && settings.timing === 'none' ? suggested : wholeNumber(text);
  const points = wholeNumber(settings.maxPoints);
  const minus = {
    wrong: wholeNumber(settings.minusWrong) ?? 0,
    missed: wholeNumber(settings.minusMissed) ?? 0,
  };
  return {
    design: questionDesign(model, points ?? 0, minus, expand, language),
    timing: settings.timing === 'quiz' ? null : settings.timing,
    timeLimitSeconds: number(settings.timeLimitSeconds, TIME),
    readingTimeSeconds: number(settings.readingTimeSeconds, READING),
    maxPoints: points,
  };
}

/** Where a question is designed, tried and saved (docs/examples/studio/prototype.html). */
@Component({
  selector: 'app-studio-page',
  imports: [
    AccountGuard,
    Dialog,
    FieldErrors,
    FilePicker,
    Icon,
    LanguageChoice,
    LoadError,
    LoginLink,
    LoginPrompt,
    RouterLink,
    StudioAreas,
    StudioClues,
    StudioPreview,
    StudioStarts,
    TimingChoice,
    TranslatePipe,
  ],
  templateUrl: './studio-page.html',
  styleUrls: ['./studio-page.css', './switch.css'],
  providers: [StudioFiles],
  host: {
    '(window:online)': 'recover()',
    '(window:beforeunload)': 'warn($event)',
  },
})
export class StudioPage {
  /** From the route. */
  readonly quizId = input.required<string>();
  /** From the route: `new`, or the id of the question to change. */
  readonly questionId = input.required<string>();

  private readonly api = inject(QuizApi);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly translate = inject(TranslateService);
  private readonly newQuestion = inject(NewQuestion);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly sets = inject(Sets);
  private readonly expand: Expand = (map) => this.sets.expand(map);

  protected readonly quiz = this.api.quiz(() => this.quizId());
  protected readonly types = this.api.questionTypes();
  protected readonly maxName = MAX_TYPE_NAME;
  protected readonly minusSettings = ['minusWrong', 'minusMissed'] as const;
  protected readonly language = this.translate.currentLang;
  /** The language typed numbers are read in. */
  private readonly read = computed(() => this.language() ?? 'en');

  /** `loading` until what the page is about has been fetched. */
  protected readonly view = signal<'loading' | 'start' | 'build' | 'missing'>('loading');
  protected readonly tab = signal<'build' | 'tv' | 'mob'>('build');
  protected readonly design = signal<Model>(emptyModel());
  private readonly settings = signal<Settings>(newSettings(this.design(), 'speed'));
  protected readonly settingsForm = form(this.settings, (path) => {
    for (const time of [path.timeLimitSeconds, path.readingTimeSeconds]) {
      hidden(time, { when: ({ valueOf }) => this.effective(valueOf(path.timing)) === 'none' });
    }
    validate(path.timeLimitSeconds, ({ value }) => numberFaults(value(), TIME.min, TIME.max));
    validate(path.readingTimeSeconds, ({ value }) =>
      numberFaults(value(), READING.min, READING.max),
    );
    for (const points of [path.maxPoints, path.minusWrong, path.minusMissed]) {
      validate(points, ({ value }) => numberFaults(value(), POINTS.min, POINTS.max));
    }
  });
  /** What the host has set, or what is stored: it is then not suggested any more. */
  private readonly own = { time: false, points: false };
  /** The stored question being changed; null for a new one. */
  protected readonly target = signal<string | null>(null);
  private newId = randomUuid();
  private version = 0;
  /** What was opened or last saved, as it would be sent. */
  private readonly base = signal('');
  private readonly openedShape = signal('');

  private readonly shareChoice = signal<boolean | null>(null);
  private readonly typedName = signal<string | null>(null);
  protected readonly nameMissing = signal(false);
  protected readonly ticked = signal<ReadonlySet<string>>(new Set());

  protected readonly uploads = signal<ReadonlyMap<string, Upload>>(new Map());
  protected readonly picturing = signal<string | null>(null);
  /** The block whose sound or video is being chosen among the host's own. */
  protected readonly choosing = signal<string | null>(null);
  /** How long each sound and video is that has said so, by its file. */
  private readonly lengths = signal<ReadonlyMap<string, number>>(new Map());
  protected readonly onPhones = computed(
    () => this.quiz.hasValue() && this.quiz.value().playback === 'players',
  );
  /**
   * How long it takes to play the sounds and videos, or null while there are none or one has not
   * said how long it is.
   */
  protected readonly playing = computed(() => {
    const all = blocks(this.design())
      .filter((block) => playable(block) && block.file)
      .map((block) => {
        const length = this.lengths().get(block.file);
        const parts = playedParts(block);
        return block.parts?.length ? parts : length ? [{ from: 0, to: length }] : [];
      });
    return all.length && all.every((parts) => parts.length)
      ? Math.min(READING.max, playingSeconds(all.flat()))
      : null;
  });
  protected readonly undo = signal<{ key: string; before: Model } | null>(null);
  private undoTimer?: ReturnType<typeof setTimeout>;
  protected readonly pending = signal(false);
  protected readonly problem = signal<Problem | null>(null);
  protected readonly faults = signal<FieldError[]>([]);
  protected readonly notice = signal<string | null>(null);
  protected readonly stale = signal(false);
  protected readonly saved = signal<Saved | null>(null);

  protected readonly needsLogin = computed(() => {
    const error = this.quiz.error();
    return !!error && toProblem(error).code === 'login_required';
  });
  private readonly busy = computed(() => [...this.uploads().values()].some((up) => up.busy()));
  /** A box whose upload failed would be saved empty, or with its old picture. */
  private readonly failedUpload = computed(() =>
    blocks(this.design()).some(({ id }) => this.uploads().get(id)?.state()?.phase === 'failed'),
  );
  protected readonly left = computed(() => {
    if (this.busy()) {
      return 'studio.todo.upload';
    }
    return this.failedUpload()
      ? 'studio.todo.uploadFailed'
      : todo(this.design(), this.points(), this.expand, this.read());
  });
  protected readonly preview = computed(() =>
    previewDesign(this.design(), this.points(), this.expand, this.read()),
  );
  protected readonly solution = computed(() =>
    solutionOf(this.design(), this.points(), this.expand, this.read()),
  );
  /** How what is placed on each scale is judged, by its ask. */
  protected readonly judging = computed(() =>
    Object.fromEntries(
      scales(this.design()).map(({ scale }) => [
        scale.ask,
        {
          rule: ruleOf(scale),
          growing: scale.growing,
          ...(scaleJudging(scale, this.points(), this.read()) ?? { full: 0, none: 0 }),
        },
      ]),
    ),
  );
  /** How many things are judged by themselves. */
  protected readonly partCount = computed(() => parts(this.design(), this.expand));
  protected readonly many = computed(() => this.partCount() > 1);
  protected readonly minus = computed(() => ({
    wrong: Number(this.settings().minusWrong) || 0,
    missed: Number(this.settings().minusMissed) || 0,
  }));
  protected readonly steps = computed(() => stepsOf(this.preview()));
  private readonly suggestedPoints = computed(() => {
    const points = defaultPoints(this.quizTiming());
    // Fewer for each clue needs more than one point to begin with.
    return points === 1 && this.steps() > 1 ? this.steps() : perRight(points, this.partCount());
  });
  private readonly suggestedTime = computed(() =>
    timeFor(
      askedMaps(this.design())
        .filter(({ ask }) => ask!.do === 'name')
        .reduce((sum, { map }) => sum + this.expand(map!).length, 0),
    ),
  );
  protected readonly quizTiming = computed(() =>
    this.quiz.hasValue() ? this.quiz.value().timing : 'speed',
  );
  protected readonly timed = computed(() => this.effective(this.settings().timing) !== 'none');
  protected readonly bonus = computed(() => this.effective(this.settings().timing) === 'speed');
  protected readonly seconds = computed(() => this.settings().timeLimitSeconds);
  protected readonly points = computed(() => Number(this.settings().maxPoints) || 0);
  protected readonly number = computed(() => {
    const questions = this.quiz.hasValue() ? this.quiz.value().questions : [];
    const at = questions.findIndex((question) => question.id === this.target());
    return at < 0 ? questions.length + 1 : at + 1;
  });
  protected readonly count = computed(() => {
    const questions = this.quiz.hasValue() ? this.quiz.value().questions.length : 0;
    return Math.max(questions, this.number());
  });

  /** The layout that would be shared, without any texts. */
  private readonly layout = computed(() =>
    shape(typeDesign(this.design(), new Set(), this.read())),
  );
  /** A type that has the layout already, also a hidden one. */
  protected readonly existing = computed(() => {
    const types = this.types.hasValue() ? this.types.value() : [];
    return types.find((type) => type.design && shape(type.design) === this.layout());
  });
  private readonly isNew = computed(() => this.layout() !== this.openedShape() && !this.existing());
  protected readonly share = computed(() => this.shareChoice() ?? this.isNew());
  protected readonly existingName = computed(() => {
    const type = this.existing();
    this.language();
    return type ? this.nameOf(type) : null;
  });
  private readonly suggestedName = computed(() => {
    this.language();
    const name = shapeParts(typeDesign(this.design(), new Set(), this.read()))
      .map(({ key, count }) =>
        this.translate.instant(`studio.shape.${key}${count === 1 ? '' : 's'}`, { count }),
      )
      .join(', ');
    return name.charAt(0).toUpperCase() + name.slice(1);
  });
  protected readonly name = linkedSignal(() => this.typedName() ?? this.suggestedName());
  /** What may come along with a shared layout, each time. */
  protected readonly texts = computed(() => [
    ...blocks(this.design())
      .filter((block) => block.block === 'text' && block.text.trim())
      .map(({ id, text }) => ({ id, label: text.trim() })),
    ...fields(this.design())
      .filter(({ field }) => field!.how === 'list' && field!.list === 'own')
      .map(({ id, field }) => ({ id, label: lines(field!.own).join(', ') })),
  ]);

  constructor() {
    useQuizTexts();
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.undoTimer);
      this.uploads().forEach((upload) => upload.stop());
    });
    effect(() => {
      if (this.view() !== 'loading' || !this.quiz.hasValue()) {
        return;
      }
      if (this.questionId() === 'new') {
        if (this.types.hasValue()) {
          untracked(() => {
            this.version = this.quiz.value()!.version;
            this.view.set('start');
          });
        }
      } else {
        untracked(() => this.openStored(this.quiz.value()!));
      }
    });
    // The files that the sets of the question's maps are read from.
    effect(() => {
      for (const { map } of blocks(this.design())) {
        if (map?.set) {
          this.sets.load(map.set).catch(() => undefined);
        }
      }
    });
    effect(() => this.suggest('maxPoints', this.suggestedPoints(), this.own.points));
    effect(() => this.suggest('timeLimitSeconds', this.suggestedTime(), this.own.time));
    // Chosen, the reading time follows the parts.
    let took: number | null = null;
    effect(() => {
      const takes = this.playing();
      untracked(() => {
        const reading = this.settingsForm.readingTimeSeconds().value;
        if (took !== null && takes !== null && took !== takes && reading() === String(took)) {
          reading.set(String(takes));
        }
        took = takes;
      });
    });
    // Uploaded files go into their blocks.
    effect(() => {
      for (const [id, upload] of this.uploads()) {
        const file = upload.result();
        if (file) {
          untracked(() => {
            upload.reset();
            this.setPicture(id, file);
          });
        }
      }
    });
  }

  private suggest(setting: 'maxPoints' | 'timeLimitSeconds', value: number, own: boolean): void {
    untracked(() => {
      if (this.view() === 'build' && !own) {
        this.settings.update((settings) => ({ ...settings, [setting]: String(value) }));
      }
    });
  }

  /** The host's own value of a setting. */
  protected typed(
    setting: 'maxPoints' | 'timeLimitSeconds' | 'readingTimeSeconds' | 'minusWrong' | 'minusMissed',
    event: Event,
  ): void {
    this.own.points ||= setting === 'maxPoints';
    this.own.time ||= setting === 'timeLimitSeconds';
    this.settingsForm[setting]().value.set((event.target as HTMLInputElement).value);
  }

  private effective(timing: Settings['timing']): Timing {
    return timing === 'quiz' ? this.quizTiming() : timing;
  }

  private openStored(quiz: Quiz): void {
    const question = quiz.questions.find((other) => other.id === this.questionId());
    if (!question?.design || !canOpen(question.design)) {
      this.view.set('missing');
      return;
    }
    this.version = quiz.version;
    this.target.set(question.id);
    this.open(fromDesign(question.design, { language: this.read() }), settingsOf(question));
  }

  /** With `settings`, those of a question that is there already, which are then its own. */
  private open(model: Model, settings?: Settings): void {
    this.own.time = this.own.points = !!settings;
    settings ??= newSettings(model, this.quizTiming());
    this.design.set(model);
    this.settings.set(settings);
    this.base.set(JSON.stringify(bodyOf(model, settings, this.expand, this.read())));
    this.openedShape.set(shape(typeDesign(model, new Set(), this.read())));
    this.resetSharing();
    this.view.set('build');
    this.tab.set('build');
    this.focus('.build textarea, .build h1');
  }

  private resetSharing(): void {
    this.shareChoice.set(null);
    this.typedName.set(null);
    this.ticked.set(new Set());
    this.nameMissing.set(false);
  }

  /** A card was pressed: a type to begin from, or nothing. */
  protected begin(type: QuestionType | null): void {
    if (!type) {
      this.open(emptyModel());
      return;
    }
    const key = (block: DesignBlock) => `questionType.${type.id}.texts.${block.id}`;
    this.open(
      fromDesign(type.design!, {
        copy: true,
        text: (block) => {
          const translated: string = this.translate.instant(key(block));
          return translated === key(block) ? (block.text ?? '') : translated;
        },
      }),
    );
  }

  /** A question of a ready-made quiz, as it is, to change or to save at once. */
  protected beginReady(question: Question): void {
    this.open(
      fromDesign(question.design!, { copy: true, language: this.read() }),
      settingsOf(question),
    );
  }

  /** A stored question as the studio would send it, so that the two can be compared. */
  private canonical(question: Question): string {
    const model = fromDesign(question.design!, { language: this.read() });
    return JSON.stringify(bodyOf(model, settingsOf(question), this.expand, this.read()));
  }

  private body(): DesignQuestionBody {
    return bodyOf(this.design(), this.settings(), this.expand, this.read());
  }

  /** An old kind of question: the quiz's page has its editor. */
  protected beginOld(typeId: string): void {
    this.newQuestion.type.set(typeId);
    void this.router.navigate(['/quizzes', this.quizId()]);
  }

  private dirty(): boolean {
    return (
      this.view() === 'build' &&
      (this.pending() || this.busy() || JSON.stringify(this.body()) !== this.base())
    );
  }

  /** Asked by the router before the page is left. */
  canLeave(): boolean {
    return !this.dirty() || window.confirm(this.translate.instant('editor.leave'));
  }

  protected warn(event: BeforeUnloadEvent): void {
    if (this.dirty()) {
      event.preventDefault();
    }
  }

  protected unsaved(): boolean {
    return this.dirty();
  }

  protected startOver(): void {
    if (this.dirty() && !window.confirm(this.translate.instant('studio.startOverAsk'))) {
      return;
    }
    this.another();
  }

  /** Back to the cards, for a question of its own. */
  protected another(): void {
    this.saved.set(null);
    this.problem.set(null);
    this.faults.set([]);
    this.notice.set(null);
    this.stale.set(false);
    this.forgetUndo();
    this.uploads().forEach((upload) => upload.reset());
    this.target.set(null);
    this.newId = randomUuid();
    this.design.set(emptyModel());
    this.view.set('start');
    this.location.replaceState(this.address('new'));
    this.focus('h1');
  }

  private address(question: string): string {
    return `/quizzes/${encodeURIComponent(this.quizId())}/studio/${encodeURIComponent(question)}`;
  }

  protected changed(model: Model): void {
    const reading = suggestedReading(this.design());
    this.design.set(model);
    // A suggestion that the host has left as it was follows the question.
    if (this.settings().readingTimeSeconds === reading) {
      this.settings.update((settings) => ({
        ...settings,
        readingTimeSeconds: suggestedReading(model),
      }));
    }
    this.notice.set(null);
    this.forgetUndo();
  }

  protected removed(removal: { key: string; before: Model }): void {
    this.undo.set(removal);
    clearTimeout(this.undoTimer);
    this.undoTimer = setTimeout(() => this.undo.set(null), UNDO_FOR);
  }

  protected restore(): void {
    const undo = this.undo();
    if (undo) {
      this.changed(undo.before);
      this.focus('.build textarea, .build h1');
    }
  }

  private forgetUndo(): void {
    clearTimeout(this.undoTimer);
    this.undo.set(null);
  }

  protected upload(block: string, file: File, limits?: Limits): void {
    let upload = this.uploads().get(block);
    if (!upload) {
      upload = runInInjectionContext(this.injector, () => new Upload());
      this.uploads.set(new Map(this.uploads()).set(block, upload));
    }
    upload.start(file, limits);
  }

  protected setPicture(id: string, { file, width, height }: MediaFile): void {
    this.uploads().get(id)?.reset();
    const model = structuredClone(this.design());
    const block = blocks(model).find((other) => other.id === id);
    if (block) {
      const kind = mediaKind(file);
      // Parts are of the file they were chosen in.
      if (block.file !== file) {
        delete block.parts;
      }
      if (kind === 'sound' || kind === 'video') {
        block.kind = kind;
      } else {
        delete block.kind;
      }
      Object.assign(block, { file, width, height });
      this.changed(model);
    }
  }

  protected noteLength({ file, seconds }: { file: string; seconds: number }): void {
    if (this.lengths().get(file) !== seconds) {
      this.lengths.set(new Map(this.lengths()).set(file, seconds));
    }
  }

  /** "The time starts when it has been played": the reading time is what the playing takes. */
  protected setAfterPlaying(event: Event): void {
    const on = (event.target as HTMLInputElement).checked;
    this.settingsForm
      .readingTimeSeconds()
      .value.set(on ? String(this.playing()) : suggestedReading(this.design()));
  }

  protected setShare(event: Event): void {
    this.shareChoice.set((event.target as HTMLInputElement).checked);
    this.nameMissing.set(false);
  }

  protected setName(event: Event): void {
    this.typedName.set((event.target as HTMLInputElement).value);
    this.nameMissing.set(false);
  }

  protected tick(id: string): void {
    const ticked = new Set(this.ticked());
    if (!ticked.delete(id)) {
      ticked.add(id);
    }
    this.ticked.set(ticked);
  }

  protected save(): void {
    if (this.pending()) {
      return;
    }
    // What is left to do is said at the end of the build panel.
    if (this.left()) {
      this.tab.set('build');
      this.scrollTo('.status-line');
      return;
    }
    const settings = this.settingsForm();
    if (settings.invalid()) {
      this.tab.set('build');
      this.host.querySelector('details')!.open = true;
      this.focus('details [aria-invalid="true"]');
      return;
    }
    const name = this.name().trim();
    const type: { name: string; design: Design } | null = this.share()
      ? { name, design: typeDesign(this.design(), this.ticked(), this.read()) }
      : null;
    if (type && !name) {
      this.tab.set('build');
      this.nameMissing.set(true);
      this.focus('#type-name');
      return;
    }
    const body = this.body();
    const sent = JSON.stringify(body);
    const layout = this.layout();
    const target = this.target();
    const request = target
      ? this.api.replaceQuestion(this.quizId(), this.version, target, body)
      : this.api.addQuestion(this.quizId(), this.version, { id: this.newId, ...body });
    this.request(request, (quiz) => {
      this.quiz.set(quiz);
      this.version = quiz.version;
      this.base.set(sent);
      if (!target) {
        this.target.set(this.newId);
        this.location.replaceState(this.address(this.newId));
      }
      this.openedShape.set(layout);
      this.resetSharing();
      if (type) {
        this.shareType(type);
      } else {
        this.pending.set(false);
        this.saved.set({});
      }
    });
  }

  private shareType(type: { name: string; design: Design }): void {
    this.api
      .makeType(type)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ type, existed }) => {
          this.pending.set(false);
          this.types.update((types) => [
            ...(types ?? []).filter((other) => other.id !== type.id),
            type,
          ]);
          this.saved.set({ shared: { name: this.nameOf(type), existed } });
        },
        error: (error: unknown) => {
          this.pending.set(false);
          this.saved.set({ failed: toProblem(error) });
        },
      });
  }

  private request(request: Observable<Quiz>, done: (quiz: Quiz) => void): void {
    this.pending.set(true);
    this.problem.set(null);
    this.faults.set([]);
    this.notice.set(null);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (quiz) => {
        this.stale.set(false);
        done(quiz);
      },
      error: (error: unknown) => {
        this.pending.set(false);
        const problem = toProblem(error);
        this.problem.set(problem);
        this.faults.set(problem.fields);
        if (
          problem.outcomeUnknown ||
          problem.code === 'quiz_changed' ||
          problem.code === 'question_not_found'
        ) {
          this.stale.set(true);
        }
        this.scrollTo('.status-line');
      },
    });
  }

  /** After a refused or lost save. The question being written stays as it is. */
  protected loadLatest(): void {
    if (this.pending()) {
      return;
    }
    this.request(this.api.latest(this.quizId()), (quiz) => {
      this.pending.set(false);
      this.quiz.set(quiz);
      this.version = quiz.version;
      this.notice.set(this.reconcile(quiz));
      this.focus('.build h1');
    });
  }

  /** What the latest quiz means for the question; returns the text that says so. */
  private reconcile(quiz: Quiz): string {
    const current = quiz.questions.find(({ id }) => id === (this.target() ?? this.newId));
    if (!current) {
      if (!this.target()) {
        return 'editor.stillUnsaved';
      }
      this.detach();
      return 'editor.deletedElsewhere';
    }
    if (!current.design || !canOpen(current.design)) {
      this.detach();
      return 'editor.changedToUneditable';
    }
    this.target.set(current.id);
    const stored = this.canonical(current);
    if (stored === JSON.stringify(this.body())) {
      this.base.set(stored);
      return 'editor.alreadySaved';
    }
    if (stored === this.base()) {
      return 'editor.stillUnsaved';
    }
    this.base.set(stored);
    return 'editor.theirs';
  }

  /** The question is no longer there to change: saving adds it as a new one. */
  private detach(): void {
    this.target.set(null);
    this.newId = randomUuid();
    this.base.set('');
  }

  protected recover(): void {
    if (this.quiz.error()) {
      this.quiz.reload();
    }
    if (this.types.error()) {
      this.types.reload();
    }
  }

  protected readonly asksForReload = asksForReload;
  protected readonly faultKey = (fault: FieldError) => fieldErrorKey(fault.kind);
  protected readonly errorsOf = (
    field: 'timeLimitSeconds' | 'readingTimeSeconds' | 'maxPoints' | 'minusWrong' | 'minusMissed',
  ) => this.settingsForm[field]().errors();
  protected readonly hasAreas = computed(() => areas(this.design()).length > 0);

  private nameOf(type: QuestionType): string {
    const key = `questionType.${type.id}.name`;
    const translated = this.translate.instant(key);
    return translated === key ? type.name : translated;
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }

  private scrollTo(selector: string): void {
    afterNextRender(
      () => this.host.querySelector(selector)?.scrollIntoView?.({ block: 'nearest' }),
      { injector: this.injector },
    );
  }
}
