import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { TopNav } from "@/components/top-nav";
import type { Profile } from "@/lib/types";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("deactivated")
    .eq("id", user.id)
    .single<Pick<Profile, "deactivated">>();

  if (profile?.deactivated) redirect("/login?error=deactivated");

  return (
    <div className="min-h-screen">
      <TopNav />
      <main className="mx-auto min-w-0 max-w-7xl px-4 py-6 md:px-8 md:py-8">{children}</main>
    </div>
  );
}
