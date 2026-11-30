import { describe, expect, it } from "vitest";
import { factsBlock, MAX_FACTS_CHARS, MAX_RECORDS_CHARS, QUALIFICATION_RULE, recordsBlock } from "./facts";

describe("factsBlock", () => {
  it("is empty when there are no facts", () => {
    expect(factsBlock("")).toBe("");
    expect(factsBlock("   \n ")).toBe("");
    expect(factsBlock(undefined)).toBe("");
    expect(factsBlock(null)).toBe("");
  });

  it("wraps the facts with an override instruction", () => {
    const block = factsBlock("  Degree completed with Distinction.  ");
    expect(block).toMatch(/^CANDIDATE FACTS/);
    expect(block).toMatch(/override/);
    expect(block.endsWith("Degree completed with Distinction.")).toBe(true);
  });

  it("caps very long text", () => {
    const block = factsBlock("x".repeat(MAX_FACTS_CHARS + 500));
    expect(block.split("\n")[1]).toHaveLength(MAX_FACTS_CHARS);
  });
});

describe("QUALIFICATION_RULE", () => {
  it("forbids describing completed study as ongoing", () => {
    expect(QUALIFICATION_RULE).toMatch(/COMPLETED/);
    expect(QUALIFICATION_RULE).toMatch(/currently studying/);
  });
});

describe("recordsBlock", () => {
  it("is empty when there are no records", () => {
    expect(recordsBlock("")).toBe("");
    expect(recordsBlock(undefined)).toBe("");
  });

  it("passes records through with a no-inflation instruction", () => {
    const block = recordsBlock("2019 - Charter weeks 20 - (Catamarans 42ft - 50ft)");
    expect(block).toMatch(/never round up, inflate or invent/);
    expect(block).toMatch(/part of that position/);
    expect(block).toMatch(/never present it as a separate job/);
    expect(block.endsWith("2019 - Charter weeks 20 - (Catamarans 42ft - 50ft)")).toBe(true);
  });

  it("caps very long text", () => {
    const block = recordsBlock("y".repeat(MAX_RECORDS_CHARS + 10));
    expect(block.split("\n").pop()).toHaveLength(MAX_RECORDS_CHARS);
  });
});
