"use client";

import { Undo2 } from "lucide-react";
import type { BetQ } from "@/lib/engine";
import { fmtSigned } from "@/lib/engine";
import { chipValues } from "@/lib/settings";

/** Casino colours by denomination; any other value falls back by position in the tray. */
const CHIP_STYLE: Record<number, { sheet: string; mark: string }> = {
  1: { sheet: "#f6f4ee", mark: "#6f8cc9" },
  5: { sheet: "#cf4d46", mark: "#f6f4ee" },
  25: { sheet: "#3c8043", mark: "#f6f4ee" },
  100: { sheet: "#35322f", mark: "#f6f4ee" },
  500: { sheet: "#7d5f94", mark: "#f2d35d" },
  1000: { sheet: "#f2d35d", mark: "#35322f" },
  5000: { sheet: "#d98245", mark: "#f6f4ee" },
};
const FALLBACK = [CHIP_STYLE[5], CHIP_STYLE[25], CHIP_STYLE[100], CHIP_STYLE[500]];

function chipStyle(value: number, unit: number) {
  return CHIP_STYLE[value] ?? FALLBACK[Math.max(0, chipValues(unit).indexOf(value))];
}

const money = (n: number) => (n >= 1000 ? `$${n / 1000}k` : `$${n}`);

/** px at normal scale, as rem so chips follow the interface scale */
const rem = (px: number) => `${px / 16}rem`;

/** One chip: a disc with eight notches of a second colour and a white centre. */
export function Chip({ value, unit, size = 56 }: { value: number; unit: number; size?: number }) {
  const c = chipStyle(value, unit);
  const label = money(value);
  return (
    <div
      className="relative shrink-0 rounded-full border border-black/40"
      style={{
        width: rem(size),
        height: rem(size),
        background: `repeating-conic-gradient(from ${value % 40}deg, ${c.mark} 0deg 15deg, ${c.sheet} 15deg 45deg)`,
      }}
    >
      <div
        className="absolute flex items-center justify-center rounded-full bg-white font-cut font-black text-ink"
        style={{ inset: rem(size * 0.17), fontSize: rem(size * (label.length >= 4 ? 0.26 : 0.34)) }}
      >
        {label}
      </div>
    </div>
  );
}

/** Split a bet into chips, largest first (as a dealer would colour it up). */
export function chipsFor(units: number, unit: number): number[] {
  let left = units * unit;
  const out: number[] = [];
  for (const d of [...chipValues(unit)].reverse()) {
    while (left >= d) {
      out.push(d);
      left -= d;
    }
  }
  return out;
}

/** A stack of chips seen from the side, biggest at the bottom. */
export function ChipStack({ chips, unit, size = 60 }: { chips: number[]; unit: number; size?: number }) {
  const ordered = [...chips].sort((a, b) => b - a);
  const step = Math.max(3, size * 0.09);
  const shown = ordered.slice(0, 14);
  return (
    <div className="relative" style={{ width: rem(size), height: rem(size + step * Math.max(0, shown.length - 1)) }}>
      {shown.map((v, i) => (
        <div key={`${i}-${v}`} className="absolute left-0" style={{ bottom: rem(i * step) }}>
          <Chip value={v} unit={unit} size={size} />
        </div>
      ))}
    </div>
  );
}

const sum = (chips: number[]) => chips.reduce((a, b) => a + b, 0);

