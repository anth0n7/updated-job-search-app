import { useState } from "react";
import { cn } from "@/lib/utils";

// Logo.dev's publishable key, safe to ship to the browser. Without it, or without
// a known company domain, every company gets a letter tile.
const LOGO_DEV_TOKEN = import.meta.env.VITE_LOGO_DEV_TOKEN as string | undefined;

const TILE_HUES = [275, 190, 155, 30, 330, 240, 70, 0];

function tileHue(name: string): number {
  const sum = [...name].reduce((total, ch) => total + ch.charCodeAt(0), 0);
  return TILE_HUES[sum % TILE_HUES.length]!;
}

export function CompanyLogo({
  name,
  domain,
  className,
}: {
  name: string;
  domain: string | null;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const box = cn("grid size-11 shrink-0 place-items-center rounded-lg", className);

  if (domain && LOGO_DEV_TOKEN && !failed) {
    return (
      <img
        src={`https://img.logo.dev/${encodeURIComponent(domain)}?token=${LOGO_DEV_TOKEN}&size=88&format=png`}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className={cn(box, "bg-white object-contain ring-1 ring-border")}
      />
    );
  }

  const hue = tileHue(name);
  return (
    <div
      aria-hidden
      className={cn(box, "text-base font-semibold ring-1 ring-white/10 ring-inset")}
      style={{ background: `oklch(0.42 0.09 ${hue} / 0.9)`, color: `oklch(0.96 0.03 ${hue})` }}
    >
      {name
        .replace(/^The\s+/, "")
        .charAt(0)
        .toUpperCase()}
    </div>
  );
}
