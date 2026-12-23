import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";

/** Every test also fails on a browser error or a request to anywhere but the app. */
export const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      page.on("console", (message) => {
        if (["error", "warning"].includes(message.type())) problems.push(message.text());
      });
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("request", (request) => {
        const url = request.url();
        if (!url.startsWith(baseURL!) && !url.startsWith("data:")) problems.push(`Outside request: ${url}`);
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function openDemo(page: Page): Promise<void> {
  await page.goto("/demo");
  await expect(page.getByRole("heading", { name: "Intro to biology" })).toBeVisible();
}

export async function expectAccessible(page: Page, where: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`),
    where,
  ).toEqual([]);
}

/** The words on the seats of the group on screen, as a screen reader gets them. */
export async function readSeats(page: Page): Promise<string[]> {
  return page.getByRole("region", { name: /^(Your group|Lecture hall)$/ }).getByRole("listitem").evaluateAll((seats) =>
    seats.map((seat) => seat.querySelector(".sr-only")?.textContent ?? ""),
  );
}
