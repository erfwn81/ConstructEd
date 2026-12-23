import { Classmate, expect, expectAccessible, joinClass, makeClass, newEmail, readCode, signIn, test } from "./helpers.ts";

test("reports, a mute, a pause and closing the chat reach everyone at once", async ({ newStudent }) => {
  const [owner, reader] = await Promise.all([newStudent(), newStudent()]);
  const link = await makeClass(owner, "Chemistry 102");
  const readerName = await joinClass(reader, link);
  const [mean, second, third] = await Promise.all([Classmate.join(link), Classmate.join(link), Classmate.join(link)]);
  const { id } = await mean.say("Something unkind about a classmate");
  const chat = reader.page.getByRole("log");
  await expect(chat).toContainText("Something unkind");

  await test.step("three reports hide a message with nobody watching", async () => {
    await reader.page.getByRole("button", { name: /^Report or block/ }).click();
    await expectAccessible(reader.page, "message actions");
    await reader.page.getByRole("button", { name: "It's mean or threatening" }).click();
    await expect(chat).toContainText("You reported this message.");
    await expect(owner.page.getByRole("log")).toContainText("Something unkind");
    for (const classmate of [second, third]) {
      await classmate.call("report_message", { p_message_id: id, p_reason: "mean" });
    }
    await expect(owner.page.getByRole("log")).toContainText("Hidden until someone reviews it.");
    await expect(chat).not.toContainText("Something unkind");
  });

  await test.step("the owner sees why, but not who, and removes it", async () => {
    await owner.page.getByRole("link", { name: "1 report" }).click();
    const reports = owner.page.getByRole("region", { name: "Reported messages" });
    await expect(reports).toContainText("Something unkind about a classmate");
    await expect(reports).toContainText("3 said mean or threatening");
    await expect(reports).not.toContainText(readerName);
    await expectAccessible(owner.page, "settings");
    await reports.getByRole("button", { name: "Remove it" }).click();
    await expect(reports).toContainText("Nothing to look at.");
    await expect(chat).toContainText("This message was removed.");
  });

  await test.step("a pause and a closed chat show up right away", async () => {
    const box = reader.page.getByRole("textbox", { name: /^Write as/ });
    await box.fill("Half a thought");
    await owner.page.getByRole("button", { name: "1 hour" }).click();
    await expect(reader.page.getByText(/^Chat is paused until \d/)).toBeVisible();
    await owner.page.getByRole("button", { name: "End the pause" }).click();
    await expect(box).toHaveValue("Half a thought");

    await owner.page.getByRole("button", { name: "Turn class chat off" }).click();
    await expect(reader.page.getByRole("heading", { name: "Class chat is off" })).toBeVisible();
    await expect(reader.page.getByRole("button", { name: "I'm lost" })).toBeVisible();
    await owner.page.getByRole("button", { name: "Turn class chat on" }).click();
    await expect(chat).toContainText("This message was removed.");
  });

  await test.step("a muted student can read but not write, until it is lifted", async () => {
    await reader.page.getByRole("textbox", { name: /^Write as/ }).fill("Hello from me");
    await reader.page.getByRole("button", { name: "Send" }).click();
    await owner.page.getByRole("link", { name: "Class", exact: true }).click();
    await owner.page.getByRole("button", { name: `Report or block ${readerName}` }).click();
    await owner.page.getByRole("button", { name: `Mute ${readerName}` }).click();
    await expect(reader.page.getByText("You're muted in this class.")).toBeVisible();
    await owner.page.getByRole("link", { name: "Settings" }).click();
    await owner.page.getByRole("button", { name: `Unmute ${readerName}` }).click();
    await expect(reader.page.getByRole("textbox", { name: /^Write as/ })).toBeVisible();
    const log = owner.page.getByRole("region", { name: "What was done" });
    for (const words of ["You unmuted", "You muted", "You turned class chat off", "You paused chat for 1 hour", "You removed a message"]) {
      await expect(log).toContainText(words);
    }
  });

  await test.step("a replaced link stops working, and details can change", async () => {
    await owner.page.getByRole("button", { name: "Replace the link" }).click();
    await owner.page.getByRole("dialog").getByRole("button", { name: "Replace the link" }).click();
    await expect(owner.page.getByRole("textbox", { name: "Class link" })).not.toHaveValue(link);
    await owner.page.getByRole("textbox", { name: "Class name" }).fill("Chemistry 103");
    await owner.page.getByRole("textbox", { name: "Email endings that can join" }).fill("unc.edu\ngmail.com");
    await owner.page.getByRole("button", { name: "Save the details" }).click();
    await expect(owner.page.getByRole("region", { name: "Class details" }).getByRole("alert")).toContainText("Anyone can get an address");
    await owner.page.getByRole("textbox", { name: "Email endings that can join" }).fill("unc.edu\nduke.edu");
    await owner.page.getByRole("button", { name: "Save the details" }).click();
    await expect(owner.page.getByRole("heading", { name: "Chemistry 103" })).toBeVisible();
    await expect(reader.page.getByRole("heading", { name: "Chemistry 103" })).toBeVisible();
    const late = await newStudent();
    await late.page.goto(link);
    await expect(late.page.getByRole("heading", { name: "This link doesn't work any more" })).toBeVisible();
  });
});

