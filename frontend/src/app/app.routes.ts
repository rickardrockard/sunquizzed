import { Routes } from '@angular/router';
import { NotFoundPage } from './not-found/not-found-page';
import { PlayPage } from './play/play-page';
import { SharePage } from './share/share-page';
import type { QuizPage } from './quizzes/quiz-page';
import type { StudioPage } from './quizzes/studio/studio-page';

export const routes: Routes = [
  // Not in the first load: a phone that scanned the QR code never shows it.
  { path: '', loadComponent: () => import('./start/start-page').then((m) => m.StartPage) },
  { path: 'play', component: PlayPage, data: { title: 'titles.play' } },
  { path: 'play/:pin', component: PlayPage, data: { title: 'titles.play' } },
  // A shared quiz, played alone. In the first load, as `/play`: a link must open as fast.
  { path: 'q/:shareId', component: SharePage, data: { title: 'titles.shared' } },
  // Kept out of the first load, which a player's phone waits for, and fetched right after it.
  {
    path: 'host/:pin',
    loadComponent: () => import('./host/host-page').then((m) => m.HostPage),
    data: { title: 'titles.host' },
  },
  {
    path: 'host/:pin/answers',
    loadComponent: () => import('./host/answers-page').then((m) => m.AnswersPage),
    data: { title: 'titles.answers' },
  },
  {
    path: 'quizzes',
    loadComponent: () => import('./quizzes/quiz-list-page').then((m) => m.QuizListPage),
    data: { title: 'quizzes.title' },
  },
  {
    path: 'quizzes/:quizId',
    loadComponent: () => import('./quizzes/quiz-page').then((m) => m.QuizPage),
    data: { title: 'quiz.title' },
    canDeactivate: [(page: QuizPage) => page.canLeave()],
  },
  {
    path: 'quizzes/:quizId/try',
    loadComponent: () => import('./quizzes/trial-page').then((m) => m.TrialPage),
    data: { title: 'titles.trial' },
  },
  // Practising alone, an own quiz or one that comes with the app.
  {
    path: 'quizzes/:quizId/practice',
    loadComponent: () => import('./practice/practice-page').then((m) => m.PracticePage),
    data: { title: 'titles.practice' },
  },
  {
    path: 'practice/:readyId',
    loadComponent: () => import('./practice/practice-page').then((m) => m.PracticePage),
    data: { title: 'titles.practice' },
  },
  {
    path: 'quizzes/:quizId/studio/:questionId',
    loadComponent: () => import('./quizzes/studio/studio-page').then((m) => m.StudioPage),
    data: { title: 'titles.studio' },
    canDeactivate: [(page: StudioPage) => page.canLeave()],
  },
  // The pages of one user, fetched like the others: not in the first load.
  {
    path: 'shares',
    loadComponent: () => import('./shares/shares-page').then((m) => m.SharesPage),
    data: { title: 'titles.shares' },
  },
  {
    path: 'quizzes/:quizId/share',
    loadComponent: () => import('./shares/shares-page').then((m) => m.SharesPage),
    data: { title: 'titles.shares' },
  },
  {
    path: 'files',
    loadComponent: () => import('./quizzes/files-page').then((m) => m.FilesPage),
    data: { title: 'titles.files' },
  },
  {
    path: 'question-types',
    loadComponent: () => import('./quizzes/types/types-page').then((m) => m.TypesPage),
    data: { title: 'titles.questionTypes' },
  },
  {
    path: 'account',
    loadComponent: () => import('./account/account-page').then((m) => m.AccountPage),
    data: { title: 'titles.account' },
  },
  {
    path: 'history',
    loadComponent: () => import('./history/history-page').then((m) => m.HistoryPage),
    data: { title: 'titles.history', kind: 'played' },
  },
  {
    path: 'history/hosted',
    loadComponent: () => import('./history/history-page').then((m) => m.HistoryPage),
    data: { title: 'titles.history', kind: 'hosted' },
  },
  {
    path: 'history/played/:gameId',
    loadComponent: () => import('./history/game-page').then((m) => m.GamePage),
    data: { title: 'titles.game', kind: 'played' },
  },
  {
    path: 'history/hosted/:gameId',
    loadComponent: () => import('./history/game-page').then((m) => m.GamePage),
    data: { title: 'titles.game', kind: 'hosted' },
  },
  {
    path: 'login/done',
    loadComponent: () => import('./account/logged-in-page').then((m) => m.LoggedInPage),
    data: { title: 'titles.loggedIn' },
  },
  // For someone without an account.
  {
    path: 'invite',
    loadComponent: () => import('./invite/invite-page').then((m) => m.InvitePage),
    data: { title: 'titles.invite' },
  },
  {
    path: 'request-invite',
    loadComponent: () => import('./invite/request-invite-page').then((m) => m.RequestInvitePage),
    data: { title: 'titles.requestInvite' },
  },
  // The administrator's, which no page links to.
  {
    path: 'admin',
    loadComponent: () => import('./admin/admin-page').then((m) => m.AdminPage),
    data: { title: 'titles.admin' },
  },
  { path: '**', component: NotFoundPage, data: { title: 'notFound.title' } },
];
