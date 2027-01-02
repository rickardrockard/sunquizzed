import type { Locator } from '@playwright/test';

/** The words in these elements that are broken across lines; a hyphen is a place to break. */
export function brokenWords(locator: Locator) {
  return locator.evaluateAll((all) =>
    all.flatMap((element) => {
      const found: string[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of node.textContent!.matchAll(/[^\s-]+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          const lines = new Set([...range.getClientRects()].map((box) => Math.round(box.top)));
          if (lines.size > 1) found.push(word[0]);
        }
      }
      return found;
    }),
  );
}
