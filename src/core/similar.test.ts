import { describe, expect, it } from "vitest";
import { findSimilar, similarity, type Wording } from "./similar.ts";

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
