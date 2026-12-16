/** To do: an Asana-style board. */

export type Column = "ideas" | "todo" | "doing" | "done";
export const COLUMNS: { key: Column; label: string }[] = [
  { key: "ideas", label: "Ideas" },
  { key: "todo", label: "To do" },
  { key: "doing", label: "Working on" },
  { key: "done", label: "Complete" },
];

export type Area = "work" | "finance" | "fitness" | "personal";
export const AREAS: { key: Area; label: string; colour: string }[] = [
  { key: "work", label: "Work", colour: "bg-sky-100 text-sky-800" },
  { key: "finance", label: "Finance", colour: "bg-emerald-100 text-emerald-800" },
  { key: "fitness", label: "Fitness", colour: "bg-orange-100 text-orange-800" },
  { key: "personal", label: "Personal", colour: "bg-violet-100 text-violet-800" },
];

export interface Card {
  id: string;
  title: string;
  notes?: string;
  column: Column;
  area: Area;
  due?: string; // YYYY-MM-DD
  goalId?: string; // a Vision goal this moves forward
  order: number;
  created_at: string;
  done_at?: string;
}

export interface TodoData {
  cards: Card[];
}

export function defaultTodo(): TodoData {
  return { cards: [] };
}

/** Cards in one column, in board order. */
export function columnCards(cards: Card[], column: Column): Card[] {
  return cards.filter((c) => c.column === column).sort((a, b) => a.order - b.order);
}

/**
 * Move a card to `column`, placed before `beforeId` (or at the end), and
 * renumber that column. Completing a card stamps done_at.
 */
export function moveCard(cards: Card[], id: string, column: Column, beforeId: string | null, now: string): Card[] {
  const card = cards.find((c) => c.id === id);
  if (!card) return cards;
  const moved: Card = {
    ...card,
    column,
    done_at: column === "done" ? card.done_at ?? now : undefined,
  };
  const rest = cards.filter((c) => c.id !== id);
  const target = columnCards(rest, column);
  const at = beforeId ? target.findIndex((c) => c.id === beforeId) : -1;
  target.splice(at < 0 ? target.length : at, 0, moved);
  const renumbered = new Map(target.map((c, i) => [c.id, { ...c, order: i }]));
  return [...rest.filter((c) => c.column !== column), ...renumbered.values()];
}
