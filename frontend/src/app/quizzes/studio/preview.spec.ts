import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';
import { StudioPreview } from './preview';

describe('Trying a question with clues and several things', () => {
  it('gives each thing the points of the clue shown when the answer was sent', async () => {
    TestBed.configureTestingModule({
      providers: [provideTranslateService(), provideHttpClient()],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { scale: { points: '+{{points}}' } });
    translate.use('en');
    const fixture = TestBed.createComponent(StudioPreview);
    const inputs = {
      design: {
        stepPoints: [50, 20],
        rows: [
          [
            {
              id: 'a0',
              blocks: [
                { id: 'q', block: 'text', text: 'When?', step: 2 },
                { id: 'r', block: 'text', text: 'In summer', step: 3 },
              ],
            },
          ],
          [{ id: 'a1', blocks: [{ id: 's', block: 'scale', min: 1900, max: 2000 }] }],
          [{ id: 'a2', blocks: [{ id: 'b1', block: 'text', text: 'Moon landing' }] }],
        ],
        asks: [{ id: 'k1', do: 'place', blocks: ['b1'], on: 's', rule: 'near' }],
      },
      right: { k1: { b1: 1950 } },
      judging: { k1: { rule: 'near', growing: false, full: 5, none: 10 } },
      minus: { wrong: 0, missed: 0 },
      todo: null,
      seconds: '30',
      points: 100,
      bonus: false,
      quiz: 'Years',
      number: 1,
      total: 1,
    };
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const press = async (selector: string) => {
      page.querySelector<HTMLButtonElement>(selector)!.click();
      await fixture.whenStable();
    };

    await vi.waitFor(() =>
      expect(page.querySelector('app-scale-line .held .thing')).not.toBeNull(),
    );
    await press('button.clue');
    page
      .querySelector('app-scale-line .held .thing')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await fixture.whenStable();
    await press('button.send');
    // Another clue is brought before the trial has closed.
    await press('button.clue');

    await vi.waitFor(() => expect(page.textContent).toContain('+50'), {
      timeout: 3000,
    });
  });
});
