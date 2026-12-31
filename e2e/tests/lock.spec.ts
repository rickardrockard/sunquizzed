import { expect, type Page } from "@playwright/test";
import { createGame, type TestGame } from "../live-game";
import { test } from "../host";

// The host locks the game: nobody new gets in, and those who are in are not affected.

const PHONE = { viewport: { width: 360, height: 640 }, hasTouch: true };

let game: TestGame;

test.beforeEach(async ({ request }) => {
  game = await createGame(request);
});

test.afterEach(async () => {
  await game.remove();
});

async function enter(page: Page, nickname: string) {
  await page.goto(`/play/${game.pin}`);
  await page.getByLabel("Nickname").fill(nickname);
  await page.getByRole("button", { name: "Join" }).click();
}

const inside = (page: Page) =>
  expect(page.getByRole("heading", { level: 1 })).toHaveText("You’re in!");

test("a locked game takes nobody new, and keeps those who are in", async ({
  browser,
  page: host,
}) => {
  await host.goto("/");
  await host.evaluate(
    ([pin, token]) =>
      localStorage.setItem(`sunquizzed.token.host.${pin}`, token),
    [game.pin, game.host],
  );
  await host.goto(`/host/${game.pin}`);

  const anna = await (await browser.newContext(PHONE)).newPage();
  await enter(anna, "Anna");
  await inside(anna);

  // The button keeps its place and size under the finger.
  const lock = host.locator("button.lock");
  const box = await lock.boundingBox();
  await host.getByRole("button", { name: "Lock the game" }).click();
  await expect(
    host.getByRole("button", { name: "Unlock the game" }),
  ).toBeVisible();
  await expect(host.getByText("The game is locked")).toBeVisible();
  expect(await lock.boundingBox()).toEqual(box);

  const bo = await (await browser.newContext(PHONE)).newPage();
  await enter(bo, "Bo");
  await expect(bo.getByRole("alert")).toContainText(
    "The host has locked the game",
  );

  await anna.reload();
  await inside(anna);

  // The host's page remembers, also after a reload.
  await host.reload();
  await host.getByRole("button", { name: "Unlock the game" }).click();
  await expect(
    host.getByRole("button", { name: "Lock the game" }),
  ).toBeVisible();

  await bo.getByRole("button", { name: "Join" }).click();
  await inside(bo);
  await expect(
    host.getByRole("heading", { name: "2 players have joined" }),
  ).toBeVisible();

  // And while the game runs, from the list of players.
  await host.getByRole("button", { name: "Start the game" }).click();
  await host.getByRole("button", { name: "Players" }).click();
  const running = await lock.boundingBox();
  await host.getByRole("button", { name: "Lock the game" }).click();
  await expect(
    host.getByRole("button", { name: "Unlock the game" }),
  ).toBeVisible();
  expect(await lock.boundingBox()).toEqual(running);
  await host.getByRole("button", { name: "Close" }).click();
  await expect(host.getByText("The game is locked")).toBeVisible();
  await anna.reload();
  await expect(anna.getByRole("button", { name: /A/ }).first()).toBeVisible();
});
