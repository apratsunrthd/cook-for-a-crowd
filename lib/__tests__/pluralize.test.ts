import { describe, expect, it } from "vitest";
import { pluralize, pluralizeWord } from "../unitFormat";

describe("pluralize", () => {
  it("leaves a count of exactly 1 singular", () => {
    expect(pluralize(1, "knife")).toBe("1 knife");
    expect(pluralize(1, "batch")).toBe("1 batch");
  });

  it("handles the supply words that used to come out wrong", () => {
    expect(pluralize(29, "knife")).toBe("29 knives");
    expect(pluralize(12, "glass")).toBe("12 glasses");
    expect(pluralize(3, "box")).toBe("3 boxes");
    expect(pluralize(2, "dish")).toBe("2 dishes");
    expect(pluralize(4, "batch")).toBe("4 batches");
  });

  it("turns consonant+y into ies but keeps vowel+y regular", () => {
    expect(pluralize(2, "berry")).toBe("2 berries");
    expect(pluralize(2, "tray")).toBe("2 trays");
  });

  it("keeps ordinary words and abbreviations regular", () => {
    expect(pluralize(32, "plate")).toBe("32 plates");
    expect(pluralize(64, "fork")).toBe("64 forks");
    expect(pluralize(44, "lb")).toBe("44 lbs");
    expect(pluralize(5, "oz")).toBe("5 ozs");
    expect(pluralize(0, "can")).toBe("0 cans");
  });

  it("preserves the original casing of the stem", () => {
    expect(pluralizeWord("Knife", 2)).toBe("Knives");
  });
});
