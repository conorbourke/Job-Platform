/**
 * Account deletion: import the logins from a password-manager export and work
 * through deleting each account. Only the site name, address and username are
 * read; password and one-time-code columns are never touched or stored.
 *
 * Deletion routes come from JustDeleteMe (github.com/jdm-contrib/jdm, MIT
 * licence) and, for sites it doesn't list, from a web lookup.
 */

export type Difficulty = "easy" | "medium" | "hard" | "limited" | "impossible";
export const DIFFICULTY: Record<Difficulty, { label: string; cls: string; rank: number }> = {
  easy: { label: "Easy", cls: "bg-green-100 text-green-800", rank: 0 },
  medium: { label: "Medium", cls: "bg-amber-100 text-amber-800", rank: 1 },
  hard: { label: "Hard", cls: "bg-orange-100 text-orange-800", rank: 2 },
  limited: { label: "Limited", cls: "bg-red-100 text-red-700", rank: 3 },
  impossible: { label: "Can't delete online", cls: "bg-red-100 text-red-700", rank: 4 },
};

export type AccountStatus = "to_delete" | "requested" | "deleted" | "keep";
export const ACCOUNT_STATUSES: { key: AccountStatus; label: string; cls: string }[] = [
  { key: "to_delete", label: "To delete", cls: "bg-neutral-100 text-neutral-700" },
  { key: "requested", label: "Requested", cls: "bg-sky-100 text-sky-800" },
  { key: "deleted", label: "Deleted", cls: "bg-green-100 text-green-800" },
  { key: "keep", label: "Keep", cls: "bg-neutral-100 text-neutral-400" },
];

export interface Account {
  id: string;
  name: string;
  domain: string; // base domain, e.g. autodesk.com
  host: string; // as exported, e.g. accounts.autodesk.com
  username?: string;
  folder?: string;
  status: AccountStatus;
  deletionUrl?: string;
  difficulty?: Difficulty;
  howTo?: string;
  privacyEmail?: string;
  source?: "jdm" | "lookup" | "manual";
  lookedUp?: boolean; // a route search was tried
  requestedAt?: string;
  deletedAt?: string;
}

/** Second-level domain, keeping common two-part suffixes (co.uk, com.au…). */
export function baseDomain(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const two = parts.slice(-2).join(".");
  if (/^(co|com|org|net|gov|ac|ltd|plc|me)\.[a-z]{2}$/.test(two)) return parts.slice(-3).join(".");
  return two;
}

export function hostFromUri(uri: string): string {
  const raw = uri.trim().split(/[\s,]+/)[0] ?? "";
  if (!raw || /^(android|ios|androidapp):/i.test(raw)) return "";
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

const NAME_COLS = ["name", "title"];
const URL_COLS = ["login_uri", "url", "website", "uri", "login url", "web site"];
const USER_COLS = ["login_username", "username", "user name", "email", "login", "user"];
const FOLDER_COLS = ["folder", "grouping", "group", "vault"];
/** Never read these. */
const SECRET = /pass|totp|otp|secret|token|key/i;

/** Turn export rows (first row = headers) into accounts, one per site + username. */
export function accountsFromRows(rows: unknown[][]): Account[] {
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => String(h ?? "").trim().toLowerCase());
  const col = (names: string[]) => names.map((n) => head.indexOf(n)).find((i) => i >= 0 && !SECRET.test(head[i])) ?? -1;
  const iName = col(NAME_COLS);
  const iUrl = col(URL_COLS);
  const iUser = col(USER_COLS);
  const iFolder = col(FOLDER_COLS);
  if (iUrl < 0 && iName < 0) throw new Error("Couldn't find a website or name column in that file.");
  const out = new Map<string, Account>();
  for (const r of rows.slice(1)) {
    const cell = (i: number) => (i >= 0 ? String(r[i] ?? "").trim() : "");
    const host = hostFromUri(cell(iUrl));
    const name = cell(iName) || host;
    if (!host && !name) continue;
    const domain = host ? baseDomain(host) : name.toLowerCase();
    const username = cell(iUser) || undefined;
    const key = `${domain}|${(username ?? "").toLowerCase()}`;
    if (out.has(key)) continue;
    out.set(key, {
      id: key,
      name: name || domain,
      domain,
      host: host || domain,
      username,
      folder: cell(iFolder) || undefined,
      status: "to_delete",
    });
  }
  return [...out.values()];
}

