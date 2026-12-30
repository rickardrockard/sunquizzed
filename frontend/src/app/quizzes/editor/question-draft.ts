import { Injector, WritableSignal, computed, signal } from '@angular/core';
import {
  FieldTree,
  SchemaPathTree,
  ValidationError,
  form,
  hidden,
  validate,
} from '@angular/forms/signals';
import { FieldError } from '../../api/problem';
import { Timing } from '../../game/game-state';
import { defaultPoints } from './timing-choice';
import { InputBlock, Refused } from '../blocks/block';
import { contentBlock, inputBlock } from '../blocks/registry';
import { numberFaults, wholeNumber } from '../blocks/validators';
import { Question, QuestionBody, QuestionType } from '../quiz-api';

const TIME = { min: 5, max: 120, suggested: 20 };
/** A picture, sound or video takes longer to take in than a line of text. */
const READING = { min: 0, max: 60, suggested: 3, withMedia: 5 };
const POINTS = { min: 0, max: 2000 };

export interface DraftModel {
  /**
   * The value of each content block of the type, by its position; each belongs to its block. Not
   * an array: Signal Forms ignores the schema of a single array item.
   */
  content: Record<number, unknown>;
  /** `quiz` while the question follows its quiz. */
  timing: Timing | 'quiz';
  /** As typed: see `numberFaults`. */
  timeLimitSeconds: string;
  readingTimeSeconds: string;
  maxPoints: string;
  /** Belongs to the input block of the type. */
  answer: unknown;
}

/** What the server refused, by the part of the question it is about. */
type Rejection = Map<string, { error: FieldError; value: string }>;

interface Origin {
  /** The question being changed; null for a new one. */
  target: string | null;
  /** The quiz version the host's text is based on, the one a save names. */
  version: number;
  /** The stored question the text is based on, as `canonical` writes it; null for a new one. */
  base: string | null;
  /**
   * The id the question gets if it is saved as a new one. It stays through every retry, so that
   * after a lost answer the quiz tells whether it was saved.
   */
  newId: string;
}

export interface Sent {
  typeId: string;
  definition: QuestionType;
  model: DraftModel;
}

/** What was typed for other types, to carry over or in case the host changes back. */
interface Memory {
  content: Map<string, unknown>;
  answers: Map<string, unknown>;
}

interface Handlers {
  submit: () => void;
  invalid: () => void;
  /** The quiz's timing, as last fetched. */
  quizTiming: () => Timing;
}

/**
 * The one question the host is writing. It alone holds the typed text and the version that text is
 * based on; nothing that reloads the quiz touches either.
 */
export class QuestionDraft {
  private static count = 0;
  /** Tells drafts apart, so that the form is rebuilt for a new one. */
  readonly serial = ++QuestionDraft.count;
  readonly model: WritableSignal<DraftModel>;
  readonly form: FieldTree<DraftModel>;
  readonly submitted = signal(false);
  private readonly rejection = signal<Rejection>(new Map());
  private readonly block: InputBlock;
  /** Whether the question, as it is written now, has a time limit. */
  readonly timed = computed(() => this.effective(this.model().timing) !== 'none');
  /** The server's fault for the choice of type. */
  readonly typeErrors = computed(() => this.refused('typeId'));
  private readonly memory: Memory;
  /** What was sent and may have been saved although no answer said so. */
  readonly unconfirmed: Set<string>;

  target: string | null;
  version: number;
  base: string | null;
  newId: string;

  constructor(
    readonly definition: QuestionType,
    model: DraftModel,
    origin: Origin,
    private readonly handlers: Handlers,
    private readonly injector: Injector,
    memory: Memory = { content: new Map(), answers: new Map() },
    unconfirmed = new Set<string>(),
  ) {
    this.target = origin.target;
    this.version = origin.version;
    this.base = origin.base;
    this.newId = origin.newId;
    this.memory = memory;
    this.unconfirmed = unconfirmed;
    this.block = inputBlock(definition)!;
    this.model = signal(model);
    this.form = this.createForm();
  }

  static blank(
    definition: QuestionType,
    origin: Origin,
    handlers: Handlers,
    injector: Injector,
  ): QuestionDraft {
    const model = emptyModel(definition, handlers.quizTiming());
    return new QuestionDraft(definition, model, origin, handlers, injector);
  }

