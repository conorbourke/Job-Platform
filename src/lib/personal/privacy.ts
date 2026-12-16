/** Privacy: where your personal data is, and removal requests. */

export type SiteStatus = "to_check" | "found" | "requested" | "removed" | "not_found" | "refused";
export const STATUSES: { key: SiteStatus; label: string; colour: string }[] = [
  { key: "to_check", label: "To check", colour: "bg-neutral-100 text-neutral-700" },
  { key: "found", label: "Found my data", colour: "bg-amber-100 text-amber-800" },
  { key: "requested", label: "Removal requested", colour: "bg-sky-100 text-sky-800" },
  { key: "removed", label: "Removed", colour: "bg-green-100 text-green-800" },
  { key: "not_found", label: "Not listed", colour: "bg-neutral-100 text-neutral-500" },
  { key: "refused", label: "Refused / no reply", colour: "bg-red-100 text-red-700" },
];

export interface Site {
  id: string;
  name: string;
  url: string; // where to look / the page about you
  optOutUrl?: string; // the site's own removal page, if it has one
  privacyEmail?: string; // where to send a GDPR erasure request
  category: "people-search" | "marketing" | "search" | "breach" | "social" | "other";
  status: SiteStatus;
  requestedAt?: string; // YYYY-MM-DD
  notes?: string;
}

export interface PrivacyProfile {
  fullName: string;
  emails: string; // comma-separated
  phone?: string;
  location?: string;
}

export interface PrivacyData {
  profile: PrivacyProfile;
  sites: Site[];
  lastScan?: string;
}

/** GDPR gives organisations one month to respond. */
export const RESPONSE_DAYS = 30;

/** Well-known places to check first. Opt-out links go to each site's own removal page. */
export function defaultPrivacy(): PrivacyData {
  const s = (id: string, name: string, url: string, category: Site["category"], optOutUrl?: string): Site => ({
    id,
    name,
    url,
    category,
    status: "to_check",
    ...(optOutUrl ? { optOutUrl } : {}),
  });
  return {
    profile: { fullName: "", emails: "" },
    sites: [
      s("google", "Google results about you", "https://myactivity.google.com/results-about-you", "search", "https://myactivity.google.com/results-about-you"),
      s("hibp", "Have I Been Pwned (data breaches)", "https://haveibeenpwned.com/", "breach"),
      s("192", "192.com (UK people search)", "https://www.192.com/", "people-search"),
      s("spokeo", "Spokeo", "https://www.spokeo.com/", "people-search", "https://www.spokeo.com/optout"),
      s("whitepages", "Whitepages", "https://www.whitepages.com/", "people-search", "https://www.whitepages.com/suppression-requests"),
      s("zoominfo", "ZoomInfo (B2B contact data)", "https://www.zoominfo.com/", "marketing", "https://www.zoominfo.com/about-zoominfo/privacy-manage-profile"),
      s("rocketreach", "RocketReach", "https://rocketreach.co/", "marketing"),
      s("apollo", "Apollo.io", "https://www.apollo.io/", "marketing"),
      s("lusha", "Lusha", "https://www.lusha.com/", "marketing"),
    ],
  };
}

export function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Days until a removal request's deadline (negative = overdue). */
export function daysLeft(site: Site, today: string): number | null {
  if (site.status !== "requested" || !site.requestedAt) return null;
  const due = new Date(`${addDaysIso(site.requestedAt, RESPONSE_DAYS)}T12:00:00Z`).getTime();
  return Math.round((due - new Date(`${today}T12:00:00Z`).getTime()) / 86400000);
}

/** A GDPR Article 17 erasure request, ready to send. */
export function erasureEmail(site: Site, p: PrivacyProfile): { subject: string; body: string } {
  const emails = p.emails
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  const details = [
    `Name: ${p.fullName || "[your full name]"}`,
    emails.length ? `Email address(es): ${emails.join(", ")}` : "",
    p.phone ? `Phone: ${p.phone}` : "",
    p.location ? `Location: ${p.location}` : "",
    site.url ? `Page(s) about me: ${site.url}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    subject: "Request for erasure of personal data (GDPR Article 17)",
    body: `Dear Data Protection Officer,

I am writing to request that ${site.name} erase all personal data it holds about me, under Article 17 of the UK GDPR / EU GDPR (the right to erasure). Please also stop any processing of my data, including for marketing and profiling (Article 21), and tell any third parties you have shared it with (Article 19).

My details, to help you find my records:
${details}

Please confirm in writing once my data has been erased. You must respond without undue delay and within one month of receiving this request.

Kind regards,
${p.fullName || "[your full name]"}`,
  };
}
