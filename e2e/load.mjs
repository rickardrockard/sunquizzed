// Games with many simulated players, timed: see README.md. They speak the protocol that the app
// does (REST commands, STOMP states), from one process and by one clock. No page is rendered. Each
// game's host is a user that it registers, and deletes with its quiz when it is done.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { Client } from 'pg';

const BASE = process.env.BASE_URL ?? 'http://frontend:8080';
const PLAYERS = Number(process.env.PLAYERS ?? 100);
const GAMES = Number(process.env.GAMES ?? 1);
/** A picture file: every question shows it, and every player downloads it for every question. */
const PICTURE = process.env.PICTURE;
/** Each game is another address to the server, as its trusted proxy would tell it. */
const FORWARDED = process.env.FORWARDED === '1';
/** Asks for a restart of the backend when the second question is open, and waits it out. */
const RESTART = process.env.RESTART === '1';
const QUESTIONS = Number(process.env.QUESTIONS ?? 12);
/** The time in which nine in ten answer; 0 sends every answer at once. */
const SPREAD = Number(process.env.SPREAD ?? 2000);
// Before anything is made: `2s` would otherwise count as 0.
if (!/^\d+$/.test(process.env.SPREAD ?? '2000')) {
  console.error(`SPREAD is in whole milliseconds, such as 2000, not "${process.env.SPREAD}".`);
  process.exit(1);
}

/** A host, who is the only one of a game with cookies, and the address of the game. */
function newHost(number) {
  return {
    user: { username: `e2e-load-${randomUUID().slice(0, 8)}`, password: `E2e-${randomUUID()}` },
    cookies: new Map(),
    address: FORWARDED ? { 'X-Forwarded-For': `10.77.${number >> 8}.${(number & 255) + 1}` } : {},
  };
}