test("a blocked name disappears, and comes back after an undo", async ({ newStudent }) => {
  const owner = await newStudent();
  const link = await makeClass(owner, "History 128");
  const classmate = await Classmate.join(link);
  await classmate.say("Buy my notes, ten dollars");
  const chat = owner.page.getByRole("log");
  await expect(chat).toContainText("ten dollars");
  // By keyboard. The buttons go away, and focus stays close to where they were.
  const block = async () => {
    await owner.page.getByRole("button", { name: /^Report or block/ }).press("Enter");
    await owner.page.getByRole("button", { name: /^Block / }).press("Enter");
    await expect(chat).not.toContainText("ten dollars");
    await expect(chat).toBeFocused();
  };
  await block();
  await owner.page.getByRole("button", { name: "Undo" }).press("Enter");
  await expect(chat).toContainText("ten dollars");
  await expect(chat).toBeFocused();
  await block();
  await owner.page.getByRole("link", { name: "Settings" }).click();
  await owner.page.getByRole("button", { name: /^Unblock/ }).press("Enter");
  await expect(owner.page.getByText("Nobody. To block someone")).toBeVisible();
  await expect(owner.page.getByRole("region", { name: "People you blocked" })).toBeFocused();
  await owner.page.getByRole("link", { name: "Class", exact: true }).click();
  await expect(chat).toContainText("ten dollars");
});

test("only the right people get in, and a dropped connection catches up", async ({ newStudent }) => {
  const [owner, student] = await Promise.all([newStudent(), newStudent()]);
  const link = await makeClass(owner, "Physics 114");
  const classPage = owner.page.url();

  await test.step("other addresses are told why before a code is sent", async () => {
    const { page } = student;
    await page.goto(link);
    const send = page.getByRole("button", { name: "Send me a code" });
    for (const [email, words] of [
      [newEmail("duke.edu"), "This class is for unc.edu addresses, and yours is at duke.edu."],
      [newEmail("gmail.com"), "Use your school email."],
      ["not an email", "That doesn't look like an email address."],
    ] as const) {
      await page.getByRole("textbox", { name: "School email" }).fill(email);
      await send.click();
      await expect(page.getByRole("main").getByRole("alert")).toContainText(words);
    }
    await expectAccessible(page, "sign in");
  });

  await test.step("a wrong code is refused, the right one works", async () => {
    const { page, email } = student;
    const after = Date.now() - 1000;
    await page.getByRole("textbox", { name: "School email" }).fill(email);
    await page.getByRole("button", { name: "Send me a code" }).click();
    const code = await readCode(email, after);
    await page.getByRole("textbox", { name: "6-digit code" }).fill(code === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("That code is wrong or too old.");
    await page.getByRole("textbox", { name: "6-digit code" }).fill(code);
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByRole("heading", { name: "Pick your name in this class" })).toBeVisible();
    await expectAccessible(page, "pick a name");
  });

  await test.step("someone who hasn't joined can't open the class by its address", async () => {
    const outsider = await newStudent();
    await outsider.page.goto(classPage);
    await signIn(outsider);
    await expect(outsider.page.getByRole("heading", { name: "This class isn't here" })).toBeVisible();
    await outsider.page.getByRole("link", { name: "Your classes" }).click();
    await expect(outsider.page.getByText("You're not in a class yet.")).toBeVisible();
    await outsider.page.getByRole("button", { name: "Sign out" }).click();
    await expect(outsider.page.getByRole("textbox", { name: "School email" })).toBeVisible();
  });

  await test.step("a dropped connection says so and catches up by itself", async () => {
    const { page } = student;
    await page.getByRole("radio", { name: /My real name/ }).check({ force: true });
    await page.getByRole("textbox", { name: "Your name" }).fill("Omar Haddad");
    await page.getByRole("button", { name: "Join the class" }).click();
    const box = page.getByRole("textbox", { name: "Write as Omar Haddad" });
    await expect(box).toBeVisible();
    await page.context().setOffline(true);
    await expect(page.getByText("Can't reach the class.")).toBeVisible();
    await owner.page.getByRole("textbox", { name: /^Write as/ }).fill("You missed this one");
    await owner.page.getByRole("button", { name: "Send" }).click();
    await box.fill("Sent from a tunnel");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("That didn't go through.");
    await page.context().setOffline(false);
    await expect(page.getByRole("log")).toContainText("You missed this one");
    await expect(page.getByText("Can't reach the class.")).toBeHidden();
    await page.getByRole("button", { name: "Send" }).click();
    await expect(owner.page.getByRole("log")).toContainText("Sent from a tunnel");
  });

  await test.step("the class is in the list next time", async () => {
    const { page } = student;
    await page.goto("/classes");
    await page.getByRole("link", { name: /Physics 114/ }).click();
    await expect(page.getByRole("log")).toContainText("Sent from a tunnel");
    // Opening the invitation again leads straight to the class.
    await page.goto(link);
    await expect(page.getByRole("log")).toContainText("Sent from a tunnel");
  });
});
