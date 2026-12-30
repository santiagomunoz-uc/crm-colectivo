"use client";

import { Columns3, List } from "lucide-react";
import { cn } from "@/lib/utils";

export type ViewMode = "tabla" | "kanban";

export function ViewToggle({ value, onChange }: { value: ViewMode; onChange: (v: ViewMode) => void }) {
  const items: { v: ViewMode; label: string; icon: typeof List }[] = [
    { v: "tabla", label: "Lista", icon: List },
    { v: "kanban", label: "Kanban", icon: Columns3 },
  ];
  return (
    <div className="inline-flex rounded-lg border bg-background p-0.5" role="group" aria-label="Vista">
      {items.map(({ v, label, icon: Icon }) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium pointer-coarse:h-11 pointer-coarse:px-3",
            value === v ? "bg-navy text-white" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" aria-hidden /> {label}
        </button>
      ))}
    </div>
  );
}
