import type { Topic } from './help-texts';

/** The subjects of the manual in their order, and the texts in each. */
export const SUBJECTS: { id: string; sv: string; en: string; topics: Topic[] }[] = [
  {
    id: 'getting-started',
    sv: 'Kom igång',
    en: 'Getting started',
    topics: ['start-make', 'start-host', 'start-play', 'start-alone'],
  },
  {
    id: 'quiz',
    sv: 'Quizet',
    en: 'The quiz',
    topics: ['timing', 'playback', 'pages', 'share', 'practice'],
  },
  {
    id: 'studio',
    sv: 'Studion',
    en: 'The studio',
    topics: [
      'areas',
      'flags',
      'groups',
      'answers',
      'map',
      'near',
      'parts',
      'scale',
      'typing',
      'clues',
      'clips',
    ],
  },
  { id: 'game', sv: 'Under spelet', en: 'During the game', topics: ['phone', 'judging'] },
  {
    id: 'account',
    sv: 'Konto och administration',
    en: 'Account and administration',
    topics: ['google', 'administrator', 'privacy'],
  },
];

/** Texts that no question mark opens. */
export const MANUAL_ONLY: Topic[] = [
  'start-make',
  'start-host',
  'start-play',
  'start-alone',
  // Each of the three choices is explained where it is made.
  'answers',
  'privacy',
];
