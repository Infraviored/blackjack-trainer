"use client";

import { ChevronDown, ChevronLeft, ChevronUp } from "lucide-react";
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
      const saved = localStorage.getItem(OPEN_KEY);
      // Beside the table it's in nobody's way, so there it starts open.
      return saved ? saved === "1" : matchMedia("(min-width: 40rem) and (min-height: 30rem) and (min-aspect-ratio: 1/1)").matches;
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
const COLUMNS = "grid grid-cols-[var(--lab,4.25rem)_repeat(5,minmax(0,1fr))_0.625rem_repeat(5,minmax(0,1fr))] items-stretch";
const column = (i: number) => i + 2 + (i >= WEAK ? 1 : 0);

/** A mark for what to do when the first choice isn't possible; without one it's Hit. */
const MARK: Partial<Record<Code, string>> = { Ds: "*", Rs: "*", Rp: "†" };
const lead = (c: Code) => c[0] as Action;

function Head({ up }: { up?: number }) {
  return (
    <div className={`${COLUMNS} gap-y-0.5 text-center font-bold leading-tight`}>
      <div className="row-span-2 self-end pr-1 text-left text-[0.6875rem]">Du ↓</div>
      <div className="col-[2/span_5] row-start-1 border-b-2 border-ink text-xs">Dealer schwach</div>
      <div className="col-[8/span_5] row-start-1 border-b-2 border-ink text-xs">Dealer stark</div>
      {UPS.map((u, i) => (
        <div key={u} className={`row-start-2 text-sm tabular-nums ${u === up ? "rounded-t bg-ink text-sheet" : ""}`} style={{ gridColumnStart: column(i) }}>
          {u === 11 ? "A" : u}
        </div>
      ))}
    </div>
  );
}

function Row({ row, up, big }: { row: ChartRow; up?: number; big?: boolean }) {
  const at = up === undefined ? -1 : UPS.indexOf(up);
  return (
    <div className={`${COLUMNS} ${big ? "min-h-5 flex-1 leading-none" : "h-7"}`} data-row={row.label}>
      <div className={`col-start-1 row-start-1 flex items-center pr-1 font-bold tabular-nums ${big ? "whitespace-nowrap text-[0.9375rem]" : "text-xs leading-[0.8125rem]"} ${at >= 0 ? "bg-ink pl-1 text-sheet" : ""}`}>{row.label}</div>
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
                from === at ? "-my-0.5 border-[0.1875rem] border-ink text-sm font-black ring-2 ring-white" : `mx-px border border-ink/50 ${big ? "text-[0.9375rem]" : "text-[0.8125rem]"}`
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

/** The cell to point out: the hand on the table against the dealer's card. */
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
      <Head up={up} />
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
      <div data-head className="sticky top-0 z-10 bg-sheet">
        <Head up={hit?.up} />
      </div>
      <div className="flex flex-col gap-0.5 pt-0.5">
        {section.rows.map((r) => (
          <Row key={r.label} row={r} up={upOf(r.keys, hit)} />
        ))}
      </div>
      <Legend rows={section.rows} />
    </div>
  );
}

/** Every section at once under one set of dealer cards, as tall as the window: nothing to pick, nothing to scroll. */
function WholeChart({ sections, now, hit }: { sections: ChartSection[]; now: SectionId; hit?: Hit }) {
  return (
    <div data-scroll className="hidden min-h-0 flex-1 flex-col overflow-y-auto border-t border-ink/25 px-2 pb-1.5 pt-1 [--lab:6.25rem] wide:flex">
      <Head up={hit?.up} />
      {sections.map((s) => (
        <div key={s.id} className="flex flex-col gap-0.5" style={{ flex: `${s.rows.length} 0 auto` }}>
          <div className={`mt-1 px-1 text-sm font-bold leading-tight ${s.id === now ? "bg-ink text-sheet" : "bg-ink/10"}`}>{s.title}</div>
          {s.rows.map((r) => (
            <Row key={r.label} row={r} up={upOf(r.keys, hit)} big />
          ))}
        </div>
      ))}
      <Legend rows={sections.flatMap((s) => s.rows)} />
    </div>
  );
}

/**
 * The bar along the bottom of the session screen, and the chart that folds out above the bottom edge from it.
 * The hand on the table is always marked, and scrolled to where the chart is taller than its window.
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
  onBack,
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
  /** shows the play before; missing when there is none */
  onBack?: () => void;
  onEnd: () => void;
}) {
  const [picked, setPicked] = useState<{ at: string; tab: SectionId } | null>(null);
  const at = `${id}:${wrong}`;
  const tab = picked?.at === at ? picked.tab : sectionOf(hand, allowed);
  const key = chartKey(hand, allowed);
  const hit = key !== null ? { key, up } : undefined;

  // Where the chart is too tall for the screen, bring the marked cell into its window (and nothing else).
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cell = [...(box.current?.querySelectorAll<HTMLElement>("[data-hit]") ?? [])].find((c) => c.offsetParent);
    const el = cell?.closest("[data-scroll]");
    if (!el || !cell) return;
    const [a, b] = [cell.getBoundingClientRect(), el.getBoundingClientRect()];
    const head = [...el.querySelectorAll<HTMLElement>("[data-head]")].find((h) => h.offsetParent)?.offsetHeight ?? 0;
    el.scrollTop += Math.max(0, a.bottom - b.bottom + 4) - Math.max(0, b.top + head - a.top + 4);
  }, [id, up, key, wrong, open, tab]);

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
    <div ref={box} className={`relative z-20 shrink-0 border-t-2 border-ink bg-sheet text-ink ${open ? "wide:flex wide:w-[54%] wide:flex-col wide:border-l-2 wide:border-t-0" : ""}`}>
      <div className="flex items-stretch">
        <button onClick={onBack} disabled={!onBack} className="flex min-h-11 w-20 items-center justify-center gap-0.5 border-r border-ink/25 px-1 text-xs font-bold leading-tight disabled:opacity-35">
          <ChevronLeft size="1.125rem" className="shrink-0" /> Voriger Zug
        </button>
        <button onClick={onToggle} aria-expanded={open} aria-controls="basic-chart" className="flex min-h-11 flex-1 items-center justify-center gap-2 text-sm font-bold">
          Basic-Tabelle
          {open ? <ChevronDown size="1.125rem" /> : <ChevronUp size="1.125rem" />}
          <kbd className="border border-ink/45 px-1 font-sans text-[0.625rem] font-normal pointer-coarse:hidden">B</kbd>
        </button>
        <button onClick={onEnd} className="min-h-11 w-20 border-l border-ink/25 px-1 text-xs text-ink/75 underline underline-offset-2">
          End session
        </button>
      </div>
      {open && <WholeChart sections={basicChart(rules)} now={sectionOf(hand, allowed)} hit={hit} />}
      {open && (
        // Never so tall that the cards and buttons above it lose their room; a correction needs more of it.
        <div
          id="basic-chart"
          data-scroll
          className={`overflow-y-auto overscroll-contain border-t border-ink/25 px-2 pb-2 pt-1 wide:hidden lg:max-h-[56dvh] ${
            wrong ? "max-h-[max(8.25rem,min(52dvh,calc(100dvh-39rem)))]" : "max-h-[max(10rem,min(52dvh,calc(100dvh-32.5rem)))]"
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
