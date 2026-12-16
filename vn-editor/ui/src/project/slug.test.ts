import { describe, expect, it } from "vitest";
import { slugify, uniqueSlug } from "./slug";

describe("slug", () => {
  it("transliterates Cyrillic names instead of falling back", () => {
    expect(slugify("Радость", "character")).toBe("radost");
    expect(slugify("Грусть", "character")).toBe("grust");
    expect(slugify("Моя эмоция", "character")).toBe("moya_emotsiya");
  });

  it("falls back for symbols, keeps Latin and strips accents", () => {
    expect(slugify("!!!", "character")).toBe("character");
    expect(slugify("Café 2", "character")).toBe("cafe_2");
  });

  it("never returns an id that is already taken", () => {
    expect(uniqueSlug("Радость", ["neutral", "smile"], "character")).toBe("radost");
    expect(uniqueSlug("Радость", ["radost"], "character")).toBe("radost_2");
    expect(uniqueSlug("Радость", ["radost", "radost_2"], "character")).toBe("radost_3");
    expect(uniqueSlug("???", ["character"], "character")).toBe("character_2");
  });
});
