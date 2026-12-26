import { describe, expect, it } from "vitest";
import { findAlike, findSimilar, similarity, type Wording } from "./similar.ts";

const written: Wording[] = [
  { id: "1", label: "osmosis", alsoWritten: ["which way water moves across a membrane", "hypertonic and hypotonic"] },
  { id: "2", label: "mitosis vs meiosis" },
  { id: "3", label: "what ATP actually does" },
  { id: "4", label: "the light reactions in photosynthesis" },
  { id: "5", label: "reading a Punnett square" },
];
const ids = (text: string) => findSimilar(text, written).map((w) => w.id);

describe("finding similar wording", () => {
  it("finds a word inside a sentence", () => {
    expect(ids("I don't get how osmosis works")).toEqual(["1"]);
    expect(ids("why photosynthesis needs light")).toEqual(["4"]);
  });

  it("finds a topic from half a word", () => {
    expect(ids("osm")).toEqual(["1"]);
    expect(ids("photosyn")).toEqual(["4"]);
  });

  it("forgives a typo and a different ending", () => {
    expect(ids("osmossis")).toEqual(["1"]);
    expect(ids("punett squares")).toEqual(["5"]);
  });

  it("finds a topic through other ways classmates put it", () => {
    expect(ids("hypertonic solutions")).toEqual(["1"]);
    expect(ids("water moving through the membrane")).toEqual(["1"]);
  });

  it("does not confuse mitosis with osmosis", () => {
    expect(ids("mitosis")).toEqual(["2"]);
  });

  it("suggests nothing for filler or for something new", () => {
    expect(ids("")).toEqual([]);
    expect(ids("I am so lost on this and that")).toEqual([]);
    expect(ids("the krebs cycle")).toEqual([]);
  });

  it("never suggests more than three", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: String(i), label: `osmosis part ${i}` }));
    expect(findSimilar("osmosis", many)).toHaveLength(3);
  });

  it("scores the same both ways round", () => {
    expect(similarity("cell membrane", "membrane")).toBeCloseTo(similarity("membrane", "cell membrane"));
  });
});

describe("finding the same meaning", () => {
  const topics = (likenesses: Record<string, number | null>) =>
    Object.entries(likenesses).map(([label, likeness]) => ({ id: label, label, likeness }));
  const found = (text: string, likenesses: Record<string, number | null>) =>
    findAlike(text, topics(likenesses)).map(({ label }) => label);

  it("puts matching words first, and fills up with the same meaning", () => {
    expect(found("osmosis", { "why water moves": 0.93, osmosis: 0.9, "mitosis vs meiosis": 0.86 })).toEqual([
      "osmosis",
      "why water moves",
    ]);
  });

  it("leaves out what is only a little alike, or far behind the best", () => {
    expect(found("tonicity", { osmosis: 0.82, enzymes: 0.8 })).toEqual([]);
    expect(found("tonicity", { osmosis: 0.825 })).toEqual(["osmosis"]);
    expect(found("tonicity", { osmosis: 0.9, "why water moves": 0.88, enzymes: 0.85 })).toEqual(["osmosis", "why water moves"]);
  });

  it("still goes by words for topics that nobody has worked out yet", () => {
    expect(found("osmosis", { osmosis: null, enzymes: null })).toEqual(["osmosis"]);
  });

  it("never suggests more than three, or one twice", () => {
    expect(found("osmosis", { osmosis: 0.95, a: 0.94, b: 0.94, c: 0.94 })).toEqual(["osmosis", "a", "b"]);
  });
});
