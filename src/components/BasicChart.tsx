"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChartRow, ChartSection, SectionId, UPS, WEAK, bars, basicChart, chartKey, sectionOf } from "@/lib/basicChart";
import { PLAY_COLOR } from "@/lib/palette";
import { ACTION_LABEL, Action, Code, Rules } from "@/lib/strategy";
import type { Card } from "@/lib/cards";

const OPEN_KEY = "bj-basic-chart-open";

/** Whether the chart is folded out, remembered on this device. */
export function useChartOpen() {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(OPEN_KEY, open ? "0" : "1");
    } catch {}
  };
  return [open, toggle] as const;
}

/** Label column, five weak upcards, a gap, five strong ones. */
const COLUMNS = "grid grid-cols-[4.25rem_repeat(5,minmax(0,1fr))_0.625rem_repeat(5,minmax(0,1fr))] items-stretch";
const column = (i: number) => i + 2 + (i >= WEAK ? 1 : 0);

/** A mark for what to do when the first choice isn't possible; without one it's Hit. */
const MARK: Partial<Record<Code, string>> = { Ds: "*", Rs: "*", Rp: "†" };
const lead = (c: Code) => c[0] as Action;

function Head() {
  return (
    <div className={`${COLUMNS} gap-y-0.5 text-center font-bold leading-tight`}>
      <div className="row-span-2 self-end pr-1 text-left text-[0.6875rem]">Du ↓</div>
      <div className="col-[2/span_5] row-start-1 border-b-2 border-ink text-xs">Dealer schwach</div>
      <div className="col-[8/span_5] row-start-1 border-b-2 border-ink text-xs">Dealer stark</div>
      {UPS.map((u, i) => (
        <div key={u} className="row-start-2 text-sm tabular-nums" style={{ gridColumnStart: column(i) }}>
          {u === 11 ? "A" : u}
        </div>
      ))}
    </div>
  );
}

function Row({ row, up }: { row: ChartRow; up?: number }) {
  const at = up === undefined ? -1 : UPS.indexOf(up);
  return (
    <div className={`${COLUMNS} h-7`} data-row={row.label}>
      <div className={`col-start-1 row-start-1 flex items-center pr-1 text-xs font-bold leading-[0.8125rem] tabular-nums ${at >= 0 ? "bg-ink pl-1 text-sheet" : ""}`}>{row.label}</div>
      {/* A marked cell is cut out of its bar, so no word ends up under the frame. */}
      {bars(row.codes)
        .flatMap(({ code, from, span }) =>
          at < from || at >= from + span
            ? [{ code, from, span }]
            : [
                { code, from, span: at - from },
                { code, from: at, span: 1 },
                { code, from: at + 1, span: from + span - at - 1 },
              ].filter((b) => b.span > 0),
        )
        .map(({ code, from, span }) => {
          const word = ACTION_LABEL[lead(code)];
          const fits = span >= (word.length > 6 ? 3 : 2);
          return (
            <div
              key={from}
              data-hit={from === at ? up : undefined}
              className={`row-start-1 flex items-center justify-center overflow-hidden rounded-[0.25rem] font-bold ${
                from === at ? "-my-0.5 border-[0.1875rem] border-ink text-sm font-black ring-2 ring-white" : "mx-px border border-ink/50 text-[0.8125rem]"
              } ${PLAY_COLOR[lead(code)]}`}
              style={{ gridColumn: `${column(from)} / span ${span}` }}
            >
              {fits ? word : lead(code)}
              {MARK[code]}
            </div>
          );
        })}
    </div>
  );
}

/** One line on what the marks mean, for the marks that are in sight. */
function Legend({ rows }: { rows: ChartRow[] }) {
  const codes = new Set(rows.flatMap((r) => r.codes));
  const plain = [codes.has("D") && "Double", codes.has("R") && "Surrender"].filter(Boolean);
  const parts = [
    plain.length ? `${plain.join("/")} geht nicht? Dann Hit.` : "",
    codes.has("Ds") || codes.has("Rs") ? "* geht nicht? Dann Stand." : "",
    codes.has("Rp") ? "† geht nicht? Dann Split." : "",
  ].filter(Boolean);
  const letters = [...new Set([...codes].map(lead))].map((a) => `${a} = ${ACTION_LABEL[a]}`);
  return (
    <div className="pt-1 text-[0.6875rem] leading-tight">
      <div>{letters.join(" · ")}</div>
      {parts.length > 0 && <div>{parts.join(" ")}</div>}
    </div>
  );
}

const upOf = (keys: string[], hit?: Hit) => (hit && keys.includes(hit.key) ? hit.up : undefined);

/** A cell to point out, after a wrong play. */
interface Hit {
  key: string;
  up: number;
}

