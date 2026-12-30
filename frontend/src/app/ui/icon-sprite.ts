import { Component, inject } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import sprite from '../../../public/icons.svg' with { loader: 'text' };

/**
 * The symbols that `app-icon` draws, built into the app: fetched as a file, an icon that is first
 * shown while offline, such as that of a lost connection, would be missing.
 */
@Component({
  selector: 'app-icon-sprite',
  template: `<div [innerHTML]="sprite"></div>`,
  host: { class: 'visually-hidden', 'aria-hidden': 'true' },
})
export class IconSprite {
  // Trusted: the file is part of the build.
  protected readonly sprite = inject(DomSanitizer).bypassSecurityTrustHtml(sprite);
}