/** The betting step: build a bet from chips on the circle, then deal. */
export function BetView({
  q,
  unit,
  placed,
  lastUnits,
  bank,
  canSitOut,
  reserve,
  disabled,
  keyHints,
  onAdd,
  onUndo,
  onClear,
  onRebet,
  onSitOut,
  onDeal,
}: {
  q: BetQ;
  unit: number;
  placed: number[];
  lastUnits: number;
  bank?: number;
  canSitOut: boolean;
  /** keep enough behind to double */
  reserve?: boolean;
  disabled: boolean;
  keyHints: boolean;
  onAdd: (value: number) => void;
  onUndo: () => void;
  onClear: () => void;
  onRebet: () => void;
  onSitOut: () => void;
  onDeal: () => void;
}) {
  const total = sum(placed);
  const tooMuch = bank !== undefined && total > bank;
  const values = chipValues(unit);
  const kbd = (k: string) => (keyHints ? <kbd className="ml-1.5 pointer-coarse:hidden border border-ink/45 px-1 font-sans text-[0.625rem]">{k}</kbd> : null);
  const btn = "paper paper-button flex items-center px-3 py-1.5 pointer-coarse:py-2.5 text-xs";

  return (
    <div className={`flex flex-col items-center gap-4 low:gap-1 squat:grid squat:grid-cols-[auto_1fr] squat:gap-x-6 squat:gap-y-3 ${disabled ? "pointer-events-none" : ""}`}>
      <div className="flex flex-col items-center gap-2 squat:col-start-2">
        <div className="font-cut text-3xl text-white low:hidden">Place your bet</div>
        {q.hidden ? (
          <div className="paper px-3 py-1 text-sm">Use your running count</div>
        ) : (
          <div className="paper px-4 py-1 text-sm">
            {`TC ${fmtSigned(q.tc)}`}
          </div>
        )}
      </div>

      {/* Betting circle */}
      <div className="flex flex-col items-center gap-2 squat:col-start-1 squat:row-span-3 squat:row-start-1">
        <div className="cutout flex size-[clamp(4.5rem,100cqh-27rem,10rem)] items-end justify-center rounded-full pb-5">
          {placed.length > 0 && <ChipStack chips={chipsFor(total / unit, unit)} unit={unit} size={64} />}
        </div>
        {bank !== undefined && (
          <div className="paper px-2.5 py-0.5 text-center text-[0.75rem]">
            Bankroll ${bank.toLocaleString()}
            {reserve && unit * 2 <= bank && <span>, keep a double behind: bet up to ${Math.floor(bank / unit / 2) * unit}</span>}
          </div>
        )}
        <div className="h-5 text-sm tabular-nums">
          {total > 0 && (
            <span className={`paper px-2.5 py-0.5 ${tooMuch ? "text-neg" : ""}`}>
              ${total.toLocaleString()} <span className="text-ink/75">{total / unit} unit{total / unit === 1 ? "" : "s"}</span>
              {tooMuch && <span className="ml-2">more than your bankroll</span>}
            </span>
          )}
        </div>
      </div>

      {/* Chip tray */}
      <div className={`flex items-end justify-center gap-3 ${disabled ? "opacity-40" : ""}`}>
        {values.map((v, i) => (
          <button key={v} onClick={() => onAdd(v)} className="paper-button flex flex-col items-center gap-1.5" title={`Add a ${money(v)} chip (${i + 1})`}>
            <Chip value={v} unit={unit} size={56} />
            {keyHints && <kbd className="paper px-1.5 font-sans text-[0.6875rem] pointer-coarse:hidden">{i + 1}</kbd>}
          </button>
        ))}
      </div>

      <div className={`flex flex-wrap items-center justify-center gap-2 ${disabled ? "opacity-40" : ""}`}>
        <button className={btn} onClick={onUndo} disabled={placed.length === 0} title="Remove the last chip (Backspace)">
          <Undo2 size="0.8125rem" className="mr-1" /> Undo{kbd("⌫")}
        </button>
        <button className={btn} onClick={onClear} disabled={placed.length === 0}>
          Clear{kbd("X")}
        </button>
        <button className={btn} onClick={onRebet} disabled={lastUnits <= 0}>
          Rebet{lastUnits > 0 ? ` $${lastUnits * unit}` : ""}
          {kbd("R")}
        </button>
        {canSitOut && (
          <button className={btn} onClick={onSitOut}>
            Sit out{kbd("0")}
          </button>
        )}
        <button
          onClick={onDeal}
          disabled={total === 0 || tooMuch}
          className="paper paper-button flex items-center px-6 py-2 pointer-coarse:py-2.5 font-cut text-xl leading-none [--sheet:var(--color-cut-yellow)]"
        >
          Deal{kbd("↵")}
        </button>
      </div>
    </div>
  );
}
