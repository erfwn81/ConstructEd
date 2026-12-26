import type { Page } from "@playwright/test";
import { Classmate, expect, expectAccessible, joinClass, makeClass, test, type Student } from "./helpers.ts";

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
    await first.page.getByRole("textbox", { name: /^Say it your way/ }).fill("I don't get osmosis");
    await first.page.getByRole("button", { name: "Post it" }).click();
    await pickTimes(first.page);
    await expect(first.page.getByText("You're lost on osmosis.")).toBeVisible();

    await second.page.getByRole("button", { name: "I'm lost" }).click();
    await second.page.getByRole("textbox", { name: /^Say it your way/ }).fill("osmos");
    // The words come up, without a number while there are fewer than three.
    await second.page.getByRole("button", { name: "osmosis", exact: true }).click();
    await pickTimes(second.page);

    await owner.page.getByRole("button", { name: "I'm lost" }).click();
    await owner.page.getByRole("textbox", { name: /^Say it your way/ }).fill("osmosis");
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
      await page.getByRole("textbox", { name: /^Your name/ }).fill(names[i]!);
      await page.getByRole("dialog").getByRole("button", { name: "Show my name" }).click();
    }
    for (const { page } of everyone) {
      for (const name of names) await expect(page.getByRole("region", { name: "Your group" })).toContainText(name);
    }
    await expectAccessible(owner.page, "group");
  });
});

test("a group with a seat left takes one more, who reads from there on", async ({ newStudent }) => {
  const newcomer = await newStudent();
  const { page } = newcomer;
  const link = await makeClass(newcomer, "Biology 102");
  const three = await Promise.all([Classmate.join(link), Classmate.join(link), Classmate.join(link)]);
  const [first, second, helper] = three as [Classmate, Classmate, Classmate];
  const topicId = await first.tap("lost", { p_new_topic: "osmosis" });
  await second.tap("lost", { p_topic_id: topicId });
  await helper.tap("gets", { p_topic_id: topicId });
  for (const classmate of three) {
    await classmate.call("save_free_times", { p_class_id: classmate.classId, p_times: ["tue-eve", "thu-day"] });
  }
  await first.findGroups();
  const groupId = (await first.look()).suggestion!.id;
  for (const classmate of three) await classmate.call("answer_suggestion", { p_group_id: groupId, p_accept: true });
  await first.call("send_message", { p_class_id: first.classId, p_text: "Between the three of us", p_chat_id: groupId });

  await test.step("the list says what it is about, and never who is in it", async () => {
    await page.getByRole("button", { name: "Open groups" }).click();
    const list = page.getByRole("dialog");
    await expect(list.getByRole("heading", { name: "osmosis, 3 of 4" })).toBeVisible();
    await expect(list).toContainText("Someone there gets it. Free Tuesday evening and Thursday daytime.");
    for (const classmate of three) await expect(list).not.toContainText((await classmate.look()).me.name);
    await expectAccessible(page, "open groups");
  });

  await test.step("it disappears for times that don't fit, and comes back for ones that do", async () => {
    await page.getByRole("button", { name: "Only show groups that fit my times" }).click();
    await page.getByRole("button", { name: "Monday daytime" }).click();
    await page.getByRole("button", { name: "Show the groups that fit" }).click();
    await expect(page.getByText("No group with a seat left fits your times right now.")).toBeVisible();
    await page.getByRole("button", { name: "Change my free times" }).click();
    await page.getByRole("button", { name: "Thursday daytime" }).click();
    await page.getByRole("button", { name: "Show the groups that fit" }).click();
    await page.getByRole("button", { name: "Join osmosis, 3 of 4" }).click();
  });

  await test.step("the newcomer has a seat, and none of the older messages", async () => {
    await expect(page.getByRole("region", { name: "Your group" }).getByRole("listitem")).toHaveCount(4);
    const chat = page.getByRole("log");
    await expect(chat).toContainText("You joined.");
    await second.call("send_message", { p_class_id: second.classId, p_text: "Welcome!", p_chat_id: groupId });
    await expect(chat).toContainText("Welcome!");
    await expect(chat).not.toContainText("Between the three of us");
    await expect(page.getByText("Names appear when everyone agrees")).toBeVisible();
  });
});
