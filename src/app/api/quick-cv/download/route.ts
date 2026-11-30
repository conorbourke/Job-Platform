import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isOwnQuickCvPath, parseQuickCvName } from "@/lib/quick-cv";

/** Download (or ?inline=1 preview) a CV Builder file via a short-lived signed URL. */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const path = params.get("path") ?? "";
  const inline = params.get("inline") === "1";
  if (!isOwnQuickCvPath(user.id, path)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // e.g. "CV Jane Doe - Skipper BVI catamarans.pdf"
  const { data: master } = await supabase
    .from("cv_templates")
    .select("content")
    .eq("is_master", true)
    .maybeSingle<{ content: { full_name?: string } }>();
  const fullName = master?.content?.full_name?.trim();
  const title = parseQuickCvName(path.split("/").pop() ?? "")?.title;
  const filename = `CV${fullName ? ` ${fullName}` : ""}${title ? ` - ${title}` : ""}.pdf`;

  const { data: signed, error } = await supabase.storage
    .from("generated")
    .createSignedUrl(path, 300, inline ? {} : { download: filename });
  if (error || !signed) {
    return NextResponse.json({ error: error?.message ?? "Not found" }, { status: 404 });
  }
  return NextResponse.redirect(signed.signedUrl);
}
