import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listForms } from "@/lib/forms/form-fill";
import { FormFillerClient, type JobOption } from "./form-filler-client";

export const metadata = { title: "Form Filler" };
export const dynamic = "force-dynamic";

export default async function FormFillerPage({
  searchParams,
}: {
  searchParams: Promise<{ job?: string }>;
}) {
  const { job } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [forms, { data: apps }] = await Promise.all([
    listForms(supabase, user.id),
    supabase
      .from("applications")
      .select("id, job_title, status, companies(name)")
      .not("status", "in", "(rejected,no_response,deleted)")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const jobs: JobOption[] = (
    (apps ?? []) as unknown as { id: string; job_title: string; status: string; companies: { name: string } | null }[]
  ).map((a) => ({
    id: a.id,
    label: `${a.job_title || "Untitled job"}${a.companies?.name ? ` at ${a.companies.name}` : ""}${a.status === "draft" ? "" : " (applied)"}`,
  }));

  return <FormFillerClient initialForms={forms} jobs={jobs} initialJobId={job ?? ""} />;
}
