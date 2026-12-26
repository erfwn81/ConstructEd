import { Classmate, expect, expectAccessible, joinClass, makeClass, newEmail, readCode, send, signIn, test } from "./helpers.ts";

test("reports, a mute, a pause and closing the chat reach everyone at once", async ({ newStudent }) => {
  const [owner, reader] = await Promise.all([newStudent(), newStudent()]);
  const link = await makeClass(owner, "Chemistry 102");
  const readerName = await joinClass(reader, link);
  const [mean, second, third] = await Promise.all([Classmate.join(link), Classmate.join(link), Classmate.join(link)]);
  const { id } = await mean.say("Something unkind about a classmate");
  const chat = reader.page.getByRole("log");
  await expect(chat).toContainText("Something unkind");

  await test.step("three reports hide a message with nobody watching", async () => {
    await reader.page.getByRole("button", { name: /^More about/ }).click();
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
    await owner.page.getByRole("button", { name: `More about ${readerName}` }).click();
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
    // The browser drops whatever is typed behind a window that is still open.
    await expect(owner.page.getByRole("dialog")).toHaveCount(0);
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
    await owner.page.getByRole("button", { name: /^More about/ }).press("Enter");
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
    await page.getByRole("textbox", { name: "Code" }).fill(`${code.slice(0, -1)}${(Number(code.at(-1)) + 1) % 10}`);
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("That code is wrong or too old.");
    await page.getByRole("textbox", { name: "Code" }).fill(code);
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

  await test.step("a class that doesn't open can be tried again", async () => {
    const { page } = student;
    await page.route("**/rpc/get_class", (route) => route.abort());
    await page.reload();
    await expect(page.getByRole("heading", { name: "The class didn't open" })).toBeVisible();
    await page.unroute("**/rpc/get_class");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("log")).toContainText("Sent from a tunnel");
  });
});

test("a helper is asked, says yes, and helps under their own name", async ({ newStudent }) => {
  const [owner, helper] = await Promise.all([newStudent(), newStudent()]);
  const link = await makeClass(owner, "Statistics 110");
  const helperName = await joinClass(helper, link);
  const [rude, third] = await Promise.all([Classmate.join(link), Classmate.join(link)]);
  await send(helper.page, "Quiet in here today");

  await test.step("the owner asks someone by the name they use", async () => {
    await owner.page.getByRole("button", { name: `More about ${helperName}` }).click();
    await owner.page.getByRole("button", { name: `Ask ${helperName} to help` }).click();
    await owner.page.getByRole("link", { name: "Settings" }).click();
    await expect(owner.page.getByRole("region", { name: "Helpers" })).toContainText(`${helperName}Asked, no answer yet`);
  });

  await test.step("the student reads what it means and says yes", async () => {
    await expect(helper.page.getByText("Can you help look after this class?")).toBeVisible();
    await helper.page.getByRole("button", { name: "Answer" }).click();
    await expectAccessible(helper.page, "asked to help");
    await helper.page.getByRole("button", { name: "Yes, I'll help" }).click();
    await expect(helper.page.getByText("Can you help look after this class?")).toBeHidden();
    await expect(owner.page.getByRole("region", { name: "Helpers" })).toContainText(`${helperName}Helps you`);
  });

  await test.step("a helper reviews reports, and doesn't get the owner's part", async () => {
    const { id } = await rude.say("Something unkind about a classmate");
    await third.call("report_message", { p_message_id: id, p_reason: "mean" });
    await helper.page.getByRole("link", { name: "1 report" }).click();
    const reports = helper.page.getByRole("region", { name: "Reported messages" });
    await expect(reports).toContainText("Something unkind about a classmate");
    for (const part of ["Class link", "Helpers", "Teachers", "Class details", "Class chat"]) {
      await expect(helper.page.getByRole("region", { name: part, exact: true })).toHaveCount(0);
    }
    await expectAccessible(helper.page, "a helper's settings");
    await reports.getByRole("button", { name: "Remove it" }).click();
    await expect(reports).toContainText("Nothing to look at.");
    await expect(helper.page.getByRole("region", { name: "What was done" })).toContainText("You removed a message");
    await expect(owner.page.getByRole("region", { name: "What was done" })).toContainText(`${helperName} removed a message`);
  });

  await test.step("the owner takes it back", async () => {
    await owner.page.getByRole("button", { name: `Remove ${helperName}` }).click();
    await expect(owner.page.getByRole("region", { name: "Helpers" })).toContainText("Nobody yet.");
    await expect(helper.page.getByRole("region", { name: "Reported messages" })).toHaveCount(0);
    await expect(helper.page.getByRole("region", { name: "Your tags" })).toBeVisible();
  });
});

test("a teacher joins by invitation, and reads only what follows", async ({ newStudent }) => {
  const [owner, teacher, stranger] = await Promise.all([newStudent(), newStudent(), newStudent()]);
  await makeClass(owner, "Chemistry 104");
  await send(owner.page, "Written before anyone came");
  await owner.page.getByRole("link", { name: "Settings" }).click();
  const teachers = owner.page.getByRole("region", { name: "Teachers" });

  const invitation = await test.step("an invitation is for one school address", async () => {
    const box = teachers.getByRole("textbox", { name: "Invite a teacher" });
    await box.fill(newEmail("gmail.com"));
    await teachers.getByRole("button", { name: "Make the invitation" }).click();
    await expect(teachers.getByText("Use their school email.")).toBeVisible();
    await box.fill(teacher.email);
    await teachers.getByRole("button", { name: "Make the invitation" }).click();
    await expect(teachers.getByRole("link", { name: "Write the email" })).toHaveAttribute("href", /^mailto:/);
    await expectAccessible(owner.page, "an invitation");
    return teachers.getByRole("textbox", { name: `Invitation for ${teacher.email}` }).inputValue();
  });

  await test.step("nobody else can use it", async () => {
    await stranger.page.goto(invitation);
    await signIn(stranger);
    await stranger.page.getByRole("textbox", { name: /^Your name/ }).fill("Not A. Teacher");
    await stranger.page.getByRole("button", { name: "Join as a teacher" }).click();
    await expect(stranger.page.getByRole("main").getByRole("alert")).toContainText("This invitation is for another address.");
  });

  await test.step("the teacher sees what they get before they join", async () => {
    await teacher.page.goto(invitation);
    await signIn(teacher);
    await expect(teacher.page.getByRole("heading", { name: "You're invited as a teacher" })).toBeVisible();
    await expectAccessible(teacher.page, "joining as a teacher");
    await teacher.page.getByRole("textbox", { name: /^Your name/ }).fill("Dr. Elena Rivera");
    await teacher.page.getByRole("button", { name: "Join as a teacher" }).click();
    await expect(teacher.page.getByRole("heading", { name: "You're here as Dr. Elena Rivera" })).toBeVisible();
    await expect(teacher.page.getByRole("log")).toContainText("You joined.");
    await expect(teacher.page.getByRole("log")).not.toContainText("Written before anyone came");
    for (const name of ["I'm lost", "I get this", "I don't know anyone here", "Open groups"]) {
      await expect(teacher.page.getByRole("button", { name })).toHaveCount(0);
    }
    await expect(teacher.page.getByRole("link", { name: "Private messages" })).toHaveCount(0);
    await expect(teacher.page.getByRole("button", { name: "Share link" })).toHaveCount(0);
    await expectAccessible(teacher.page, "a teacher's class");
  });

  await test.step("the class is told, and the label is always there", async () => {
    await send(teacher.page, "Office hours: https://example.edu/hours");
    await owner.page.getByRole("link", { name: "Class", exact: true }).click();
    const chat = owner.page.getByRole("log");
    await expect(chat).toContainText("Dr. Elena Rivera, a teacher, joined and can read what is written from here on.");
    await expect(chat.getByRole("listitem").filter({ hasText: "Office hours" })).toContainText("Dr. Elena RiveraTeacher");
    await expect(owner.page.getByText("1 person", { exact: true })).toBeVisible();
  });

  await test.step("the owner removes the teacher", async () => {
    await owner.page.getByRole("link", { name: "Settings" }).click();
    await teachers.getByRole("button", { name: "Remove Dr. Elena Rivera" }).click();
    await owner.page.getByRole("dialog").getByRole("button", { name: "Remove Dr. Elena Rivera" }).click();
    await expect(teachers).not.toContainText("Dr. Elena Rivera");
    await expect(teacher.page.getByRole("heading", { name: "You're not in this class any more" })).toBeVisible();
    await teacher.page.reload();
    await expect(teacher.page.getByRole("heading", { name: "This class isn't here" })).toBeVisible();
  });
});
