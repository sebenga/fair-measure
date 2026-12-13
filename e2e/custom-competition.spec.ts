import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

import { ApiTracker } from "./api-tracker";

/**
 * Walk every Custom competition start click: scoring modes, accumulate options,
 * and match-structure choices. Asserts hit targets stay enabled and draft APIs succeed.
 *
 * Requires E2E_EMAIL / E2E_PASSWORD.
 * Optional: BASE_URL (defaults to http://localhost:8100).
 */

const STRUCTURE_LABELS = [
  "League only",
  "Cup only",
  "League and cup",
  "Groups and knockout",
  "League and playoffs",
] as const;

function apiOrigin(baseURL: string | undefined): string {
  const url = new URL(baseURL || "http://127.0.0.1:8100");
  if (url.port === "8100") url.port = "8000";
  return url.origin;
}

async function signIn(
  page: Page,
  request: APIRequestContext,
  email: string,
  password: string,
  baseURL: string | undefined,
): Promise<void> {
  const origin = apiOrigin(baseURL);
  let login = await request.post(`${origin}/api/v1/auth/login`, {
    data: { email, password },
  });
  // Login is rate-limited; wait out a 429 once in local test runs.
  if (login.status() === 429) {
    const body = await login.json().catch(() => ({}));
    const match = String(body?.error?.message || "").match(/(\d+)\s*seconds?/i);
    const waitMs = (match ? Number(match[1]) + 2 : 40) * 1000;
    await page.waitForTimeout(waitMs);
    login = await request.post(`${origin}/api/v1/auth/login`, {
      data: { email, password },
    });
  }
  expect(login.status(), await login.text()).toBe(200);
  const body = await login.json();
  expect(body.access).toBeTruthy();
  expect(body.refresh).toBeTruthy();

  await page.goto("/tabs/competitions", { waitUntil: "domcontentloaded" });
  await page.evaluate(
    ({ access, refresh, user }) => {
      localStorage.setItem("fm.access", access);
      localStorage.setItem("fm.refresh", refresh);
      localStorage.setItem("fm.user", JSON.stringify(user));
      sessionStorage.removeItem("fm.startDraft");
    },
    { access: body.access as string, refresh: body.refresh as string, user: body.user },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: /My leagues|Profile/i }).first()).toBeVisible({
    timeout: 15_000,
  });
}

async function assertClickable(locator: Locator, label: string): Promise<void> {
  await expect(locator, label).toBeVisible();
  await expect(locator, `${label} enabled`).toBeEnabled();
  const box = await locator.boundingBox();
  expect(box, `${label} has a hit target`).toBeTruthy();
  expect((box?.width ?? 0) * (box?.height ?? 0), `${label} hit area`).toBeGreaterThan(0);
}

async function waitForDraftSaved(page: Page, timeoutMs = 30_000): Promise<void> {
  await expect(page.getByText(/Saved\. You can leave and find it under My leagues/i)).toBeVisible({
    timeout: timeoutMs,
  });
  await expect(page.getByRole("button", { name: /^Custom/i }).first()).toBeEnabled({
    timeout: timeoutMs,
  });
}

function choice(page: Page, title: string): Locator {
  return page.locator("#custom-scoring button.choice", { hasText: title }).filter({
    has: page.locator("strong", { hasText: title }),
  });
}

function structureChoice(page: Page, title: string): Locator {
  return page.locator("#match-structure button.choice").filter({
    has: page.locator("strong", { hasText: title }),
  });
}

async function clickChoiceAndWaitForDraft(
  page: Page,
  locator: Locator,
  label: string,
): Promise<void> {
  await assertClickable(locator, label);
  // recreateDraft deletes the previous draft then POSTs a new one — wait for the POST.
  const draftCall = page.waitForResponse(
    (response) =>
      response.url().includes("/api/v1/competitions") &&
      response.request().method() === "POST" &&
      !response.url().includes("/demo") &&
      !response.url().includes("/restore"),
    { timeout: 30_000 },
  );
  await locator.click();
  const response = await draftCall;
  expect(response.status(), `${label} API\n${await response.text()}`).toBeLessThan(400);
  await waitForDraftSaved(page);
  await expect(locator, `${label} selected`).toHaveClass(/on/);
  await assertClickable(locator, `${label} still clickable`);
}

