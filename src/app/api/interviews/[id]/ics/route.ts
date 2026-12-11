import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { APP_NAME } from "@/config";
import { buildIcs } from "@/lib/ics";
import { inviteDetails } from "@/lib/scheduling";
import type { Application, Company, Interview } from "@/lib/types";

/** Download an interview as a calendar file (.ics) to open in any calendar app. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: interview } = await supabase.from("interviews").select("*").eq("id", id).maybeSingle<Interview>();
  if (!interview) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data: application } = await supabase
    .from("applications")
    .select("job_title, job_url, company_id")
    .eq("id", interview.application_id)
    .maybeSingle<Pick<Application, "job_title" | "job_url" | "company_id">>();
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data: company } = application.company_id
    ? await supabase.from("companies").select("name").eq("id", application.company_id).maybeSingle<Pick<Company, "name">>()
    : { data: null };

  const { summary, description } = inviteDetails(application, company, interview);
  const ics = buildIcs({
    uid: `${interview.id}@${APP_NAME}`,
    start: new Date(interview.scheduled_at),
    summary,
    description,
    location: interview.location_text ?? undefined,
    method: "PUBLISH",
  });
  const name = summary.replace(/[^\w\s-]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) || "Interview";
  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}.ics"`,
    },
  });
}
