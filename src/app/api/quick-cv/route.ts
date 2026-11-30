import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiLimitError } from "@/lib/ai";
import { PdfConfigError, PdfRateLimitError } from "@/lib/pdf/render";
import { generateCvFromBrief, isOwnQuickCvPath, MAX_BRIEF_CHARS } from "@/lib/quick-cv";

/** CV Builder: create a CV tailored to a free-text (or dictated) description. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { brief } = (await request.json().catch(() => ({}))) as { brief?: unknown };
  if (typeof brief !== "string" || !brief.trim()) {
    return NextResponse.json({ error: "Describe the kind of job first." }, { status: 400 });
  }
  if (brief.length > MAX_BRIEF_CHARS) {
    return NextResponse.json(
      { error: `Please keep the description under ${MAX_BRIEF_CHARS} characters.` },
      { status: 400 }
    );
  }

  try {
    const cv = await generateCvFromBrief({ supabase, userId: user.id, brief });
    return NextResponse.json({ ok: true, cv });
  } catch (err) {
    const status =
      err instanceof AiLimitError || err instanceof PdfRateLimitError
        ? 429
        : err instanceof PdfConfigError
          ? 503
          : 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Couldn't create the CV" },
      { status }
    );
  }
}

/** Delete one of your CV Builder files. */
export async function DELETE(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const path = new URL(request.url).searchParams.get("path") ?? "";
  if (!isOwnQuickCvPath(user.id, path)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const { error } = await supabase.storage.from("generated").remove([path]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
