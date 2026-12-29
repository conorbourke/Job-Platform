import type { JdmEntry } from "./accounts";

/**
 * The JustDeleteMe list of account-deletion links (MIT licence,
 * github.com/jdm-contrib/jdm). Fetched on demand and kept in memory for a
 * few hours, so imports don't refetch it each time.
 */
const URL = "https://raw.githubusercontent.com/jdm-contrib/jdm/master/_data/sites.json";
const TTL_MS = 6 * 60 * 60 * 1000;
let cache: { at: number; entries: JdmEntry[] } | null = null;

export async function jdmEntries(): Promise<JdmEntry[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.entries;
  const res = await fetch(URL, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Couldn't load the deletion-link list (${res.status}).`);
  const raw = (await res.json()) as JdmEntry[];
  const entries = raw.map((e) => ({ name: e.name, url: e.url, difficulty: e.difficulty, notes: e.notes, domains: e.domains, email: e.email }));
  cache = { at: Date.now(), entries };
  return entries;
}
