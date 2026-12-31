import { inject, resource } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import type english from './help.en.json';

export type Topic = keyof typeof english;

export interface HelpText {
  title: string;
  /** Paragraphs; a list among them is a bulleted list. */
  text: (string | string[])[];
  /** More paragraphs, only while login with Google is on. */
  whenGoogle?: string[];
}

export type HelpTexts = Record<Topic, HelpText>;

const FILES = {
  sv: () => import('./help.sv.json'),
  en: () => import('./help.en.json'),
};

/** The texts in the language of the interface, fetched when first asked for. */
export function helpTexts() {
  const language = inject(TranslateService).currentLang;
  return resource({
    params: () => (language() === 'sv' ? 'sv' : 'en'),
    loader: async ({ params }) => (await FILES[params]()).default as HelpTexts,
  });
}
