import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "../host";
import { join } from "../live-game";

// A map leaves room: what is written about it lies under it, not over it, and a map above four
// answers leaves them in view on a phone. Long lists under a closed map do not squeeze it.

let quiz: string;

const view = { west: 10, south: 55, east: 25, north: 70 };
const text = (id: string, value: string) => ({
  id,
  block: "text",
  text: value,
});
const map = (more: object) => ({
  id: "m",
  block: "map",
  view,
  layers: ["borders"],
  ...more,
});
const rows = (...areas: object[][]) =>
  areas.map((blocks, i) => [{ id: `a${i}`, blocks: blocks }]);

const questions = [
  {
    rows: rows(
      [text("q", "Where is Skåne?")],
      [map({ country: "SE", layers: ["regions"] })],
    ),
    asks: [{ id: "k1", do: "pin", blocks: ["m"], right: { area: "SE-M" } }],
  },
  {
    rows: rows(
      [text("q", "Which country is marked?")],
      [map({ marks: [{ area: "NO" }] })],
      ["Norway", "Sweden", "Finland", "Denmark"].map((name, i) =>
        text(`b${i}`, name),
      ),
    ),
    asks: [
      {
        id: "k1",
        do: "click",
        blocks: ["b0", "b1", "b2", "b3"],
        pick: "one",
        right: ["b0"],
      },
    ],
  },
  {
    rows: rows(
      [text("q", "Name the countries of Europe")],
      [map({ set: { what: "countries", of: "europe" } })],
    ),
    asks: [{ id: "k1", do: "name", blocks: ["m"] }],
  },
];

test.beforeEach(async ({ request }) => {
  const created = await request.post("/api/quizzes", {
    data: { title: `E2E Map room ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = id;
  for (const [index, design] of questions.entries()) {
    const added = await request.post(
      `/api/quizzes/${id}/questions?version=${version + index}`,
      {
        data: {
          id: randomUUID(),
          timeLimitSeconds: 90,
          readingTimeSeconds: 0,
          maxPoints: 1000,
          design,
        },
      },
    );
    expect(added.status()).toBe(201);
  }
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect(
    (await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status(),
  ).toBe(204);
});

/** What is written about the right answer begins where the drawn map ends. */
async function underTheMap(page: Page) {
  const caption = page.locator("app-map").getByText("Right answer: Skåne");
  await expect(caption).toBeVisible();
  const drawn = (await page.locator("app-map canvas").boundingBox())!;
  expect((await caption.boundingBox())!.y).toBeGreaterThanOrEqual(
    drawn.y + drawn.height - 1,
  );
}

/** The closed map keeps its height, and what is listed begins under it, further down the page. */
async function mapAboveTheLists(page: Page) {
  const lists = page.locator("app-design-namer");
  await expect(lists.getByText("Missed:")).toBeVisible();
  const drawn = (await page.locator("app-map canvas").boundingBox())!;
  expect(drawn.height).toBeGreaterThanOrEqual(240);
  expect((await lists.boundingBox())!.y).toBeGreaterThanOrEqual(
    drawn.y + drawn.height - 1,
  );
}

const whole = (locator: Locator) =>
  expect(locator).toBeInViewport({ ratio: 1 });

test("a map leaves room for its caption and for the answers under it", async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole("button", { name: "Start game", exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split("/").pop()!;
  // Logged in as the host, so that the game is also in the player's history.
  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const phone = await context.newPage();
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel("Nickname").fill("Anna");
  await phone.getByRole("button", { name: "Join", exact: true }).click();
  await expect(
    phone.getByRole("heading", { name: "You’re in!" }),
  ).toBeVisible();
  // A second player, so that a question closes only when the host says so.
  await join(request, pin, "Bo");
  await page.getByRole("button", { name: "Start the game" }).click();

  const canvas = phone.locator("app-map canvas");
  await expect(canvas).toBeVisible();
  await expect(phone.getByRole("button", { name: "Closer" })).toBeVisible();
  // What has just appeared takes no press for a moment.
  await phone.waitForTimeout(600);
  await canvas.tap();
  await phone.getByRole("button", { name: /^Send/ }).click();
  await expect(phone.getByText("Your answer has arrived.")).toBeVisible();
  await page.getByRole("button", { name: "End question now" }).click();
  await underTheMap(page);
  await underTheMap(phone);
  await phone.getByText("Right answer: Skåne").scrollIntoViewIfNeeded();

  await page.getByRole("button", { name: "Show the leaderboard" }).click();
  await page.getByRole("button", { name: "Next question" }).click();
  const answers = phone.locator("app-design-view .dc");
  await expect(answers).toHaveCount(4);
  await expect(phone.getByRole("button", { name: "Closer" })).toBeVisible();
  for (const answer of await answers.all()) await whole(answer);
  expect((await canvas.boundingBox())!.height).toBeGreaterThanOrEqual(160);

  // The smallest phone: the map gives way, but stays large enough to use.
  await phone.setViewportSize({ width: 360, height: 640 });
  for (const index of [0, 1, 2]) await whole(answers.nth(index));
  await whole(phone.getByRole("button", { name: "Show all" }));
  expect((await canvas.boundingBox())!.height).toBeGreaterThanOrEqual(140);

  await page.getByRole("button", { name: "End question now" }).click();
  await page.getByRole("button", { name: "Show the leaderboard" }).click();
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(phone.getByText("Name the countries of Europe")).toBeVisible();
  // "Next" stays on one line, also where there is less room than it asks for.
  const next = phone.locator("app-design-namer .d-next");
  const line = (await next.boundingBox())!.height;
  await next.evaluate((button) => (button.style.width = "60px"));
  expect((await next.boundingBox())!.height).toBe(line);

  await page.getByRole("button", { name: "End question now" }).click();
  await mapAboveTheLists(phone);
  await phone.setViewportSize({ width: 390, height: 844 });
  await mapAboveTheLists(phone);

  await page.getByRole("button", { name: "Show the final result" }).click();
  // The history has the game once it is finished.
  await expect(phone.getByText("That was the last question")).toBeHidden();
  await phone.goto("/history");
  await phone.getByRole("link", { name: /E2E Map room/ }).click();
  await phone.setViewportSize({ width: 360, height: 640 });
  const last = phone.locator("app-design-view").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last.getByText("Missed:")).toBeVisible();
  const drawn = (await last.locator("app-map canvas").boundingBox())!;
  expect(drawn.height).toBeGreaterThanOrEqual(240);
  expect(
    (await last.locator("app-design-namer").boundingBox())!.y,
  ).toBeGreaterThanOrEqual(drawn.y + drawn.height - 1);
  await context.close();
});
