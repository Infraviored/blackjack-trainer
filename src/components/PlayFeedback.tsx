"use client";

import { Check } from "lucide-react";
import { useEffect, useRef } from "react";
import { askedHand } from "@/lib/basicChart";
import { reason } from "@/lib/reason";
import { resultLine } from "@/lib/result";
import type { Outcome, PlayQ } from "@/lib/engine";
import { upValue } from "@/lib/cards";
import { ACTION_LABEL, Action, Rules } from "@/lib/strategy";
import { ChartStrip } from "./BasicChart";

/** What a play decision gets back: a small "Richtig", or a correction that waits to be read. */
export function PlayFeedback({
  q,
  rules,
  ok,
  given,
  money,
  outcome,
  chartOpen,
  onHold,
  onNext,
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
  /** stops the table from moving on by itself */
  onHold: () => void;
  onNext: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  // This stands where the buttons were, so a second tap in a row must not skip it.
  const since = useRef(0);
  useEffect(() => {
    since.current = performance.now();
  }, []);
  const next = () => {
    if (performance.now() - since.current > 400) onNext();
  };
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
      <div className="text-lg font-black leading-tight">
        <span className="text-neg">{given ? `Falsch: ${ACTION_LABEL[given]}.` : "Zeit abgelaufen."}</span> <span className="whitespace-nowrap text-pos">Richtig: {ACTION_LABEL[q.answer]}.</span>
      </div>
      <p className="text-sm leading-snug">{reason({ hand, up, answer: q.answer, allowed: q.allowed, rules, tc: q.tc })}</p>
      {!chartOpen && <ChartStrip rules={rules} hand={hand} up={up} allowed={q.allowed} />}
      {end && (
        <div className="text-sm leading-tight text-ink/75">
          Runde: {end.word}{money ? ` ${money}` : ""}. {end.detail}
        </div>
      )}
      <button onClick={next} className={`${chartOpen ? "min-h-11" : "min-h-12"} w-full rounded border-2 border-ink bg-ink text-lg font-bold text-sheet`}>
        Weiter <kbd className="ml-1 border border-sheet/60 px-1 font-sans text-xs font-normal pointer-coarse:hidden">Space</kbd>
      </button>
    </div>
  );
}
