import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const color = (name: string): number[] => {
  const hex = css.match(new RegExp(`--color-${name}: #([0-9a-f]{6});`))?.[1];
  if (!hex) throw new Error(`No color called ${name}`);
  return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
};

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(text: string, behind: string, opacity = 1): number {
  const back = color(behind);
  const front = color(text).map((value, i) => value * opacity + back[i]! * (1 - opacity));
  const [light, dark] = [luminance(front), luminance(back)].sort((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}

test.each([
  ["ink", "white"],
  ["ink", "pale"],
  ["ink", "light"],
  ["deep", "white"],
  ["deep", "pale"],
  ["white", "deep"],
  ["pale", "deep"],
  ["amber", "deep"],
  ["on-amber", "amber"],
])("%s text on %s has a contrast of at least 4.5", (text, behind) => {
  expect(contrast(text, behind)).toBeGreaterThanOrEqual(4.5);
});

test("faded text such as message times still reads", () => {
  expect(contrast("ink", "white", 0.75)).toBeGreaterThanOrEqual(4.5);
  expect(contrast("ink", "pale", 0.75)).toBeGreaterThanOrEqual(4.5);
});

test("the edge of the text boxes stands out from the page", () => {
  expect(contrast("seat", "white")).toBeGreaterThanOrEqual(3);
});
