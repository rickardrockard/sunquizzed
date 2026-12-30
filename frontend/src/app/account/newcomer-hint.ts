import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Registration } from './registration';
import { useAccountTexts } from './texts';

/** What one who has no account can do about it, as the server says. */
@Component({
  selector: 'app-newcomer-hint',
  imports: [RouterLink, TranslatePipe],
  template: `
    @switch (registration()) {
      @case ('open') {
        <p class="soft">{{ 'start.registerOpen' | translate }}</p>
      }
      @case ('invite_needed') {
        <p class="soft">{{ 'start.inviteNeeded' | translate }}</p>
        <a class="button wide" routerLink="/request-invite">{{
          'start.requestInvite' | translate
        }}</a>
      }
      @case ('registration_closed') {
        <p class="soft">{{ 'start.registrationClosed' | translate }}</p>
      }
    }
  `,
  host: { class: 'stack tight' },
})
export class NewcomerHint {
  readonly registration = input.required<Registration | null>();

  constructor() {
    useAccountTexts();
  }
}
