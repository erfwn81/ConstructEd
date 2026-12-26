import { expect, openDemo, readSeats, test } from "./helpers.ts";

test("own words, the message rules, and offering help with no connection", async ({ page, context }) => {
  await openDemo(page);
  const lost = page.getByRole("button", { name: "I'm lost" });

  // Escape closes the sheet and gives focus back to the button.
  await lost.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Say it your way")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(lost).toBeFocused();

  // The very same words are never merged or doubled. The student picks.
  await lost.click();
  await page.getByLabel("Say it your way").fill("Osmosis");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "A classmate wrote exactly that" })).toBeVisible();

  // Something new: no count until three people are on it.
  await page.getByLabel("Say it your way").fill("the krebs cycle");
  await page.getByRole("button", { name: "Post it" }).click();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("You're lost on the krebs cycle. Seats light up once three people are.")).toBeVisible();
  await expect(page.getByRole("heading", { name: /^\d+ seats are lost on the krebs cycle$/ })).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();

  // A nickname can't post a link, and nobody can flood the chat. The text is kept.
  const box = page.getByRole("textbox", { name: /^Write as/ });
  await box.fill("look at https://example.com");
  await box.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Nicknames can't post links" })).toBeVisible();
  await box.fill("hello everyone");
  await box.press("Enter");
  await expect(box).toHaveValue("");
  await box.fill("one more thing");
  await box.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "One message every few seconds" })).toBeVisible();
  await expect(box).toHaveValue("one more thing");

  // Offer to help, and be the one who gets it. The demo no longer needs a connection.
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await page.getByRole("button", { name: "I get this" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^mitosis vs meiosis/ }).click();
  await page.getByRole("button", { name: "Monday evening" }).click();
  await page.getByRole("button", { name: "Find my group" }).click();
  await expect(page.getByText("You get this one. They'd like your help.")).toBeVisible();
  expect((await readSeats(page)).filter((seat) => seat.includes(", You, Gets this"))).toHaveLength(1);
  await page.getByRole("button", { name: "Join this group" }).click();
  await expect(page.getByRole("heading", { name: "Your group on mitosis vs meiosis" })).toBeVisible();
  await page.getByRole("link", { name: "Class", exact: true }).click();
  await expect(page.getByRole("link", { name: "Group on mitosis vs meiosis" })).toBeVisible();
});
