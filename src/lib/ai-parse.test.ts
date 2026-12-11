import { describe, expect, it } from "vitest";
import { parseJson } from "./ai";
import { friendlyResendError } from "./email";

describe("parseJson", () => {
  it("handles fences, prose and trailing commas", () => {
    expect(parseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJson('Here you go:\n{"a":[1,2]}\nHope that helps')).toEqual({ a: [1, 2] });
    expect(parseJson('{"sections":[{"heading":"x","bullets":["a","b",],},]}')).toEqual({
      sections: [{ heading: "x", bullets: ["a", "b"] }],
    });
  });

  it("still fails on a reply that was cut off", () => {
    expect(() => parseJson('{"sections":[{"heading":"x","paragraphs":["half a sent')).toThrow(/valid JSON/);
  });
});

describe("friendlyResendError", () => {
  it("explains Resend's test-mode restriction", () => {
    const msg = friendlyResendError(
      "You can only send testing emails to your own email address (me@example.com). To send emails to other recipients, please verify a domain at resend.com/domains"
    );
    expect(msg).toMatch(/test mode/);
    expect(msg).toMatch(/notification email in Settings to me@example.com/);
  });

  it("passes other errors through", () => {
    expect(friendlyResendError("Invalid API key")).toBe("Resend error: Invalid API key");
  });
});
