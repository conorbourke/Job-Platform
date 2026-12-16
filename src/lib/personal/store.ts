import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Tiny document store for the personal dashboard tabs (To do, Finance,
 * Fitness, Vision, Privacy). Each tab is one JSON document in the owner's
 * private storage folder: generated/<userId>/dashboard/<name>.json.
 * No database tables needed. Saved with caching off so a read right after a
 * write always sees the new version.
 */

export const STORE_NAMES = ["todo", "finance", "fitness", "vision", "privacy"] as const;
export type StoreName = (typeof STORE_NAMES)[number];
export const MAX_STORE_BYTES = 2 * 1024 * 1024;

const BUCKET = "generated";

export function isStoreName(name: string): name is StoreName {
  return (STORE_NAMES as readonly string[]).includes(name);
}

export function storePath(userId: string, name: StoreName) {
  return `${userId}/dashboard/${name}.json`;
}

/** Load a store, or `fallback` if it doesn't exist yet (or can't be read). */
export async function loadStore<T>(
  supabase: SupabaseClient,
  userId: string,
  name: StoreName,
  fallback: () => T
): Promise<T> {
  const { data } = await supabase.storage.from(BUCKET).download(storePath(userId, name));
  if (!data) return fallback();
  try {
    return JSON.parse(await data.text()) as T;
  } catch {
    return fallback();
  }
}

export async function saveStore(
  supabase: SupabaseClient,
  userId: string,
  name: StoreName,
  value: unknown
): Promise<void> {
  const json = JSON.stringify(value);
  if (json.length > MAX_STORE_BYTES) throw new Error("That's too much data to save in one go.");
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(storePath(userId, name), new Blob([json], { type: "application/json" }), {
      upsert: true,
      contentType: "application/json",
      cacheControl: "0",
    });
  if (error) throw new Error(`Couldn't save: ${error.message}`);
}
