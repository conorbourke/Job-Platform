import { describe, expect, it } from "vitest";
import {
  accountDeletionEmail,
  accountsFromRows,
  accountStats,
  applyRoutes,
  baseDomain,
  hostFromUri,
  matchJdm,
  mergeAccounts,
  rowsFromBitwardenJson,
  sortAccounts,
} from "./accounts";

describe("importing logins", () => {
  it("reads a Bitwarden export and never keeps passwords or one-time codes", () => {
    const rows = [
      ["folder", "favorite", "type", "name", "notes", "fields", "reprompt", "login_uri", "login_username", "login_password", "login_totp"],
      ["Work", "", "login", "Autodesk", "", "", "0", "https://accounts.autodesk.com/logon", "jane@example.com", "hunter2", "JBSWY3DP"],
      ["", "", "login", "Zoopla", "", "", "0", "https://activity.zoopla.com", "jane@example.com", "s3cret", ""],
      ["", "", "login", "Zoopla again", "", "", "0", "https://www.zoopla.co.uk/signin", "jane@example.com", "x", ""],
      ["", "", "note", "Just a note", "", "", "0", "", "", "", ""],
    ];
    const accounts = accountsFromRows(rows);
    expect(accounts.map((a) => [a.name, a.host, a.domain, a.username, a.folder])).toEqual([
      ["Autodesk", "accounts.autodesk.com", "autodesk.com", "jane@example.com", "Work"],
      ["Zoopla", "activity.zoopla.com", "zoopla.com", "jane@example.com", undefined],
      ["Zoopla again", "zoopla.co.uk", "zoopla.co.uk", "jane@example.com", undefined],
      ["Just a note", "just a note", "just a note", undefined, undefined],
    ]);
    const stored = JSON.stringify(accounts);
    expect(stored).not.toContain("hunter2");
    expect(stored).not.toContain("JBSWY3DP");
    expect(stored).not.toContain("s3cret");
  });

  it("reads Chrome / 1Password style CSV columns and Bitwarden JSON", () => {
    const chrome = accountsFromRows([
      ["name", "url", "username", "password", "note"],
      ["fitbit.com", "https://accounts.fitbit.com/login", "jane@example.com", "pw", ""],
    ]);
    expect(chrome[0]).toMatchObject({ host: "accounts.fitbit.com", domain: "fitbit.com", username: "jane@example.com" });
    expect(JSON.stringify(chrome)).not.toContain('"pw"');
    const bw = accountsFromRows(
      rowsFromBitwardenJson({ items: [{ type: 1, name: "Spotify", login: { username: "jane", password: "x", uris: [{ uri: "https://open.spotify.com" }] } }] })
    );
    expect(bw[0]).toMatchObject({ name: "Spotify", domain: "spotify.com", username: "jane" });
    expect(() => rowsFromBitwardenJson({ nope: 1 })).toThrow(/Bitwarden/);
  });

  it("works out domains", () => {
    expect(baseDomain("accounts.autodesk.com")).toBe("autodesk.com");
    expect(baseDomain("my.bbc.co.uk")).toBe("bbc.co.uk");
    expect(hostFromUri("androidapp://com.example.app")).toBe("");
    expect(hostFromUri("example.org/login")).toBe("example.org");
  });

  it("merges a re-import without losing progress", () => {
    const first = accountsFromRows([["name", "url", "username"], ["A", "https://a.com", "u"]]);
    const progressed = first.map((a) => ({ ...a, status: "deleted" as const }));
    const again = mergeAccounts(progressed, accountsFromRows([["name", "url", "username"], ["A", "https://a.com", "u"], ["B", "https://b.com", "u"]]));
    expect(again.added).toBe(1);
    expect(again.all.find((a) => a.domain === "a.com")?.status).toBe("deleted");
  });
});

describe("deletion routes", () => {
  const jdm = [
    { name: "Autodesk", url: "https://www.autodesk.com/delete", difficulty: "medium", notes: "Profile > Delete  account", domains: ["autodesk.com", "accounts.autodesk.com"] },
    { name: "Weird", url: "not a url", difficulty: "whatever", domains: ["weird.io"], email: "privacy@weird.io" },
  ];

  it("matches by host or base domain and cleans the entry", () => {
    const r = matchJdm(["accounts.autodesk.com", "app.weird.io", "unknown.net"], jdm);
    expect(r["accounts.autodesk.com"]).toMatchObject({ deletionUrl: "https://www.autodesk.com/delete", difficulty: "medium", howTo: "Profile > Delete account" });
    expect(r["app.weird.io"]).toMatchObject({ deletionUrl: undefined, difficulty: undefined, privacyEmail: "privacy@weird.io" });
    expect(r["unknown.net"]).toBeUndefined();
  });

  it("fills routes without overwriting your edits, and orders easiest first", () => {
    const accounts = accountsFromRows([["name", "url", "username"], ["Autodesk", "https://accounts.autodesk.com", "u"], ["Z", "https://z.com", "u"]]);
    const edited = accounts.map((a) => (a.domain === "autodesk.com" ? { ...a, deletionUrl: "https://mine.example" } : a));
    const routed = applyRoutes(edited, matchJdm(["accounts.autodesk.com"], jdm), "jdm");
    const ad = routed.find((a) => a.domain === "autodesk.com")!;
    expect(ad.deletionUrl).toBe("https://mine.example");
    expect(ad.difficulty).toBe("medium");
    expect(ad.lookedUp).toBe(true);
    expect(sortAccounts(routed)[0].domain).toBe("autodesk.com");
    const stats = accountStats(routed.map((a) => (a.domain === "z.com" ? { ...a, status: "keep" as const } : a)));
    expect(stats).toMatchObject({ total: 1, toDelete: 1, withLink: 1, needsLookup: 0 });
  });

  it("writes a GDPR deletion email naming the account", () => {
    const [a] = accountsFromRows([["name", "url", "username"], ["Zoopla", "https://activity.zoopla.com", "jane@example.com"]]);
    const m = accountDeletionEmail(a, "Jane Doe");
    expect(m.subject).toMatch(/Zoopla/);
    expect(m.body).toContain("Account email / username: jane@example.com");
    expect(m.body).toContain("Article 17");
  });
});
