import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  model,
  output,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AnswerMark } from '../../ui/answer-mark';
import { LoginLink } from '../../account/login-link';
import { Icon } from '../../ui/icon';
import { Limits, MediaFile, mediaUrl } from '../media/media-api';
import { Upload, UploadFault, faultParams } from '../media/upload';
import { randomUuid } from '../../uuid';
import { Added, BlockMenu } from './menu';
import { StudioPlayable } from './playable-panel';
import { StudioMap } from './map-panel';
import {
  Block,
  MAX,
  MAX_ASKS,
  MAX_PLAYABLE,
  MAX_THINGS,
  Model,
  StudioArea,
  areas,
  askedMaps,
  askCount,
  belongsWith,
  blocks,
  follow,
  Group,
  groupNames,
  groups,
  rightOf,
  Dragging,
  drags,
  fitsGroups,
  goalOf,
  Place,
  full,
  isThing,
  soleThing,
  playable,
  newArea,
  newBlock,
  picksIn,
  removeFrom,
  scaleIn,
  switchDrag,
  yourAnswer,
} from './model';
import { canComeLater, hasLaterParts, stepsOfBlocks } from './clues';
import { StepSelect } from './step-select';
import { StudioField } from './field-panel';
import { StudioFlag } from './flag-panel';
import { Flag } from './flags';
import { isFlag } from '../../game/media/media';
import { StudioScale } from './scale-panel';
import { YearInput } from './year-input';
import { Help } from '../../help/help';

/** What a block is called in the buttons that move and remove it. */
type What =
  | 'answer'
  | 'group.answer'
  | 'text'
  | 'picture'
  | 'flag'
  | 'playable'
  | 'map'
  | 'field'
  | 'scale'
  | 'thing';

/** The areas of the question as the host builds them. */
@Component({
  selector: 'app-studio-areas',
  imports: [
    Help,
    AnswerMark,
    BlockMenu,
    Icon,
    LoginLink,
    NgTemplateOutlet,
    StudioField,
    StudioFlag,
    StudioMap,
    StudioPlayable,
    StudioScale,
    TranslatePipe,
    StepSelect,
    YearInput,
  ],
  templateUrl: './areas.html',
  styleUrls: ['./areas.css', './flagged.css', './seg.css', './switch.css', './modes.css'],
})
export class StudioAreas {
  readonly design = model.required<Model>();
  /** The uploads under way, by the block they are for. */
  readonly uploads = input.required<ReadonlyMap<string, Upload>>();
  /** What a full answer to an ask is worth: with few points a place has one distance. */
  readonly worth = input.required<(ask: string) => number>();
  /** A picture is to be chosen for a block. */
  readonly picture = output<string>();
  /** Whether the quiz plays sound and video on the players' phones. */
  readonly onPhones = input(false);
  /** A block's file is to be chosen among the host's own. */
  readonly own = output<string>();
  /** A file of the host's own has come for a block, from a link. */
  readonly fetched = output<{ block: string; file: MediaFile }>();
  /** A sound or video has said how long it is. */
  readonly measured = output<{ file: string; seconds: number }>();
  /** A file was dropped on a picture's box, or chosen for a sound or video. */
  readonly dropped = output<{ block: string; file: File; limits?: Limits }>();
  /** Something with content is gone: what was there before it went. */
  readonly removed = output<{ key: string; before: Model }>();

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  protected readonly max = MAX;
  protected readonly url = mediaUrl;

