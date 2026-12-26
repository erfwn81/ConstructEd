import { expect, expectAccessible, openDemo, readSeats, test } from "./helpers.ts";

test("an open group, private messages, and a real name that starts fresh", async ({ page }) => {
  await openDemo(page);
  const box = page.getByRole("textbox", { name: /^Write as/ });
  const nickname = (await box.getAttribute("placeholder"))!.replace("Write as ", "");
  await box.fill("hi all, is anyone else new here?");
  await box.press("Enter");

  // The list says what each group is about, never who is in it.
  await page.getByRole("button", { name: "Open groups" }).click();
  const list = page.getByRole("dialog").getByRole("listitem");
  await expect(list.first()).toContainText(/, [23] of 4/);
  await expectAccessible(page, "open groups");
  await page.getByRole("button", { name: "Only show groups that fit my times" }).click();
  await page.getByRole("button", { name: "Tuesday evening" }).click();
  await page.getByRole("button", { name: "Show the groups that fit" }).click();
  for (const group of await list.all()) await expect(group).toContainText("Tuesday evening");
  await page.getByRole("button", { name: /^Join / }).first().click();
  await expect(page.getByRole("log")).toContainText("You joined. You can read what is written from here on.");
  expect((await readSeats(page)).filter((seat) => seat.startsWith(`${nickname}, You`))).toHaveLength(1);

  // One message to someone from the group. The rest waits for their yes.
  await page.getByRole("button", { name: /^More about/ }).first().click();
  await page.getByRole("dialog").getByRole("link", { name: /^Write to .+ privately$/ }).click();
  await expect(page.getByText("You can send one message.")).toBeVisible();
  await box.fill("are you coming on Tuesday?");
  // This test types faster than one message every few seconds.
  await expect(async () => {
    await box.press("Enter", { timeout: 1000 });
    await expect(page.getByText(`Sent as ${nickname}. You can write again once`)).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(box).toBeHidden();
  await expect(box).toBeVisible();
  await expect(page.getByRole("log").getByRole("listitem")).toHaveCount(2);
  await expectAccessible(page, "private messages");

  // Someone who read the hello in class chat asks too.
  const backToList = page.getByRole("link", { name: "Private messages" });
  if (await backToList.isVisible()) await backToList.click();
  await page.getByRole("link", { name: /Wants to write to you$/ }).click();
  await expect(box).toBeHidden();
  await page.getByRole("button", { name: "Yes, let's talk" }).click();
  await expect(box).toBeVisible();

  // Tags belong to a name, so the real name starts without them.
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Second year" }).click();
  await page.getByRole("button", { name: "Save my tags" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await expectAccessible(page, "settings");
  await page.getByRole("button", { name: "Use my real name" }).click();
  await page.getByRole("textbox", { name: "Your real name" }).fill("Casey Reyes");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Your real name. Everyone in the class sees it next to what you write.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Second year" })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Turn private messages off" }).click();
  await expect(page.getByRole("button", { name: "Turn private messages on" })).toBeVisible();

  // What was said before stays with the nickname.
  await page.getByRole("link", { name: "Class", exact: true }).click();
  await expect(box).toHaveAttribute("placeholder", "Write as Casey Reyes");
  await expect(page.getByRole("link", { name: "Private messages" })).toBeHidden();
  const hello = page.getByRole("log").getByRole("listitem").filter({ hasText: "is anyone else new here?" });
  await expect(hello).toContainText(nickname);
  await expect(hello).not.toContainText("Casey");
});
