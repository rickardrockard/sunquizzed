import { provideHttpClient, withXhr } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import {
  provideRouter,
  withComponentInputBinding,
  withPreloading,
  withRouterConfig,
} from '@angular/router';
import { routes } from './app.routes';
import { provideTranslations } from './i18n/provide-translations';
import { PreloadAfterPlayerPages } from './preload';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // So that moving to a lazy page does not depend on the network at that moment.
      withPreloading(PreloadAfterPlayerPages),
      // Keeps the history right when the host answers no to leaving with the back button.
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    // Not fetch, which cannot tell how far an upload has come.
    provideHttpClient(withXhr()),
    provideTranslations(),
  ],
};
