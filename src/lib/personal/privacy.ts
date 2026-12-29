/**
 * Privacy: a do-it-yourself version of Incogni / DeleteMe / Aura.
 *
 *  - A directory of data brokers (UK, Ireland, EU and the big US ones) with
 *    the removal route each company itself publishes: a privacy email for a
 *    GDPR erasure request, or its own opt-out form.
 *  - Batched requests: one Gmail draft BCC'd to every broker still to ask.
 *  - Repeats: brokers re-collect data, so requests come due again every 60
 *    days, and anyone silent after a month gets a follow-up.
 *  - Monitoring: a daily web scan for new pages showing your details.
 */

export type SiteStatus = "to_check" | "found" | "requested" | "removed" | "not_found" | "refused";
export const STATUSES: { key: SiteStatus; label: string; colour: string }[] = [
  { key: "to_check", label: "Not started", colour: "bg-neutral-100 text-neutral-700" },
  { key: "found", label: "Found my data", colour: "bg-amber-100 text-amber-800" },
  { key: "requested", label: "Removal requested", colour: "bg-sky-100 text-sky-800" },
  { key: "removed", label: "Removed", colour: "bg-green-100 text-green-800" },
  { key: "not_found", label: "Not listed", colour: "bg-neutral-100 text-neutral-500" },
  { key: "refused", label: "Refused / no reply", colour: "bg-red-100 text-red-700" },
];

export type Category =
  | "credit-marketing"
  | "b2b"
  | "people-search"
  | "suppression"
  | "search"
  | "breach"
  | "marketing"
  | "social"
  | "other";

export const CATEGORY_LABELS: Record<Category, string> = {
  "credit-marketing": "Credit & marketing agencies",
  b2b: "Business contact databases",
  "people-search": "People-search sites",
  suppression: "Opt out at the source",
  search: "Search engines",
  breach: "Data breaches",
  marketing: "Marketing data",
  social: "Social & profiles",
  other: "Found online",
};

export type Region = "UK" | "IE" | "EU" | "US" | "Global";

export interface Site {
  id: string;
  name: string;
  url: string; // where to look / the page about you
  optOutUrl?: string; // the site's own removal page, if it has one
  privacyEmail?: string; // where to send a GDPR erasure request
  category: Category;
  region?: Region;
  status: SiteStatus;
  requestedAt?: string; // YYYY-MM-DD, latest request
  timesRequested?: number;
  followedUpAt?: string; // YYYY-MM-DD
  confirmedAt?: string; // YYYY-MM-DD they confirmed removal
  foundAt?: string; // YYYY-MM-DD a scan found it
  fromDirectory?: boolean;
  /** Not a broker: a check or a one-off opt-out (e.g. the open register). */
  oneOff?: boolean;
  notes?: string;
}

export interface PrivacyProfile {
  fullName: string;
  emails: string; // comma-separated
  phone?: string;
  location?: string;
  address?: string; // postal address: credit and marketing agencies match on it
  previousAddresses?: string;
}

export interface ScanRun {
  date: string;
  found: number;
  added: number;
}

export interface PrivacyData {
  profile: PrivacyProfile;
  sites: Site[];
  /** Accounts to delete, imported from a password-manager export (see accounts.ts). */
  accounts?: import("./accounts").Account[];
  lastScan?: string;
  scans?: ScanRun[];
}

/** GDPR gives organisations one month to respond. */
export const RESPONSE_DAYS = 30;
/** Brokers re-collect data, so ask again this often. */
export const RESEND_DAYS = 60;
/** Gmail drafts with more BCC recipients than this get split. */
export const BATCH_SIZE = 15;

type Entry = Omit<Site, "status"> & { status?: SiteStatus };

/**
 * The broker directory. Each route is what the company itself publishes;
 * "(third-party guide)" in notes marks one confirmed only by removal-service
 * guides, worth double-checking.
 */
