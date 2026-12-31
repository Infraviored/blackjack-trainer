import { Card, handTotal, isPair, value } from "./cards";
import type { PlayQ } from "./engine";
import { evCode } from "./evDeviations";
import type { Action, Code, Rules } from "./strategy";

/**
 * The basic strategy chart, grouped for reading: rows that play the same are one row. Every cell comes from
 * `evCode` at a neutral count, so it's the same answer the trainer marks against.
 */

export const UPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
/** How many of UPS, from the left, are the dealer's weak cards (2 to 6). */
export const WEAK = 5;

export type SectionId = "hard" | "soft" | "pairs";

export const SECTIONS: { id: SectionId; title: string }[] = [
  { id: "hard", title: "Ohne Ass" },
  { id: "soft", title: "Mit Ass" },
  { id: "pairs", title: "Paare" },
];

export interface ChartRow {
  label: string;
  /** the hands this row stands for, as in `rowKeyFor`: h5 to h19, s13 to s20, p1 to p10 */
  keys: string[];
  /** the two-card hands behind those keys */
  hands: Card[][];
  /** one code per entry in UPS */
  codes: Code[];
}

export interface ChartSection {
  id: SectionId;
  title: string;
  rows: ChartRow[];
  tips: string[];
}

const card = (n: number): Card => ({ rank: n === 1 ? "A" : n === 10 ? "T" : (String(n) as Card["rank"]), suit: "s" });

type Source = { key: string; name: string; hand: Card[] };

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** The same two-card make-ups as the full charts. */
export const SOURCES: Record<SectionId, Source[]> = {
  hard: range(5, 19).map((t) => ({ key: `h${t}`, name: String(t), hand: t <= 12 ? [card(2), card(t - 2)] : [card(10), card(t - 10)] })),
  soft: range(2, 9).map((n) => ({ key: `s${n + 11}`, name: `A,${n}`, hand: [card(1), card(n)] })),
  pairs: range(1, 10).map((n) => {
    const name = n === 1 ? "A" : String(n);
    return { key: `p${n}`, name: `${name},${name}`, hand: [card(n), card(n)] };
  }),
};

/** Joins rows with identical plays: neighbours only for totals, any rows for pairs. */
function group(id: SectionId, rules: Rules): ChartRow[] {
  const groups: { sources: Source[]; codes: Code[] }[] = [];
  for (const src of SOURCES[id]) {
    const codes = UPS.map((u) => evCode(src.hand, u, rules, 0));
    const same = (g: { codes: Code[] }) => g.codes.every((c, i) => c === codes[i]);
    const last = groups[groups.length - 1];
    const into = id === "pairs" ? groups.find(same) : last && same(last) ? last : undefined;
    if (into) into.sources.push(src);
    else groups.push({ sources: [src], codes });
  }
  return groups.map(({ sources, codes }) => {
    const first = sources[0].name;
    const end = sources[sources.length - 1];
    const label =
      id === "pairs"
        ? sources.map((s) => s.name).join(" · ")
        : end.key === "h19"
          ? `${first}+`
          : sources.length > 1
            ? `${first}–${end.name}`
            : first;
    return { label, keys: sources.map((s) => s.key), hands: sources.map((s) => s.hand), codes };
  });
}

// ---------- Rules of thumb ----------

/** A sentence, shown only if every cell it speaks about agrees with it. */
interface Tip {
  text: string;
  keys: string[];
  /** the plays allowed against upcard `up`; null when the sentence says nothing about it */
  says: (up: number) => Code[] | null;
}

const always = (...c: Code[]) => () => c;
const hard = (a: number, b: number) => range(a, b).map((t) => `h${t}`);

