"use client";

import { useState } from "react";
import { SaveBadge, useStore } from "@/components/use-store";
import { useUndoable } from "@/components/undo-toast";
import { newId } from "@/lib/personal/finance";
import { AREAS, COLUMNS, columnCards, moveCard, type Area, type Card, type Column, type TodoData } from "@/lib/personal/todo";

type GoalOption = { id: string; title: string; area: string };

const today = () => new Date().toISOString().slice(0, 10);

/** Asana-style board: Ideas → To do → Working on → Complete. */
export function TodoBoard({ initial, goals }: { initial: TodoData; goals: GoalOption[] }) {
  const { value, update, state } = useStore<TodoData>("todo", initial);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<Column | null>(null);
  const [editing, setEditing] = useState<Card | null>(null);
  const [filter, setFilter] = useState<Area | "all">("all");
  const { schedule, toast } = useUndoable();

  const cards = filter === "all" ? value.cards : value.cards.filter((c) => c.area === filter);

  function add(column: Column, title: string, area: Area) {
    const t = title.trim();
    if (!t) return;
    update((d) => ({
      cards: [
        ...d.cards,
        {
          id: newId(),
          title: t,
          column,
          area,
          order: columnCards(d.cards, column).length,
          created_at: new Date().toISOString(),
          ...(column === "done" ? { done_at: new Date().toISOString() } : {}),
        },
      ],
    }));
  }

  function move(id: string, column: Column, beforeId: string | null = null) {
    update((d) => ({ cards: moveCard(d.cards, id, column, beforeId, new Date().toISOString()) }));
  }

  function save(card: Card) {
    update((d) => {
      const before = d.cards.find((c) => c.id === card.id);
      let next = d.cards.map((c) => (c.id === card.id ? { ...card, column: c.column } : c));
      if (before && before.column !== card.column) {
        next = moveCard(next, card.id, card.column, null, new Date().toISOString());
      }
      return { cards: next };
    });
    setEditing(null);
  }

  function remove(card: Card) {
    setEditing(null);
    update((d) => ({ cards: d.cards.filter((c) => c.id !== card.id) }));
    schedule("Card deleted", () => {}, () => update((d) => ({ cards: [...d.cards, card] })));
  }

  return (
    <div className="space-y-5">
      {toast}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">To do</h1>
          <p className="mt-1 text-sm text-neutral-500">Drag cards between columns. Tap a card to edit it.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SaveBadge state={state} />
          {[{ key: "all" as const, label: "All" }, ...AREAS].map((a) => (
            <button
              key={a.key}
              onClick={() => setFilter(a.key)}
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                filter === a.key ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((col) => {
          const list = columnCards(cards, col.key);
          return (
            <section
              key={col.key}
              onDragOver={(e) => {
                e.preventDefault();
                setOverCol(col.key);
              }}
              onDragLeave={() => setOverCol((c) => (c === col.key ? null : c))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId) move(dragId, col.key);
                setDragId(null);
                setOverCol(null);
              }}
              className={`flex min-h-[12rem] flex-col rounded-xl border p-3 transition-colors ${
                overCol === col.key ? "border-accent-500 bg-accent-50" : "border-neutral-200 bg-neutral-50"
              }`}
            >
              <h2 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold text-neutral-700">
                {col.label}
                <span className="rounded-full bg-white px-2 text-xs font-medium text-neutral-500">{list.length}</span>
              </h2>
              <ul className="flex-1 space-y-2">
                {list.map((c) => {
                  const area = AREAS.find((a) => a.key === c.area);
                  const overdue = c.due && c.column !== "done" && c.due < today();
                  return (
                    <li
                      key={c.id}
                      draggable
                      onDragStart={() => setDragId(c.id)}
                      onDragEnd={() => setDragId(null)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (dragId && dragId !== c.id) move(dragId, col.key, c.id);
                        setDragId(null);
                        setOverCol(null);
                      }}
                      onClick={() => setEditing(c)}
                      className={`cursor-pointer rounded-lg border border-neutral-200 bg-white p-3 text-sm shadow-sm hover:border-neutral-300 ${
                        dragId === c.id ? "opacity-40" : ""
                      }`}
                    >
                      <p className={`font-medium ${c.column === "done" ? "text-neutral-400 line-through" : "text-neutral-900"}`}>{c.title}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className={`rounded-full px-2 py-0.5 font-medium ${area?.colour}`}>{area?.label}</span>
                        {c.due && (
                          <span className={overdue ? "font-semibold text-red-600" : "text-neutral-500"}>
                            {overdue ? "Overdue · " : "Due "}
                            {new Date(`${c.due}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                          </span>
                        )}
                        {c.goalId && <span title="Linked to a Vision goal">🎯</span>}
                        {c.notes && <span title="Has notes">📝</span>}
                      </div>
                      {/* Phones can't drag: quick move buttons */}
                      <div className="mt-2 flex gap-1 md:hidden" onClick={(e) => e.stopPropagation()}>
                        {COLUMNS.filter((o) => o.key !== c.column).map((o) => (
                          <button key={o.key} onClick={() => move(c.id, o.key)} className="rounded bg-neutral-100 px-2 py-0.5 text-[11px] text-neutral-600">
                            → {o.label}
                          </button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <AddCard onAdd={(t, a) => add(col.key, t, a)} defaultArea={filter === "all" ? "personal" : filter} />
            </section>
          );
        })}
      </div>

      {editing && (
        <EditCard card={editing} goals={goals} onSave={save} onDelete={() => remove(editing)} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function AddCard({ onAdd, defaultArea }: { onAdd: (title: string, area: Area) => void; defaultArea: Area }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [area, setArea] = useState<Area>(defaultArea);
  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mt-2 rounded-lg px-2 py-1.5 text-left text-sm text-neutral-500 hover:bg-white">
        + Add a card
      </button>
    );
  }
  return (
    <form
      className="mt-2 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        onAdd(title, area);
        setTitle("");
      }}
    >
      <input autoFocus className="input" placeholder="What needs doing?" value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="flex gap-2">
        <select className="input" value={area} onChange={(e) => setArea(e.target.value as Area)}>
          {AREAS.map((a) => (
            <option key={a.key} value={a.key}>
              {a.label}
            </option>
          ))}
        </select>
        <button type="submit" className="btn-primary shrink-0">
          Add
        </button>
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost shrink-0">
          ×
        </button>
      </div>
    </form>
  );
}

function EditCard({
  card,
  goals,
  onSave,
  onDelete,
  onClose,
}: {
  card: Card;
  goals: GoalOption[];
  onSave: (c: Card) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [c, setC] = useState(card);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (c.title.trim()) onSave({ ...c, title: c.title.trim() });
        }}
        className="w-full max-w-lg space-y-3 rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
      >
        <input className="input text-base font-medium" value={c.title} onChange={(e) => setC({ ...c, title: e.target.value })} />
        <textarea
          className="input min-h-[6rem]"
          placeholder="Notes"
          value={c.notes ?? ""}
          onChange={(e) => setC({ ...c, notes: e.target.value })}
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label">Column</label>
            <select className="input" value={c.column} onChange={(e) => setC({ ...c, column: e.target.value as Column })}>
              {COLUMNS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Area</label>
            <select className="input" value={c.area} onChange={(e) => setC({ ...c, area: e.target.value as Area })}>
              {AREAS.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Due</label>
            <input type="date" className="input" value={c.due ?? ""} onChange={(e) => setC({ ...c, due: e.target.value || undefined })} />
          </div>
        </div>
        {goals.length > 0 && (
          <div>
            <label className="label">Moves this goal forward</label>
            <select className="input" value={c.goalId ?? ""} onChange={(e) => setC({ ...c, goalId: e.target.value || undefined })}>
              <option value="">None</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex items-center justify-between pt-1">
          <button type="button" onClick={onDelete} className="text-sm text-red-600 hover:underline">
            Delete
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Save
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
