import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadStore } from "@/lib/personal/store";
import { defaultTodo, type TodoData } from "@/lib/personal/todo";
import { defaultVision, type VisionData } from "@/lib/personal/vision";
import { TodoBoard } from "./todo-board";

export const metadata = { title: "To do" };
export const dynamic = "force-dynamic";

export default async function TodoPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [todo, vision] = await Promise.all([
    loadStore<TodoData>(supabase, user.id, "todo", defaultTodo),
    loadStore<VisionData>(supabase, user.id, "vision", defaultVision),
  ]);
  return <TodoBoard initial={todo} goals={vision.goals.map((g) => ({ id: g.id, title: g.title, area: g.area }))} />;
}
