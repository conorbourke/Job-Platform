import { describe, expect, it } from "vitest";
import { isOwnQuickCvPath, parseQuickCvName, quickCvPath, slugify } from "./quick-cv";

const USER = "11111111-2222-3333-4444-555555555555";

describe("slugify", () => {
  it("makes a short, safe file-name part", () => {
    expect(slugify("Skipper BVI catamarans (50-60ft)")).toBe("Skipper-BVI-catamarans-50-60ft");
    expect(slugify("Event manager, Belfast")).toBe("Event-manager-Belfast");
    expect(slugify("../../etc")).toBe("etc");
    expect(slugify("   ")).toBe("cv");
  });
});

describe("quickCvPath / parseQuickCvName", () => {
  it("round-trips the title and timestamp", () => {
    const now = new Date("2026-11-30T14:05:09.123Z");
    const path = quickCvPath(USER, "Skipper BVI catamarans", now);
    expect(path).toBe(`${USER}/quick-cv/2026-11-30T14-05-09-123Z__Skipper-BVI-catamarans.pdf`);
    expect(parseQuickCvName(path.split("/").pop()!)).toEqual({
      title: "Skipper BVI catamarans",
      createdAt: "2026-11-30T14:05:09.123Z",
    });
  });

  it("ignores files that aren't CV Builder files", () => {
    expect(parseQuickCvName("cv-v1.pdf")).toBeNull();
    expect(parseQuickCvName(".emptyFolderPlaceholder")).toBeNull();
  });
});

describe("isOwnQuickCvPath", () => {
  it("only allows this user's CV Builder files", () => {
    expect(isOwnQuickCvPath(USER, `${USER}/quick-cv/2026-11-30T14-05-09-123Z__x.pdf`)).toBe(true);
    expect(isOwnQuickCvPath(USER, `other-user/quick-cv/a.pdf`)).toBe(false);
    expect(isOwnQuickCvPath(USER, `${USER}/some-app/cv-v1.pdf`)).toBe(false);
    expect(isOwnQuickCvPath(USER, `${USER}/quick-cv/../app/cv.pdf`)).toBe(false);
    expect(isOwnQuickCvPath(USER, `${USER}/quick-cv/nested/a.pdf`)).toBe(false);
  });
});
