import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { completedFileName, loadState, versionPath } from "@/lib/forms/form-fill";

/** Download a completed version (?v=n, default latest; ?format=pdf for the PDF) via a short-lived signed URL. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const state = await loadState(supabase, user.id, id);
  if (!state?.versions.length) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const latest = state.versions.at(-1)!.n;
  const params_ = new URL(request.url).searchParams;
  const n = Number(params_.get("v")) || latest;
  const format = params_.get("format") === "pdf" ? "pdf" : "docx";
  const version = state.versions.find((v) => v.n === n);
  if (!version || (format === "pdf" && !version.has_pdf)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { data: signed, error } = await supabase.storage
    .from("generated")
    .createSignedUrl(versionPath(user.id, id, n, format), 300, {
      download: completedFileName(state.original_name, n, n === latest, format),
    });
  if (error || !signed) {
    return NextResponse.json({ error: error?.message ?? "Not found" }, { status: 404 });
  }
  return NextResponse.redirect(signed.signedUrl);
}
