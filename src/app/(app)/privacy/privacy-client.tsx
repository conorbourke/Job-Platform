"use client";

import { useMemo, useState } from "react";
import { SaveBadge, useStore } from "@/components/use-store";
import { gmailComposeLink } from "@/lib/apply";
import { newId } from "@/lib/personal/finance";
import { AccountsSection } from "./accounts-section";
import {
  addDaysIso,
  CATEGORY_LABELS,
  daysLeft,
  emailBatches,
  erasureEmail,
  hostOf,
  markFollowedUp,
  markRequested,
  privacyStats,
  RESEND_DAYS,
  RESPONSE_DAYS,
  siteDue,
  STATUSES,
  type Category,
  type PrivacyData,
  type Site,
  type SiteStatus,
} from "@/lib/personal/privacy";

const CATEGORY_ORDER: Category[] = ["credit-marketing", "b2b", "people-search", "suppression", "other", "search", "breach", "social", "marketing"];

/**
 * Privacy: a do-it-yourself Incogni / DeleteMe / Aura. Removal requests to
 * data brokers in batches from your Gmail, re-sent every 60 days and chased
 * after a month; a daily scan for new places your details appear; and a free
 * password breach check.
 */
export function PrivacyClient({ initial, today }: { initial: PrivacyData; today: string }) {
  const { value, update, state, flush } = useStore<PrivacyData>("privacy", initial);
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [sentBatch, setSentBatch] = useState<Set<string>>(new Set());
  const p = value.profile;
  const stats = privacyStats(value, today);
  const profileReady = !!p.fullName.trim() && !!p.emails.trim();

  const due = useMemo(() => {
    const send = value.sites.filter((s) => {
      const d = siteDue(s, today);
      return (d === "send" || d === "resend") && !s.oneOff;
    });
    return {
      emailSend: send.filter((s) => s.privacyEmail),
      formSend: send.filter((s) => !s.privacyEmail && s.optOutUrl),
      followups: value.sites.filter((s) => siteDue(s, today) === "followup" && s.privacyEmail),
      oneOffs: value.sites.filter((s) => s.oneOff && siteDue(s, today) === "send"),
    };
  }, [value.sites, today]);

  const sendBatches = emailBatches(due.emailSend, p, "erasure");
  const followBatches = emailBatches(due.followups, p, "followup");

  function setSite(id: string, patch: Partial<Site>) {
    update((d) => ({ ...d, sites: d.sites.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  }

  function setProfile(patch: Partial<PrivacyData["profile"]>) {
    update((d) => ({ ...d, profile: { ...d.profile, ...patch } }));
  }

  async function scan() {
    setScanning(true);
    setScanMsg(null);
    await flush(); // the server reads the saved profile
    const res = await fetch("/api/privacy/scan", { method: "POST" }).catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    setScanning(false);
    if (!res?.ok || !json.data) {
      setScanMsg(json.error ?? "The scan didn't work. Try again in a minute.");
      return;
    }
    update(() => json.data as PrivacyData);
    setScanMsg(
      json.found
        ? `Found ${json.found} place${json.found === 1 ? "" : "s"} showing your details (${json.added} new). They're marked "Found my data" below.`
        : "Nothing new found this time."
    );
  }

  const grouped = CATEGORY_ORDER.map((c) => ({ c, sites: value.sites.filter((s) => s.category === c) })).filter((g) => g.sites.length);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Privacy</h1>
          <p className="mt-1 max-w-3xl text-sm text-neutral-500">
            Your own Incogni / DeleteMe: removal requests to data brokers, re-sent every {RESEND_DAYS} days because they re-collect data,
            chased after a month, plus a daily scan for new places your details turn up.
          </p>
        </div>
        <SaveBadge state={state} />
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Brokers covered" value={stats.covered} />
        <Stat label="Asked to remove" value={stats.requested} />
        <Stat label="Confirmed removed" value={stats.removed} tone="good" />
        <Stat label="Waiting on reply" value={stats.waiting} />
        <Stat label="Due to send" value={stats.toSend + stats.resend} tone={stats.toSend + stats.resend ? "warn" : undefined} />
        <Stat label="Overdue replies" value={stats.followup} tone={stats.followup ? "bad" : undefined} />
      </div>

      {/* Details */}
      <details className="card p-5" open={!profileReady}>
        <summary className="cursor-pointer font-semibold">
          Your details {profileReady && <span className="ml-2 text-xs font-normal text-neutral-500">{p.fullName}</span>}
        </summary>
        <p className="mt-2 text-xs text-neutral-500">
          Put in the requests so brokers can find your records, and used for the web scan. Credit and marketing agencies match on postal
          address, so add current and previous ones. Kept in your private storage.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <input className="input" placeholder="Full name" value={p.fullName} onChange={(e) => setProfile({ fullName: e.target.value })} />
          <input className="input" placeholder="Email addresses (comma separated)" value={p.emails} onChange={(e) => setProfile({ emails: e.target.value })} />
          <input className="input" placeholder="Phone (optional)" value={p.phone ?? ""} onChange={(e) => setProfile({ phone: e.target.value })} />
          <input className="input" placeholder="Town / city" value={p.location ?? ""} onChange={(e) => setProfile({ location: e.target.value })} />
          <input className="input sm:col-span-2" placeholder="Current postal address (optional, helps credit/marketing agencies match you)" value={p.address ?? ""} onChange={(e) => setProfile({ address: e.target.value })} />
          <input className="input sm:col-span-2" placeholder="Previous addresses (optional)" value={p.previousAddresses ?? ""} onChange={(e) => setProfile({ previousAddresses: e.target.value })} />
        </div>
      </details>

      <AccountsSection accounts={value.accounts ?? []} fullName={p.fullName} update={update} today={today} />

      {/* Send */}
      <section className="card space-y-5 p-5">
        <div>
          <h2 className="font-semibold">Send removal requests</h2>
          <p className="mt-1 text-xs text-neutral-500">
            Each button opens one Gmail draft BCC&apos;d to up to 15 brokers (each only sees its own copy) with a GDPR erasure request
            filled in. Press Send in Gmail and they&apos;re marked as asked. Replies come to your inbox: mark each broker below as removed or
            refused.
          </p>
        </div>

        {!profileReady ? (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Add your name and email under &ldquo;Your details&rdquo; first.</p>
        ) : (
          <>
            <div>
              <p className="mb-2 text-sm font-medium text-neutral-800">
                By email: {due.emailSend.length} broker{due.emailSend.length === 1 ? "" : "s"} to ask
              </p>
              {sendBatches.length ? (
                <div className="flex flex-wrap gap-2">
                  {sendBatches.map((b, i) => (
                    <a
                      key={b.ids.join()}
                      href={b.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        update((d) => ({ ...d, sites: markRequested(d.sites, b.ids, today) }));
                        setSentBatch((s) => new Set([...s, ...b.ids]));
                      }}
                      className="btn-primary text-sm"
                    >
                      ✉ Open Gmail draft {sendBatches.length > 1 ? `${i + 1} of ${sendBatches.length} ` : ""}({b.count} brokers)
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-green-700">All email brokers have been asked. Next round is due {RESEND_DAYS} days after each request.</p>
              )}
              {sentBatch.size > 0 && <p className="mt-2 text-xs text-neutral-500">Marked as asked today. Didn&apos;t send it? Set them back to &ldquo;Not started&rdquo; below.</p>}
            </div>

            {followBatches.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3">
                <p className="mb-2 text-sm font-medium text-red-800">
                  {due.followups.length} broker{due.followups.length === 1 ? " hasn't" : "s haven't"} replied within {RESPONSE_DAYS} days
                </p>
                <div className="flex flex-wrap gap-2">
                  {followBatches.map((b, i) => (
                    <a
                      key={b.ids.join()}
                      href={b.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => update((d) => ({ ...d, sites: markFollowedUp(d.sites, b.ids, today) }))}
                      className="btn-secondary text-sm"
                    >
                      Send follow-up {followBatches.length > 1 ? `${i + 1} of ${followBatches.length} ` : ""}({b.count})
                    </a>
                  ))}
                </div>
                <p className="mt-2 text-xs text-red-700">
                  Still nothing after the follow-up? You can complain to the ICO (UK) or the Data Protection Commission (Ireland).
                </p>
              </div>
            )}

            {due.formSend.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-medium text-neutral-800">By web form: {due.formSend.length} to do (these sites don&apos;t take email)</p>
                <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
                  {due.formSend.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{s.name}</span>
                        {s.notes && <span className="block text-xs text-neutral-500">{s.notes}</span>}
                      </span>
                      <a href={s.optOutUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary px-3 py-1 text-xs">
                        Open form ↗
                      </a>
                      <button onClick={() => update((d) => ({ ...d, sites: markRequested(d.sites, [s.id], today) }))} className="btn-ghost px-2 py-1 text-xs">
                        ✓ Done
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {due.oneOffs.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-medium text-neutral-800">One-off opt-outs and checks</p>
                <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
                  {due.oneOffs.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{s.name}</span>
                        {s.notes && <span className="block text-xs text-neutral-500">{s.notes}</span>}
                      </span>
                      <a href={s.optOutUrl ?? s.url} target="_blank" rel="noopener noreferrer" className="btn-secondary px-3 py-1 text-xs">
                        Open ↗
                      </a>
                      <button onClick={() => setSite(s.id, { status: "removed", confirmedAt: today })} className="btn-ghost px-2 py-1 text-xs">
                        ✓ Done
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      {/* Monitoring */}
      <section className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Monitoring</h2>
            <p className="text-xs text-neutral-500">
              A web scan runs every morning for new pages showing your name, email or phone. New finds appear below as &ldquo;Found my data&rdquo;.
            </p>
          </div>
          <button onClick={scan} disabled={scanning || !p.fullName.trim()} className="btn-primary text-sm">
            {scanning ? "Searching the web…" : "Scan now"}
          </button>
        </div>
        {scanning && <p className="text-xs text-neutral-400">About a minute.</p>}
        {scanMsg && <p className="rounded-lg bg-neutral-50 p-2 text-sm text-neutral-700">{scanMsg}</p>}
        <p className="text-xs text-neutral-500">
          {value.lastScan ? `Last scan ${value.lastScan}` : "No scans yet"}
          {stats.newFindings > 0 && <span className="ml-2 font-semibold text-amber-700">{stats.newFindings} new this week</span>}
        </p>
        {value.scans && value.scans.length > 1 && (
          <div className="flex h-10 items-end gap-0.5" title="Places found per scan">
            {value.scans.slice(-30).map((r) => (
              <div key={r.date} className="w-2 rounded-t bg-accent-500" style={{ height: `${Math.max(8, Math.min(100, r.found * 8))}%` }} title={`${r.date}: ${r.found} found, ${r.added} new`} />
            ))}
          </div>
        )}
      </section>

      <PasswordCheck />

      {/* Everything */}
      {grouped.map((g) => (
        <section key={g.c} className="card">
          <h2 className="border-b border-neutral-100 px-4 py-3 text-sm font-semibold">
            {CATEGORY_LABELS[g.c]} <span className="font-normal text-neutral-400">({g.sites.length})</span>
          </h2>
          <div className="divide-y divide-neutral-100">
            {g.sites.map((s) => (
              <SiteRow
                key={s.id}
                site={s}
                profile={p}
                today={today}
                onChange={(patch) => setSite(s.id, patch)}
                onDelete={() => update((d) => ({ ...d, sites: d.sites.filter((x) => x.id !== s.id) }))}
              />
            ))}
          </div>
        </section>
      ))}

      <section className="card p-4">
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
      </section>

      <p className="text-xs text-neutral-400">
        Credit reference agencies must keep your credit file, but have to stop using your data for marketing. Some brokers reply asking you
        to confirm your identity: that&apos;s normal, but never send ID to a site you don&apos;t trust.
      </p>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "good" | "warn" | "bad" }) {
  const cls = tone === "good" ? "text-green-700" : tone === "warn" ? "text-amber-700" : tone === "bad" ? "text-red-600" : "text-neutral-900";
  return (
    <div className="card p-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-500">{label}</p>
      <p className={`text-2xl font-semibold ${cls}`}>{value}</p>
    </div>
  );
}

/** Free password breach check: only the first 5 characters of its SHA-1 hash leave the browser. */
function PasswordCheck() {
  const [pw, setPw] = useState("");
  const [result, setResult] = useState<{ count: number } | { error: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    if (!pw) return;
    setBusy(true);
    setResult(null);
    try {
      const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(pw));
      const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
      const res = await fetch(`/api/privacy/pwned?prefix=${hex.slice(0, 5)}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Check failed");
      const line = (await res.text()).split("\n").find((l) => l.split(":")[0].trim() === hex.slice(5));
      setResult({ count: line ? Number(line.split(":")[1]) || 0 : 0 });
    } catch (err) {
      setResult({ error: err instanceof Error ? err.message : "Check failed" });
    }
    setBusy(false);
    setPw("");
  }

  return (
    <section className="card space-y-3 p-5">
      <div>
        <h2 className="font-semibold">Has a password leaked?</h2>
        <p className="text-xs text-neutral-500">
          Checks against Have I Been Pwned&apos;s list of leaked passwords. Your password never leaves this page: only the first 5 characters of
          its fingerprint (hash) are sent, and the box clears after checking.
        </p>
      </div>
      <form onSubmit={check} className="flex flex-wrap gap-2">
        <input type="password" autoComplete="off" className="input max-w-xs" placeholder="Type a password to check" value={pw} onChange={(e) => setPw(e.target.value)} />
        <button type="submit" disabled={busy || !pw} className="btn-secondary">
          {busy ? "Checking…" : "Check"}
        </button>
      </form>
      {result &&
        ("error" in result ? (
          <p className="text-sm text-red-600">{result.error}</p>
        ) : result.count > 0 ? (
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
            ⚠ Seen in {result.count.toLocaleString()} data breaches. Stop using it, change it everywhere you use it, and turn on two-step
            sign-in.
          </p>
        ) : (
          <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">✓ Not in any known breach.</p>
        ))}
    </section>
  );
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
  const due = siteDue(site, today);
  const status = STATUSES.find((x) => x.key === site.status)!;
  const mail = erasureEmail(site, profile);

  return (
    <div className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left">
          <span className="font-medium text-neutral-900">{site.name}</span>
          <span className="ml-2 text-xs text-neutral-400">
            {hostOf(site.url)}
            {site.region ? ` · ${site.region}` : ""}
            {site.privacyEmail ? " · email" : site.optOutUrl ? " · web form" : ""}
          </span>
          {site.requestedAt && (
            <span className="block text-xs text-neutral-500">
              Asked {site.requestedAt}
              {(site.timesRequested ?? 0) > 1 ? ` (${site.timesRequested} times)` : ""} · next round {addDaysIso(site.requestedAt, RESEND_DAYS)}
            </span>
          )}
        </button>
        {due === "resend" && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Due again</span>}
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
            onChange({
              status: v,
              ...(v === "requested" && !site.requestedAt ? { requestedAt: today, timesRequested: (site.timesRequested ?? 0) + 1 } : {}),
              ...(v === "removed" ? { confirmedAt: today } : {}),
              ...(v === "to_check" ? { requestedAt: undefined } : {}),
            });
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
          {site.notes && <p className="text-xs text-neutral-600">{site.notes}</p>}
          <div className="flex flex-wrap gap-2">
            <a href={site.url} target="_blank" rel="noopener noreferrer" className="btn-secondary text-xs">
              Check the site ↗
            </a>
            {site.optOutUrl && (
              <a href={site.optOutUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary text-xs">
                Their opt-out page ↗
              </a>
            )}
            {!site.privacyEmail && (
              <a
                href={`https://www.google.com/search?q=${encodeURIComponent(`${site.name} privacy contact email OR "data protection officer"`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-ghost text-xs"
              >
                Find their privacy email ↗
              </a>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input className="input" placeholder="Privacy / DPO email" value={site.privacyEmail ?? ""} onChange={(e) => onChange({ privacyEmail: e.target.value || undefined })} />
            <input className="input" placeholder="Opt-out page URL" value={site.optOutUrl ?? ""} onChange={(e) => onChange({ optOutUrl: e.target.value || undefined })} />
          </div>
          <textarea className="input min-h-[3rem] text-xs" placeholder="Notes (what they show, reference numbers, replies)" value={site.notes ?? ""} onChange={(e) => onChange({ notes: e.target.value || undefined })} />
          <div className="flex flex-wrap items-center gap-2">
            {site.privacyEmail && (
              <a
                href={gmailComposeLink(site.privacyEmail, mail.subject, mail.body)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  onChange({ status: "requested", requestedAt: today, followedUpAt: undefined, timesRequested: (site.timesRequested ?? 0) + 1 })
                }
                className="btn-primary text-xs"
              >
                ✉ Send just this one (Gmail)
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