/** A request of the host's browser. Follows no redirect, but keeps the cookies. */
async function browse(host, url, init = {}) {
  const sent = [...host.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  const response = await fetch(new URL(url, BASE), {
    ...init,
    redirect: 'manual',
    headers: { ...host.address, ...init.headers, ...(sent && { Cookie: sent }) },
  });
  for (const header of response.headers.getSetCookie()) {
    const [pair] = header.split(';');
    const name = pair.slice(0, pair.indexOf('='));
    const value = pair.slice(pair.indexOf('=') + 1);
    if (value && !/max-age=0(;|$)/i.test(header)) {
      host.cookies.set(name, value);
    } else {
      host.cookies.delete(name);
    }
  }
  return response;
}

/** To where the redirects end. */
async function follow(host, response) {
  while (response.status === 302 || response.status === 303) {
    response = await browse(host, response.headers.get('location'));
  }
  return response;
}

/** Registers the host, or logs in again, through Keycloak's own pages. */
async function logIn(host, register) {
  let page = await follow(host, await browse(host, '/api/login/keycloak'));
  if (register) {
    page = await follow(host, await browse(host, address(await page.text(), 'registration')));
  }
  // Keycloak may know the browser still, and ask nothing.
  const action = page.url.includes('/auth/') && (await page.text());
  if (action) {
    const form = register ? { ...host.user, 'password-confirm': host.user.password } : host.user;
    const kind = register ? 'registration' : 'authenticate';
    await follow(
      host,
      await browse(host, address(action, kind), {
        method: 'POST',
        body: new URLSearchParams(form),
      }),
    );
  }
  // Brings the token that proves a change.
  const account = await browse(host, '/api/account');
  if ((await account.json()).username !== host.user.username) {
    throw new Error('The host could not log in');
  }
}

/** The address of a link or form of one of Keycloak's pages. */
function address(html, kind) {
  const found = new RegExp(`(?:href|action)="([^"]*/login-actions/${kind}[^"]*)"`).exec(html);
  if (!found) {
    throw new Error(`Keycloak's page has no ${kind}`);
  }
  return found[1].replaceAll('&amp;', '&');
}

/**
 * The first account takes the quizzes that have no owner, and this one is deleted with all it has.
 */
async function refuseToTakeQuizzes() {
  // The connection settings come from the PG* environment variables.
  const client = new Client({ connectionTimeoutMillis: 5_000 });
  await client.connect();
  try {
    const { rows } = await client.query(
      'SELECT EXISTS (SELECT FROM quiz) AND NOT EXISTS (SELECT FROM account) AS taken',
    );
    if (rows[0].taken) {
      throw new Error(
        'Not run: this stack has quizzes and no account. Register one of your own first.',
      );
    }
  } finally {
    await client.end();
  }
}

/** With a game token as that player or host, without as the logged-in host. */
async function call(host, method, path, body, token) {
  const raw = Buffer.isBuffer(body);
  const headers = {
    ...host.address,
    ...(body && { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }),
  };
  const init = { method, headers, body: raw ? body : body && JSON.stringify(body) };
  // Only the host writes quizzes and opens the game; a player joins as a guest.
  const asHost = !token && !path.endsWith('/players');
  if (token) {
    headers['Game-Token'] = token;
  } else if (asHost) {
    headers['X-XSRF-TOKEN'] = host.cookies.get('XSRF-TOKEN');
  }
  const url = `${BASE}/api${path}`;
  const response = await (asHost ? browse(host, url, init) : fetch(url, init));
  if (!response.ok) {
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  }
  return response.status === 204 ? null : response.json();
}

/**
 * A live connection. `until` resolves with the time at which a state that matches arrived. A
 * connection that was open is made again as the app does; one that is refused at once is not.
 */
function connect(host, token) {
  const waiting = new Set();
  const connection = { refused: false, lost: null, back: null };
  let socket;
  let last;
  let beat;
  let pause = 500;
  let closed = false;
  function open() {
    socket = new WebSocket(`${BASE.replace(/^http/, 'ws')}/api/live`, { headers: host.address });
    socket.onopen = () =>
      socket.send(
        `CONNECT\naccept-version:1.2\nhost:x\nheart-beat:5000,5000\npasscode:${token}\n\n\0`,
      );
    socket.onmessage = ({ data }) => {
      const at = performance.now();
      if (data.startsWith('CONNECTED')) {
        socket.send('SUBSCRIBE\nid:0\ndestination:/user/queue/game\n\n\0');
        beat = setInterval(() => socket.send('\n'), 5000);
      } else if (data.startsWith('MESSAGE')) {
        last = { state: JSON.parse(data.slice(data.indexOf('\n\n') + 2, -1)), at };
        connection.state = last.state;
        pause = 500;
        if (connection.lost && !connection.back) {
          connection.back = at;
        }
        for (const wait of waiting) {
          wait(last);
        }
      } else if (data !== '\n') {
        // Not thrown: that would end the process before the quiz is removed.
        console.error(data);
      }
    };
    socket.onclose = () => {
      clearInterval(beat);
      if (closed) {
        return;
      }
      if (!last) {
        connection.refused = true;
        for (const wait of waiting) {
          wait(null);
        }
        return;
      }
      connection.lost ??= performance.now();
      setTimeout(open, pause);
      pause = Math.min(pause * 2, 2000);
    };
  }
  open();
  connection.close = () => {
    closed = true;
    socket.close();
  };
  connection.until = (matches, seconds = 40) => {
    const found = new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error(`no such state within ${seconds} s`)),
        seconds * 1000,
      );
      const wait = (message) => {
        if (!message || matches(message.state)) {
          clearTimeout(timeout);
          waiting.delete(wait);
          return message ? resolve(message.at) : reject(new Error('refused'));
        }
      };
      waiting.add(wait);
      if (connection.refused) {
        wait(null);
      } else if (last) {
        wait(last);
      }
    });
    // A wait that is left behind by an earlier failure must not end the process.
    found.catch(() => {});
    return found;
  };
  return connection;
}

function report(name, millis) {
  const sorted = [...millis].sort((a, b) => a - b);
  const at = (share) => sorted[Math.ceil(share * sorted.length) - 1].toFixed(0).padStart(5);
  if (!sorted.length) {
    return;
  }
  console.log(
    `${name.padEnd(46)} median ${at(0.5)}  p95 ${at(0.95)}  worst ${at(1)} ms  (n=${sorted.length})`,
  );
}

