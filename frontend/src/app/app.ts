import {
  Component,
  DOCUMENT,
  Injector,
  afterNextRender,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { distinctUntilChanged, filter, map, skip } from 'rxjs';
import { IconSprite } from './ui/icon-sprite';

@Component({
  imports: [IconSprite, RouterOutlet],
  selector: 'app-root',
  template: `<app-icon-sprite /><router-outlet />`,
})
export class App {
  constructor() {
    const document = inject(DOCUMENT);
    const title = inject(Title);
    const injector = inject(Injector);
    const translate = inject(TranslateService);
    const router = inject(Router);
    const language = translate.currentLang;
    const appTitle = translate.translate('app.title');
    // The key of the page's own title, as its route says; none for the start page.
    const pageKey = signal<string | undefined>(undefined);
    const pageTitle = translate.translate(() => pageKey() ?? 'app.title');

    // Screen readers choose pronunciation from the page language.
    effect(() => {
      document.documentElement.lang = language() ?? document.documentElement.lang;
    });
    effect(() => {
      const app = String(appTitle());
      title.setTitle(pageKey() ? `${String(pageTitle())} · ${app}` : app);
    });
    router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        let route = router.routerState.snapshot.root;
        while (route.firstChild) {
          route = route.firstChild;
        }
        pageKey.set(route.data['title']);
      });

    // After moving inside the app, start reading at the new page's heading.
    // The first navigation is the page load, where the browser decides. One that only drops what
    // follows `#`, as an invite link's token, moves nowhere.
    router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        map((event) => event.urlAfterRedirects.split('#')[0]),
        distinctUntilChanged(),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe(() =>
        afterNextRender(
          () => {
            const heading = document.querySelector<HTMLElement>('main h1');
            heading?.setAttribute('tabindex', '-1');
            heading?.focus();
          },
          { injector },
        ),
      );
  }
}
