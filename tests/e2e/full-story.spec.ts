import { expect, expectAccessible, readSeats, test } from "./helpers.ts";

test("a judge alone goes from lost to names in under two minutes", async ({ page }) => {
  await page.goto("/");
  await expectAccessible(page, "home");
  await page.getByRole("link", { name: "Try the demo class" }).click();
  await expect(page.getByText("Demo with simulated classmates")).toBeVisible();
  await expect(page.getByRole("heading", { name: "4 seats are lost on osmosis" })).toBeVisible();
  await expectAccessible(page, "class");
  const start = Date.now();

  // Say it in your own words. A classmate's words come up, and nothing is merged for you.
  await page.getByRole("button", { name: "I'm lost" }).click();
  await expect(page.getByLabel("Say it your way")).toBeFocused();
  await page.keyboard.type("hypertonic cells");
  await expect(page.getByRole("heading", { name: "Does one of these mean the same?" })).toBeVisible();
  await expectAccessible(page, "typing what lost you");
  await page.getByRole("dialog").getByRole("button", { name: /^osmosis/ }).click();

  await page.getByRole("button", { name: "Tuesday evening" }).click();
  await page.getByRole("button", { name: "Thursday daytime" }).click();
  await expectAccessible(page, "free times");
  await page.getByRole("button", { name: "Find my group" }).click();

  // The count rises, then a group comes.
  await expect(page.getByRole("heading", { name: /^[6-9] seats are lost on osmosis$/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "A group on osmosis" })).toBeVisible();
  await expect(page.getByText(/gets this\. You're all free (Tuesday evening|Thursday daytime)/)).toBeVisible();
  const suggested = await readSeats(page);
  expect(suggested.length).toBeGreaterThanOrEqual(3);
  expect(suggested.length).toBeLessThanOrEqual(4);
  expect(suggested.filter((seat) => seat.includes(", Gets this"))).toHaveLength(1);
  await expectAccessible(page, "group suggestion");
  await page.getByRole("button", { name: "Join this group" }).click();

  // The group chats, and agrees on a time and a place.
  await expect(page.getByRole("heading", { name: "Your group on osmosis" })).toBeVisible();
  await page.getByRole("button", { name: "Yes, that works" }).click();
  await page.getByRole("textbox", { name: /^Write as/ }).fill("why does the salt side win?");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("log").getByText("why does the salt side win?")).toBeVisible();
  await expect(page.getByText("Your meeting is set")).toBeVisible();
  await expect(page.getByText(/(Tuesday|Thursday), \w+ \d+ at \d+:\d\d pm/)).toBeVisible();

  // Names stay hidden, with nothing said about who is waiting, until all agree.
  await expect(page.getByText("Names appear when everyone agrees")).toBeVisible();
  expect((await readSeats(page)).join()).not.toContain("known here as");
  await expectAccessible(page, "group chat");
  await page.getByRole("button", { name: "Show my name" }).click();
  await expect(page.getByLabel("Your name, the way your group should see it")).toBeFocused();
  await page.keyboard.type("Casey Reyes");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Take back my yes" })).toBeVisible();
  await expect(page.getByText("Names appear when everyone agrees")).toBeVisible();
  await expect(page.getByText("Everyone agreed to show names")).toBeVisible();
  const named = await readSeats(page);
  expect(named.every((seat) => seat.includes("known here as"))).toBe(true);
  expect(named.some((seat) => seat.startsWith("Casey Reyes"))).toBe(true);
  expect(Date.now() - start).toBeLessThan(120_000);

  // Back in the class the student is still a nickname.
  await page.getByRole("link", { name: "Class", exact: true }).click();
  await expect(page.getByRole("link", { name: "Group on osmosis" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Write as/ })).not.toHaveAccessibleName(/Casey/);
});