  static of(
    definition: QuestionType,
    question: Question,
    origin: Origin,
    handlers: Handlers,
    injector: Injector,
  ): QuestionDraft {
    return new QuestionDraft(definition, toModel(definition, question), origin, handlers, injector);
  }

  /**
   * The same question as another type. Time and points stay, and so do the values of content
   * blocks with the same name, in order.
   */
  withType(definition: QuestionType): QuestionDraft {
    const { content, answer, ...rest } = this.model();
    slots(this.definition).forEach((slot, i) => this.memory.content.set(slot, content[i]));
    this.memory.answers.set(answerKind(this.definition), answer);
    const block = inputBlock(definition)!;
    const kept = this.memory.answers.get(answerKind(definition));
    // A suggestion that the host has left as it was follows the type.
    if (rest.readingTimeSeconds === suggestedReading(this.definition)) {
      rest.readingTimeSeconds = suggestedReading(definition);
    }
    return new QuestionDraft(
      definition,
      {
        ...rest,
        content: {
          ...slots(definition).map(
            (slot, i) =>
              this.memory.content.get(slot) ?? contentBlock(definition.content[i].block)!.empty(),
          ),
        },
        answer: kept === undefined ? block.empty(definition) : block.adapt(definition, kept),
      },
      this,
      this.handlers,
      this.injector,
      this.memory,
      this.unconfirmed,
    );
  }

  body(): QuestionBody {
    const model = this.model();
    const body = toBody(this.definition, model);
    // Without a limit the fields of both times are hidden, and what is wrong in them must not stop
    // the save: the server still asks for valid numbers.
    if (!this.timed()) {
      const stored: QuestionBody | null = this.base ? JSON.parse(this.base) : null;
      if (numberFaults(model.timeLimitSeconds, TIME.min, TIME.max)) {
        body.timeLimitSeconds = stored?.timeLimitSeconds ?? TIME.suggested;
      }
      if (numberFaults(model.readingTimeSeconds, READING.min, READING.max)) {
        body.readingTimeSeconds =
          stored?.readingTimeSeconds ?? Number(suggestedReading(this.definition));
      }
    }
    return body;
  }

  /** Whether leaving now would lose something the host wrote. */
  dirty(): boolean {
    return (
      JSON.stringify(this.body()) !==
      (this.base ??
        JSON.stringify(
          toBody(this.definition, emptyModel(this.definition, this.handlers.quizTiming())),
        ))
    );
  }

  /** Nothing that was typed, and nothing the server refused, stands in the way of saving. */
  valid(): boolean {
    return this.form().valid() && !this.typeErrors().length;
  }

  /**
   * Shows the server's field errors for what was `sent`, which may no longer be what the form
   * holds; returns those that no field of the form stands for.
   */
  reject(errors: FieldError[], sent: Sent): FieldError[] {
    const rejection: Rejection = new Map();
    const others: FieldError[] = [];
    for (const error of errors) {
      const key = this.keyOf(error.pointer, sent);
      if (key) {
        rejection.set(key, { error, value: this.valueOf(key, sent) });
      } else {
        others.push(error);
      }
    }
    this.rejection.set(rejection);
    return others;
  }

  /** What `reject` needs to know about a request. */
  sent(): Sent {
    return { typeId: this.definition.id, model: this.model(), definition: this.definition };
  }

  private effective(timing: DraftModel['timing']): Timing {
    return timing === 'quiz' ? this.handlers.quizTiming() : timing;
  }

  private keyOf(pointer: string, { model, definition }: Sent): string | null {
    if (['/typeId', '/timeLimitSeconds', '/readingTimeSeconds', '/maxPoints'].includes(pointer)) {
      return pointer.slice(1);
    }
    const [, index, rest = ''] = /^\/content\/(\d+)(\/.*)?$/.exec(pointer) ?? [];
    if (index === undefined) {
      return this.block.faultKey(pointer, model.answer);
    }
    const name = definition.content[Number(index)]?.block;
    const key = name === undefined ? null : contentBlock(name)!.faultKey(rest);
    return key === null ? null : `content:${index}:${key}`;
  }

  private valueOf(key: string, { typeId, model, definition }: Sent = this.sent()): string {
    const [kind, index, part] = key.split(':');
    let value: unknown;
    if (key === 'typeId') {
      value = typeId;
    } else if (key === 'timeLimitSeconds' || key === 'readingTimeSeconds' || key === 'maxPoints') {
      value = model[key];
    } else if (kind === 'content') {
      const i = Number(index);
      const block = definition.content[i] && contentBlock(definition.content[i].block);
      value = block?.valueOf(model.content[i], part);
    } else {
      value = this.block.valueOf(model.answer, key);
    }
    return JSON.stringify(value) ?? '';
  }

