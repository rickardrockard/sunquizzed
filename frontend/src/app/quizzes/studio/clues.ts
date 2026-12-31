import { Design, DesignBlock } from '../../game/design/design';
import { Block, Model, StudioArea, drags, playable } from './model';

/** Text, pictures and layers of a map that come later, for fewer points (docs/contracts/studio.md). */

export const MAX_STEPS = 8;

/** At how many steps a design comes. */
export function stepsOf({ rows }: Design): number {
  return Math.max(
    1,
    ...rows
      .flat()
      .flatMap((area) => area.blocks)
      .flatMap((block) => [
        block.step ?? 1,
        ...Object.values(block.layerSteps ?? {}),
        ...(block.parts ?? []).map((part) => part.step ?? 1),
      ]),
  );
}

/** How many steps the model has so far, also with blocks still empty. */
export function stepsOfBlocks({ rows }: Model): number {
  return Math.max(
    1,
    ...rows
      .flat()
      .flatMap((area) => area.blocks)
      .flatMap((block) => [
        block.step ?? 1,
        ...Object.values(block.map?.layerSteps ?? {}),
        ...(block.parts ?? []).map((part) => part.step ?? 1),
      ]),
  );
}

/** What the studio suggests that step `step` of `count` gives, when the first gives `points`. */
export function suggestedAt(points: number, step: number, count: number): number {
  const share = (count - step + 1) / count;
  if (points < 10) {
    return step === 1 ? points : Math.min(points, Math.max(1, Math.round(points * share)));
  }
  const round = points < 200 ? 5 : 50;
  return Math.max(1, Math.round((points * share) / round) * round);
}

/** The points from step 2 on: the host's where written, else the suggested ones. */
export function stepPointsOf({ cluePoints }: Model, points: number, count: number): number[] {
  return Array.from({ length: count - 1 }, (_, index) => {
    const own = cluePoints?.[index + 2];
    if (own === undefined) {
      return suggestedAt(points, index + 2, count);
    }
    return /^\d{1,4}$/.test(own.trim()) ? Number(own) : -1;
  });
}

/** A design with the steps of the model's blocks; without clues, with none. */
export function withClues(model: Model, design: Design): Design {
  if (!model.clues) {
    return design;
  }
  const source = new Map(
    model.rows
      .flat()
      .flatMap((area) => area.blocks)
      .map((block) => [block.id, block]),
  );
  // What is answered with, and what things are dragged to, is there from the start.
  const answering = new Set(design.asks.flatMap((ask) => [...ask.blocks, ...(ask.to ?? [])]));
  for (const area of design.rows.flat().filter((area) => answering.has(area.id))) {
    area.blocks.forEach((block) => answering.add(block.id));
  }
  const stepped = (block: DesignBlock): DesignBlock => {
    const from = source.get(block.id);
    if (block.block === 'map') {
      const layers = Object.entries(from?.map?.layerSteps ?? {}).filter(
        ([layer, step]) => step > 1 && block.layers?.includes(layer),
      );
      return layers.length ? { ...block, layerSteps: Object.fromEntries(layers) } : block;
    }
    const step = from?.step ?? 1;
    const made = step > 1 && !answering.has(block.id) ? { ...block, step } : block;
    if (!block.parts) {
      return made;
    }
    // A part that comes with its block says nothing of it.
    const later = (from?.parts ?? []).map((part) => part.step ?? 1);
    return {
      ...made,
      parts: block.parts.map((part, at) =>
        later[at] > (made.step ?? 1) ? { ...part, step: later[at] } : part,
      ),
    };
  };
  const rows = design.rows.map((row) =>
    row.map((area) => ({ ...area, blocks: area.blocks.map(stepped) })),
  );
  return { ...design, rows };
}

/** As players see it at `step`: what is to come is hidden. */
export function atStep(design: Design, step: number): Design {
  const rows = design.rows.map((row) =>
    row.map((area) => ({
      ...area,
      blocks: area.blocks.map((block): DesignBlock => {
        if ((block.step ?? 1) > step) {
          return { id: block.id, block: block.block, step: block.step, hidden: true };
        }
        if (block.parts) {
          const own = block.step ?? 1;
          return {
            ...block,
            parts: block.parts.map((part) =>
              (part.step ?? own) > step ? { step: part.step, hidden: true } : part,
            ),
          };
        }
        const later = block.layerSteps ?? {};
        return block.layers
          ? { ...block, layers: block.layers.filter((layer) => (later[layer] ?? 1) <= step) }
          : block;
      }),
    })),
  );
  return { ...design, rows };
}