  protected readonly all = computed(() => areas(this.design()));
  private readonly grouped = computed(() => groups(this.design()));
  /** The group that an area's blocks are picked in, by the area. */
  private readonly groupsByArea = computed(
    () => new Map(this.grouped().flatMap((group) => group.areas.map((area) => [area.id, group]))),
  );
  protected groupOf(area: StudioArea): Group | undefined {
    return this.groupsByArea().get(area.id);
  }
  /** Nothing else is asked for: then a press on the one answer sends it. */
  protected readonly alone = computed(() => askCount(this.design()) < 2);
  /** With several, letters say nothing without their area. */
  protected readonly several = computed(() => this.grouped().length > 1);
  /** How many areas are picked in: with one there is nothing to join it to. */
  protected readonly picking = computed(() => this.groupsByArea().size);
  /** Whether a group ends with this area, where its settings are. */
  protected lastOf(area: StudioArea): boolean {
    return this.groupOf(area)?.areas.at(-1)?.id === area.id;
  }
  private readonly names = computed(() => groupNames(this.design()));
  /**
   * The other areas' groups that an area can be joined to, and the one it is joined to. With one
   * group there is no name to call it by, only where it is.
   */
  protected joinable(area: StudioArea): { id: string; name: string | null; area: number }[] {
    return this.grouped().flatMap((group) => {
      const other = group.areas.find((each) => each.id !== area.id);
      if (!other) {
        return [];
      }
      const called = this.names().get(group.id);
      const name = called
        ? (called.name ?? this.translate.instant('studio.group.choice', called))
        : null;
      return [{ id: group.id, name, area: this.areaNumber(other) }];
    });
  }
  protected joined(area: StudioArea): string {
    const group = this.groupOf(area);
    return group && group.areas.length > 1 ? group.id : '';
  }
  protected join(area: StudioArea, to: string): void {
    this.change((design) => belongsWith(design, area.id, to));
    this.focus(`[data-area="${area.id}"] .group-with`);
  }
  private readonly dragged = computed(
    () => new Map(drags(this.design()).map((each) => [each.area.id, each])),
  );
  protected draggingOf(area: StudioArea): Dragging | undefined {
    return this.dragged().get(area.id);
  }
  protected readonly goalOf = goalOf;
  protected readonly modes = [
    { kind: 'pick', label: 'studio.drag.pick', say: 'studio.drag.sayPick' },
    { kind: 'pairs', label: 'studio.drag.pairs', say: 'studio.drag.sayPairs' },
    { kind: 'sort', label: 'studio.drag.sort', say: 'studio.drag.saySort' },
  ] as const;
  private readonly translate = inject(TranslateService);
  private readonly language = this.translate.currentLang;

  protected faultParams(fault: UploadFault) {
    return faultParams(fault, this.language() ?? 'en');
  }
  /** What names a place in the list of where a thing belongs. */
  protected placeName(place: Place, index: number): string {
    this.language();
    const text = place.blocks.find((block) => block.block === 'text' && block.text.trim())?.text;
    return text
      ? text.trim().slice(0, 40)
      : this.translate.instant('studio.drag.place', { number: index + 1 });
  }

  protected belongs(id: string, to: string): void {
    this.change((design) => {
      find(design, id).block.to = to || undefined;
      // What another held by its position only is no longer free.
      for (const dragging of drags(design)) {
        for (const thing of dragging.things) {
          thing.to = goalOf(dragging, thing) || undefined;
        }
      }
    });
  }

  /** What players do with a list; the other side is made if it is missing. */
  protected setMode(area: StudioArea, mode: 'pick' | 'pairs' | 'sort'): void {
    if (area.drag?.kind === mode || (mode === 'sort' && this.tooManyGroups(area))) {
      return;
    }
    this.change((design) => {
      const found = areas(design).find((other) => other.id === area.id)!;
      found.answers = true;
      if (found.drag && mode !== 'pick') {
        // Something to make the new places of: otherwise they are made empty, below.
        const made = drags(design).find((each) => each.area.id === area.id)!;
        if (made.goals.length) {
          switchDrag(design, area.id, mode);
          return;
        }
      }
      if (mode === 'pick') {
        delete found.drag;
        return;
      }
      found.drag = { ask: found.drag?.ask ?? randomUuid(), kind: mode };
      removeFrom(design, found.blocks);
      const places = drags(design).find((each) => each.area.id === area.id)!.goals.length;
      const at = design.rows.findIndex((row) => row.includes(found));
      const empty = () => newArea([newBlock('text')]);
      if (mode === 'pairs' && !places) {
        const count = Math.max(2, found.blocks.filter(isThing).length);
        const beside = newArea(Array.from({ length: count }, () => newBlock('text')));
        const row = design.rows[at];
        if (row.length < MAX.beside) {
          row.splice(row.indexOf(found), 0, beside);
        } else {
          design.rows.splice(at, 0, [beside]);
        }
      } else if (mode === 'sort' && places < 2) {
        design.rows.splice(at, 0, [empty(), empty()]);
      }
    });
    this.focus(`[data-area="${area.id}"] .mode-${mode}`);
  }

