/** The designs of questions that the tests put into quizzes through the API. */

const text = (id: string, words: string) => ({ id, block: 'text', text: words });

/**
 * Words above options to press, with the ids `a`, `b`, ... `right` names the right ones by id, and
 * more than one of them, or `many`, makes it a question where several are picked.
 */
export function choice(
  asked: string,
  options: string[],
  right: string[] = ['a'],
  { files = [] as string[], many = right.length > 1 } = {},
) {
  const blocks = options.map((option, i) => text('abcdefgh'[i], option));
  const media = files.map((file, i) => ({ id: `m${i}`, block: 'media', file }));
  return {
    rows: [
      [{ id: 'a1', blocks: [text('q', asked)] }],
      // Each picture in an area of its own, beside the others.
      ...(media.length
        ? [media.map((block) => ({ id: `area-${block.id}`, blocks: [block] }))]
        : []),
      [{ id: 'a2', blocks }],
    ],
    asks: [
      {
        id: 'k1',
        do: 'click',
        pick: many ? 'many' : 'one',
        blocks: blocks.map((block) => block.id),
        right,
      },
    ],
  };
}

/** Words above a field to write the answer in. */
export function typed(asked: string, texts: string[]) {
  return {
    rows: [
      [{ id: 'a1', blocks: [text('q', asked)] }],
      [{ id: 'a2', blocks: [{ id: 'f', block: 'field' }] }],
    ],
    asks: [{ id: 'k1', do: 'type', blocks: ['f'], right: { texts } }],
  };
}

/** An info page: words, and nothing to answer. */
export function infoPage(...words: string[]) {
  return {
    rows: words.map((line, i) => [{ id: `a${i}`, blocks: [text(`t${i}`, line)] }]),
    asks: [],
  };
}
