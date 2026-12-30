import { Question, QuestionType } from '../quiz-api';
import { ContentBlock, InputBlock } from './block';
import { choiceInput } from './choice-input';
import { freeTextInput } from './free-text-input';
import { mediaContent } from './media-content';
import { pairingInput } from './pairing-input';
import { textContent } from './text-content';

/** The editors, by building block name. A new block is one more entry. */
const CONTENT: Record<string, ContentBlock> = {
  text: textContent as ContentBlock,
  media: mediaContent as ContentBlock,
};

const INPUTS: Record<string, InputBlock> = {
  choice: choiceInput as InputBlock,
  'free-text': freeTextInput as InputBlock,
  pairing: pairingInput as InputBlock,
};

export function contentBlock(name: string): ContentBlock | undefined {
  return Object.hasOwn(CONTENT, name) ? CONTENT[name] : undefined;
}

export function inputBlock(type: QuestionType): InputBlock | undefined {
  return Object.hasOwn(INPUTS, type.input.block) ? INPUTS[type.input.block] : undefined;
}

/** The text in a stored content value, for when its block is not known. */
export function plainText(value: unknown): string | null {
  const text = (value as { text?: unknown } | null)?.text;
  return typeof text === 'string' ? text : null;
}

/** Whether every value of the type can be edited, so that saving replaces none unseen. */
export function canEdit(type: QuestionType): boolean {
  // A type with a design is for the studio (ADR 0028): it has no blocks to edit.
  return (
    !!type.content &&
    type.content.every(({ block }) => !!contentBlock(block)) &&
    inputBlock(type)?.scoring === type.scoring.block
  );
}

export function canEditQuestion(type: QuestionType, question: Question): boolean {
  return canEdit(type) && question.content.length === type.content.length;
}
