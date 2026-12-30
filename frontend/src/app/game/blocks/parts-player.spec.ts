import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BETWEEN_PARTS, PartsPlayer, playingSeconds } from './parts-player';

@Component({
  imports: [PartsPlayer],
  template: `<audio appPartsPlayer="one.m4a"></audio><audio appPartsPlayer="two.m4a"></audio>`,
})
class Two {
  readonly first = viewChild.required(PartsPlayer);
}

@Component({
  imports: [PartsPlayer],
  template: `<audio [appPartsPlayer]="file()"></audio>`,
})
class Changed {
  readonly file = signal('one.m4a');
  readonly player = viewChild.required(PartsPlayer);
}

describe('playing parts of a file', () => {
  let started: number[];
  let paused: number;
  let refuses: boolean;

  beforeEach(() => {
    started = [];
    paused = 0;
    refuses = false;
    // jsdom plays nothing.
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
      this: HTMLMediaElement,
    ) {
      if (refuses) {
        throw new DOMException('refused', 'NotAllowedError');
      }
      started.push(this.currentTime);
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => void paused++);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function players() {
    const fixture = TestBed.createComponent(Two);
    await fixture.whenStable();
    const [first, second] = fixture.debugElement.children.map((child) => ({
      audio: child.nativeElement as HTMLAudioElement,
      player: child.injector.get(PartsPlayer),
    }));
    vi.useFakeTimers();
    return { first, second };
  }

  const PARTS = [
    { from: 62.5, to: 75 },
    { from: 0, to: 10 },
  ];

  it('plays them in the order given, with a silence between, and stops at each end', async () => {
    const { first } = await players();
    const { audio, player } = first;
    expect(audio.getAttribute('src')).toBeNull();

    await player.play(PARTS);
    expect(audio.getAttribute('src')).toBe('/media/one.m4a');
    expect(started).toEqual([62.5]);
    // What another test left playing is silenced first, and is not counted.
    paused = 0;

    audio.currentTime = 74.9;
    vi.advanceTimersByTime(100);
    expect(paused).toBe(0);
    audio.currentTime = 75;
    vi.advanceTimersByTime(100);
    expect(paused).toBe(1);
    expect(player.playing()).toBe(true);
    vi.advanceTimersByTime(BETWEEN_PARTS);
    expect(started).toEqual([62.5, 0]);
    expect(player.part()).toBe(1);

    audio.currentTime = 10;
    vi.advanceTimersByTime(100);
    expect(player.playing()).toBe(false);
    expect(player.done()).toBe(true);
  });

  it('plays only one at a time, also when the other is between two parts', async () => {
    const { first, second } = await players();
    await first.player.play(PARTS);
    first.audio.currentTime = 75;
    vi.advanceTimersByTime(100);

    await second.player.play();
    vi.advanceTimersByTime(BETWEEN_PARTS * 2);

    expect(first.player.playing()).toBe(false);
    expect(second.player.playing()).toBe(true);
    expect(started).toEqual([62.5, 0]);
  });

  it('measures the file that replaces one that it was told to measure', async () => {
    const fixture = TestBed.createComponent(Changed);
    await fixture.whenStable();
    const audio = fixture.nativeElement.querySelector('audio') as HTMLAudioElement;
    fixture.componentInstance.player().load();
    expect(audio.getAttribute('src')).toBe('/media/one.m4a');

    fixture.componentInstance.file.set('two.mp4');
    await fixture.whenStable();

    expect(audio.getAttribute('src')).toBe('/media/two.mp4');
  });

  it('says when the browser would not start', async () => {
    const { first } = await players();
    refuses = true;

    expect(await first.player.play(PARTS)).toBe(false);
    expect(first.player.playing()).toBe(false);
    expect(first.player.failed()).toBe(false);
  });

  it('reckons the time of parts with their silences and a second more', () => {
    expect(playingSeconds([])).toBe(0);
    expect(playingSeconds([{ from: 0, to: 10 }])).toBe(11);
    expect(playingSeconds(PARTS)).toBe(24);
  });
});
