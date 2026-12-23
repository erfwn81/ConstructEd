import { expect, openDemo, readSeats, test } from "./helpers.ts";

test("a first-day group can be turned down, moved, kept over a reload and cleared", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "I don't know anyone here" }).click();
  await page.getByRole("button", { name: "Find my group" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Pick at least one time" })).toBeVisible();
  await page.getByRole("button", { name: "Friday daytime" }).click();
  await page.getByRole("button", { name: "Find my group" }).click();

  // Turning one down brings another, not the same people again.
  await expect(page.getByRole("heading", { name: "A first-day group" })).toBeVisible();
  const first = await readSeats(page);
  await page.getByRole("button", { name: "Not this one" }).click();
  await expect(page.getByRole("heading", { name: "A first-day group" })).toBeHidden();
  await expect(page.getByRole("heading", { name: "A first-day group" })).toBeVisible();
  expect((await readSeats(page)).sort()).not.toEqual(first.sort());
  await page.getByRole("button", { name: "Join this group" }).click();

  // Asking for another time changes it for everyone.
  const when = page.getByRole("region", { name: "Meeting" }).getByRole("heading");
  await expect(when).toBeVisible();
  const before = await when.textContent();
  await page.getByRole("button", { name: "Ask for another" }).click();
  await expect(when).not.toHaveText(before!);
  await page.getByRole("button", { name: "Yes, that works" }).click();
  await expect(page.getByRole("region", { name: "Meeting" })).toBeFocused();

  // A yes that is taken back in time shows nothing.
  await page.getByRole("button", { name: "Show my name" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Show my name" }).click();
  await page.getByRole("button", { name: "Take back my yes" }).click();
  await expect(page.getByText("Your meeting is set")).toBeVisible();
  await page.waitForTimeout(7_000);
  await expect(page.getByText("Names appear when everyone agrees")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show my name" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Your first-day group" })).toBeVisible();
  await expect(page.getByText("Your meeting is set")).toBeVisible();

  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByRole("heading", { name: "4 seats are lost on osmosis" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Your groups" })).toBeHidden();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "This group isn't here" })).toBeVisible();
});