  protected readonly allPlayable = computed(
    () => blocks(this.design()).filter(playable).length >= MAX_PLAYABLE,
  );
  /** More is paired with than there can be groups: switching would lose some of it. */
  protected tooManyGroups(area: StudioArea): boolean {
    const dragging = drags(this.design()).find((each) => each.area.id === area.id);
    return dragging?.drag.kind === 'pairs' && !fitsGroups(dragging);
  }

  protected readonly fullAreas = computed(() => this.all().length >= MAX.areas);
  protected readonly fullBlocks = computed(() => blocks(this.design()).length >= MAX.blocks);
  /** Nothing is marked although there is something to mark: the buttons are pointed out. */
  protected nudge(area: StudioArea): boolean {
    const group = this.groupOf(area);
    return !!group && group.blocks.filter(full).length > 1 && !rightOf(this.design(), group).length;
  }
  protected readonly marked = (id: string) => this.design().right.includes(id);
  protected rightCount(group: Group): number {
    const marked = group.blocks.filter((block) => this.marked(block.id));
    return rightOf(this.design(), group).length || marked.length;
  }
  /** Room for two answers, and one more thing to ask for. */
  protected readonly noGroup = computed(
    () =>
      askCount(this.design()) >= MAX_ASKS ||
      (this.all().length >= MAX.areas && !spare(this.design())) ||
      blocks(this.design()).length > MAX.blocks - 2,
  );
  private readonly mapsAsked = computed(
    () => new Set(askedMaps(this.design()).map((block) => block.id)),
  );
  protected readonly asked = (id: string) => this.mapsAsked().has(id);
  protected readonly picks = picksIn;
  protected readonly hasMap = (area: StudioArea) => area.blocks.some((b) => b.block === 'map');
  /**
   * A field and a scale are answered anyway: the switch would only make answers of their
   * neighbours.
   */
  protected readonly switched = (area: StudioArea) =>
    !this.design().page &&
    !scaleIn(area) &&
    !area.drag &&
    (area.answers || !area.blocks.some((b) => b.block === 'field'));
  protected readonly scaleIn = scaleIn;
  protected readonly isThing = isThing;
  /** The placeholder of a scale's only thing, which is saved if nothing is written. */
  protected unnamed(area: StudioArea, block: Block): string | null {
    const scale = scaleIn(area)?.scale;
    return scale && soleThing(scale, area.blocks.filter(isThing))?.id === block.id
      ? yourAnswer(this.language() ?? 'en')
      : null;
  }
  protected readonly playable = playable;
  protected readonly isFlag = isFlag;
  /** The first flag of the question, where flags are explained. */
  protected readonly firstFlag = computed(() => blocks(this.design()).find(isFlag)?.id);
  /** A thing's number among those of its scale, from 1. */
  protected thingNumber(area: StudioArea, block: Block): number {
    return area.blocks.filter(isThing).indexOf(block) + 1;
  }

  protected whatIs(area: StudioArea, one: Block): What {
    const { block } = one;
    if (playable(one)) {
      return 'playable';
    }
    if (block === 'scale' || ((scaleIn(area) || area.drag) && isThing({ block }))) {
      return block === 'scale' ? 'scale' : 'thing';
    }
    return block === 'field'
      ? 'field'
      : picksIn(area)
        ? 'answer'
        : block === 'media'
          ? isFlag(one)
            ? 'flag'
            : 'picture'
          : block;
  }

  protected readonly later = (area: StudioArea, block: Block) =>
    canComeLater(this.design(), area, block);
  /** An area with texts or pictures that can come later has a button for one more. */
  protected readonly clueRoom = (area: StudioArea) =>
    !!this.design().clues && area.blocks.some((block) => this.later(area, block));
  /** How many steps the clues have. */
  protected readonly steps = computed(() => stepsOfBlocks(this.design()));

  protected readonly laterParts = hasLaterParts;

  /** When it comes, as the choice shows it: 0 is all the time. */
  protected when(block: Block): number {
    const step = block.step ?? 1;
    return this.design().replace && step < 2 && (block.stays || hasLaterParts(block)) ? 0 : step;
  }

  protected setStep(id: string, step: number): void {
    this.change((design) => {
      const { block } = find(design, id);
      if (step === 0) {
        delete block.step;
        block.stays = true;
      } else {
        block.step = step;
        // While the earlier clues are kept, "from the start" says nothing of staying.
        if (step > 1 || design.replace) {
          block.stays = false;
        }
      }
    });
  }

