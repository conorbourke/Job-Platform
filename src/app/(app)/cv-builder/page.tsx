import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listQuickCvs } from "@/lib/quick-cv";
import { CvBuilderClient } from "./cv-builder-client";

export const metadata = { title: "CV Builder" };
export const dynamic = "force-dynamic";

export default async function CvBuilderPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [cvs, { count }] = await Promise.all([
    listQuickCvs(supabase, user.id),
    supabase.from("cv_templates").select("id", { count: "exact", head: true }).eq("is_master", true),
  ]);

  return <CvBuilderClient initialCvs={cvs} hasMaster={(count ?? 0) > 0} />;
}
