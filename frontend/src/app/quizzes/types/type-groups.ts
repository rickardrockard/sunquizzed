import { TranslateService } from '@ngx-translate/core';
import { QuestionType } from '../quiz-api';

export interface TypeGroup {
  /** Translation key of the heading. */
  label: 'types.yours' | 'types.others' | 'types.builtIn';
  types: QuestionType[];
}

/** Built-in types are those that the app has names of its own for (ADR 0018). */
export function isBuiltIn(type: QuestionType, translate: TranslateService): boolean {
  const key = 'questionType.' + type.id + '.name';
  return translate.instant(key) !== key;
}

/**
 * The types in the groups a host looks in: the ready-made ones first, in the server's order, then
 * the made ones by name. Empty groups are left out.
 */
export function groupTypes(
  types: QuestionType[],
  translate: TranslateService,
  language: string,
): TypeGroup[] {
  const byName = (a: QuestionType, b: QuestionType) => a.name.localeCompare(b.name, language);
  const made = types.filter((type) => !isBuiltIn(type, translate));
  const groups: TypeGroup[] = [
    { label: 'types.builtIn', types: types.filter((type) => isBuiltIn(type, translate)) },
    { label: 'types.yours', types: made.filter((type) => type.own).sort(byName) },
    { label: 'types.others', types: made.filter((type) => !type.own).sort(byName) },
  ];
  return groups.filter((group) => group.types.length);
}
