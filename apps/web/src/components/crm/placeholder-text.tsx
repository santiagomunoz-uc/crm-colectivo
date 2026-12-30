import { cn } from "@/lib/utils";

/** Texto con los marcadores [nombre], [empresa], [proyecto]… resaltados (lo que falta personalizar). */
export function PlaceholderText({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn("whitespace-pre-wrap", className)}>
      {text.split(/(\[[^\]\n]+\])/g).map((part, i) =>
        /^\[[^\]\n]+\]$/.test(part) ? (
          <mark key={i} className="rounded bg-brand/15 px-0.5 font-medium text-brand-text">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </span>
  );
}
