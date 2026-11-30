import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiLimitError } from "@/lib/ai";
import { deleteForm, draftForm, isValidFormId, MAX_NOTES_CHARS, type FormAnswer } from "@/lib/forms/form-fill";

/**
 * Draft the form. Body either:
 *  { answers: [{question, answer}] }  → first draft, using the answers to the AI's questions
 *  { corrections: "..." }            → new version with the candidate's corrections
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isValidFormId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = (await request.json().catch(() => ({}))) as { answers?: unknown; corrections?: unknown };
  const corrections = typeof body.corrections === "string" ? body.corrections.trim().slice(0, MAX_NOTES_CHARS) : "";
  const answers: FormAnswer[] | undefined = Array.isArray(body.answers)
    ? (body.answers as Record<string, unknown>[])
        .filter((a) => typeof a?.question === "string" && typeof a?.answer === "string" && a.answer.trim())
        .slice(0, 20)
        .map((a) => ({ question: String(a.question).slice(0, 500), answer: String(a.answer).slice(0, 2000) }))
    : undefined;
  if ("corrections" in body && !corrections) {
    return NextResponse.json({ error: "Write what to correct first." }, { status: 400 });
  }

  try {
    const form = await draftForm({
      supabase,
      userId: user.id,
      id,
      ...(corrections ? { corrections } : { answers: answers ?? [] }),
    });
    return NextResponse.json({ ok: true, form });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Couldn't fill in the form" },
      { status: err instanceof AiLimitError ? 429 : 500 }
    );
  }
}

/** Delete a form and all its versions. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isValidFormId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteForm(supabase, user.id, id);
  return NextResponse.json({ ok: true });
}
