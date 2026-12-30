import { Component, input, output } from '@angular/core';
import { MapBlock, Pin, Target, View } from './map';

/**
 * A map that fills its box. `still` is only looked at; `look` can also be moved and zoomed; `pin`
 * too, and a press places a pin and comes closer; `press` is moved, but a press does not zoom.
 */
@Component({
  selector: 'app-map',
  template: '',
  styles: `
    :host {
      display: block;
      position: relative;
      width: 100%;
      height: 100%;
    }
  `,
})
export class MapView {
  readonly map = input.required<MapBlock>();
  readonly use = input<'still' | 'look' | 'pin' | 'press'>('still');
  readonly pin = input<Pin | null>(null);
  /** What is right: drawn and named. */
  readonly right = input<Target | null>(null);
  /** Other players' pins, with how right they are, 0 to 1. */
  readonly others = input<(Pin & { share: number })[]>([]);

  /** A press on the map, with `use` `pin` or `press`. */
  readonly pressed = output<Pin>();
  /** What is shown, when the map has been moved and has come to rest. */
  readonly moved = output<View>();
}
