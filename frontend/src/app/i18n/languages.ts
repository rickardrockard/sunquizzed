/** The languages of the interface, each under the name that its own readers look for. */
export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'sv', name: 'Svenska' },
] as const;

export type Language = (typeof LANGUAGES)[number]['code'];

const KEY = 'sunquizzed.language';

function supported(tag: string | null | undefined): Language | undefined {
  const primary = tag?.split('-')[0].toLowerCase();
  return LANGUAGES.find((language) => language.code === primary)?.code;
}

/** What was chosen here before, otherwise the first of the browser's languages that there is. */
export function preferredLanguage(): Language {
  let chosen: string | null = null;
  try {
    chosen = localStorage.getItem(KEY);
  } catch {
    // The browser refuses to store: its own language decides every time.
  }
  return supported(chosen) ?? navigator.languages.map(supported).find(Boolean) ?? 'en';
}

export function rememberLanguage(language: Language): void {
  try {
    localStorage.setItem(KEY, language);
  } catch {
    // The choice lasts until the page is loaded again.
  }
}
