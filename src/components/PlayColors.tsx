"use client";

import { PLAY_COLOR, PLAY_COLORS, PlayColors, playVars } from "@/lib/palette";
import { picked } from "./controls";

/** Pick the colours of the strategy charts and play buttons, each shown as a strip of a chart. */
export function PlayColorPicker({ value, onChange }: { value: PlayColors; onChange: (v: PlayColors) => void }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-2 @lg:grid-cols-4">
      {(Object.keys(PLAY_COLORS) as PlayColors[]).map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={k === value}
          onClick={() => onChange(k)}
          className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-xs ${picked(k === value)}`}
        >
          <span className="flex border border-ink" style={playVars(k)} aria-hidden>
            {["H", "S", "D", "P", "R"].map((c) => (
              <span key={c} className={`flex h-6 w-5 items-center justify-center border-ink text-[0.6875rem] font-bold not-first:border-l ${PLAY_COLOR[c]}`}>
                {c}
              </span>
            ))}
          </span>
          {PLAY_COLORS[k].label}
        </button>
      ))}
    </div>
  );
}
