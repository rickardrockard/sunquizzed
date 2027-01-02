/** Suggestions while typing: see "Typing" in docs/contracts/studio.md. */

export interface ListItem {
  id: string;
  /** In the app's language. */
  name: string;
  /** The name in the other language, and others that may be typed. */
  also?: string[];
  /** What tells two of the same name apart. It can be typed after the name. */
  where?: string;
  /** A picture that the suggestion shows, as a country's flag. */
  image?: string;
  /** Comes first of those with the same name. */
  capital?: boolean;
}

/** Letters that are not a letter with an accent. */
const LETTERS: Record<string, string> = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', đ: 'd', ł: 'l' };

/** Without case, accents and signs. */
export function plain(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\p{M}'’.]/gu, '')
    .replace(/[øæœßđł]/g, (letter) => LETTERS[letter])
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** How many letters before a list of this size says anything. */
export const lettersNeeded = (size: number) => (size > 50 ? 2 : 1);

export const MOST = 4;

/**
 * Those whose name begins with what is typed, then those with a word that does, each by alphabet.
 * From the whole list, so that they say nothing about what is right.
 */
export function suggest(
  items: ListItem[],
  typed: string,
  language: string,
): (ListItem & { matched: string })[] {
  const sought = plain(typed);
  if (sought.length < lettersNeeded(items.length)) {
    return [];
  }
  const hits: { rank: number; item: ListItem & { matched: string } }[] = [];
  for (const item of items) {
    let rank = 0;
    let matched = '';
    for (const name of [item.name, ...(item.also ?? [])]) {
      const text = plain(name);
      // With many of one name, only four fit: the country written after it picks one.
      const placed =
        item.where &&
        sought.startsWith(`${text} `) &&
        `${text} ${plain(item.where)}`.startsWith(sought);
      const own = placed || text.startsWith(sought) ? 2 : ` ${text}`.includes(` ${sought}`) ? 1 : 0;
      if (own > rank) {
        rank = own;
        matched = name;
      }
    }
    if (rank) {
      hits.push({ rank, item: { ...item, matched } });
    }
  }
  const order = new Intl.Collator(language);
  return hits
    .sort(
      (a, b) =>
        b.rank - a.rank ||
        order.compare(a.item.name, b.item.name) ||
        Number(!!b.item.capital) - Number(!!a.item.capital) ||
        order.compare(a.item.where ?? '', b.item.where ?? ''),
    )
    .slice(0, MOST)
    .map(({ item }) => item);
}

const whole = (text: string) => text.normalize().trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The one entry that has what is typed as its whole name, as it is shown, whatever the case. None
 * where several have it.
 */
export function typedInFull(items: ListItem[], typed: string): string | undefined {
  const sought = whole(typed);
  const found = items.filter(({ name, where }) =>
    [name, where ? `${name}, ${where}` : name].some((each) => whole(each) === sought),
  );
  return sought && found.length === 1 ? found[0].id : undefined;
}

/** The name of the chosen one, with what tells it from others of that name. */
export function titleOf(items: ListItem[], id: string): string | undefined {
  const item = items.find((each) => each.id === id);
  const shared = items.some((other) => other !== item && other.name === item?.name);
  return item && shared && item.where ? `${item.name}, ${item.where}` : item?.name;
}
