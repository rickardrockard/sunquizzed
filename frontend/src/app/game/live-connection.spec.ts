import { TestBed } from '@angular/core/testing';
import { FakeSocket, socket, useFakeSockets } from '../testing/live-server';
import { LiveConnection, LiveEvent } from './live-connection';

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** The server answers, and promises a heartbeat every five seconds. */
function answerConnect(): void {
  const current = socket();
  current.readyState = 1;
  current.onopen!();
  current.receive('CONNECTED\nversion:1.2\nheart-beat:5000,5000\n\n');
}

describe('A live connection that nothing closes', () => {
  let events: LiveEvent['kind'][];
  let stop: () => void;

  beforeEach(async () => {
    useFakeSockets();
    vi.useFakeTimers();
    events = [];
    const subscription = TestBed.inject(LiveConnection)
      .watch('secret')
      .subscribe((event) => events.push(event.kind));
    stop = () => subscription.unsubscribe();
    await wait(0);
  });

  afterEach(async () => {
    stop();
    await wait(10_000);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is given up when the server falls silent, and made again', async () => {
    answerConnect();
    await wait(9_000);
    expect(events).toEqual([]);

    await wait(7_000);

    expect(events).toContain('lost');
    expect(FakeSocket.all.length).toBeGreaterThan(1);
  });

  it('gives up an attempt that gets no answer', async () => {
    await wait(5_000);

    expect(FakeSocket.all.length).toBe(2);
  });

  it('never waits more than a few seconds before the next attempt', async () => {
    for (let failed = 1; failed <= 8; failed++) {
      socket().close();
      await wait(2_000);
      expect(FakeSocket.all.length).toBe(failed + 1);
    }
  });

  it('tries at once when the network is back', async () => {
    answerConnect();

    window.dispatchEvent(new Event('online'));
    await wait(0);

    expect(FakeSocket.all.length).toBe(2);
    expect(events).toEqual(['lost']);
  });

  it('is not trusted when the page is looked at again after a silence', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    answerConnect();
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(0);
    expect(FakeSocket.all.length).toBe(1);

    // A phone that slept: the clock has moved on, and no timer has run.
    vi.setSystemTime(Date.now() + 60_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(0);

    expect(FakeSocket.all.length).toBe(2);
  });
});

describe('A live connection that is made again', () => {
  let stop: () => void;

  beforeEach(async () => {
    useFakeSockets();
    vi.useFakeTimers();
    const subscription = TestBed.inject(LiveConnection).watch('secret').subscribe();
    stop = () => subscription.unsubscribe();
    await wait(0);
    answerConnect();
  });

  afterEach(async () => {
    stop();
    await wait(10_000);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('tries first after half a second', async () => {
    socket().close();
    await wait(499);
    expect(FakeSocket.all.length).toBe(1);

    await wait(1);

    expect(FakeSocket.all.length).toBe(2);
  });

  it('stops the old client when it starts over, so that only one goes on', async () => {
    const old = socket();

    window.dispatchEvent(new Event('online'));
    await wait(0);

    expect(old.readyState).toBe(3);
    answerConnect();
    await wait(4_000);
    expect(FakeSocket.all.length).toBe(2);
  });
});
