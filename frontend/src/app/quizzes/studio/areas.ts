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
import {
  Block,
  MAX,
  Model,
  StudioArea,
  answers,
  areas,
  blocks,
  clicks,
  full,
  newArea,
  newBlock,
  right,
  todo,
} from './model';

/** The areas of the question as the host builds them. */
@Component({
  selector: 'app-studio-areas',
  imports: [AnswerMark, Icon, TranslatePipe],
  templateUrl: './areas.html',
  styleUrls: ['./areas.css', './switch.css'],
})
export class StudioAreas {
  readonly design = model.required<Model>();
  /** The uploads under way, by the block they are for. */
  readonly uploads = input.required<ReadonlyMap<string, Upload>>();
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
  protected readonly lastClick = computed(
    () =>
      this.all()
        .filter((area) => area.click)
        .at(-1)?.id,
  );
  protected readonly fullAreas = computed(() => this.all().length >= MAX.areas);
  protected readonly fullBlocks = computed(() => blocks(this.design()).length >= MAX.blocks);
  /** Nothing is marked although there is something to mark: the buttons are pointed out. */
  protected readonly nudge = computed(
    () => answers(this.design()).length > 1 && !right(this.design()).length,
  );
  protected readonly rightCount = computed(
    () => right(this.design()).length || this.design().right.length,
  );
  protected readonly ready = computed(() => todo(this.design()) === null);

  protected letter(block: Block): number {
    return this.picked().indexOf(block);
  }

  protected areaNumber(area: StudioArea): number {
    return this.all().indexOf(area) + 1;
  }

  protected noMoreAnswers(area: StudioArea): boolean {
    return this.fullBlocks() || (area.click && this.picked().length >= MAX.answers);
  }

  protected write(id: string, text: string): void {
    this.change((design) => (find(design, id).block.text = text));
  }

  protected mark(id: string): void {
    this.change((design) => {
      design.right = design.right.includes(id)
        ? design.right.filter((other) => other !== id)
        : [...design.right, id];
      // Two right answers: most often both are to be found. The host's own choice stays.
      if (!design.touched) {
        design.pick = right(design).length > 1 ? 'many' : 'one';
      }
    });
  }

  protected setPick(pick: 'one' | 'many'): void {
    this.change((design) => Object.assign(design, { pick, touched: true }));
  }

  protected toggle(area: StudioArea): void {
    this.change((design) => {
      const found = areas(design).find((other) => other.id === area.id)!;
      found.click = !found.click;
      if (!found.click) {
        design.right = design.right.filter((id) => !found.blocks.some((block) => block.id === id));
      }
    });
  }

  protected add(area: StudioArea, kind: Block['block']): void {
    if (this.noMoreAnswers(area)) {
      return;
    }
    const block = newBlock(kind);
    this.change((design) =>
      areas(design)
        .find((other) => other.id === area.id)!
        .blocks.push(block),
    );
    this.focus(`[data-block="${block.id}"] :is(textarea, .pic)`);
    if (kind === 'media') {
      this.picture.emit(block.id);
    }
  }

  /** Enter goes to the next answer, as in a list. */
  protected next(event: Event, area: StudioArea, block: Block): void {
    if (!area.click || (event as KeyboardEvent).shiftKey) {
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
      design.right = design.right.filter((id) => id !== block.id);
    });
    if (full(block)) {
      this.removed.emit({ key: 'studio.removed', before });
    }
    this.focus(`[data-area="${area.id}"] .add-text`);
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
      design.right = design.right.filter((id) => !area.blocks.some((block) => block.id === id));
    });
    if (area.blocks.some(full)) {
      this.removed.emit({ key: 'studio.areaRemoved', before });
    }
    this.focus('[data-area] .add-text');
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
    this.focus(`[data-area="${area.id}"] .add-text`);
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

function find(design: Model, id: string) {
  const list = areas(design).find((area) => area.blocks.some((block) => block.id === id))!.blocks;
  const index = list.findIndex((block) => block.id === id);
  return { list, index, block: list[index] };
}