export const DIRECTORY: Entry[] = [
  // Credit reference & marketing agencies (UK / IE)
  {
    id: "experian-uk",
    name: "Experian UK (marketing data)",
    url: "https://www.experian.co.uk/privacy/consumer-information-portal",
    optOutUrl: "https://experian.co.uk/privacy/consumer-information-portal/opt-out-options",
    privacyEmail: "uk.dpo@experian.com",
    category: "credit-marketing",
    region: "UK",
    notes: "Marketing use can be stopped; credit-file data itself can't be erased. Suppression requests also go to customerservices@uk.experian.com.",
  },
  {
    id: "equifax-uk",
    name: "Equifax UK (marketing services)",
    url: "https://www.equifax.co.uk/privacy-hub/ein",
    privacyEmail: "UKDPO@equifax.com",
    category: "credit-marketing",
    region: "UK",
    notes: "Marketing use can be stopped; the credit file itself stays.",
  },
  {
    id: "transunion-uk",
    name: "TransUnion UK (incl. Callcredit / CAMEO)",
    url: "https://www.transunion.co.uk/legal/privacy-centre/marketing-services-information",
    privacyEmail: "ukconsumer@transunion.com",
    category: "credit-marketing",
    region: "UK",
    notes: "Adds you to its marketing suppression list; up to 30 days.",
  },
  {
    id: "acxiom",
    name: "Acxiom",
    url: "https://www.acxiom.com/privacy/international-privacy-notice/",
    optOutUrl: "https://www.acxiom.com/optout/",
    category: "credit-marketing",
    region: "Global",
    notes: "Use the international rights portal; confirm the verification email it sends.",
  },
  {
    id: "caci",
    name: "CACI (Ocean / Acorn)",
    url: "https://www.caci.co.uk/data-privacy/your-privacy/",
    optOutUrl: "https://www.caci.co.uk/data-privacy/consumer-hub",
    category: "credit-marketing",
    region: "UK",
  },
  {
    id: "dnb",
    name: "Dun & Bradstreet (UK & Ireland)",
    url: "https://www.dnb.com/en-gb/privacy/personal-data.html",
    privacyEmail: "EUDPO@dnb.com",
    category: "credit-marketing",
    region: "UK",
  },
  {
    id: "creditsafe",
    name: "Creditsafe",
    url: "https://www.creditsafe.com/global/en/legal/gdpr-data-subject-access-request.html",
    optOutUrl: "https://www.creditsafe.com/global/en/legal/gdpr-data-subject-access-request.html",
    category: "credit-marketing",
    region: "UK",
    notes: "Open a ticket with type \"GDPR Request\" for deletion (email opt-out only marks you Do Not Mail).",
  },
  // Business contact databases (what recruiters and sales teams buy)
  {
    id: "zoominfo",
    name: "ZoomInfo",
    url: "https://www.zoominfo.com/",
    optOutUrl: "https://www.zoominfo.com/trust-center/your-privacy",
    privacyEmail: "privacy@zoominfo.com",
    category: "b2b",
    region: "Global",
  },
  {
    id: "apollo",
    name: "Apollo.io",
    url: "https://www.apollo.io/",
    optOutUrl: "https://www.apollo.io/privacy-policy/remove",
    privacyEmail: "privacy@apollo.io",
    category: "b2b",
    region: "Global",
  },
  {
    id: "lusha",
    name: "Lusha",
    url: "https://www.lusha.com/",
    optOutUrl: "https://docs.lusha.com/user-guide/privacy-and-compliance/how-to-remove-your-details-from-lusha",
    privacyEmail: "privacy@lusha.com",
    category: "b2b",
    region: "Global",
  },
  {
    id: "cognism",
    name: "Cognism",
    url: "https://www.cognism.com/privacy-policy",
    optOutUrl: "https://www.cognism.com/data-opt-out",
    privacyEmail: "privacy@cognism.com",
    category: "b2b",
    region: "UK",
    notes: "Owns Kaspr, but their databases are separate: ask both.",
  },
  {
    id: "kaspr",
    name: "Kaspr",
    url: "https://www.kaspr.io/",
    optOutUrl: "https://help.kaspr.io/en/articles/8813768-how-to-remove-your-data-from-kaspr-database",
    category: "b2b",
    region: "EU",
  },
  {
    id: "rocketreach",
    name: "RocketReach",
    url: "https://rocketreach.co/",
    optOutUrl: "https://knowledgebase.rocketreach.co/hc/en-us/articles/33925148823323-How-do-I-Remove-My-Information-from-RocketReach",
    category: "b2b",
    region: "US",
  },
  {
    id: "signalhire",
    name: "SignalHire",
    url: "https://www.signalhire.com/",
    optOutUrl: "https://www.signalhire.com/opt-out",
    category: "b2b",
    region: "Global",
  },
  {
    id: "contactout",
    name: "ContactOut",
    url: "https://contactout.com/",
    privacyEmail: "privacy@contactout.com",
    category: "b2b",
    region: "Global",
    notes: "Email address from third-party guides; its own opt-out form asks for your profile URL.",
  },
  {
    id: "infobel",
    name: "Infobel",
    url: "https://www.infobel.com/",
    privacyEmail: "dpo@infobel.com",
    category: "people-search",
    region: "EU",
  },
  // People-search sites
  {
    id: "192",
    name: "192.com",
    url: "https://www.192.com/",
    optOutUrl: "https://www.192.com/c01/new-request/",
    category: "people-search",
    region: "UK",
    notes: "Removal is usually quick, but re-listing comes from the open register: opt out of that too.",
  },
  {
    id: "spokeo",
    name: "Spokeo",
    url: "https://www.spokeo.com/",
    optOutUrl: "https://www.spokeo.com/optout",
    category: "people-search",
    region: "US",
  },
  {
    id: "whitepages",
    name: "Whitepages",
    url: "https://www.whitepages.com/",
    optOutUrl: "https://www.whitepages.com/suppression_requests",
    category: "people-search",
    region: "US",
  },
  {
    id: "beenverified",
    name: "BeenVerified (also PeopleSmart)",
    url: "https://www.beenverified.com/",
    optOutUrl: "https://www.beenverified.com/app/optout/search",
    category: "people-search",
    region: "US",
  },
  // Opt out at the source (stops lists being refilled)
  {
    id: "open-register",
    name: "UK open electoral register",
    url: "https://www.gov.uk/electoral-register/opt-out-of-the-open-register",
    optOutUrl: "https://www.gov.uk/electoral-register/opt-out-of-the-open-register",
    category: "suppression",
    region: "UK",
    oneOff: true,
    notes: "The main source 192.com and marketing agencies refill from. In Northern Ireland, ask the Electoral Office for NI.",
  },
  {
    id: "ie-edited-register",
    name: "Irish edited register (if registered in Ireland)",
    url: "https://www.checktheregister.ie/",
    optOutUrl: "https://www.checktheregister.ie/",
    category: "suppression",
    region: "IE",
    oneOff: true,
  },
  {
    id: "mps",
    name: "Mail Preference Service (junk post)",
    url: "https://www.mpsonline.org.uk/",
    optOutUrl: "https://www.mpsonline.org.uk/",
    category: "suppression",
    region: "UK",
    oneOff: true,
  },
  {
    id: "tps",
    name: "Telephone Preference Service (cold calls)",
    url: "https://www.tpsonline.org.uk/",
    optOutUrl: "https://www.tpsonline.org.uk/",
    category: "suppression",
    region: "UK",
    oneOff: true,
  },
  // Checks
  {
    id: "google",
    name: "Google results about you",
    url: "https://myactivity.google.com/results-about-you",
    optOutUrl: "https://myactivity.google.com/results-about-you",
    category: "search",
    region: "Global",
    oneOff: true,
  },
  {
    id: "hibp",
    name: "Have I Been Pwned (email breaches)",
    url: "https://haveibeenpwned.com/",
    category: "breach",
    region: "Global",
    oneOff: true,
    notes: "Check each email address there; set up its free notifications for new breaches.",
  },
];

