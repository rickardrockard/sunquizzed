import { TestBed } from '@angular/core/testing';
import { Pictures } from '../quizzes/media/pictures';
import { answer, render, request } from './harness';

export const LIMITS = { image: 5 * 1024 ** 2, sound: 5 * 1024 ** 2, video: 15 * 1024 ** 2 };

export const mediaFile = (file: string, name: string, more: object = {}) => ({
  file,
  name,
  bytes: 312_000,
  inUse: false,
  quizzes: [] as { id: string; title: string }[],
  ...more,
});

export const listed = (...files: object[]) => ({
  files,
  used: 2 * 1024 ** 2,
  max: 100 * 1024 ** 3,
  limits: LIMITS,
});

export async function answerFiles(...files: object[]): Promise<void> {
  await answer('GET', '/api/media', listed(...files));
}

/** The test browser draws nothing, so what a picture becomes is given. Call before `open`. */
export function stubPictures(): void {
  TestBed.overrideProvider(Pictures, {
    useValue: { shrink: async () => new Blob(['small'], { type: 'image/jpeg' }) },
  });
}

/** As if the host had picked this in the browser's file dialog. */
export async function chooseFile(input: HTMLInputElement, file: File): Promise<void> {
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
  await render();
}

export function uploadOf(name: string) {
  return request('POST', `/api/media?name=${name}`);
}
