import { describe, expect, it } from "vitest";
import { STATUS_LABELS, statusSaveError } from "./labels";
import { isClosedStatus } from "./types";

describe("statuses", () => {
  it("has No response and Deleted, both closed", () => {
    expect(STATUS_LABELS.no_response).toBe("No response");
    expect(STATUS_LABELS.deleted).toBe("Deleted");
    expect(["rejected", "no_response", "deleted"].every(isClosedStatus)).toBe(true);
    expect(["draft", "applied", "next_scheduled"].some(isClosedStatus)).toBe(false);
  });

  it("explains a database that hasn't been updated yet", () => {
    expect(statusSaveError({ code: "23514", message: 'violates check constraint "applications_status_check"' })).toMatch(/0010_more_statuses\.sql/);
    expect(statusSaveError(null)).toBeNull();
    expect(statusSaveError({ message: "network down" })).toBe("network down");
  });
});
