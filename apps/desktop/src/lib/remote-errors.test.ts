import { describe, expect, it } from "vitest";
import { rejectsChat } from "./remote-errors";

describe("rejectsChat", () => {
  it("spots a model that takes another input than chat messages", () => {
    expect(rejectsChat("Cloudflare answered 400: AiError: Bad input: Error: required properties at '/' are 'model,fields'")).toBe(true);
  });
  it("leaves other failures alone", () => {
    expect(rejectsChat("Cloudflare answered 429: rate limited")).toBe(false);
    expect(rejectsChat("Bad input: prompt too long")).toBe(false);
  });
});