/** Deleting the host takes the quiz along. Tried for a minute, also past a restart. */
async function removeHost(host) {
  const giveUp = performance.now() + 60_000;
  for (;;) {
    try {
      await call(host, 'DELETE', '/account');
      return;
    } catch (error) {
      if (performance.now() > giveUp) {
        console.error(`The user ${host.user.username} and its quiz are left behind.`, error);
        process.exitCode = 1;
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
      // A restarted backend has forgotten the login.
      await logIn(host, false).catch(() => {});
    }
  }
}

const times = {
  open: [],
  picture: [],
  lastOpen: [],
  confirm: [],
  result: [],
  lastResult: [],
  board: [],
};
/** Connections that the server did not take. */
let refused = 0;

/** What has reached this container over its network; 0 where that cannot be read. */
const received = () =>
  readFile('/sys/class/net/eth0/statistics/rx_bytes', 'utf8').then(Number, () => 0);

/** A question with four options, and a picture where one is given. */
function design(asked, file) {
  const text = (id, words) => ({ id, block: 'text', text: words });
  const options = ['a', 'b', 'c', 'd'].map((id) => text(id, `Option ${id}`));
  const picture = file ? [{ id: 'm', block: 'media', file }] : [];
  return {
    rows: [
      [{ id: 'a1', blocks: [text('q', asked), ...picture] }],
      [{ id: 'a2', blocks: options }],
    ],
    asks: [{ id: 'k1', do: 'click', pick: 'one', blocks: ['a', 'b', 'c', 'd'], right: ['a'] }],
  };
}

/** A host with a quiz, a game of it, and its players joined and connected. */
async function setUp(host, picture) {
  await logIn(host, true);
  const quiz = await call(host, 'POST', '/quizzes', { title: `E2E Load ${randomUUID()}` });
  let shown;
  if (picture) {
    shown = await call(host, 'POST', '/media?name=load.jpg', picture);
    host.picture = shown;
  }
  for (let number = 0; number < QUESTIONS; number++) {
    await call(host, 'POST', `/quizzes/${quiz.id}/questions?version=${quiz.version + number}`, {
      id: randomUUID(),
      timeLimitSeconds: 20,
      readingTimeSeconds: 3,
      maxPoints: 1000,
      design: design(`Question ${number + 1}?`, shown?.file),
    });
  }
  const { pin, token } = await call(host, 'POST', '/games', { quizId: quiz.id });
  const game = { host, path: `/games/${pin}`, token, players: [], state: 'LOBBY', question: 0 };
  game.live = connect(host, token);
  await game.live.until((state) => state.state === 'LOBBY');
  return game;
}

async function join(game) {
  await Promise.all(
    Array.from({ length: PLAYERS }, async (_, number) => {
      const player = await call(game.host, 'POST', `${game.path}/players`, {
        joinId: randomUUID(),
        nickname: `Player ${number + 1}`,
      });
      const live = connect(game.host, player.token);
      live.token = player.token;
      try {
        await live.until((state) => state.state === 'LOBBY');
        game.players.push(live);
      } catch (error) {
        if (!live.refused) {
          throw error;
        }
        refused++;
      }
    }),
  );
  const count = game.players.length;
  await game.live.until(
    (state) => state.players.filter((player) => player.connected).length === count,
  );
}

/** The host's next press, up to the question being open on every phone. */
async function ask(game) {
  const question = game.question + 1;
  const { players, host, token } = game;
  // The question comes first without its options, if the server gives time to read it.
  const asked = players.map((player) =>
    player.until((s) => s.question && s.questionNumber === question),
  );
  const opened = players.map((player) =>
    player.until((s) => s.state === 'QUESTION_OPEN' && s.questionNumber === question),
  );
  const pressed = performance.now();
  await call(
    host,
    'POST',
    `${game.path}/advance`,
    { state: game.state, questionNumber: question - 1 },
    token,
  );
  const arrived = (await Promise.all(asked)).map((at) => at - pressed);
  times.open.push(...arrived);
  times.lastOpen.push(Math.max(...arrived));
  if (host.picture) {
    await Promise.all(
      players.map(async () => {
        const response = await fetch(`${BASE}/media/${host.picture.file}`, {
          headers: host.address,
        });
        if (!response.ok) {
          throw new Error(`The picture: ${response.status}`);
        }
        await response.arrayBuffer();
        times.picture.push(performance.now() - pressed);
      }),
    );
  }
  await Promise.all(opened);
}

/** Every player answers, and the host goes on to the standings. */
async function answer(game) {
  const question = game.question + 1;
  const { players, host, token } = game;
  const closed = players.map((player) =>
    player.until((s) => s.state === 'QUESTION_CLOSED' && s.questionNumber === question),
  );
  // Nine in ten answer within SPREAD, the rest within the same time after it.
  let lastSent = 0;
  await Promise.all(
    players.map(async (player, number) => {
      const delay = ((number % 10 === 9 ? 1 : 0) + Math.random()) * SPREAD;
      await new Promise((resolve) => setTimeout(resolve, delay));
      const sent = performance.now();
      lastSent = Math.max(lastSent, sent);
      const body = { questionNumber: question, answer: { k1: ['abcd'[number % 4]] } };
      await call(host, 'POST', `${game.path}/answers`, body, player.token);
      times.confirm.push(performance.now() - sent);
    }),
  );
  const results = (await Promise.all(closed)).map((at) => at - lastSent);
  times.result.push(...results);
  times.lastResult.push(Math.max(...results));

  const next = question === QUESTIONS ? 'FINISHED' : 'LEADERBOARD';
  const shown = players.map((player) => player.until((s) => s.state === next));
  const moved = performance.now();
  await call(
    host,
    'POST',
    `${game.path}/advance`,
    { state: 'QUESTION_CLOSED', questionNumber: question },
    token,
  );
  times.board.push(...(await Promise.all(shown)).map((at) => at - moved));
  game.state = next;
  game.question = question;
}

/** Waits for someone to restart the backend, and for every connection to be back. */
async function restart(games) {
  const all = games.flatMap((game) => [game.live, ...game.players]);
  console.log('RESTART NOW');
  const giveUp = performance.now() + 120_000;
  while (!all.every((connection) => connection.back)) {
    if (performance.now() > giveUp) {
      const back = all.filter((connection) => connection.back).length;
      throw new Error(`Only ${back} of ${all.length} were back within 120 s`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const first = Math.min(...all.map((connection) => connection.lost));
  console.log(`all back at ${new Date(performance.timeOrigin + performance.now()).toISOString()}`);
  report('first connection lost to each back', all.map((connection) => connection.back - first));
  for (const game of games) {
    // The question is asked again, from the lobby or the standings before it.
    game.state = game.live.state.state;
  }
}

await refuseToTakeQuizzes();
const picture = PICTURE && (await readFile(PICTURE));
const hosts = [];
const games = [];
const lag = monitorEventLoopDelay({ resolution: 10 });
try {
  // Hosts register one after another: many at once would time Keycloak, not the game.
  for (let number = 0; number < GAMES; number++) {
    hosts.push(newHost(number));
    games.push(await setUp(hosts[number], picture));
  }
  if (picture) {
    console.log(`the picture: ${picture.length} bytes sent, ${hosts[0].picture.bytes} stored`);
  }
  lag.enable();
  const cpu = process.cpuUsage();
  const began = performance.now();
  for (const game of games) {
    const joining = performance.now();
    await join(game);
    console.log(
      `${game.players.length} of ${PLAYERS} joined and connected in ` +
        `${(performance.now() - joining).toFixed(0)} ms`,
    );
  }
  const before = await received();
  for (let question = 1; question <= QUESTIONS; question++) {
    await Promise.all(games.map(ask));
    if (RESTART && question === 2) {
      await restart(games);
      await Promise.all(games.map(ask));
    }
    await Promise.all(games.map(answer));
  }
  const bytes = (await received()) - before;

  report('host’s press to the new question, each phone', times.open);
  report('host’s press to the last phone, each question', times.lastOpen);
  report('host’s press to the picture, each phone', times.picture);
  report('answer sent to confirmed', times.confirm);
  report('last answer to the result, each phone', times.result);
  report('last answer to the last result, each question', times.lastResult);
  report('host’s press to the standings, each phone', times.board);
  console.log(`received over the network: ${(bytes / QUESTIONS / 1e6).toFixed(2)} MB per question`);
  const used = process.cpuUsage(cpu);
  console.log(
    `this program: ${((used.user + used.system) / 1000 / (performance.now() - began)).toFixed(2)}` +
      ` processors on average, held up at worst ${(lag.max / 1e6).toFixed(0)} ms; ` +
      `${refused} connections refused`,
  );
} catch (error) {
  // Said at once, so that nothing that fails afterwards takes its place.
  console.error(error);
  process.exitCode = 1;
} finally {
  for (const game of games) {
    game.players.forEach((player) => player.close());
    game.live.close();
  }
  await Promise.all(hosts.map(removeHost));
}
// Waits and answers that a failure left behind are not waited for.
process.exit();
