"use client";

import { useMemo, useRef, useState } from "react";
import { gmailComposeLink } from "@/lib/apply";
import { parseCsv } from "@/lib/personal/finance";
import {
  ACCOUNT_STATUSES,
  accountDeletionEmail,
  accountsFromRows,
  accountStats,
  applyRoutes,
  DIFFICULTY,
  mergeAccounts,
  rowsFromBitwardenJson,
  sortAccounts,
  type Account,
  type AccountStatus,
  type Route,
} from "@/lib/personal/accounts";
import type { PrivacyData } from "@/lib/personal/privacy";

type Update = (fn: (d: PrivacyData) => PrivacyData) => void;
type Filter = AccountStatus | "all";

/** Read an export file in the browser. Only name, website and username are kept. */
async function readExport(file: File): Promise<Account[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".json")) return accountsFromRows(rowsFromBitwardenJson(JSON.parse(await file.text())));
  if (name.endsWith(".csv")) return accountsFromRows(parseCsv(await file.text()));
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false });
  return accountsFromRows(rows);
}

/**
 * Delete my accounts: import logins from a password manager, then work
 * through each one with its deletion link, difficulty and steps, or a GDPR
 * deletion email where the site has no online option.
 */
export function AccountsSection({
  accounts,
  fullName,
  update,
  today,
}: {
  accounts: Account[];
  fullName: string;
  update: Update;
  today: string;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("to_delete");
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const stats = accountStats(accounts);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return sortAccounts(accounts).filter(
      (a) =>
        (filter === "all" || a.status === filter) &&
        (!needle || a.name.toLowerCase().includes(needle) || a.host.includes(needle) || (a.username ?? "").toLowerCase().includes(needle))
    );
  }, [accounts, filter, q]);

  function setAccounts(fn: (list: Account[]) => Account[]) {
    update((d) => ({ ...d, accounts: fn(d.accounts ?? []) }));
  }

  function setAccount(id: string, patch: Partial<Account>) {
    setAccounts((list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  async function importFile(file: File) {
    setBusy("Reading the file…");
    setMsg(null);
    try {
      const incoming = await readExport(file);
      if (!incoming.length) throw new Error("No logins found in that file.");
      setBusy("Matching deletion links…");
      const res = await fetch("/api/privacy/accounts/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hosts: [...new Set(incoming.map((a) => a.host))] }),
      }).catch(() => null);
      const routes: Record<string, Route> = res?.ok ? (await res.json()).routes ?? {} : {};
      const matched = applyRoutes(incoming, routes, "jdm");
      const added = mergeAccounts(accounts, matched).added;
      setAccounts((list) => applyRoutes(mergeAccounts(list, matched).all, routes, "jdm"));
      const found = matched.filter((a) => a.deletionUrl || a.privacyEmail).length;
      setMsg(
        `Imported ${added} account${added === 1 ? "" : "s"} (${incoming.length - added} already listed). Deletion links found for ${found}. ` +
          `Use "Find deletion links" for the rest. Passwords in the file were ignored.`
      );
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Couldn't read that file.");
    }
    setBusy(null);
    if (input.current) input.current.value = "";
  }

  async function lookup() {
    const todo = accounts.filter((a) => a.status === "to_delete" && !a.lookedUp);
    let done = 0;
    for (let i = 0; i < todo.length; i += 8) {
      const chunk = todo.slice(i, i + 8);
      setBusy(`Searching the web for deletion pages… ${done}/${todo.length}`);
      const res = await fetch("/api/privacy/accounts/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sites: chunk.map((a) => ({ host: a.host, name: a.name })) }),
      }).catch(() => null);
      const json = res ? await res.json().catch(() => ({})) : {};
      if (!res?.ok) {
        setMsg(json.error ?? "The lookup stopped. Try again in a minute; anything found so far is saved.");
        break;
      }
      const routes: Record<string, Route> = json.routes ?? {};
      const ids = new Set(chunk.map((a) => a.id));
      setAccounts((list) => applyRoutes(list, routes, "lookup").map((a) => (ids.has(a.id) ? { ...a, lookedUp: true } : a)));
      done += chunk.length;
    }
    setBusy(null);
  }

  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Delete my accounts</h2>
          <p className="mt-1 max-w-2xl text-xs text-neutral-500">
            Import the logins exported from your password manager (Bitwarden: Tools → Export vault, as .csv, .json or .xlsx; 1Password, Chrome and
            LastPass CSVs work too). Only each site&apos;s name, address and username are kept: passwords in the file are ignored and never saved.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept=".csv,.json,.xlsx,.xls"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])}
          />
          <button onClick={() => input.current?.click()} disabled={!!busy} className="btn-primary text-sm">
            Import logins
          </button>
          {stats.needsLookup > 0 && (
            <button onClick={lookup} disabled={!!busy} className="btn-secondary text-sm">
              Find deletion links ({stats.needsLookup} left)
            </button>
          )}
        </div>
      </div>

      {busy && <p className="animate-pulse text-sm text-neutral-600">{busy}</p>}
      {msg && <p className="rounded-lg bg-neutral-50 p-2 text-sm text-neutral-700">{msg}</p>}

      {accounts.length > 0 && (
        <>
          <div>
            <div className="flex justify-between text-xs text-neutral-500">
              <span>
                <strong className="text-neutral-800">{stats.deleted}</strong> of {stats.total} deleted · {stats.requested} requested ·{" "}
                {stats.toDelete} to go
              </span>
              <span>{stats.withLink} with a deletion link</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-neutral-100">
              <div className="h-2 rounded-full bg-green-500" style={{ width: `${stats.total ? (stats.deleted / stats.total) * 100 : 0}%` }} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[{ key: "all" as const, label: "All" }, ...ACCOUNT_STATUSES].map((s) => (
              <button
                key={s.key}
                onClick={() => setFilter(s.key)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${filter === s.key ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-600"}`}
              >
                {s.label} ({s.key === "all" ? accounts.length : accounts.filter((a) => a.status === s.key).length})
              </button>
            ))}
            <input className="input ml-auto max-w-[14rem] py-1 text-sm" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>

          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
            {shown.map((a) => (
              <AccountRow key={a.id} a={a} fullName={fullName} today={today} onChange={(patch) => setAccount(a.id, patch)} />
            ))}
            {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-neutral-400">Nothing here.</li>}
          </ul>

          <div className="flex flex-wrap justify-between gap-2 text-xs text-neutral-400">
            <span>
              Deletion links from{" "}
              <a href="https://github.com/jdm-contrib/jdm" target="_blank" rel="noopener noreferrer" className="underline">
                JustDeleteMe
              </a>{" "}
              (MIT licence) and a web search. Signed in with Google or Apple? Also remove the app under your Google / Apple account&apos;s
              connected apps.
            </span>
            <button
              onClick={() => window.confirm("Forget the imported account list? Your progress on it will be lost.") && setAccounts(() => [])}
              className="hover:text-red-600"
            >
              Forget this list
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function AccountRow({
  a,
  fullName,
  today,
  onChange,
}: {
  a: Account;
  fullName: string;
  today: string;
  onChange: (patch: Partial<Account>) => void;
}) {
  const [open, setOpen] = useState(false);
  const diff = a.difficulty ? DIFFICULTY[a.difficulty] : null;
  const status = ACCOUNT_STATUSES.find((s) => s.key === a.status)!;
  const mail = accountDeletionEmail(a, fullName);

  return (
    <li className={`px-3 py-2.5 text-sm ${a.status === "deleted" || a.status === "keep" ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left">
          <span className="font-medium text-neutral-900">{a.name}</span>
          <span className="ml-2 text-xs text-neutral-400">{a.host}</span>
          {a.username && <span className="block truncate text-xs text-neutral-500">{a.username}</span>}
          {a.howTo && <span className="block text-xs text-neutral-500">{a.howTo}</span>}
        </button>
        {diff && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${diff.cls}`}>{diff.label}</span>}
        {a.deletionUrl && (
          <a
            href={a.deletionUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => a.status === "to_delete" && onChange({ status: "requested", requestedAt: today })}
            className="btn-secondary px-3 py-1 text-xs"
          >
            Delete account ↗
          </a>
        )}
        {a.privacyEmail && (
          <a
            href={gmailComposeLink(a.privacyEmail, mail.subject, mail.body)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => a.status === "to_delete" && onChange({ status: "requested", requestedAt: today })}
            className="btn-ghost px-2 py-1 text-xs"
          >
            ✉ Email request
          </a>
        )}
        <select
          className={`rounded-full border-0 px-3 py-1 text-xs font-medium ${status.cls}`}
          value={a.status}
          onChange={(e) => {
            const v = e.target.value as AccountStatus;
            onChange({ status: v, ...(v === "deleted" ? { deletedAt: today } : {}), ...(v === "requested" && !a.requestedAt ? { requestedAt: today } : {}) });
          }}
        >
          {ACCOUNT_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      {open && (
        <div className="mt-2 grid gap-2 rounded-lg bg-neutral-50 p-3 sm:grid-cols-2">
          <input className="input py-1 text-xs" placeholder="Deletion page URL" value={a.deletionUrl ?? ""} onChange={(e) => onChange({ deletionUrl: e.target.value || undefined, source: "manual" })} />
          <input className="input py-1 text-xs" placeholder="Privacy / support email" value={a.privacyEmail ?? ""} onChange={(e) => onChange({ privacyEmail: e.target.value || undefined, source: "manual" })} />
          <a
            href={`https://www.google.com/search?q=${encodeURIComponent(`how to delete ${a.name} account`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-accent-600 hover:underline"
          >
            Search how to delete this account ↗
          </a>
          {a.requestedAt && <span className="text-xs text-neutral-500">Requested {a.requestedAt}{a.deletedAt ? ` · deleted ${a.deletedAt}` : ""}</span>}
        </div>
      )}
    </li>
  );
}