  /** A text of its own for the next clue. */
  protected addClue(area: StudioArea): void {
    const block = { ...newBlock('text'), step: Math.min(8, this.steps() + 1) };
    this.change((design) =>
      areas(design)
        .find((other) => other.id === area.id)!
        .blocks.push(block),
    );
    this.focus(`[data-block="${block.id}"] textarea`);
  }

  protected letter(area: StudioArea, block: Block): number {
    return this.groupOf(area)?.blocks.indexOf(block) ?? -1;
  }

  protected areaNumber(area: StudioArea): number {
    return this.all().indexOf(area) + 1;
  }

  protected noMoreAnswers(area: StudioArea): boolean {
    return (
      this.fullBlocks() ||
      (this.groupOf(area)?.blocks.length ?? 0) >= MAX.answers ||
      (!!(scaleIn(area) || area.drag) && area.blocks.filter(isThing).length >= MAX_THINGS)
    );
  }

  protected write(id: string, text: string): void {
    this.change((design) => (find(design, id).block.text = text));
  }

  protected setFlag(id: string, { file, width, height }: Flag): void {
    this.change((design) => Object.assign(find(design, id).block, { file, width, height }));
  }

  /** What one more answer or thing is, by the last one: one more beside a flag is a flag. */
  protected more(area: StudioArea): Added {
    const last = area.blocks.at(-1)!;
    return isFlag(last) ? 'flag' : last.block;
  }

  protected place(id: string, value: string): void {
    this.change((design) => (find(design, id).block.value = value));
  }

  protected mark(area: StudioArea, id: string): void {
    this.change((design) => {
      design.right = design.right.includes(id)
        ? design.right.filter((other) => other !== id)
        : [...design.right, id];
      follow(design, area.group);
    });
  }

  protected setPick(group: string, pick: 'one' | 'many'): void {
    this.change((design) => (design.picks[group] = { pick, touched: true }));
  }

  protected toggle(area: StudioArea): void {
    this.change((design) => {
      const found = areas(design).find((other) => other.id === area.id)!;
      found.answers = !found.answers;
    });
  }

  protected add(area: StudioArea, added: Added): void {
    if (this.noMoreAnswers(area)) {
      return;
    }
    const kind = added === 'playable' || added === 'flag' ? 'media' : added;
    const block: Block = {
      ...newBlock(kind),
      // Until a file says what it is.
      ...(added === 'playable' ? { kind: 'sound' as const } : {}),
      ...(added === 'flag' ? { kind: 'flag' as const } : {}),
    };
    this.change((design) => {
      const found = areas(design).find((other) => other.id === area.id)!;
      if (kind !== 'scale') {
        found.blocks.push(block);
        return;
      }
      // What is there goes on the scale, which stands first; with nothing there, one empty thing.
      delete found.drag;
      removeFrom(design, found.blocks);
      found.answers = false;
      found.blocks.unshift(block);
      if (!found.blocks.some(isThing) && blocks(design).length < MAX.blocks) {
        found.blocks.push(newBlock('text'));
      }
    });
    this.focus(
      `[data-block="${block.id}"] :is(textarea, .pic, .upload, .find, .how .seg button, input)`,
    );
    if (added === 'media') {
      this.picture.emit(block.id);
    }
  }

  /** Enter goes to the next answer, as in a list. */
  protected next(event: Event, area: StudioArea, block: Block): void {
    if (!(picksIn(area) || scaleIn(area) || area.drag) || (event as KeyboardEvent).shiftKey) {
      return;
    }
    event.preventDefault();
    const after = area.blocks[area.blocks.indexOf(block) + 1];
    if (after) {
      this.focus(`[data-block="${after.id}"] :is(textarea, .pic, input)`);
    } else {
      this.add(area, 'text');
    }
  }

  protected removeBlock(area: StudioArea, block: Block): void {
    const before = this.design();
    this.change((design) => {
      const { list, index } = find(design, block.id);
      list.splice(index, 1);
      removeFrom(design, [block]);
      // Without its map an area that pins has nothing to answer: its texts are no answers.
      if (block.block === 'map') {
        const found = areas(design).find((other) => other.id === area.id)!;
        found.answers &&= found.blocks.some((other) => other.block === 'map');
      }
    });
    if (full(block)) {
      this.removed.emit({ key: 'studio.removed', before });
    }
    this.focus(`[data-area="${area.id}"] .add`);
  }

