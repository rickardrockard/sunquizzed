import { Type } from '@angular/core';
import { SchemaPathTree, ValidationError } from '@angular/forms/signals';
import { QuestionType } from '../quiz-api';

/**
 * The server's fault for a part of the question, as long as that part still has the value it
 * refused. `about` sorts faults that share a field.
 */
export type Refused = (key: string, about?: string) => ValidationError[];

/**
 * The editor of one content block of a question. It holds what the form edits, and turns it into
 * the block's value in `content` and back.
 */
export interface ContentBlock<Value = unknown> {
  /** Component with the inputs `field`, `submitted`, `idPrefix`, `part` and `slot`. */
  editor: Type<unknown>;
  empty(): Value;
  read(value: unknown): Value;
  write(value: Value): unknown;
  schema(path: SchemaPathTree<Value>, refused: Refused): void;
  /** The part of the value that a pointer below it names, if the editor shows it. */
  faultKey(pointer: string): string | null;
  /** The value of that part. */
  valueOf(value: Value, key: string): unknown;
  /** The text, to show a question that is not being edited. */
  describe(value: Value): string;
  /** For a block that holds an uploaded file rather than a text: its name, if it has one. */
  file?(value: Value): string | null;
}

/**
 * The editor of an answer input. It holds what the form edits, and turns it into the `input` and
 * `scoring` of a question and back.
 */
export interface InputBlock<Answer = unknown> {
  /** Component with the inputs `field`, `definition`, `submitted` and `idPrefix`. */
  editor: Type<unknown>;
  /** The scoring block whose values it edits. */
  scoring: string;
  empty(definition: QuestionType): Answer;
  /**
   * Names what the answers of a type can be carried over to: another type with the same input
   * block, scoring block and name here.
   */
  carries(definition: QuestionType): string;
  /** An answer carried over, made to fit the settings of this type. */
  adapt(definition: QuestionType, answer: Answer): Answer;
  read(definition: QuestionType, input: unknown, scoring: unknown): Answer;
  write(definition: QuestionType, answer: Answer): { input: unknown; scoring: unknown };
  schema(path: SchemaPathTree<Answer>, definition: QuestionType, refused: Refused): void;
  /** The part of the answer that a pointer into the request names, if the editor shows it. */
  faultKey(pointer: string, answer: Answer): string | null;
  /** The value of that part. */
  valueOf(answer: Answer, key: string): unknown;
  /** Whether the answers listed by `describe` have letters, as options that players see do. */
  marks: boolean;
  /** The text to show when `describe` lists nothing. */
  none?: string;
  /** The answers, to show a question that is not being edited. */
  describe(
    definition: QuestionType,
    answer: Answer,
  ): {
    id: string;
    text: string;
    /** What the text belongs together with, in a question about pairs. */
    partner?: string;
    fixed: boolean;
    correct: boolean;
  }[];
}
