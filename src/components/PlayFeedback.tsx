"use client";

import { Check, RotateCcw } from "lucide-react";
import { useEffect, useRef } from "react";
import { STAKE, averages, fmtEuros } from "@/lib/averages";
import { askedHand } from "@/lib/basicChart";
import { reason } from "@/lib/reason";
import { resultLine } from "@/lib/result";
import type { Outcome, PlayQ } from "@/lib/engine";
import { upValue } from "@/lib/cards";
import { ACTION_LABEL, Action, Rules } from "@/lib/strategy";
import { ChartStrip } from "./BasicChart";

/** What every play on offer brings on average, so the right one is a comparison and not just a rule. */
function Averages({ q, rules, given }: { q: PlayQ; rules: Rules; given: Action | null }) {
  const plays = averages(q, rules);
  if (plays.length < 2) return null;
  return (
    <div data-testid="averages" className="w-full">
      <div className="text-xs leading-tight text-ink/75">
        Im Schnitt bei {STAKE} € Einsatz{plays[0].euros < 0 ? " (hier verliert jeder Zug)" : ""}:
      </div>
      <div className="flex gap-1 pt-1">
        {plays.map(({ a, euros }) => (
          <div key={a} className={`min-w-0 flex-1 rounded border-2 px-0.5 py-0.5 leading-tight ${a === q.answer ? "border-pos" : a === given ? "border-neg" : "border-ink/25"}`}>
            <div className="truncate text-xs">{ACTION_LABEL[a]}</div>
            <div className="whitespace-nowrap text-sm font-bold tabular-nums">{fmtEuros(euros)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** What a play decision gets back: a small "Richtig", or a correction that waits to be read. */
export function PlayFeedback({
  q,
  rules,
  ok,
  given,
  money,
  outcome,
  chartOpen,
  look,
  onHold,
  onNext,
  onAgain,
}: {
  q: PlayQ;
  rules: Rules;
  ok: boolean;
  /** what was pressed; null when time ran out */
  given: Action | null;
  /** bankroll mode: what the round paid, already formatted */
  money?: string;
  /** how the round ended; missing while the hand goes on */
  outcome?: Outcome;
  chartOpen: boolean;
  /** an earlier play being looked at, or one just played again for practice; missing for the live game */
  look?: "seen" | "practice";
  /** stops the table from moving on by itself */
  onHold: () => void;
  onNext: () => void;
  /** puts the same decision on the table again */
  onAgain: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  // This stands where the buttons were, so a second tap in a row must not skip it.
  const since = useRef(0);
  useEffect(() => {
    since.current = performance.now();
  }, []);
  const settled = (go: () => void) => () => {
    if (performance.now() - since.current > 400) go();
  };
  const next = settled(onNext);
  useEffect(() => {
    if (ok) return;
    onHold();
  }, [ok, onHold]);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: "nearest" });
  }, [chartOpen]);

  const up = upValue(q.dealer);
  const hand = askedHand(q);
  const end = outcome && resultLine(outcome);
  const buttons = (
    <div className="flex w-full gap-2">
      <button onClick={settled(onAgain)} className={`${chartOpen ? "min-h-11" : "min-h-12"} flex flex-1 items-center justify-center gap-1.5 rounded border-2 border-ink px-1 text-base font-bold leading-tight`}>
        <RotateCcw size="1.125rem" className="shrink-0" /> Nochmal
      </button>
      <button onClick={next} className={`${chartOpen ? "min-h-11" : "min-h-12"} flex-1 rounded border-2 border-ink bg-ink text-lg font-bold text-sheet`}>
        {look ? "Zum Spiel" : "Weiter"} <kbd className="ml-1 border border-sheet/60 px-1 font-sans text-xs font-normal pointer-coarse:hidden">Space</kbd>
      </button>
    </div>
  );
  const title = look && <div className="text-xs font-bold text-ink/75">{look === "seen" ? "Voriger Zug" : "Übung, zählt nicht"}</div>;
  if (ok && look) {
    return (
      <div ref={panel} role="status" data-testid="right-again" className="flex min-h-44 w-full max-w-md flex-col items-center justify-between gap-1.5 rounded-lg border-4 border-pos bg-sheet px-2 py-2 text-center">
        {title}
        <div className="flex items-center gap-1.5 text-lg font-black leading-tight text-pos">
          <Check size="1.25rem" strokeWidth={3.5} /> Richtig{given ? `: ${ACTION_LABEL[given]}` : ""}
        </div>
        <p className="text-sm leading-snug">
          {given && given !== q.answer ? `Knapp: ${ACTION_LABEL[q.answer]} ist minimal besser. ` : ""}
          {reason({ hand, up, answer: q.answer, allowed: q.allowed, rules, tc: q.tc })}
        </p>
        <Averages q={q} rules={rules} given={given} />
        {end && (
          <div className="text-sm leading-tight text-ink/75">
            Runde: {end.word}{money ? ` ${money}` : ""}. {end.detail}
          </div>
        )}
        {buttons}
      </div>
    );
  }
  if (ok) {
    const close = given && given !== q.answer;
    return (
      <button
        type="button"
        role="status"
        data-testid="right"
        onClick={next}
        className="flex min-h-44 w-full max-w-md flex-col items-center justify-center gap-1 rounded-lg border-4 border-pos bg-sheet px-3 py-2 text-center"
      >
        <span className="flex items-center gap-1.5 text-2xl font-black leading-tight text-pos">
          <Check size="1.625rem" strokeWidth={3.5} /> Richtig{given ? `: ${ACTION_LABEL[given]}` : ""}
        </span>
        {close && <span className="text-sm">knapp: {ACTION_LABEL[q.answer]} ist minimal besser</span>}
        {end && (
          <>
            <span className="pt-1 text-xl font-bold leading-tight">
              {end.word} {money}
            </span>
            <span className="text-base leading-tight">{end.detail}</span>
          </>
        )}
      </button>
    );
  }
  return (
    <div ref={panel} role="alert" data-testid="correction" className="flex min-h-44 w-full max-w-md flex-col items-center justify-between gap-1.5 rounded-lg border-4 border-neg bg-sheet px-2 py-2 text-center">
      {title}
      <div className="text-lg font-black leading-tight">
        <span className="text-neg">{given ? `Falsch: ${ACTION_LABEL[given]}.` : "Zeit abgelaufen."}</span> <span className="whitespace-nowrap text-pos">Richtig: {ACTION_LABEL[q.answer]}.</span>
      </div>
      <p className="text-sm leading-snug">{reason({ hand, up, answer: q.answer, allowed: q.allowed, rules, tc: q.tc })}</p>
      <Averages q={q} rules={rules} given={given} />
      {!chartOpen && <ChartStrip rules={rules} hand={hand} up={up} allowed={q.allowed} />}
      {end && (
        <div className="text-sm leading-tight text-ink/75">
          Runde: {end.word}{money ? ` ${money}` : ""}. {end.detail}
        </div>
      )}
      {buttons}
    </div>
  );
}
