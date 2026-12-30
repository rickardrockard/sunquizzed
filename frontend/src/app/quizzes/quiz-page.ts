import { Component, input, viewChild } from '@angular/core';
import { QuizEditor } from './editor/quiz-editor';
import { useQuizTexts } from './texts';

/** The page of one quiz. */
@Component({
  selector: 'app-quiz-page',
  imports: [QuizEditor],
  template: `
    <!-- Another quiz gets an editor of its own: nothing typed or awaited carries over. -->
    @for (quiz of [{ id: quizId() }]; track quiz.id) {
      <app-quiz-editor [quizId]="quiz.id" />
    }
  `,
  host: { '(window:beforeunload)': 'warn($event)' },
})
export class QuizPage {
  /** From the route. */
  readonly quizId = input.required<string>();

  private readonly editor = viewChild(QuizEditor);

  constructor() {
    useQuizTexts();
  }

  /** Asked by the router before the page is left. */
  canLeave(): boolean {
    return this.editor()?.confirmLeave() ?? true;
  }

  /** Closing or reloading the tab: the browser asks, with its own words. */
  protected warn(event: BeforeUnloadEvent): void {
    if (this.editor()?.unsaved()) {
      event.preventDefault();
    }
  }
}
