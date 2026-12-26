import { Classmate, expect, expectAccessible, joinClass, makeClass, openDoor, send, test } from "./helpers.ts";

test("someone who was a moment too late gets another nickname", async ({ newStudent }) => {
  const [owner, late] = await Promise.all([newStudent(), newStudent()]);
  const link = await makeClass(owner, "Economics 101");
  const { page } = late;
  const nickname = await openDoor(late, link);
  await Classmate.join(link, nickname);
  const choice = page.getByRole("radio", { name: nickname });
  await expect(choice).toBeChecked();
  await page.getByRole("button", { name: "Join the class" }).click();
  await expect(page.getByText("Someone just took that nickname. Here's another one.")).toBeVisible();
  await expect(choice).toHaveCount(0);
  await page.getByRole("button", { name: "Join the class" }).click();
  const box = page.getByRole("textbox", { name: /^Write as/ });
  await expect(box).toBeVisible();
  await expect(box).not.toHaveAttribute("placeholder", `Write as ${nickname}`);
});

test("private messages start with one message and a yes", async ({ newStudent }) => {
  const [writer, reader] = await Promise.all([newStudent(), newStudent()]);
  const link = await makeClass(writer, "Art history 202");
  const readerName = await joinClass(reader, link);
  const other = await Classmate.join(link);
  await reader.page.getByRole("textbox", { name: /^Write as/ }).fill("Does anyone have the handout?");
  await reader.page.getByRole("button", { name: "Send" }).click();

  await test.step("the first message is the only one until they agree", async () => {
    const { page } = writer;
    await page.getByRole("button", { name: `More about ${readerName}` }).click();
    await page.getByRole("link", { name: `Write to ${readerName} privately` }).click();
    await expect(page.getByRole("heading", { name: `Write to ${readerName}` })).toBeVisible();
    await expectAccessible(page, "a first private message");
    await send(page, "I do! Want me to bring a copy?");
    await expect(page.getByText(`You can write again once ${readerName} says yes.`)).toBeVisible();
    await expect(page.getByRole("textbox", { name: /^Write as/ })).toHaveCount(0);
  });

  await test.step("the other person reads it, says yes and answers", async () => {
    const { page } = reader;
    await page.getByRole("link", { name: "New private message" }).click();
    await page.getByRole("link", { name: /Wants to write to you/ }).click();
    await expect(page.getByRole("log")).toContainText("I do! Want me to bring a copy?");
    await expectAccessible(page, "a private request");
    await page.getByRole("button", { name: "Yes, let's talk" }).click();
    await send(page, "Yes please, on Monday");
    await expect(writer.page.getByRole("log")).toContainText("Yes please, on Monday");
    await send(writer.page, "Deal");
    await expect(page.getByRole("log")).toContainText("Deal");
  });

  await test.step("an ignored request goes away, and nobody is told", async () => {
    const { page } = reader;
    await other.call("write_privately", {
      p_class_id: other.classId,
      p_identity_id: await other.idOf(readerName),
      p_text: "Buy my notes?",
    });
    if (test.info().project.name === "phone") await page.getByRole("link", { name: "Private messages" }).click();
    await page.getByRole("link", { name: /Wants to write to you/ }).click();
    await page.getByRole("button", { name: "Ignore" }).click();
    await expect(page.getByRole("link", { name: /Wants to write to you/ })).toHaveCount(0);
    expect((await other.look()).privateChats).toMatchObject([{ status: "waiting" }]);
  });
});