  protected blockUp(block: Block): void {
    this.change((design) => {
      const { list, index } = find(design, block.id);
      // The scale stays first.
      if (index > 0 && list[index - 1].block !== 'scale') {
        list.splice(index - 1, 0, ...list.splice(index, 1));
      }
    });
    this.focus(`[data-block="${block.id}"] .up`);
  }

  protected removeArea(area: StudioArea): void {
    const before = this.design();
    this.change((design) => {
      design.rows = design.rows
        .map((row) => row.filter((other) => other.id !== area.id))
        .filter((row) => row.length);
      removeFrom(design, area.blocks);
    });
    if (area.blocks.some(full)) {
      this.removed.emit({ key: 'studio.areaRemoved', before });
    }
    this.focus('[data-area] .add');
  }

  /** Moves a row, or an area within or between rows; `focus` names the button to stay on. */
  protected move(area: StudioArea, how: 'up' | 'down' | 'beside' | 'own' | 'swap'): void {
    this.change((design) => {
      const at = design.rows.findIndex((row) => row.some((other) => other.id === area.id));
      const row = design.rows[at];
      const index = row.findIndex((other) => other.id === area.id);
      if (how === 'up' || how === 'down') {
        const to = at + (how === 'up' ? -1 : 1);
        if (to >= 0 && to < design.rows.length) {
          design.rows.splice(to, 0, ...design.rows.splice(at, 1));
        }
      } else if (how === 'beside') {
        design.rows[at - 1].push(...row);
        design.rows.splice(at, 1);
      } else if (how === 'own') {
        design.rows.splice(at + 1, 0, row.splice(index, 1));
      } else {
        const [moved] = row.splice(index, 1);
        row.splice((index + 1) % (row.length + 1), 0, moved);
      }
    });
    const button = how === 'beside' ? 'own' : how === 'own' ? 'beside' : how;
    this.focus(`[data-area="${area.id}"] .${button}`);
  }

  protected newArea(beside: boolean): void {
    if (this.fullAreas()) {
      return;
    }
    const area = newArea();
    this.change((design) => {
      const last = design.rows.at(-1);
      if (beside && last && last.length < MAX.beside) {
        last.push(area);
      } else {
        design.rows.push([area]);
      }
    });
    this.focus(`[data-area="${area.id}"] .add`);
  }

  /**
   * A name and two answers to choose from below what is there. An empty last area takes the name;
   * where there is room for one area only, the group goes without.
   */
  protected newGroup(): void {
    if (this.noGroup()) {
      return;
    }
    const name = newBlock('text');
    const answers = [newBlock('text'), newBlock('text')];
    const empty = spare(this.design());
    const free = MAX.areas - this.all().length + (empty ? 1 : 0);
    const named = free > 1 && blocks(this.design()).length <= MAX.blocks - 3;
    this.change((design) => {
      const last = empty && areas(design).find((area) => area.id === empty.id)!;
      if (named) {
        if (last) {
          last.blocks.push(name);
        } else {
          design.rows.push([newArea([name])]);
        }
        design.rows.push([newArea(answers, true)]);
      } else if (last) {
        last.answers = true;
        last.blocks.push(...answers);
      } else {
        design.rows.push([newArea(answers, true)]);
      }
    });
    this.focus(`[data-block="${(named ? name : answers[0]).id}"] textarea`);
  }

  protected allowed(event: DragEvent): void {
    event.preventDefault();
    (event.currentTarget as Element).classList.toggle('over', event.type === 'dragover');
  }

  protected drop(event: DragEvent, block: Block): void {
    this.allowed(event);
    const file = event.dataTransfer?.files[0];
    if (file?.type.startsWith('image/')) {
      this.dropped.emit({ block: block.id, file });
    }
  }

  private change(edit: (design: Model) => unknown): void {
    const design = structuredClone(this.design());
    edit(design);
    this.design.set(design);
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}

/** The last area, if it is on a row of its own with nothing in it: nothing of it is saved. */
function spare(design: Model): StudioArea | undefined {
  const row = design.rows.at(-1)!;
  const [area] = row;
  return row.length === 1 && !area.blocks.length && !area.answers ? area : undefined;
}

function find(design: Model, id: string) {
  const list = areas(design).find((area) => area.blocks.some((block) => block.id === id))!.blocks;
  const index = list.findIndex((block) => block.id === id);
  return { list, index, block: list[index] };
}
