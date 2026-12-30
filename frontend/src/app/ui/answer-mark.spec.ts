import { TestBed } from '@angular/core/testing';
import calm from '../../theme/calm.css' with { loader: 'text' };
import { AnswerMark } from './answer-mark';

/** A second theme, which exists only here. */
const loud = `
  :root {
    --color-mark-2: rgb(1, 2, 3);
    --color-ink: rgb(4, 5, 6);
    --font-display: 'Test Serif';
    --font-weight-display: 900;
    --radius-mark: 7px;
  }
`;

describe('AnswerMark', () => {
  const sheets: HTMLStyleElement[] = [];

  function apply(css: string): void {
    const sheet = document.createElement('style');
    sheet.textContent = css;
    document.head.append(sheet);
    sheets.push(sheet);
  }

  function render(index: number): HTMLElement {
    const fixture = TestBed.createComponent(AnswerMark);
    fixture.componentRef.setInput('index', index);
    fixture.detectChanges();
    document.body.append(fixture.nativeElement);
    return fixture.nativeElement;
  }

  function look(element: HTMLElement) {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      color: style.color,
      font: style.fontFamily,
      weight: style.fontWeight,
      corners: style.borderRadius,
    };
  }

  afterEach(() => {
    sheets.splice(0).forEach((sheet) => sheet.remove());
    document.body.replaceChildren();
  });

  it('names the answer with a letter', () => {
    expect(render(0).textContent).toBe('A');
    expect(render(5).textContent).toBe('F');
  });

  it('takes its whole look from the theme', () => {
    apply(calm);
    const mark = render(1);
    const before = look(mark);
    expect(before.font).toContain('Fraunces');
    expect(before.weight).toBe('560');
    expect(before.background).not.toBe('rgb(1, 2, 3)');

    apply(loud);

    expect(look(mark)).toEqual({
      background: 'rgb(1, 2, 3)',
      color: 'rgb(4, 5, 6)',
      font: 'Test Serif',
      weight: '900',
      corners: '7px',
    });
  });
});
