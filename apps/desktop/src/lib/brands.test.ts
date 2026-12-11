import { describe, expect, it } from "vitest";
import { brandFor } from "./brands";

describe("brandFor", () => {
  it("finds provider logos by id, ignoring case", () => {
    expect(brandFor("cloudflare")?.paths[0].fill).toBe("#F38020");
    expect(brandFor("HuggingFace")?.title).toBe("Hugging Face");
  });
  it("has no logo for publishers or unknown providers", () => {
    expect(brandFor("unsloth")).toBeUndefined();
    expect(brandFor("google")).toBeUndefined();
    expect(brandFor(null)).toBeUndefined();
  });
});