test("a real name starts fresh, and the nickname keeps what it said", async ({ newStudent }) => {
  const [student, classmate] = await Promise.all([newStudent(), newStudent()]);
  const { page } = student;
  const link = await makeClass(classmate, "Philosophy 101");
  const nickname = await joinClass(student, link);
  await page.getByRole("textbox", { name: /^Write as/ }).fill("Written under a nickname");
  await page.getByRole("button", { name: "Send" }).click();
  const settings = page.getByRole("link", { name: "Settings" });
  const chat = classmate.page.getByRole("log");
  /** The tags that a classmate sees behind this name. */
  const openTags = async (name: string) => {
    await classmate.page.getByRole("button", { name: `More about ${name}` }).click();
    return classmate.page.getByRole("dialog");
  };

  await test.step("a nickname's tag stays hidden until three people share it", async () => {
    await settings.click();
    await page.getByRole("button", { name: "Commuter" }).click();
    await page.getByRole("textbox", { name: "Major" }).fill("Marine biology");
    await page.getByRole("button", { name: "Save my tags" }).click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await expectAccessible(page, "own settings");
    const others = await Promise.all([Classmate.join(link), Classmate.join(link)]);
    const save = (one: Classmate) => one.call("save_tags", { p_class_id: one.classId, p_tags: ["Commuter"], p_major: "" });
    await save(others[0]!);
    const sheet = await openTags(nickname);
    await expect(sheet.getByRole("link", { name: `Write to ${nickname} privately` })).toBeVisible();
    await classmate.page.waitForLoadState("networkidle");
    await expect(sheet.getByRole("list", { name: "Tags" })).toHaveCount(0);
    await classmate.page.getByRole("button", { name: "Close" }).click();
    await save(others[1]!);
    await expect((await openTags(nickname)).getByRole("list", { name: "Tags" })).toHaveText("Commuter");
    await classmate.page.getByRole("button", { name: "Close" }).click();
  });

  await test.step("the switch says what stays behind", async () => {
    await page.getByRole("button", { name: "Use my real name" }).click();
    await expect(page.getByRole("dialog")).toContainText(`so far stay with ${nickname}`);
    await expectAccessible(page, "switching to a real name");
    await page.getByRole("textbox", { name: "Your real name" }).fill("Lena Fischer");
    await page.getByRole("dialog").getByRole("button", { name: "Use my real name" }).click();
    await expect(page.getByRole("region", { name: "Your name here" })).toContainText("Lena Fischer");
    await expect(page.getByRole("button", { name: "Use my real name" })).toHaveCount(0);
  });

  await test.step("classmates see two people, and nothing that connects them", async () => {
    await page.getByRole("link", { name: "Class", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Write as Lena Fischer" })).toBeVisible();
    await send(page, "Written under a real name");
    const said = (words: string) => chat.getByRole("listitem").filter({ hasText: words });
    await expect(said("Written under a real name")).toContainText("Lena Fischer");
    await expect(said("Written under a nickname")).toContainText(nickname);
    await expect(said("Written under a nickname")).not.toContainText("Lena");
    // The tags stayed with the nickname too.
    await expect((await openTags("Lena Fischer")).getByRole("list", { name: "Tags" })).toHaveCount(0);
    await classmate.page.getByRole("button", { name: "Close" }).click();
  });
});

test("private messages and emails can be turned off", async ({ newStudent }) => {
  const student = await newStudent();
  const { page } = student;
  await makeClass(student, "Geology 101");
  await page.getByRole("link", { name: "Settings" }).click();
  for (const what of ["private messages", "emails"]) {
    await page.getByRole("button", { name: `Turn ${what} off` }).click();
    await expect(page.getByRole("button", { name: `Turn ${what} on` })).toBeVisible();
  }
  await page.getByRole("link", { name: "Class", exact: true }).click();
  await expect(page.getByRole("button", { name: "Open groups" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Private messages" })).toHaveCount(0);

  // The link in an email works without signing in. A made-up one says what to do instead.
  const stranger = await newStudent();
  await stranger.page.goto("/emails-off?key=made-up");
  await stranger.page.getByRole("button", { name: "Turn emails off" }).click();
  await expect(stranger.page.getByRole("alert").filter({ hasText: "This link doesn't work." })).toBeVisible();
  await expectAccessible(stranger.page, "turning emails off");
});
