// PROTOTYPE ONLY: the floating switcher. Not part of the design being judged.
import { useEffect, useState } from "react"
import { ChevronDown, ChevronUp, FlaskConical } from "lucide-react"
import { useStore, type Mode, type Prefs } from "@/store"

const GROUPS: { key: keyof Prefs; label: string; opts: { v: string; label: string }[] }[] = [
  { key: "detail", label: "Job details", opts: [{ v: "overlay", label: "Overlay" }, { v: "panel", label: "Side panel" }] },
  { key: "density", label: "List", opts: [{ v: "cards", label: "Cards" }, { v: "rows", label: "Rows" }] },
  { key: "badge", label: "Label", opts: [{ v: "pill", label: "Pill" }, { v: "dot", label: "Dot" }] },
  { key: "accent", label: "Accent", opts: [{ v: "indigo", label: "Indigo" }, { v: "teal", label: "Teal" }, { v: "amber", label: "Amber" }] },
]
const MODES: { v: Mode; label: string }[] = [
  { v: "signedout", label: "Signed out" }, { v: "setup", label: "New User" }, { v: "real", label: "Real User" }, { v: "demo", label: "Demo" },
]

export function PrototypeBar() {
  const { prefs, setPref, mode, setMode } = useStore()
  const [open, setOpen] = useState(true)
  useEffect(() => {
    // ← / → flips job-details variant, the one most worth comparing
    const fn = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea,select,[contenteditable]")) return
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") setPref("detail", prefs.detail === "panel" ? "overlay" : "panel")
    }
    addEventListener("keydown", fn)
    return () => removeEventListener("keydown", fn)
  }, [prefs.detail, setPref])
  if (import.meta.env.PROD) return null
  const seg = "rounded-full px-2.5 py-1 transition-colors"
  return (
    <div className="fixed bottom-20 left-1/2 z-[60] w-max max-w-[calc(100vw-16px)] -translate-x-1/2 md:bottom-4 md:left-[calc(50%+116px)] md:max-w-[calc(100vw-260px)]" style={{ colorScheme: "dark" }}>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-2xl bg-[#0b0b0c] px-3 py-2 text-[11.5px] text-white/80 shadow-[0_10px_40px_rgb(0_0_0/0.45)] ring-1 ring-white/10">
        <button onClick={() => setOpen(!open)} className="flex items-center gap-1.5 font-semibold text-white">
          <FlaskConical className="size-3.5 text-amber-300" /> Prototype {open ? <ChevronDown className="size-3" /> : <ChevronUp className="size-3" />}
        </button>
        {open && (
          <>
            <div className="flex rounded-full bg-white/10 p-0.5">
              {MODES.map((m) => <button key={m.v} className={`${seg} ${mode === m.v ? "bg-white text-black" : "hover:text-white"}`} onClick={() => setMode(m.v)}>{m.label}</button>)}
            </div>
            {GROUPS.map((g) => (
              <div key={g.key} className="flex items-center gap-1.5">
                <span className="text-white/45">{g.label}</span>
                <div className="flex rounded-full bg-white/10 p-0.5">
                  {g.opts.map((o) => <button key={o.v} className={`${seg} ${prefs[g.key] === o.v ? "bg-white text-black" : "hover:text-white"}`} onClick={() => setPref(g.key, o.v as never)}>{o.label}</button>)}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