const written = (block: DesignBlock) => !!(block.text || block.file);

/** The key of what is left to do with the clues, or null. */
export function clueTodo(model: Model, design: Design, points: number): string | null {
  if (!model.clues) {
    return null;
  }
  const count = stepsOf(design);
  if (count < 2) {
    return 'studio.todo.clues';
  }
  const all = design.rows.flat().flatMap((area) => area.blocks);
  for (let step = 2; step <= count; step++) {
    const shows = all.some(
      (block) =>
        (block.step === step && written(block)) ||
        (block.parts ?? []).some((part) => part.step === step) ||
        Object.values(block.layerSteps ?? {}).includes(step),
    );
    if (!shows) {
      return 'studio.todo.clueGap';
    }
  }
  const given = [points, ...stepPointsOf(model, points, count)];
  return given.some((value, i) => value < 0 || value > 2000 || (i > 0 && value > given[i - 1]))
    ? 'studio.todo.cluePoints'
    : null;
}

/**
 * Whether a block can come later: a text or a picture that is not answered with, and that nothing
 * is dragged to.
 */
export const canComeLater = (model: Model, area: StudioArea, block: Block) =>
  !area.answers &&
  !drags(model).some(({ goals }) => goals.some(({ id }) => id === area.id || id === block.id)) &&
  !area.blocks.some((each) => each.block === 'scale') &&
  (block.block === 'text' || block.block === 'media');

/**
 * Turned on, each clue after the first comes a step later, if the host has chosen none; the first
 * is often the question itself. A sound or video is heard from the start: its parts are the clues.
 */
export function turnOn(model: Model): void {
  model.clues = !model.clues;
  const later = model.rows
    .flat()
    .flatMap((area) =>
      area.blocks.filter((block) => canComeLater(model, area, block) && !playable(block)),
    );
  const inParts = model.rows
    .flat()
    .flatMap((area) => area.blocks)
    .filter((block) => (block.parts?.length ?? 0) > 1);
  // Parts that are chosen already are the clues: the first part, then the next.
  if (model.clues && !later.some((block) => (block.step ?? 1) > 1)) {
    for (const block of inParts) {
      if (!block.parts!.some((part) => (part.step ?? 1) > 1)) {
        block.parts!.forEach((part, at) => (part.step = Math.min(MAX_STEPS, at + 1)));
      }
    }
  }
  if (model.clues && !inParts.length && !later.some((block) => (block.step ?? 1) > 1)) {
    later.slice(1, MAX_STEPS).forEach((block, index) => (block.step = index + 2));
  }
}

/** A press on a layer: off, from the start, at clue 2, at clue 3 and so on, off again. */
export function nextLayerStep(on: boolean, step: number, count: number): number | null {
  if (!on) {
    return 1;
  }
  return step < Math.min(MAX_STEPS, Math.max(3, count + 1)) ? step + 1 : null;
}

/** Whether a later part of a sound or video is a clue: then it stays, so that the part is heard. */
export const hasLaterParts = (block: Block) =>
  (block.parts ?? []).some((part) => (part.step ?? 1) > (block.step ?? 1));

/**
 * A first choice of what stays, for the host to see and change, by where things stand and never by
 * what they say: where later clues come, the first of several things there from the start stays,
 * and the rest are the first clue; elsewhere all stay. What has been chosen is left as it is.
 */
export function chooseStays(model: Model): void {
  for (const area of model.rows.flat()) {
    const own = area.blocks.filter(
      (block) => canComeLater(model, area, block) && !hasLaterParts(block),
    );
    const first = own.filter((block) => (block.step ?? 1) < 2);
    const clued = own.length > first.length;
    first.forEach((block, at) => (block.stays ??= !clued || (at === 0 && first.length > 1)));
  }
}
