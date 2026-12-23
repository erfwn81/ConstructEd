import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, joinClass, makeClass, test, type Student } from "./helpers.ts";

async function expectAccessible(page: Page, where: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`), where).toEqual([]);
}

const pickTimes = async (page: Page) => {
  await page.getByRole("button", { name: "Tuesday evening" }).click();
  await page.getByRole("button", { name: "Find my group" }).click();
};

test("four students go from a link to a study group with names", async ({ newStudent }) => {
  const [owner, ...others] = (await Promise.all([newStudent(), newStudent(), newStudent(), newStudent()])) as [
    Student,
    Student,
    Student,
    Student,
  ];
  const link = await makeClass(owner, "Biology 101");
  await Promise.all(others.map((student) => joinClass(student, link)));
  const everyone = [owner, ...others];
  const [first, second, helper] = others as [Student, Student, Student];
  await expect(owner.page.getByText("4 people")).toBeVisible();
  await expectAccessible(owner.page, "class");

  await test.step("a message reaches the whole class", async () => {
    await first.page.getByRole("textbox", { name: /^Write as/ }).fill("Anyone else confused by chapter 4?");
    await first.page.getByRole("button", { name: "Send" }).click();
    for (const { page } of everyone) await expect(page.getByText("Anyone else confused by chapter 4?")).toBeVisible();
  });

  await test.step("three people are lost on the same thing", async () => {
    await first.page.getByRole("button", { name: "I'm lost" }).click();
    await first.page.getByLabel(/^Say it your way/).fill("I don't get osmosis");
    await first.page.getByRole("button", { name: "Post it" }).click();
    await pickTimes(first.page);
    await expect(first.page.getByText("You're lost on osmosis.")).toBeVisible();

    await second.page.getByRole("button", { name: "I'm lost" }).click();
    await second.page.getByLabel(/^Say it your way/).fill("osmos");
    // The words come up, without a number while there are fewer than three.
    await second.page.getByRole("button", { name: "osmosis", exact: true }).click();
    await pickTimes(second.page);

    await owner.page.getByRole("button", { name: "I'm lost" }).click();
    await owner.page.getByLabel(/^Say it your way/).fill("osmosis");
    await owner.page.getByRole("button", { name: "osmosis", exact: true }).click();
    await expect(helper.page.getByRole("heading", { name: "3 seats are lost on osmosis" })).toBeVisible();
    await pickTimes(owner.page);
  });

  await test.step("someone who gets it offers help, and a group comes up", async () => {
    await helper.page.getByRole("button", { name: "I get this" }).click();
    await helper.page.getByRole("button", { name: /^osmosis/ }).click();
    await pickTimes(helper.page);
    await expect(helper.page.getByText("You get this one. They'd like your help.", { exact: false })).toBeVisible();
    await expect(owner.page.getByText(/ gets this\. You're all free Tuesday evening\./)).toBeVisible();
    await expectAccessible(owner.page, "suggested group");
    await Promise.all(everyone.map(({ page }) => page.getByRole("button", { name: "Join this group" }).click()));
    for (const { page } of everyone) await expect(page.getByText("Only the people in these seats can read this chat.")).toBeVisible();
  });

  await test.step("the group chats and agrees on a meeting", async () => {
    await helper.page.getByRole("textbox", { name: /^Write as/ }).fill("Hi! I can bring my notes.");
    await helper.page.getByRole("button", { name: "Send" }).click();
    await expect(second.page.getByText("Hi! I can bring my notes.")).toBeVisible();
    for (const { page } of everyone) await page.getByRole("button", { name: "Yes, that works" }).click();
    for (const { page } of everyone) await expect(page.getByText("Your meeting is set")).toBeVisible();
  });

  await test.step("names appear only when everyone agrees", async () => {
    const names = ["Maya Lopez", "Omar Haddad", "Lena Fischer", "Sam Lee"];
    for (const [i, { page }] of everyone.entries()) {
      for (const other of everyone) await expect(other.page.getByText("Names appear when everyone agrees")).toBeVisible();
      await page.getByRole("button", { name: "Show my name" }).click();
      await page.getByLabel(/^Your name/).fill(names[i]!);
      await page.getByRole("dialog").getByRole("button", { name: "Show my name" }).click();
    }
    for (const { page } of everyone) {
      for (const name of names) await expect(page.getByRole("region", { name: "Your group" })).toContainText(name);
    }
    await expectAccessible(owner.page, "group");
  });
});
