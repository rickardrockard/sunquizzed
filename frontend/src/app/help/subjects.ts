import type { Topic } from './help-texts';

/** The subjects of the manual in their order, and the texts in each. */
export const SUBJECTS: { id: string; sv: string; en: string; topics: Topic[] }[] = [
  {
    id: 'getting-started',
    sv: 'Kom igång',
    en: 'Getting started',
    topics: ['start-make', 'start-host', 'start-play', 'start-alone'],
  },
  { id: 'quiz', sv: 'Quizet', en: 'The quiz', topics: ['timing', 'playback', 'share', 'practice'] },
  { id: 'game', sv: 'Under spelet', en: 'During the game', topics: ['phone'] },
];

/** Texts that no question mark opens. */
export const MANUAL_ONLY: Topic[] = ['start-make', 'start-host', 'start-play', 'start-alone'];
