import { Design, DesignBlock } from '../../game/design/design';
import { randomUuid } from '../../uuid';

/** The limits of a design (docs/contracts/studio.md). */
export const MAX = { beside: 3, areas: 8, blocks: 30, answers: 12, text: 300 };

/** A block as the studio holds it: empty ones too, until the question is saved. */
export interface Block {
  id: string;
  block: 'text' | 'media';
  text: string;
  file: string;
  width?: number;
  height?: number;
  /** A picture box that came with the suggestion the question was begun from. */
  suggested?: boolean;
}

export interface StudioArea {
  id: string;
  /** Players answer here: every block in it can be picked. */
  click: boolean;
  blocks: Block[];
}

export interface Model {
  rows: StudioArea[][];
  askId: string;
  pick: 'one' | 'many';
  /** The host has chosen `pick`: it no longer follows what is marked right. */
  touched: boolean;
  right: string[];
}

export function newBlock(block: Block['block'], text = ''): Block {
  return { id: randomUuid(), block, text, file: '' };
}

export function newArea(blocks: Block[] = [], click = false): StudioArea {
  return { id: randomUuid(), click, blocks };
}

export function emptyModel(): Model {
  return {
    rows: [[newArea()]],
    askId: randomUuid(),
    pick: 'one',
    touched: false,
    right: [],
  };
}

/** Whether the studio can show everything in the design, so that saving drops nothing unseen. */
export function canOpen({ rows, asks }: Design): boolean {
  return (
    asks.length === 1 &&
    asks[0].do === 'click' &&
    rows
      .flat(2)
      .every(({ blocks }) => blocks.every((b) => b.block === 'text' || b.block === 'media'))
  );
}

/**
 * A stored design to change or, with `copy`, a type's to start from: with ids of its own, and its
 * picture boxes remembered. `text` gives what a block of a built-in type says.
 */
export function fromDesign(
  design: Design,
  { copy = false, text = (block: DesignBlock) => block.text ?? '' } = {},
): Model {
  const ask = design.asks[0];
  const ids = new Map<string, string>();
  const id = (old: string) => {
    const kept = copy ? randomUuid() : old;
    ids.set(old, kept);
    return kept;
  };
  const rows = design.rows.map((row) =>
    row.map((area) => ({
      id: id(area.id),
      click: area.blocks.some((block) => ask.blocks.includes(block.id)),
      blocks: area.blocks.map((block): Block => ({
        id: id(block.id),
        block: block.block === 'media' ? 'media' : 'text',
        text: text(block),
        file: block.file ?? '',
        width: block.width,
        height: block.height,
        ...(copy && block.block === 'media' ? { suggested: true } : {}),
      })),
    })),
  );
  const right = ((ask.right ?? []) as string[]).map((old) => ids.get(old)!);
  return {
    rows,
    askId: copy ? randomUuid() : ask.id,
    pick: ask.pick ?? 'one',
    // A stored choice is the host's, and so is a type's "several": marking must not change it.
    touched: ask.pick === 'many' || (!copy && right.length > 0),
    right,
  };
}

export const areas = (model: Model) => model.rows.flat();
export const blocks = (model: Model) => areas(model).flatMap((area) => area.blocks);
export const full = (block: Block) =>
  block.block === 'text' ? block.text.trim() !== '' : block.file !== '';
/** The blocks of the areas where players answer, in the order of their letters. */
export const clicks = (model: Model) =>
  areas(model)
    .filter((area) => area.click)
    .flatMap((area) => area.blocks);
/** The answers there are, and those of them that are right. */
export const answers = (model: Model) => clicks(model).filter(full);
export const right = (model: Model) =>
  answers(model)
    .filter((block) => model.right.includes(block.id))
    .map((block) => block.id);