/** For each section, two slots; in each the first sentence that holds is shown. */
const TIPS: Record<SectionId, Tip[][]> = {
  hard: [
    [
      { text: "13–16: gegen 2–6 stehen, sonst Karte ziehen.", keys: hard(13, 16), says: (u) => (u <= 6 ? ["S"] : ["H"]) },
      { text: "13–16: gegen 2–6 stehen bleiben.", keys: hard(13, 16), says: (u) => (u <= 6 ? ["S"] : null) },
    ],
    [
      { text: "17 und mehr: immer stehen.", keys: hard(17, 19), says: always("S") },
      { text: "18 und mehr: immer stehen.", keys: hard(18, 19), says: always("S") },
    ],
  ],
  soft: [
    [{ text: "Bis A,6: nie stehen, immer Hit oder Double.", keys: ["s13", "s14", "s15", "s16", "s17"], says: always("H", "D") }],
    [
      { text: "A,8 und A,9: immer stehen.", keys: ["s19", "s20"], says: always("S") },
      { text: "A,9: immer stehen.", keys: ["s20"], says: always("S") },
    ],
  ],
  pairs: [
    [
      { text: "A,A und 8,8: immer splitten.", keys: ["p1", "p8"], says: always("P") },
      { text: "A,A und 8,8: gegen 2–9 immer splitten.", keys: ["p1", "p8"], says: (u) => (u <= 9 ? ["P"] : null) },
    ],
    [{ text: "5,5 und 10,10: nie splitten.", keys: ["p5", "p10"], says: always("H", "S", "D", "Ds", "R", "Rs") }],
  ],
};

export function holds(tip: Tip, rows: ChartRow[]): boolean {
  return tip.keys.every((key) => {
    const row = rows.find((r) => r.keys.includes(key));
    return !!row && UPS.every((u, i) => tip.says(u)?.includes(row.codes[i]) ?? true);
  });
}

const cache = new Map<string, ChartSection[]>();

export function basicChart(rules: Rules): ChartSection[] {
  const key = JSON.stringify(rules);
  let chart = cache.get(key);
  if (!chart) {
    chart = SECTIONS.map(({ id, title }) => {
      const rows = group(id, rules);
      const tips = TIPS[id].flatMap((slot) => slot.find((t) => holds(t, rows))?.text ?? []);
      return { id, title, rows, tips };
    });
    cache.set(key, chart);
  }
  return chart;
}

/** Neighbouring columns with the same code, as one bar. A bar never crosses from weak to strong upcards. */
export function bars(codes: Code[]): { code: Code; from: number; span: number }[] {
  const out: { code: Code; from: number; span: number }[] = [];
  codes.forEach((code, i) => {
    const last = out[out.length - 1];
    if (last && last.code === code && i !== WEAK) last.span++;
    else out.push({ code, from: i, span: 1 });
  });
  return out;
}

// ---------- A hand on the chart ----------

/**
 * The cards a question was asked about. On a later decision `q.hand` is the engine's own array, which grows once
 * the answer is in; the step keeps a copy from the moment of asking.
 */
export const askedHand = (q: PlayQ): Card[] => (q.step ? q.step.hands[q.step.active] : q.hand);

/** The section a hand is read in: a pair that can't be split is read by its total. */
export function sectionOf(hand: Card[], allowed: Action[]): SectionId {
  if (isPair(hand) && allowed.includes("P")) return "pairs";
  return handTotal(hand).soft ? "soft" : "hard";
}

/** The hand's row key, or none (soft 12, which only a pair of aces that can't be split makes). */
export function chartKey(hand: Card[], allowed: Action[]): string | null {
  const id = sectionOf(hand, allowed);
  if (id === "pairs") return `p${value(hand[0])}`;
  const { total, soft } = handTotal(hand);
  if (soft) return total >= 13 && total <= 20 ? `s${total}` : null;
  return `h${Math.min(19, Math.max(5, total))}`;
}

/** The play a code asks for when only `allowed` plays can be made. */
export function playFor(code: Code, allowed: Action[]): Action {
  if (code === "D") return allowed.includes("D") ? "D" : "H";
  if (code === "Ds") return allowed.includes("D") ? "D" : "S";
  if (code === "R") return allowed.includes("R") ? "R" : "H";
  if (code === "Rs") return allowed.includes("R") ? "R" : "S";
  if (code === "Rp") return allowed.includes("R") ? "R" : "P";
  return code;
}

/** The chart's code for this hand against this upcard. */
export function chartCode(rules: Rules, hand: Card[], up: number, allowed: Action[]): Code | null {
  const key = chartKey(hand, allowed);
  const row = basicChart(rules)
    .flatMap((s) => s.rows)
    .find((r) => key !== null && r.keys.includes(key));
  return row ? row.codes[UPS.indexOf(up)] : null;
}
