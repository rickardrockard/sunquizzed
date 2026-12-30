import { TestBed } from '@angular/core/testing';
import { RouterPreloader, provideRouter, withPreloading } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Component } from '@angular/core';
import { PreloadAfterPlayerPages } from './preload';

@Component({ template: '' })
class Page {}

describe('PreloadAfterPlayerPages', () => {
  it('fetches the other pages only once the user is on neither start nor play page', async () => {
    const fetch = vi.fn(async () => Page);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: '', component: Page },
            { path: 'play/:pin', component: Page },
            { path: 'account', component: Page },
            { path: 'host', loadComponent: fetch },
          ],
          withPreloading(PreloadAfterPlayerPages),
        ),
      ],
    });
    // A test starts no application, which would do this.
    TestBed.inject(RouterPreloader).setUpPreloading();
    const harness = await RouterTestingHarness.create();

    for (const url of ['/', '/?login=failed', '/play/123456']) {
      await harness.navigateByUrl(url);
    }
    await harness.fixture.whenStable();
    expect(fetch).not.toHaveBeenCalled();

    await harness.navigateByUrl('/account');
    await harness.fixture.whenStable();
    expect(fetch).toHaveBeenCalled();
  });
});
