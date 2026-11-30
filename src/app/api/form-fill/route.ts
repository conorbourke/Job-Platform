import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiLimitError } from "@/lib/ai";
import { MAX_NOTES_CHARS, startForm } from "@/lib/forms/form-fill";

const MAX_BYTES = 15 * 1024 * 1024;

/**
 * Upload a Word application form. Returns the form with the questions the AI
 * needs answered before drafting (POST /api/form-fill/[id] then drafts it).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const fd = await request.formData().catch(() => null);
  const file = fd?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Choose a Word (.docx) form to upload." }, { status: 400 });
  }
  if (!file.name.toLowerCase().endsWith(".docx")) {
    return NextResponse.json(
      { error: "Only Word .docx forms for now. If you have a .doc, open it in Word and Save As .docx." },
      { status: 400 }
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "That file is too big (15 MB max)." }, { status: 400 });
  }
  const applicationId = String(fd?.get("application_id") ?? "").trim() || null;
  const notes = String(fd?.get("notes") ?? "").slice(0, MAX_NOTES_CHARS);

  try {
    const form = await startForm({
      supabase,
      userId: user.id,
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      applicationId,
      notes,
    });
    return NextResponse.json({ ok: true, form });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Couldn't read the form" },
      { status: err instanceof AiLimitError ? 429 : 500 }
    );
  }
}