export function defaultPrivacy(): PrivacyData {
  return withDirectory({ profile: { fullName: "", emails: "" }, sites: [] });
}

/**
 * Add directory brokers you don't have yet, and fill in routes for ones you
 * do, without overwriting anything you've changed.
 */
export function withDirectory(data: PrivacyData): PrivacyData {
  const byId = new Map(data.sites.map((s) => [s.id, s]));
  const sites: Site[] = data.sites.map((s) => {
    const d = DIRECTORY.find((x) => x.id === s.id);
    if (!d) return s;
    return {
      ...s,
      name: d.name,
      category: d.category,
      region: s.region ?? d.region,
      optOutUrl: s.optOutUrl ?? d.optOutUrl,
      privacyEmail: s.privacyEmail ?? d.privacyEmail,
      oneOff: d.oneOff,
      notes: s.notes ?? d.notes,
      fromDirectory: true,
    };
  });
  for (const d of DIRECTORY) {
    if (!byId.has(d.id)) sites.push({ status: "to_check", ...d, fromDirectory: true });
  }
  return { ...data, sites };
}

export function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function daysSince(iso: string, today: string): number {
  return Math.round((new Date(`${today}T12:00:00Z`).getTime() - new Date(`${iso}T12:00:00Z`).getTime()) / 86400000);
}

