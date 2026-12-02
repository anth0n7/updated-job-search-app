import { cn } from "@/lib/utils";

// A rising chevron toward a star (per ardua ad astra).
export function ArduaMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} aria-hidden>
      <rect width="24" height="24" rx="6" className="fill-primary" />
      <path
        d="M6 16.5 12 8l6 8.5"
        fill="none"
        className="stroke-primary-foreground"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="5.2" r="1.3" className="fill-primary-foreground" />
    </svg>
  );
}
