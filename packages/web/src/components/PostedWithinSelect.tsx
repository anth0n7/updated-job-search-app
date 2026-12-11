import { POSTED_WITHIN, postedWithinLabel } from "@/lib/search";

// How recently a Job Listing must have been posted, on the search bar and in a Saved Search.
export function PostedWithinSelect({
  value,
  onChange,
  className,
}: {
  value: number | null;
  onChange: (days: number | null) => void;
  className?: string;
}) {
  const days = POSTED_WITHIN.map((p) => p.days);
  const options = value === null || days.includes(value) ? days : [...days, value];
  return (
    <select
      aria-label="Posted within"
      className={className}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">Any time</option>
      {options.map((d) => (
        <option key={d} value={d}>
          Past {postedWithinLabel(d)}
        </option>
      ))}
    </select>
  );
}