/** Days until a removal request's deadline (negative = overdue). */
export function daysLeft(site: Site, today: string): number | null {
  if (site.status !== "requested" || !site.requestedAt) return null;
  return RESPONSE_DAYS - daysSince(site.requestedAt, today);
}

export type Due = "send" | "resend" | "followup" | null;

/**
 * What a site needs next:
 *  - send: never asked (or found by a scan)
 *  - resend: asked 60+ days ago (brokers re-collect data)
 *  - followup: asked over a month ago, no reply, not yet chased
 */
export function siteDue(site: Site, today: string): Due {
  if (site.oneOff && site.status !== "to_check" && site.status !== "found") return null;
  if (site.status === "not_found") return null;
  if (site.status === "to_check" || site.status === "found") return "send";
  if (!site.requestedAt) return "send";
  const since = daysSince(site.requestedAt, today);
  if (since >= RESEND_DAYS) return "resend";
  if (site.status === "requested" && since > RESPONSE_DAYS && !site.followedUpAt) return "followup";
  return null;
}

/** Record a request (or re-request) sent today. */
export function markRequested(sites: Site[], ids: string[], today: string): Site[] {
  const set = new Set(ids);
  return sites.map((s) =>
    set.has(s.id)
      ? { ...s, status: "requested", requestedAt: today, followedUpAt: undefined, timesRequested: (s.timesRequested ?? 0) + 1 }
      : s
  );
}

export function markFollowedUp(sites: Site[], ids: string[], today: string): Site[] {
  const set = new Set(ids);
  return sites.map((s) => (set.has(s.id) ? { ...s, followedUpAt: today } : s));
}

const emailsOf = (p: PrivacyProfile) =>
  p.emails
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);

