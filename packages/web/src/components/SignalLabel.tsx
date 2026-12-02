import type { MatchLabel } from "@ardua/shared";
import { cn } from "@/lib/utils";

const LABELS: Record<MatchLabel, { word: string; bars: number; color: string }> = {
  strong: { word: "Strong", bars: 4, color: "text-l-strong" },
  good: { word: "Good", bars: 3, color: "text-l-good" },
  stretch: { word: "Stretch", bars: 2, color: "text-l-stretch" },
  unlikely: { word: "Unlikely", bars: 1, color: "text-l-unlikely" },
  // A Loose Match has no strength: all four bars, dashed.
  possible: { word: "Possible", bars: 0, color: "text-l-possible" },
};

// The Match label as Signal: strength bars (4 for Strong down to 1 for Unlikely,
// dashed for Possible) plus the word.
export function SignalLabel({ label, className }: { label: MatchLabel; className?: string }) {
  const { word, bars, color } = LABELS[label];
  const dashed = bars === 0;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium", color, className)}>
      <span className="inline-flex h-3 items-end gap-[2px]" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cn(
              "w-[3px] rounded-[1px]",
              dashed ? "border border-dashed border-current" : i <= bars ? "bg-current" : "bg-current/20",
            )}
            style={{ height: `${i * 25}%` }}
          />
        ))}
      </span>
      <span className="text-foreground">{word}</span>
    </span>
  );
}
