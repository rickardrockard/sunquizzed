import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { generate } from 'lean-qr';

/** Light squares around the code, which readers need. */
const MARGIN = 4;

/** A QR code, drawn in the app: nothing is sent anywhere. */
@Component({
  selector: 'app-qr-code',
  imports: [TranslatePipe],
  template: `
    <svg
      role="img"
      shape-rendering="crispEdges"
      [attr.viewBox]="'0 0 ' + code().size + ' ' + code().size"
      [attr.aria-label]="label() | translate"
    >
      <rect class="paper" width="100%" height="100%" />
      <path [attr.d]="code().path" />
    </svg>
  `,
  styles: `
    :host {
      display: block;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
    }
    .paper {
      fill: var(--color-code-paper);
    }
    path {
      fill: var(--color-code);
    }
  `,
})
export class QrCode {
  readonly text = input.required<string>();
  /** The translation key of what the code leads to. */
  readonly label = input('host.qr');

  protected readonly code = computed(() => {
    const code = generate(this.text());
    let path = '';
    for (let y = 0; y < code.size; y++) {
      for (let x = 0; x < code.size; x++) {
        if (code.get(x, y)) {
          path += `M${x + MARGIN} ${y + MARGIN}h1v1h-1z`;
        }
      }
    }
    return { size: code.size + 2 * MARGIN, path };
  });
}
