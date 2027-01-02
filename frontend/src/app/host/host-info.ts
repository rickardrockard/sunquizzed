import { Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { DesignView } from '../game/design/design-view';
import { GameSession, moment } from '../game/game-session';

/** An info page on the host's screen. */
@Component({
  selector: 'app-host-info',
  imports: [DesignView, TranslatePipe],
  template: `
    @let state = session.state()!;
    <!-- The design shows the words: this is where the focus goes with a new page. -->
    <h1 class="visually-hidden" tabindex="-1">{{ 'game.infoPage' | translate }}</h1>
    <!-- Each page gets its own, so that nothing of the last one stays, and its sound starts. -->
    @for (key of [state.questionNumber + ' ' + state.page!.number]; track key) {
      <app-design-view
        screen="stage"
        [design]="state.page!.design"
        [playback]="state.page!.playback"
        [autoplay]="byItself()"
      />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex: 1 0 auto;
      flex-direction: column;
    }
    /* The design takes the height that is there, and sizes itself by it. */
    app-design-view {
      flex: 1 1 0;
      min-height: 18rem;
    }
    @media (max-width: 50rem) {
      app-design-view {
        flex: none;
        height: 70dvh;
      }
    }
  `,
})
export class HostInfo {
  protected readonly session = inject(GameSession);
  /** As in a question that is open: not on the phones, and not after a reload. */
  protected readonly byItself = computed(() => {
    const state = this.session.state()!;
    return (
      state.page!.playback !== 'players' && (!!state.trial || moment(state) !== this.session.found)
    );
  });
}
