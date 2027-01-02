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
  resource,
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
import { mostPoints } from '../../game/design/parts';
import { Timing } from '../../game/game-state';
import { Dialog } from '../../ui/dialog';
import { Icon } from '../../ui/icon';
import { LanguageChoice } from '../../ui/language-choice';
import { stepsOf } from './clues';
import { StudioClues } from './clues-card';
import { Flags } from './flags';
import { randomUuid } from '../../uuid';
import { FieldErrors } from '../field-errors';
import { numberFaults, wholeNumber } from '../validators';
import { TimingChoice, defaultPoints } from '../editor/timing-choice';
import { isFlag, mediaKind } from '../../game/media/media';
import { titleOf } from '../../map/suggest';
import { playingSeconds } from '../../game/media/parts-player';
import { FilePicker } from '../media/file-picker';
import { Limits, MediaFile } from '../media/media-api';
import { Upload } from '../media/upload';
import {
  MAX_TYPE_NAME,
  Question,
  QuestionBody,
  QuestionType,
  Quiz,
  QuizApi,
  questionCount,
  questionNumbers,
} from '../quiz-api';
import { useQuizTexts } from '../texts';
import { StudioAreas } from './areas';
import {
  Block,
  Expand,
  Model,
  areas,
  askedMaps,
  blocks,
  canOpen,
  emptyModel,
  fields,
  fromDesign,
  groupFault,
  newBlock,
  pageModel,
  grows,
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
  orphanAt,
} from './model';
import {
  Scoring,
  askPoints,
  askedParts,
  blocked,
  countPoints,
  falls,
  scoringOf,
  worthAt,
} from './points';
import { StudioPreview } from './preview';
import { Sets } from './sets';
import { StudioFiles } from './playable-panel';
import { PageStart, StudioStarts } from './starts';
import { Help } from '../../help/help';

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
    // An info page has none of these.
    timeLimitSeconds: String(question.timeLimitSeconds ?? TIME.suggested),
    readingTimeSeconds: String(question.readingTimeSeconds ?? READING.suggested),
    maxPoints: String(question.maxPoints ?? 0),
    minusWrong: String(question.design.minus?.wrong ?? 0),
    minusMissed: String(question.design.minus?.missed ?? 0),
  };
}

/**
 * The common number of points. With points of their own its field is not shown, and what is wrong
 * in it is not used, so that it cannot stop a save.
 */
function basisOf({ maxPoints }: Settings, how: Scoring): number {
  return how !== 'each' && numberFaults(maxPoints, POINTS.min, POINTS.max)
    ? defaultPoints('speed')
    : (wholeNumber(maxPoints) ?? 0);
}