  private refused(key: string, about?: string): ValidationError[] {
    const found = this.rejection().get(key);
    return found && found.value === this.valueOf(key)
      ? [{ ...found.error.params, kind: found.error.kind, about } as ValidationError]
      : [];
  }

  private createForm(): FieldTree<DraftModel> {
    const refused: Refused = (key, about) => this.refused(key, about);
    return form(
      this.model,
      (path) => {
        this.definition.content.forEach(({ block }, i) => {
          contentBlock(block)!.schema(path.content[i] as SchemaPathTree<unknown>, (key, about) =>
            refused(`content:${i}:${key}`, about),
          );
        });
        for (const time of [path.timeLimitSeconds, path.readingTimeSeconds]) {
          hidden(time, {
            when: ({ valueOf }) => this.effective(valueOf(path.timing)) === 'none',
          });
        }
        validate(
          path.timeLimitSeconds,
          ({ value }) => numberFaults(value(), TIME.min, TIME.max) ?? refused('timeLimitSeconds'),
        );
        validate(
          path.readingTimeSeconds,
          ({ value }) =>
            numberFaults(value(), READING.min, READING.max) ?? refused('readingTimeSeconds'),
        );
        validate(
          path.maxPoints,
          ({ value }) => numberFaults(value(), POINTS.min, POINTS.max) ?? refused('maxPoints'),
        );
        this.block.schema(path.answer as SchemaPathTree<unknown>, this.definition, refused);
      },
      {
        injector: this.injector,
        submission: {
          action: async () => this.handlers.submit(),
          onInvalid: () => {
            this.submitted.set(true);
            this.handlers.invalid();
          },
        },
      },
    );
  }
}

function emptyModel(definition: QuestionType, quizTiming: Timing): DraftModel {
  return {
    content: { ...definition.content.map(({ block }) => contentBlock(block)!.empty()) },
    timing: 'quiz',
    timeLimitSeconds: String(TIME.suggested),
    readingTimeSeconds: suggestedReading(definition),
    maxPoints: String(defaultPoints(quizTiming)),
    answer: inputBlock(definition)!.empty(definition),
  };
}

function suggestedReading({ content }: QuestionType): string {
  const media = content.some(({ block }) => block === 'media');
  return String(media ? READING.withMedia : READING.suggested);
}

/** The same for two types whose answers can be carried over from one to the other. */
function answerKind(type: QuestionType): string {
  const { input, scoring } = type;
  return JSON.stringify([input.block, scoring.block, inputBlock(type)!.carries(type)]);
}

/** Names each content block of a type by its block and which of that block it is. */
function slots({ content }: QuestionType): string[] {
  return content.map(
    ({ block }, i) => `${block}:${content.slice(0, i).filter((c) => c.block === block).length}`,
  );
}

function toModel(definition: QuestionType, question: Question): DraftModel {
  const { content, timeLimitSeconds, readingTimeSeconds, maxPoints, input, scoring } = question;
  return {
    timing: question.timing ?? 'quiz',
    content: { ...definition.content.map(({ block }, i) => contentBlock(block)!.read(content[i])) },
    timeLimitSeconds: String(timeLimitSeconds),
    readingTimeSeconds: String(readingTimeSeconds),
    maxPoints: String(maxPoints),
    answer: inputBlock(definition)!.read(definition, input, scoring),
  };
}

function toBody(definition: QuestionType, model: DraftModel): QuestionBody {
  const { content, timing, timeLimitSeconds, readingTimeSeconds, maxPoints, answer } = model;
  return {
    typeId: definition.id,
    timing: timing === 'quiz' ? null : timing,
    timeLimitSeconds: wholeNumber(timeLimitSeconds),
    readingTimeSeconds: wholeNumber(readingTimeSeconds),
    maxPoints: wholeNumber(maxPoints),
    content: definition.content.map(({ block }, i) => contentBlock(block)!.write(content[i])),
    ...inputBlock(definition)!.write(definition, answer),
  };
}

/** A stored question as a draft of it would send it, so that the two can be compared. */
export function canonical(definition: QuestionType, question: Question): string {
  return JSON.stringify(toBody(definition, toModel(definition, question)));
}
