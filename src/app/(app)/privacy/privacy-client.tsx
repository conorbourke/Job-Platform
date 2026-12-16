"use client";

import { useState } from "react";
import { SaveBadge, useStore } from "@/components/use-store";
import { gmailComposeLink } from "@/lib/apply";
import { newId } from "@/lib/personal/finance";
import { addDaysIso, daysLeft, erasureEmail, RESPONSE_DAYS, STATUSES, type PrivacyData, type Site, type SiteStatus } from "@/lib/personal/privacy";

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/**
 * Privacy: find where your details are published, ask each site to erase
 * them (GDPR Article 17), and track every request to its one-month deadline.
 */
export function PrivacyClient({ initial, today }: { initial: PrivacyData; today: string }) {
  const { value, update, state } = useStore<PrivacyData>("privacy", initial);
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const p = value.profile;

  function setSite(id: string, patch: Partial<Site>) {
    update((d) => ({ ...d, sites: d.sites.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  }

  async function scan() {
    setScanning(true);
    setScanMsg(null);
    // Make sure the latest profile is saved before the server reads it.
    await fetch("/api/store/privacy", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: value }),
    }).catch(() => null);
    const res = await fetch("/api/privacy/scan", { method: "POST" }).catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    setScanning(false);
    if (!res?.ok) {
      setScanMsg(json.error ?? "The scan didn't work. Try again in a minute.");
      return;
    }
    const findings = (json.findings ?? []) as { name: string; url: string; category?: Site["category"]; what?: string; optOutUrl?: string; privacyEmail?: string }[];
    const known = new Set(value.sites.map((s) => hostOf(s.url)));
    const fresh = findings.filter((f) => !known.has(hostOf(f.url)));
    update((d) => ({
      ...d,
      lastScan: today,
      sites: [
        ...d.sites.map((s) => {
          const f = findings.find((x) => hostOf(x.url) === hostOf(s.url));
          return f && s.status === "to_check"
            ? { ...s, status: "found" as SiteStatus, url: f.url, notes: f.what ?? s.notes, optOutUrl: s.optOutUrl ?? f.optOutUrl, privacyEmail: s.privacyEmail ?? f.privacyEmail }
            : s;
        }),
        ...fresh.map((f) => ({
          id: newId(),
          name: f.name,
          url: f.url,
          category: f.category ?? "other",
          status: "found" as SiteStatus,
          notes: f.what,
          optOutUrl: f.optOutUrl,
          privacyEmail: f.privacyEmail,
        })),
      ],
    }));
    setScanMsg(findings.length ? `Found ${findings.length} place${findings.length === 1 ? "" : "s"} (${fresh.length} new). Check each one below.` : "Nothing obvious found this time.");
  }

  const counts = STATUSES.map((s) => ({ ...s, n: value.sites.filter((x) => x.status === s.key).length }));
  const overdue = value.sites.filter((s) => (daysLeft(s, today) ?? 1) < 0);
  const sorted = [...value.sites].sort((a, b) => order(a, today) - order(b, today));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Privacy</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Find where your details are online, send erasure requests, and chase them. Under GDPR a company must reply within one month.
          </p>
        </div>
        <SaveBadge state={state} />
      </div>

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Your details</h2>
        <p className="text-xs text-neutral-500">Used to search for you and to fill in removal requests. Kept in your private storage.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <input className="input" placeholder="Full name" value={p.fullName} onChange={(e) => update((d) => ({ ...d, profile: { ...d.profile, fullName: e.target.value } }))} />
          <input className="input" placeholder="Email addresses (comma separated)" value={p.emails} onChange={(e) => update((d) => ({ ...d, profile: { ...d.profile, emails: e.target.value } }))} />
          <input className="input" placeholder="Phone (optional)" value={p.phone ?? ""} onChange={(e) => update((d) => ({ ...d, profile: { ...d.profile, phone: e.target.value } }))} />
          <input className="input" placeholder="Town / city (optional)" value={p.location ?? ""} onChange={(e) => update((d) => ({ ...d, profile: { ...d.profile, location: e.target.value } }))} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={scan} disabled={scanning || !p.fullName.trim()} className="btn-primary">
            {scanning ? "Searching the web…" : "Scan the web for my details"}
          </button>
          {scanning && <span className="text-xs text-neutral-400">About a minute.</span>}
          {value.lastScan && !scanning && <span className="text-xs text-neutral-400">Last scan {value.lastScan}</span>}
        </div>
        {scanMsg && <p className="rounded-lg bg-neutral-50 p-2 text-sm text-neutral-700">{scanMsg}</p>}
      </section>

      <div className="flex flex-wrap gap-2 text-xs">
        {counts.map((c) => (
          <span key={c.key} className={`rounded-full px-3 py-1 font-medium ${c.colour}`}>
            {c.label}: {c.n}
          </span>
        ))}
        {overdue.length > 0 && <span className="rounded-full bg-red-600 px-3 py-1 font-medium text-white">{overdue.length} overdue</span>}
      </div>

      <section className="card divide-y divide-neutral-100">
        {sorted.map((s) => (
          <SiteRow key={s.id} site={s} profile={p} today={today} onChange={(patch) => setSite(s.id, patch)} onDelete={() => update((d) => ({ ...d, sites: d.sites.filter((x) => x.id !== s.id) }))} />
        ))}
        <div className="p-4">
          {adding ? (
            <AddSite
              onAdd={(s) => {
                update((d) => ({ ...d, sites: [...d.sites, s] }));
                setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          ) : (
            <button onClick={() => setAdding(true)} className="text-sm font-medium text-accent-600 hover:underline">
              + Add a site
            </button>
          )}
        </div>
      </section>

      <p className="text-xs text-neutral-400">
        Fully hands-off removal (logging in to brokers, ID checks, re-checking monthly) is what paid services like Incogni or Optery do. If you
        use one, add its reports here as notes so everything stays in one place.
      </p>
    </div>
  );
}

function order(s: Site, today: string) {
  const left = daysLeft(s, today);
  if (left !== null && left < 0) return 0;
  return { found: 1, requested: 2, to_check: 3, refused: 4, removed: 5, not_found: 6 }[s.status] ?? 7;
}

function SiteRow({
  site,
  profile,
  today,
  onChange,
  onDelete,
}: {
  site: Site;
  profile: PrivacyData["profile"];
  today: string;
  onChange: (patch: Partial<Site>) => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const left = daysLeft(site, today);
  const status = STATUSES.find((x) => x.key === site.status)!;
  const mail = erasureEmail(site, profile);

  return (
    <div className="p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left">
          <span className="font-medium text-neutral-900">{site.name}</span>
          <span className="ml-2 text-xs text-neutral-400">{hostOf(site.url)}</span>
          {site.notes && <span className="block truncate text-xs text-neutral-500">{site.notes}</span>}
        </button>
        {left !== null && (
          <span className={`text-xs font-medium ${left < 0 ? "text-red-600" : "text-neutral-500"}`}>
            {left < 0 ? `${-left} days overdue` : `reply due in ${left} days`}
          </span>
        )}
        <select
          className={`rounded-full border-0 px-3 py-1 text-xs font-medium ${status.colour}`}
          value={site.status}
          onChange={(e) => {
            const v = e.target.value as SiteStatus;
            onChange({ status: v, ...(v === "requested" && !site.requestedAt ? { requestedAt: today } : {}) });
          }}
        >
          {STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {open && (
        <div className="mt-3 space-y-3 rounded-lg bg-neutral-50 p-3">
          <div className="flex flex-wrap gap-2">
            <a href={site.url} target="_blank" rel="noopener noreferrer" className="btn-secondary text-xs">
              Check the site ↗
            </a>
            {site.optOutUrl && (
              <a href={site.optOutUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary text-xs">
                Their opt-out page ↗
              </a>
            )}
            <a
              href={`https://www.google.com/search?q=${encodeURIComponent(`${site.name} privacy contact email OR "data protection officer"`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost text-xs"
            >
              Find their privacy email ↗
            </a>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input className="input" placeholder="Privacy / DPO email" value={site.privacyEmail ?? ""} onChange={(e) => onChange({ privacyEmail: e.target.value || undefined })} />
            <input className="input" placeholder="Opt-out page URL" value={site.optOutUrl ?? ""} onChange={(e) => onChange({ optOutUrl: e.target.value || undefined })} />
          </div>
          <textarea className="input min-h-[3rem] text-xs" placeholder="Notes (what they show, reference numbers, replies)" value={site.notes ?? ""} onChange={(e) => onChange({ notes: e.target.value || undefined })} />
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={gmailComposeLink(site.privacyEmail ?? "", mail.subject, mail.body)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onChange({ status: "requested", requestedAt: site.requestedAt ?? today })}
              className="btn-primary text-xs"
            >
              ✉ Send GDPR erasure request (Gmail)
            </a>
            {site.status === "requested" && site.requestedAt && (
              <span className="text-xs text-neutral-500">
                Sent {site.requestedAt} · deadline {addDaysIso(site.requestedAt, RESPONSE_DAYS)}
              </span>
            )}
            {left !== null && left < 0 && (
              <a
                href={gmailComposeLink(
                  site.privacyEmail ?? "",
                  `Follow-up: ${mail.subject}`,
                  `Dear Data Protection Officer,\n\nOn ${site.requestedAt} I asked ${site.name} to erase my personal data under Article 17 GDPR. The one-month deadline has passed without a response. Please confirm the erasure within 7 days, or I will complain to the Information Commissioner's Office (UK) / Data Protection Commission (Ireland).\n\nKind regards,\n${profile.fullName}`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary text-xs"
              >
                Send a follow-up
              </a>
            )}
            <button onClick={onDelete} className="ml-auto text-xs text-neutral-400 hover:text-red-600">
              Remove from list
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function AddSite({ onAdd, onCancel }: { onAdd: (s: Site) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || !url.trim()) return;
        onAdd({ id: newId(), name: name.trim(), url: /^https?:\/\//.test(url) ? url.trim() : `https://${url.trim()}`, category: "other", status: "found" });
      }}
    >
      <input className="input flex-1" placeholder="Site name" value={name} onChange={(e) => setName(e.target.value)} />
      <input className="input flex-1" placeholder="Page showing your data" value={url} onChange={(e) => setUrl(e.target.value)} />
      <button type="submit" className="btn-primary">
        Add
      </button>
      <button type="button" onClick={onCancel} className="btn-ghost">
        Cancel
      </button>
    </form>
  );
}