/** The key of what is left to do before the question can be saved, or null. */
export function todo(model: Model): string | null {
  if (!areas(model).some((area) => area.click)) {
    return 'studio.todo.area';
  }
  const given = answers(model).length;
  if (given < 2) {
    return clicks(model).some((block) => block.block === 'media')
      ? 'studio.todo.pictures'
      : 'studio.todo.answers';
  }
  if (given > MAX.answers) {
    return 'studio.todo.tooMany';
  }
  return right(model).length ? null : 'studio.todo.right';
}

/** The model as a design, with the blocks that `keep` says; areas without any are left out. */
function design(
  model: Model,
  keep: (block: Block) => boolean,
  write: (block: Block) => DesignBlock,
): Design {
  const rows = model.rows
    .map((row) =>
      row
        .map((area) => ({ id: area.id, blocks: area.blocks.filter(keep).map(write) }))
        .filter((area) => area.blocks.length),
    )
    .filter((row) => row.length);
  const picked = clicks(model)
    .filter(keep)
    .map((block) => block.id);
  return {
    rows,
    asks: [{ id: model.askId, do: 'click', blocks: picked, pick: model.pick }],
  };
}

const stored = ({ id, block, text, file }: Block): DesignBlock =>
  block === 'text' ? { id, block, text: text.trim() } : { id, block, file };

/** The question as it is saved: the server adds the sizes of pictures itself. */
export function questionDesign(model: Model): Design {
  const made = design(model, full, stored);
  made.asks[0].right = right(model);
  return made;
}

/** Everything, also what is still empty, for the preview. */
export function previewDesign(model: Model): Design {
  const rows = model.rows.map((row) =>
    row.map((area) => ({
      id: area.id,
      blocks: area.blocks.map(({ id, block, text, file, width, height }) => {
        if (block === 'text') {
          return text.trim() ? { id, block, text: text.trim() } : { id, block };
        }
        return file ? { id, block, file, width, height } : { id, block };
      }),
    })),
  );
  return {
    rows,
    asks: [
      {
        id: model.askId,
        do: 'click',
        blocks: clicks(model).map((block) => block.id),
        pick: model.pick,
      },
    ],
  };
}

/** What belongs to a layout: an empty picture box does too, if the suggestion had it. */
const inLayout = (block: Block) => full(block) || (block.block === 'media' && !!block.suggested);

/** The layout to share: no pictures, nothing that says what is right, and only the ticked texts. */
export function typeDesign(model: Model, ticked: ReadonlySet<string>): Design {
  return design(model, inLayout, ({ id, block, text }) =>
    block === 'text' && ticked.has(id) ? { id, block, text: text.trim() } : { id, block },
  );
}

/**
 * The same for two layouts that are equal, as the server judges it, but without looking at texts:
 * neighbours in an area of the same kind, both answers or both not, count as one.
 */
export function shape({ rows, asks }: Design): string {
  const picked = new Set(asks[0]?.blocks);
  return JSON.stringify([
    rows.map((row) =>
      row.map((area) =>
        area.blocks
          .map((block) => block.block + (picked.has(block.id) ? '*' : ''))
          .filter((kind, i, all) => kind !== all[i - 1]),
      ),
    ),
    asks[0]?.pick,
  ]);
}

export interface ShapePart {
  key: 'text' | 'picture' | 'answer' | 'pictureAnswer';
  count: number;
}

/** What a layout holds, for the name it is suggested to have. */
export function shapeParts({ rows, asks }: Design): ShapePart[] {
  const picked = new Set(asks[0]?.blocks);
  const all = rows.flat().flatMap((area) => area.blocks);
  const chosen = all.filter((block) => picked.has(block.id));
  const shown = all.filter((block) => !picked.has(block.id));
  const pictures = chosen.length > 0 && chosen.every((block) => block.block === 'media');
  const parts: ShapePart[] = [
    { key: 'text', count: shown.filter((block) => block.block === 'text').length },
    { key: 'picture', count: shown.filter((block) => block.block === 'media').length },
    { key: pictures ? 'pictureAnswer' : 'answer', count: chosen.length },
  ];
  return parts.filter((part) => part.count > 0);
}