/** Bitwarden JSON export → rows. */
export function rowsFromBitwardenJson(json: unknown): unknown[][] {
  const items = (json as { items?: { type?: number; name?: string; folderId?: string; login?: { username?: string; uris?: { uri?: string }[] } }[] })?.items;
  if (!Array.isArray(items)) throw new Error("That JSON isn't a Bitwarden export.");
  return [
    ["name", "login_uri", "login_username"],
    ...items.filter((i) => i.login).map((i) => [i.name ?? "", i.login?.uris?.[0]?.uri ?? "", i.login?.username ?? ""]),
  ];
}

/** Add newly imported accounts; keep the status and notes of ones already there. */
export function mergeAccounts(existing: Account[], incoming: Account[]): { all: Account[]; added: number } {
  const have = new Set(existing.map((a) => a.id));
  const fresh = incoming.filter((a) => !have.has(a.id));
  return { all: [...existing, ...fresh], added: fresh.length };
}

/** A JustDeleteMe entry (only the fields we use). */
export interface JdmEntry {
  name: string;
  url?: string;
  difficulty?: string;
  notes?: string;
  domains?: string[];
  email?: string;
}

export interface Route {
  deletionUrl?: string;
  difficulty?: Difficulty;
  howTo?: string;
  privacyEmail?: string;
  name?: string;
}

const DIFFS = new Set(Object.keys(DIFFICULTY));

/** Look up each domain (exact host, then base domain) in the JustDeleteMe list. */
export function matchJdm(hosts: string[], entries: JdmEntry[]): Record<string, Route> {
  const byDomain = new Map<string, JdmEntry>();
  for (const e of entries) {
    for (const d of e.domains ?? []) {
      const h = d.toLowerCase().replace(/^www\./, "");
      if (!byDomain.has(h)) byDomain.set(h, e);
      const b = baseDomain(h);
      if (!byDomain.has(b)) byDomain.set(b, e);
    }
  }
  const out: Record<string, Route> = {};
  for (const h of hosts) {
    const e = byDomain.get(h) ?? byDomain.get(baseDomain(h));
    if (!e) continue;
    out[h] = {
      name: e.name,
      deletionUrl: e.url && /^https?:\/\//.test(e.url) ? e.url : undefined,
      difficulty: DIFFS.has(e.difficulty ?? "") ? (e.difficulty as Difficulty) : undefined,
      howTo: e.notes?.replace(/\s+/g, " ").trim() || undefined,
      privacyEmail: e.email || undefined,
    };
  }
  return out;
}

/** Fill in routes for accounts, never overwriting ones you edited. */
export function applyRoutes(accounts: Account[], routes: Record<string, Route>, source: Account["source"]): Account[] {
  return accounts.map((a) => {
    const r = routes[a.host] ?? routes[a.domain];
    if (!r) return a;
    return {
      ...a,
      deletionUrl: a.deletionUrl ?? r.deletionUrl,
      difficulty: a.difficulty ?? r.difficulty,
      howTo: a.howTo ?? r.howTo,
      privacyEmail: a.privacyEmail ?? r.privacyEmail,
      source: a.source ?? source,
      lookedUp: true,
    };
  });
}

/** Order: still to do first, easiest first, then by name. */
export function sortAccounts(accounts: Account[]): Account[] {
  const statusRank: Record<AccountStatus, number> = { to_delete: 0, requested: 1, deleted: 2, keep: 3 };
  return [...accounts].sort(
    (a, b) =>
      statusRank[a.status] - statusRank[b.status] ||
      (a.difficulty ? DIFFICULTY[a.difficulty].rank : 5) - (b.difficulty ? DIFFICULTY[b.difficulty].rank : 5) ||
      a.name.localeCompare(b.name)
  );
}

export function accountStats(accounts: Account[]) {
  const live = accounts.filter((a) => a.status !== "keep");
  return {
    total: live.length,
    deleted: live.filter((a) => a.status === "deleted").length,
    requested: live.filter((a) => a.status === "requested").length,
    toDelete: live.filter((a) => a.status === "to_delete").length,
    withLink: live.filter((a) => a.deletionUrl).length,
    needsLookup: live.filter((a) => a.status === "to_delete" && !a.lookedUp).length,
  };
}

/** A GDPR erasure email asking a service to delete an account. */
export function accountDeletionEmail(a: Account, fullName: string): { subject: string; body: string } {
  return {
    subject: `Please delete my ${a.name} account (GDPR Article 17)`,
    body: `Hello,

Please permanently delete my ${a.name} account and all personal data you hold about me, under Article 17 of the UK GDPR / EU GDPR (the right to erasure). Please also confirm once it's done.

Account details:
Name: ${fullName || "[your full name]"}
${a.username ? `Account email / username: ${a.username}\n` : ""}Website: ${a.host}

Thank you,
${fullName || "[your full name]"}`,
  };
}
