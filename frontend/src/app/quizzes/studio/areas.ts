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
import { TranslatePipe } from '@ngx-translate/core';
import { AnswerMark } from '../../ui/answer-mark';
import { Icon } from '../../ui/icon';
import { mediaUrl } from '../media/media-api';
import { Upload } from '../media/upload';
import { BlockMenu } from './menu';
import { StudioMap } from './map-panel';
import {
  Block,
  ClickAsk,
  MAX,
  Model,
  StudioArea,
  answerIn,
  answers,
  areas,
  blocks,
  clicks,
  full,
  newArea,
  newBlock,
  picksIn,
  pinMap,
  right,
  settle,
} from './model';

/** What a block is called in the buttons that move and remove it. */
type What = 'answer' | 'text' | 'picture' | 'map';

/** The areas of the question as the host builds them. */
@Component({
  selector: 'app-studio-areas',
  imports: [AnswerMark, BlockMenu, Icon, NgTemplateOutlet, StudioMap, TranslatePipe],
  templateUrl: './areas.html',
  styleUrls: ['./areas.css', './seg.css', './switch.css'],
})
export class StudioAreas {
  readonly design = model.required<Model>();
  /** The uploads under way, by the block they are for. */
  readonly uploads = input.required<ReadonlyMap<string, Upload>>();
  /** What a full answer is worth: with few points a place has one distance. */
  readonly points = input.required<number>();
  /** A picture is to be chosen for a block. */
  readonly picture = output<string>();
  /** A file was dropped on a picture's box. */
  readonly dropped = output<{ block: string; file: File }>();
  /** Something with content is gone: what was there before it went. */
  readonly removed = output<{ key: string; before: Model }>();

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  protected readonly max = MAX;
  protected readonly url = mediaUrl;

  protected readonly all = computed(() => areas(this.design()));
  private readonly picked = computed(() => clicks(this.design()));
  protected readonly lastClick = computed(() => this.all().filter(picksIn).at(-1)?.id);
  protected readonly fullAreas = computed(() => this.all().length >= MAX.areas);
  protected readonly fullBlocks = computed(() => blocks(this.design()).length >= MAX.blocks);
  /** Nothing is marked although there is something to mark: the buttons are pointed out. */
  protected readonly nudge = computed(
    () =>
      this.design().ask.do === 'click' &&
      answers(this.design()).length > 1 &&
      !right(this.design()).length,
  );
  /** What is asked, when it is a click. */
  protected readonly click = computed(() => {
    const { ask } = this.design();
    return ask.do === 'click' ? ask : null;
  });
  protected readonly rightCount = computed(
    () => right(this.design()).length || (this.click()?.right.length ?? 0),
  );
  protected readonly pinMap = computed(() => pinMap(this.design())?.id);
  protected readonly picks = picksIn;
  protected readonly hasMap = (area: StudioArea) => area.blocks.some((b) => b.block === 'map');

  protected whatIs(area: StudioArea, { block }: Block): What {
    return picksIn(area) ? 'answer' : block === 'media' ? 'picture' : block;
  }

  protected letter(block: Block): number {
    return this.picked().indexOf(block);
  }

  protected areaNumber(area: StudioArea): number {
    return this.all().indexOf(area) + 1;
  }

  protected noMoreAnswers(area: StudioArea): boolean {
    return this.fullBlocks() || (picksIn(area) && this.picked().length >= MAX.answers);
  }

  protected write(id: string, text: string): void {
    this.change((design) => (find(design, id).block.text = text));
  }

  protected mark(id: string): void {
    this.change((design) => {
      const { ask } = design;
      if (ask.do !== 'click') {
        return;
      }
      ask.right = ask.right.includes(id)
        ? ask.right.filter((other) => other !== id)
        : [...ask.right, id];
      // Two right answers: most often both are to be found. The host's own choice stays.
      if (!ask.touched) {
        ask.pick = right(design).length > 1 ? 'many' : 'one';
      }
    });
  }

  protected setPick(pick: 'one' | 'many'): void {
    this.change((design) => Object.assign(design.ask, { pick, touched: true }));
  }

  protected toggle(area: StudioArea): void {
    this.answering((design) => {
      const found = areas(design).find((other) => other.id === area.id)!;
      if (!found.answers) {
        answerIn(design, area.id);
      } else {
        found.answers = false;
        if (design.ask.do === 'click') {
          forget(design.ask, found.blocks);
        }
        settle(design);
      }
    });
  }

  /** A change of where players answer: what it takes with it can be had back. */
  private answering(edit: (design: Model) => unknown): void {
    const before = this.design();
    this.change(edit);
    const after = this.design();
    const lost = areas(before).some(
      (area) => area.answers && areas(after).some((now) => now.id === area.id && !now.answers),
    );
    const cleared =
      before.ask.do !== after.ask.do &&
      (before.ask.do === 'pin' ? !!before.ask.right : before.ask.right.length > 0);
    // One's own switch is not a loss; another area's is.
    if (cleared || (lost && areas(after).some((area) => area.answers))) {
      this.removed.emit({ key: 'studio.oneAsk', before });
    }
  }

  protected add(area: StudioArea, kind: Block['block']): void {
    if (this.noMoreAnswers(area)) {
      return;
    }
    const block = newBlock(kind);
    this.answering((design) => {
      const found = areas(design).find((other) => other.id === area.id)!;
      found.blocks.push(block);
      if (found.answers) {
        answerIn(design, area.id);
      }
    });
    this.focus(`[data-block="${block.id}"] :is(textarea, .pic, .find)`);
    if (kind === 'media') {
      this.picture.emit(block.id);
    }
  }

  /** Enter goes to the next answer, as in a list. */
  protected next(event: Event, area: StudioArea, block: Block): void {
    if (!picksIn(area) || (event as KeyboardEvent).shiftKey) {
      return;
    }
    event.preventDefault();
    const after = area.blocks[area.blocks.indexOf(block) + 1];
    if (after) {
      this.focus(`[data-block="${after.id}"] :is(textarea, .pic)`);
    } else {
      this.add(area, 'text');
    }
  }

  protected removeBlock(area: StudioArea, block: Block): void {
    const before = this.design();
    this.change((design) => {
      const { list, index } = find(design, block.id);
      list.splice(index, 1);
      if (design.ask.do === 'click') {
        forget(design.ask, [block]);
      }
      // Without its map an area that pins has nothing to answer: its texts are no answers.
      if (block.block === 'map') {
        const found = areas(design).find((other) => other.id === area.id)!;
        found.answers &&= found.blocks.some((other) => other.block === 'map');
      }
      settle(design);
    });
    if (full(block)) {
      this.removed.emit({ key: 'studio.removed', before });
    }
    this.focus(`[data-area="${area.id}"] .add`);
  }

  protected blockUp(block: Block): void {
    this.change((design) => {
      const { list, index } = find(design, block.id);
      if (index > 0) {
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
      if (design.ask.do === 'click') {
        forget(design.ask, area.blocks);
      }
      settle(design);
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

function forget(ask: ClickAsk, gone: Block[]): void {
  ask.right = ask.right.filter((id) => !gone.some((block) => block.id === id));
}

function find(design: Model, id: string) {
  const list = areas(design).find((area) => area.blocks.some((block) => block.id === id))!.blocks;
  const index = list.findIndex((block) => block.id === id);
  return { list, index, block: list[index] };
}