/** The one row of a hand, with the dealer's column marked: what goes under a correction. */
export function ChartStrip({ rules, hand, up, allowed }: { rules: Rules; hand: Card[]; up: number; allowed: Action[] }) {
  const key = chartKey(hand, allowed);
  const row = basicChart(rules)
    .flatMap((s) => s.rows)
    .find((r) => key !== null && r.keys.includes(key));
  if (!row) return null;
  return (
    <div className="w-full text-left" data-testid="chart-strip">
      <Head />
      <Row row={row} up={up} />
      <Legend rows={[row]} />
    </div>
  );
}

function Section({ section, hit, tips }: { section: ChartSection; hit?: Hit; tips: boolean }) {
  return (
    <div className="mx-auto w-full max-w-md">
      <div className="hidden pb-1 text-center text-base font-bold lg:block">{section.title}</div>
      {tips && section.tips.length > 0 && (
        <ul className="pb-1 text-xs leading-snug">
          {section.tips.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      <Head />
      <div className="flex flex-col gap-0.5 pt-0.5">
        {section.rows.map((r) => (
          <Row key={r.label} row={r} up={upOf(r.keys, hit)} />
        ))}
      </div>
      <Legend rows={section.rows} />
    </div>
  );
}

/**
 * The bar along the bottom of the session screen, and the chart that folds out above the bottom edge from it.
 * Nothing on the chart points at the hand being decided; only `wrong`, set afterwards, marks a cell.
 */
export function ChartDock({
  rules,
  id,
  hand,
  up,
  allowed,
  wrong,
  open,
  onToggle,
  keys,
  onEnd,
}: {
  rules: Rules;
  /** the question, so each new hand picks its own tab */
  id: number;
  hand: Card[];
  up: number;
  allowed: Action[];
  wrong: boolean;
  open: boolean;
  onToggle: () => void;
  /** whether the keyboard shortcut is live (no dialog on top) */
  keys: boolean;
  onEnd: () => void;
}) {
  const [picked, setPicked] = useState<{ at: string; tab: SectionId } | null>(null);
  const at = `${id}:${wrong}`;
  const tab = picked?.at === at ? picked.tab : sectionOf(hand, allowed);
  const key = chartKey(hand, allowed);
  const hit = wrong && key !== null ? { key, up } : undefined;

  // Where the chart is too tall for the screen, bring the marked cell into its window (and nothing else).
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const cell = [...(el?.querySelectorAll<HTMLElement>("[data-hit]") ?? [])].find((c) => c.offsetParent);
    if (!el || !cell) return;
    const [a, b] = [cell.getBoundingClientRect(), el.getBoundingClientRect()];
    el.scrollTop += Math.max(0, a.bottom - b.bottom + 4) - Math.max(0, b.top - a.top + 4);
  }, [wrong, open, tab]);

  useEffect(() => {
    if (!keys) return;
    const onKey = (e: KeyboardEvent) => {
      const t = (e.target as HTMLElement).tagName;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || t === "INPUT" || t === "SELECT") return;
      if (e.key === "b" || e.key === "B") onToggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="relative z-20 shrink-0 border-t-2 border-ink bg-sheet text-ink">
      <div className="flex items-stretch">
        <button onClick={onToggle} aria-expanded={open} aria-controls="basic-chart" className="flex min-h-11 flex-1 items-center justify-center gap-2 pl-20 text-sm font-bold">
          Basic-Tabelle
          {open ? <ChevronDown size="1.125rem" /> : <ChevronUp size="1.125rem" />}
          <kbd className="border border-ink/45 px-1 font-sans text-[0.625rem] font-normal pointer-coarse:hidden">B</kbd>
        </button>
        <button onClick={onEnd} className="min-h-11 w-20 border-l border-ink/25 px-1 text-xs text-ink/75 underline underline-offset-2">
          End session
        </button>
      </div>
      {open && (
        // Never so tall that the cards and buttons above it lose their room; a correction needs more of it.
        <div
          id="basic-chart"
          ref={box}
          className={`overflow-y-auto overscroll-contain border-t border-ink/25 px-2 pb-2 pt-1 lg:max-h-[56dvh] ${
            wrong ? "max-h-[max(11rem,min(52dvh,calc(100dvh-35rem)))]" : "max-h-[max(12rem,min(52dvh,calc(100dvh-29.5rem)))]"
          }`}
        >
          {/* A correction has picked the tab already, and needs the room. */}
          <div role="tablist" className={`gap-1 pb-1 lg:hidden ${wrong ? "hidden" : "flex"}`}>
            {basicChart(rules).map((s) => (
              <button
                key={s.id}
                role="tab"
                aria-selected={tab === s.id}
                onClick={() => setPicked({ at, tab: s.id })}
                className={`min-h-9 flex-1 rounded border-2 border-ink text-sm font-bold ${tab === s.id ? "bg-ink text-sheet" : ""}`}
              >
                {s.title}
              </button>
            ))}
          </div>
          <div className="lg:grid lg:grid-cols-3 lg:items-start lg:gap-6 lg:px-3">
            {basicChart(rules).map((s) => (
              <div key={s.id} role="tabpanel" className={tab === s.id ? "" : "hidden lg:block"}>
                <Section section={s} hit={hit} tips={!wrong} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
