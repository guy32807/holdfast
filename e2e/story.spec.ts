import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

/** Every page we stop at must be usable by everyone and fit the screen. */
async function inspect(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
}
const become = async (page: Page, id: string) => {
  await page.getByLabel("Working as").selectOption(id);
  await page.getByRole("button", { name: "Switch" }).click();
  await page.waitForURL("**/desk");
};
const go = async (page: Page, name: string) => {
  await page.getByRole("navigation", { name: "Desk" }).getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
};

let problems: string[] = [];
test.beforeEach(({ page }) => {
  problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(m.text());
  });
});
test.afterEach(() => expect(problems).toEqual([]));

test("an enquiry to a full house becomes a booking in a sister house", async ({ page }) => {
  await page.goto("/");
  await inspect(page);
  await page.getByRole("button", { name: "Asked for a full house" }).click();
  await page.getByRole("button", { name: "Find rooms" }).click();

  await expect(page.getByRole("heading", { name: "Thank you, Robin" })).toBeVisible();
  await expect(page.getByText("Assembly Row is full that day.")).toBeVisible();
  await inspect(page);
  await page.getByRole("button", { name: "Hold Lecture Room for 48 hours" }).click();
  await expect(page.getByText(/held for you until/)).toBeVisible();

  // Sales of the asked brand sees the hold, and may not confirm it.
  await page.getByRole("button", { name: "Open the desk" }).click();
  await page.getByRole("link", { name: /^Lecture Room/ }).click();
  await expect(page.getByText(/Only The Linden Rooms or Operations can confirm/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm booking" })).toHaveCount(0);
  const booking = page.url();

  await become(page, "jonas");
  await page.goto(booking);
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByText("Confirmed by Jonas")).toBeVisible();
  await inspect(page);

  await become(page, "priya");
  await page.goto(booking);
  await page.getByRole("button", { name: "Let NetSuite report the payment" }).click();
  await expect(page.getByText("Paid by NetSuite")).toBeVisible();

  await go(page, "Reports");
  await page.getByRole("button", { name: "Refresh the numbers" }).click();
  await expect(page.getByRole("row", { name: /Assembly Row The Linden Rooms 1/ })).toBeVisible();
  await inspect(page);
});

test("the desk works through an outage and finds a wrong order", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Who do you want to be?").selectOption("sam");
  await page.getByRole("button", { name: "Open the desk" }).click();
  await expect(page.getByText("AI agent suggests Seminar Two")).toBeVisible();
  await inspect(page);

  await go(page, "Connected systems");
  const netsuite = page.locator(".panel", { has: page.getByRole("heading", { name: "NetSuite", exact: true }) });
  await netsuite.getByRole("button", { name: "Take it down" }).click();
  await expect(netsuite.getByText("Down", { exact: true })).toBeVisible();

  await go(page, "Enquiries");
  await page.getByRole("button", { name: "Hold it" }).click();
  await expect(page.getByText("AI agent suggests Seminar Two")).toHaveCount(0);
  await page.getByRole("link", { name: "Kestrel Mutual" }).click();
  await page.getByRole("link", { name: /^Seminar Two/ }).click();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByText("Confirmed by Sam")).toBeVisible();

  await go(page, "Connected systems");
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(/NetSuite answered 503/)).toBeVisible({ timeout: 1000 });
  }).toPass();
  await inspect(page);
  await netsuite.getByRole("button", { name: "Bring it back" }).click();
  await expect(netsuite.getByText("Working", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Retry now" }).click();
  await expect(page.getByText(/NetSuite answered 503/)).toHaveCount(0);

  await page.getByRole("button", { name: "Change an order by hand" }).click();
  await expect(page.getByText("Someone took 500 off an order.")).toBeVisible();
  await page.getByRole("button", { name: "Compare the books" }).click();
  await expect(page.getByText("The amount differs")).toBeVisible();
  await page.getByRole("button", { name: "Send again" }).click();
  await expect(page.getByText("Sent again.")).toBeVisible();
  await expect(async () => {
    await page.getByRole("button", { name: "Compare the books" }).click();
    await expect(page.getByText(/orders? match/)).toBeVisible({ timeout: 1500 });
  }).toPass();
});

test("a brief with gaps is asked for, corrected, and then finds rooms", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Something is missing" }).click();
  await page.getByRole("button", { name: "Find rooms" }).click();
  await expect(page.getByText("Which date do you have in mind?")).toBeVisible();
  await page.getByRole("button", { name: "Open the desk" }).click();

  await page.getByText("Correct the brief", { exact: true }).click();
  const date = new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("Date").fill(date);
  await page.getByLabel("Guests").fill("24");
  await page.getByLabel("City").selectOption("London");
  await inspect(page);
  await page.getByRole("button", { name: "Save corrections" }).click();
  await expect(page.getByText("corrected by the team").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Hold .* for 48 hours$/ }).first()).toBeVisible();

  for (const name of ["Calendar", "Reading quality", "AI agents"]) {
    await go(page, name);
    await inspect(page);
  }
  await page.getByRole("button", { name: "Create a pass" }).click();
  await expect(page.getByText(/claude mcp add/)).toBeVisible();
});

test("a stranger gets nowhere", async ({ page, request }) => {
  await page.goto("/desk/reports");
  await expect(page).toHaveURL(/\/$/);
  expect((await request.get("/api/jobs/tick")).status()).toBe(401);
  expect((await request.post("/api/mcp", { data: {} })).status()).toBe(401);
  expect((await request.post("/api/webhooks/netsuite", { data: {} })).status()).toBe(401);
  expect((await request.get("/")).headers()["content-security-policy"]).toMatch(/script-src 'self' 'nonce-/);
});