/** The question or info page as it is sent. */
export function bodyOf(
  model: Model,
  settings: Settings,
  expand: Expand,
  language: string,
): QuestionBody {
  if (model.page) {
    return { design: questionDesign(model, 0, { wrong: 0, missed: 0 }, expand, language) };
  }
  const number = (text: string, { min, max, suggested }: typeof TIME) =>
    // Without a limit a time is hidden, and what is wrong in it must not stop the save.
    numberFaults(text, min, max) && settings.timing === 'none' ? suggested : wholeNumber(text);
  const how = scoringOf(model, expand);
  const basis = basisOf(settings, how);
  const points =
    how === 'count'
      ? wholeNumber(countPoints(model, basis, parts(model, expand)).at(-1)!)
      : how === 'asks'
        ? basis
        : wholeNumber(settings.maxPoints);
  const minus = {
    wrong: wholeNumber(settings.minusWrong) ?? 0,
    missed: wholeNumber(settings.minusMissed) ?? 0,
  };
  return {
    design: questionDesign(model, basis, minus, expand, language),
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
    Help,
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
  /** From the query: `page` where a new info page, and nothing else, is to be made. */
  readonly only = input<string>();
  /** From the query: the question that the new info page is to stand before. */
  readonly before = input<string>();

  private readonly api = inject(QuizApi);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly sets = inject(Sets);
  private readonly expand: Expand = (map) => this.sets.expand(map);
  private readonly flags = inject(Flags);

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
  /** An info page is being made: it has nothing to answer with, no time, points or type. */
  protected readonly page = computed(() => !!this.design().page);
  private readonly settings = signal<Settings>(newSettings(this.design(), 'speed'));
  protected readonly settingsForm = form(this.settings, (path) => {
    for (const time of [path.timeLimitSeconds, path.readingTimeSeconds]) {
      hidden(time, { when: ({ valueOf }) => this.effective(valueOf(path.timing)) === 'none' });
    }
    validate(path.timeLimitSeconds, ({ value }) => numberFaults(value(), TIME.min, TIME.max));
    validate(path.readingTimeSeconds, ({ value }) =>
      numberFaults(value(), READING.min, READING.max),
    );
    hidden(path.maxPoints, { when: () => scoringOf(this.design(), this.expand) !== 'each' });
    for (const minus of [path.minusWrong, path.minusMissed]) {
      hidden(minus, { when: () => scoringOf(this.design(), this.expand) === 'count' });
    }
    for (const points of [path.maxPoints, path.minusWrong, path.minusMissed]) {
      validate(points, ({ value }) => numberFaults(value(), POINTS.min, POINTS.max));
    }
  });
  /** What the host has set, or what is stored: it is then not suggested any more. */
  private readonly own = { time: false, points: false };
  protected readonly pagesOnly = linkedSignal(
    () => this.only() === 'page' && this.questionId() === 'new',
  );
  /** Where the new page is put: null for last. */
  private readonly insertBefore = linkedSignal(() => this.before() ?? null);
  /** The stored question being changed; null for a new one. */
  protected readonly target = signal<string | null>(null);
  private newId = randomUuid();
  private version = 0;
  /** What was opened or last saved, as it would be sent; see `asSent`. */
  private readonly base = signal<() => string>(() => '');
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
  /** What the message about what is left names. */
  protected readonly leftAt = computed(
    () => groupFault(this.design()) ?? orphanAt(this.design(), this.read()),
  );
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
          growing: grows(scale),
          ...(scaleJudging(scale, this.worth()(scale.ask), this.read()) ?? { full: 0, none: 0 }),
        },
      ]),
    ),
  );
  /** How many things are judged by themselves. */
  protected readonly partCount = computed(() => parts(this.design(), this.expand));
  protected readonly many = computed(() => this.partCount() > 1);
  protected readonly minus = computed(() =>
    this.scoring() === 'count'
      ? { wrong: 0, missed: 0 }
      : {
          wrong: Number(this.settings().minusWrong) || 0,
          missed: Number(this.settings().minusMissed) || 0,
        },
  );
  /** How points are given, as it applies, and what was chosen. */
  protected readonly scoring = computed(() => scoringOf(this.design(), this.expand));
  protected readonly chosen = computed(() => this.design().scoring ?? 'each');
  protected readonly noAsks = computed(() => blocked(this.design(), this.expand, 'asks'));
  protected readonly noCount = computed(() => blocked(this.design(), this.expand, 'count'));
  /** The choices that can be had, and one that was made and no longer can: none is checked then. */
  protected readonly choices = computed(() => {
    const offered: Scoring[] = [
      'each',
      ...(this.noAsks() ? [] : ['asks' as const]),
      ...(this.noCount() ? [] : ['count' as const]),
    ];
    return offered.length > 1 || this.chosen() !== 'each' ? offered : [];
  });
  /** Why a choice is missing. */
  protected readonly whyNot = computed(() => this.noAsks() ?? this.noCount());
  protected readonly checked = computed(() =>
    this.chosen() === this.scoring() ? this.scoring() : null,
  );
  protected readonly worth = computed(() => worthAt(this.design(), this.expand, this.points()));
  /** The countries of the flags, where the question has any: to tell them by name. */
  private readonly countries = resource({
    params: () => (blocks(this.design()).some(isFlag) ? (this.language() ?? 'en') : undefined),
    loader: () => this.flags.load(),
  });
  private readonly says = computed(() => {
    const list = this.countries.hasValue() ? this.countries.value() : null;
    const names = new Map(
      [...(list?.flags.values() ?? [])].map(({ file, country }) => [
        file,
        titleOf(list!.items, country) ?? '',
      ]),
    );
    return (block: Block) => (isFlag(block) ? (names.get(block.file) ?? '') : block.text);
  });
  protected readonly askRows = computed(() =>
    askedParts(this.design(), this.expand, this.says()).map((ask) => {
      const value = askPoints(this.design(), ask.id, this.points());
      return { ...ask, value, errors: this.pointFaults(value) };
    }),
  );
  protected readonly countRows = computed(() =>
    countPoints(this.design(), this.points(), this.partCount()).map((value) => ({
      value,
      errors: this.pointFaults(value),
    })),
  );
  protected readonly falling = computed(() => falls(this.countRows().map(({ value }) => value)));
  /** The most that the question gives, as the summary says it. */
  protected readonly most = computed(() => {
    const how = this.scoring();
    if (how === 'count') {
      return wholeNumber(this.countRows().at(-1)?.value ?? '') ?? 0;
    }
    return how === 'asks' ? mostPoints(this.preview(), this.points()) : null;
  });
  /** Something is written that the points by number right leave out. */
  protected readonly minusDropped = computed(() =>
    [this.settings().minusWrong, this.settings().minusMissed].some((text) => Number(text) > 0),
  );
  /** Only the distance that is near enough counts where a part is right or not. */
  protected readonly oneDistance = computed(
    () =>
      this.scoring() === 'count' &&
      (scales(this.design()).some(({ scale }) => ruleOf(scale) === 'near') ||
        askedMaps(this.design()).some(
          ({ ask }) => ask!.do === 'pin' && !!ask!.right && 'lat' in ask!.right,
        ) ||
        fields(this.design()).some(({ field }) => field!.how === 'number')),
  );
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
  protected readonly points = computed(() => basisOf(this.settings(), this.scoring()));
  private readonly entries = computed(() =>
    this.quiz.hasValue() ? this.quiz.value().questions : [],
  );
  /** Of the question among the questions; info pages are not counted. */
  protected readonly number = computed(() => {
    const at = this.entries().findIndex((question) => question.id === this.target());
    return questionNumbers(this.entries())[at] ?? questionCount(this.entries()) + 1;
  });
  /** The number of the question that the new page is put before, if any. */
  protected readonly beforeNumber = computed(() => {
    const at = this.entries().findIndex((question) => question.id === this.insertBefore());
    return questionNumbers(this.entries())[at] ?? null;
  });
  protected readonly count = computed(() => Math.max(questionCount(this.entries()), this.number()));

  /** The layout that would be shared, without any texts. */
  private readonly layout = computed(() =>
    shape(typeDesign(this.design(), new Set(), this.read())),
  );
  /** A type that has the layout already, also a hidden one. */
  protected readonly existing = computed(() => {
    const types = this.types.hasValue() ? this.types.value() : [];
    return types.find((type) => shape(type.design) === this.layout());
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
        // An info page is begun from no type.
        if (this.types.hasValue() || this.pagesOnly()) {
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
    if (!question || !canOpen(question.design)) {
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
    this.base.set(this.asSent(model, settings));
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
      fromDesign(type.design, {
        copy: true,
        text: (block) => {
          const translated: string = this.translate.instant(key(block));
          return translated === key(block) ? (block.text ?? '') : translated;
        },
      }),
    );
  }

  protected typeChanged(type: QuestionType): void {
    this.types.update((types) =>
      (types ?? []).map((other) => (other.id === type.id ? type : other)),
    );
  }

  protected typeDeleted({ id }: QuestionType): void {
    this.types.update((types) => (types ?? []).filter((other) => other.id !== id));
  }

  /** A card of the info pages was pressed. */
  protected beginPage(kind: PageStart): void {
    this.open(
      kind === 'section'
        ? pageModel(newBlock('text'), newBlock('media'))
        : pageModel(
            newBlock('text', this.translate.instant('studio.page.howText')),
            newBlock('text'),
          ),
    );
  }

  /** A question of a ready-made quiz, as it is, to change or to save at once. */
  protected beginReady(question: Question): void {
    this.open(
      fromDesign(question.design, { copy: true, language: this.read() }),
      settingsOf(question),
    );
  }

  /**
   * A question as it would be sent, made anew at each comparison: what the set of a map stands for
   * arrives later, and then changes both what is compared and what it is compared with.
   */
  private asSent(model: Model, settings: Settings): () => string {
    const language = this.read();
    return () => JSON.stringify(bodyOf(model, settings, this.expand, language));
  }

  /** A stored question as the studio would send it, so that the two can be compared. */
  private canonical(question: Question): () => string {
    const model = fromDesign(question.design, { language: this.read() });
    return this.asSent(model, settingsOf(question));
  }

  private body(): QuestionBody {
    return bodyOf(this.design(), this.settings(), this.expand, this.read());
  }

  private dirty(): boolean {
    return (
      this.view() === 'build' &&
      (this.pending() || this.busy() || JSON.stringify(this.body()) !== this.base()())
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
    if (this.mayDrop()) {
      this.another();
    }
  }

  /** After a save: a question or page of its own, which goes last. */
  protected next(): void {
    if (this.mayDrop()) {
      this.pagesOnly.set(false);
      this.insertBefore.set(null);
      this.another();
    }
  }

  private mayDrop(): boolean {
    const ask = this.page() ? 'studio.page.startOverAsk' : 'studio.startOverAsk';
    return !this.dirty() || window.confirm(this.translate.instant(ask));
  }

  /** Back to the cards. */
  private another(): void {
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
    // Still only for an info page, where that was asked for: a reload shows the same.
    const before = this.insertBefore();
    const query = new URLSearchParams({ only: 'page', ...(before && { before }) });
    this.location.replaceState(this.address('new'), this.pagesOnly() ? `${query}` : '');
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
    // What a page does not have cannot stop it from being saved.
    if (!this.page() && settings.invalid()) {
      this.tab.set('build');
      this.host.querySelector('details')!.open = true;
      this.focus('details [aria-invalid="true"]');
      return;
    }
    const name = this.name().trim();
    const type: { name: string; design: Design } | null =
      !this.page() && this.share()
        ? { name, design: typeDesign(this.design(), this.ticked(), this.read()) }
        : null;
    if (type && !name) {
      this.tab.set('build');
      this.nameMissing.set(true);
      this.focus('#type-name');
      return;
    }
    const body = this.body();
    const sent = this.asSent(this.design(), this.settings());
    const layout = this.layout();
    const target = this.target();
    const request = target
      ? this.api.replaceQuestion(this.quizId(), this.version, target, body)
      : this.api.addQuestion(
          this.quizId(),
          this.version,
          { id: this.newId, ...body },
          (this.page() && this.insertBefore()) || undefined,
        );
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
    const page = this.page();
    if (!current) {
      if (!this.target()) {
        const before = this.insertBefore();
        if (page && before && !quiz.questions.some(({ id }) => id === before)) {
          this.insertBefore.set(null);
          return 'studio.page.beforeGone';
        }
        return page ? 'studio.page.stillUnsaved' : 'editor.stillUnsaved';
      }
      this.detach();
      return page ? 'studio.page.deletedElsewhere' : 'editor.deletedElsewhere';
    }
    if (!canOpen(current.design)) {
      this.detach();
      return 'editor.changedToUneditable';
    }
    this.target.set(current.id);
    const stored = this.canonical(current);
    if (stored() === JSON.stringify(this.body())) {
      this.base.set(stored);
      return page ? 'studio.page.alreadySaved' : 'editor.alreadySaved';
    }
    if (stored() === this.base()()) {
      return page ? 'studio.page.stillUnsaved' : 'editor.stillUnsaved';
    }
    this.base.set(stored);
    return page ? 'studio.page.theirs' : 'editor.theirs';
  }

  /** The question is no longer there to change: saving adds it as a new one. */
  private detach(): void {
    this.target.set(null);
    this.newId = randomUuid();
    this.base.set(() => '');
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
  private pointFaults(value: string) {
    const fault = numberFaults(value, POINTS.min, POINTS.max);
    return fault ? [fault] : [];
  }

  protected choose(how: Scoring): void {
    this.changed({ ...this.design(), scoring: how === 'each' ? undefined : how });
  }

  protected writeAsk(ask: string, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.changed({ ...this.design(), askPoints: { ...this.design().askPoints, [ask]: value } });
  }

  protected writeCount(at: number, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    const model = this.design();
    const counts = [...(model.countPoints ?? [])];
    // Those before it that are not written stay unwritten, and go on following.
    counts[at] = value;
    this.changed({ ...model, countPoints: counts });
  }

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