function detailsBlock(p: PrivacyProfile, extra?: string): string {
  return [
    `Name: ${p.fullName || "[your full name]"}`,
    emailsOf(p).length ? `Email address(es): ${emailsOf(p).join(", ")}` : "",
    p.phone ? `Phone: ${p.phone}` : "",
    p.address ? `Address: ${p.address}` : p.location ? `Location: ${p.location}` : "",
    p.previousAddresses ? `Previous addresses: ${p.previousAddresses}` : "",
    extra ?? "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** A GDPR Article 17 erasure request for one site. */
export function erasureEmail(site: Site, p: PrivacyProfile): { subject: string; body: string } {
  return {
    subject: "Request for erasure of personal data (GDPR Article 17)",
    body: erasureBody(p, site.name, site.url ? `Page(s) about me: ${site.url}` : undefined),
  };
}

function erasureBody(p: PrivacyProfile, org: string, extra?: string): string {
  return `Dear Data Protection Officer,

I am writing to request that ${org} erase all personal data it holds about me, under Article 17 of the UK GDPR / EU GDPR (the right to erasure). Please also stop any processing of my data, including for marketing and profiling (Article 21), and tell any third parties you have shared it with (Article 19). If you hold no data about me, please add me to your suppression list so that none is collected in future, and confirm.

My details, to help you find my records:
${detailsBlock(p, extra)}

Please confirm in writing once my data has been erased. You must respond without undue delay and within one month of receiving this request.

Kind regards,
${p.fullName || "[your full name]"}`;
}

function followUpBody(p: PrivacyProfile): string {
  return `Dear Data Protection Officer,

I recently asked you to erase my personal data under Article 17 of the UK GDPR / EU GDPR. The one-month deadline has now passed without a response. Please confirm the erasure within 7 days, or I will complain to the Information Commissioner's Office (UK) or the Data Protection Commission (Ireland).

My details:
${detailsBlock(p)}

Kind regards,
${p.fullName || "[your full name]"}`;
}

export interface Batch {
  ids: string[];
  url: string;
  count: number;
}

/**
 * Gmail drafts that BCC many brokers at once (each broker only sees its own
 * copy). The draft is addressed to you, so you keep a record.
 */
export function emailBatches(sites: Site[], p: PrivacyProfile, kind: "erasure" | "followup", size = BATCH_SIZE): Batch[] {
  const withEmail = sites.filter((s) => s.privacyEmail);
  const out: Batch[] = [];
  const subject =
    kind === "erasure"
      ? "Request for erasure of personal data (GDPR Article 17)"
      : "Follow-up: request for erasure of personal data (GDPR Article 17)";
  const body = kind === "erasure" ? erasureBody(p, "your organisation") : followUpBody(p);
  for (let i = 0; i < withEmail.length; i += size) {
    const chunk = withEmail.slice(i, i + size);
    const q = new URLSearchParams({ view: "cm", fs: "1" });
    const me = emailsOf(p)[0];
    if (me) q.set("to", me);
    q.set("bcc", chunk.map((s) => s.privacyEmail!).join(","));
    q.set("su", subject);
    q.set("body", body);
    out.push({ ids: chunk.map((s) => s.id), url: `https://mail.google.com/mail/?${q.toString()}`, count: chunk.length });
  }
  return out;
}

export interface Finding {
  name: string;
  url: string;
  category?: Category;
  what?: string;
  optOutUrl?: string;
  privacyEmail?: string;
}

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** Fold scan findings into the list: new sites are added, known ones flagged. */
export function mergeFindings(data: PrivacyData, findings: Finding[], today: string): { data: PrivacyData; found: number; added: number } {
  const valid = findings.filter((f) => f?.name && /^https?:\/\//.test(f.url ?? ""));
  const known = new Map(data.sites.map((s) => [hostOf(s.url), s.id]));
  let added = 0;
  const sites = data.sites.map((s) => {
    const f = valid.find((x) => hostOf(x.url) === hostOf(s.url));
    if (!f) return s;
    return {
      ...s,
      status: s.status === "to_check" || s.status === "not_found" || s.status === "removed" ? ("found" as SiteStatus) : s.status,
      url: s.fromDirectory ? s.url : f.url,
      foundAt: today,
      notes: f.what ?? s.notes,
      optOutUrl: s.optOutUrl ?? f.optOutUrl,
      privacyEmail: s.privacyEmail ?? f.privacyEmail,
    };
  });
  for (const f of valid) {
    const host = hostOf(f.url);
    if (known.has(host)) continue;
    known.set(host, host);
    added++;
    sites.push({
      id: `found-${host}`,
      name: f.name,
      url: f.url,
      category: f.category && f.category in CATEGORY_LABELS ? f.category : "other",
      status: "found",
      foundAt: today,
      notes: f.what,
      optOutUrl: f.optOutUrl,
      privacyEmail: f.privacyEmail,
    });
  }
  const scans = [...(data.scans ?? []), { date: today, found: valid.length, added }].slice(-60);
  return { data: { ...data, sites, lastScan: today, scans }, found: valid.length, added };
}

export interface PrivacyStats {
  covered: number;
  requested: number;
  removed: number;
  waiting: number;
  toSend: number;
  resend: number;
  followup: number;
  newFindings: number;
}

export function privacyStats(data: PrivacyData, today: string): PrivacyStats {
  const brokers = data.sites.filter((s) => !s.oneOff);
  const due = (k: Due) => brokers.filter((s) => siteDue(s, today) === k).length;
  return {
    covered: brokers.length,
    requested: brokers.filter((s) => (s.timesRequested ?? 0) > 0 || s.requestedAt).length,
    removed: data.sites.filter((s) => s.status === "removed").length,
    waiting: brokers.filter((s) => s.status === "requested" && (daysLeft(s, today) ?? 0) >= 0).length,
    toSend: due("send"),
    resend: due("resend"),
    followup: due("followup"),
    newFindings: data.sites.filter((s) => s.foundAt && daysSince(s.foundAt, today) <= 7 && s.status === "found").length,
  };
}