test.describe("custom competition start flow", () => {
  test("every custom scoring and structure choice is clickable", async ({
    page,
    request,
    baseURL,
  }) => {
    const email = process.env.E2E_EMAIL;
    const password = process.env.E2E_PASSWORD;
    test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run the custom create path.");

    const tracker = new ApiTracker(page);
    tracker.start();
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));

    await signIn(page, request, email!, password!, baseURL);
    await page.goto("/tabs/competitions/new", { waitUntil: "domcontentloaded" });

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    await page.locator("#starts-on").fill(yesterday.toISOString().slice(0, 10));

    const customCard = page.getByRole("button", { name: /^Custom/i }).first();
    await assertClickable(customCard, "Custom card");
    const createResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/competitions") &&
        response.request().method() === "POST" &&
        !response.url().includes("/demo"),
      { timeout: 30_000 },
    );
    await customCard.click();
    expect((await createResponse).status()).toBeLessThan(400);
    await waitForDraftSaved(page);
    await expect(page.locator("#custom-scoring")).toBeVisible();
    await expect(page.getByText(/start date cannot be in the past/i)).toHaveCount(0);

    const measure = choice(page, "Measure standard");
    const votes = choice(page, "Votes");
    const matches = choice(page, "Match results");
    const oneAtATime = choice(page, "One at a time");
    const everyone = choice(page, "Everyone on the same measure");

    for (const [locator, label] of [
      [measure, "Measure standard"],
      [votes, "Votes"],
      [matches, "Match results"],
      [oneAtATime, "One at a time"],
      [everyone, "Everyone on the same measure"],
    ] as const) {
      await assertClickable(locator, label);
    }

    await clickChoiceAndWaitForDraft(page, votes, "Votes");
    await expect(everyone).toHaveCount(0);

    await clickChoiceAndWaitForDraft(page, measure, "Measure standard");
    await assertClickable(everyone, "Everyone after measures");
    await clickChoiceAndWaitForDraft(page, everyone, "Everyone on the same measure");
    await clickChoiceAndWaitForDraft(page, oneAtATime, "One at a time");

    await clickChoiceAndWaitForDraft(page, matches, "Match results");
    await expect(page.locator("#match-structure")).toBeVisible();

    for (const label of STRUCTURE_LABELS) {
      await assertClickable(structureChoice(page, label), label);
    }

    // Click every structure option (skip League only first — already selected).
    for (const label of STRUCTURE_LABELS) {
      if (label === "League only") continue;
      await clickChoiceAndWaitForDraft(page, structureChoice(page, label), label);
      await expect(page.locator("#match-structure")).toBeVisible();
      for (const other of STRUCTURE_LABELS) {
        await assertClickable(structureChoice(page, other), `${other} after ${label}`);
      }
    }

    // Return to League only and finish.
    await clickChoiceAndWaitForDraft(page, structureChoice(page, "League only"), "League only");

    const stamp = `E2E Custom ${Date.now()}`;
    await page.locator("#league-name-input").fill(stamp);
    const publicVisibility = page.getByRole("button", { name: /Public/i });
    const privateVisibility = page.getByRole("button", { name: /Private/i });
    await assertClickable(publicVisibility, "Public visibility");
    await assertClickable(privateVisibility, "Private visibility");
    // Stay public — private requires a paid unlock on this account.
    await publicVisibility.click();
    await assertClickable(page.getByRole("button", { name: /Create draft/i }), "Create draft");

    const patchResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/competitions/") &&
        response.request().method() === "PATCH",
      { timeout: 30_000 },
    );
    await page.getByRole("button", { name: /Create draft/i }).click();
    const patch = await patchResponse;
    expect(patch.status(), await patch.text()).toBeLessThan(400);
    await page.waitForURL(/tabs\/competitions\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expect(page.getByText(stamp).first()).toBeVisible();

    const failed = tracker.failed().filter((call) => call.status >= 500);
    expect(failed, `Server errors:\n${tracker.summary()}`).toEqual([]);
    expect(failures, failures.join("\n")).toEqual([]);
    tracker.stop();
  });
});
