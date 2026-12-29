import { NextResponse } from "next/server";

/**
 * Pwned Passwords range lookup (k-anonymity): the browser hashes the password
 * itself and sends only the first 5 characters of its SHA-1 here; we pass that
 * prefix to Have I Been Pwned and return the matching suffixes. Neither this
 * server nor HIBP ever sees the password or its full hash.
 */
export async function GET(request: Request) {
  const prefix = (new URL(request.url).searchParams.get("prefix") ?? "").toUpperCase();
  if (!/^[0-9A-F]{5}$/.test(prefix)) return NextResponse.json({ error: "Bad prefix" }, { status: 400 });
  const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
    headers: { "Add-Padding": "true", "User-Agent": "personal-dashboard" },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!res?.ok) return NextResponse.json({ error: "The breach service didn't answer. Try again." }, { status: 502 });
  return new NextResponse(await res.text(), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
