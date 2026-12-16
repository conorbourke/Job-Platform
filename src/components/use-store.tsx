"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Client state for one dashboard document, autosaved (debounced) to
 * /api/store/<name>. `update` takes a function of the previous value.
 */
export function useStore<T extends object>(name: string, initial: T, delayMs = 600) {
  const [value, setValue] = useState<T>(initial);
  const [state, setState] = useState<SaveState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(value);
  const dirty = useRef(false);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    setState("saving");
    const res = await fetch(`/api/store/${name}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: latest.current }),
      keepalive: true,
    }).catch(() => null);
    setState(res?.ok ? "saved" : "error");
  }, [name]);

  const update = useCallback(
    (fn: (prev: T) => T) => {
      setValue((prev) => {
        const next = fn(prev);
        latest.current = next;
        return next;
      });
      dirty.current = true;
      setState("saving");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, delayMs);
    },
    [flush, delayMs]
  );

  // Save anything pending when leaving the page.
  useEffect(() => {
    const onHide = () => void flush();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      void flush();
    };
  }, [flush]);

  return { value, update, state, flush };
}

export function SaveBadge({ state }: { state: SaveState }) {
  const text = { idle: "", saving: "Saving…", saved: "Saved", error: "Couldn't save, retrying on next change" }[state];
  return text ? (
    <span className={`text-xs ${state === "error" ? "text-red-600" : "text-neutral-400"}`}>{text}</span>
  ) : null;
}
