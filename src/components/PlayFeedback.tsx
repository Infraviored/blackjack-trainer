"use client";

import { Check } from "lucide-react";
import { useEffect, useRef } from "react";
import { askedHand } from "@/lib/basicChart";
import { reason } from "@/lib/reason";
import type { PlayQ } from "@/lib/engine";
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
  chartOpen: boolean;
  /** stops the table from moving on by itself */
  onHold: () => void;
  onNext: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ok) return;
    onHold();
  }, [ok, onHold]);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: "nearest" });
  }, [chartOpen]);

  const up = upValue(q.dealer);
  const hand = askedHand(q);
  if (ok) {
    const close = given && given !== q.answer;
    return (
      <div role="status" className="flex items-center gap-2 rounded border-2 border-ink bg-sheet px-3 py-0.5 text-sm font-bold">
        <span className="flex items-center gap-1 text-pos">
          <Check size="1rem" strokeWidth={3} /> Richtig
        </span>
        {close && <span className="font-normal">knapp: {ACTION_LABEL[q.answer]} ist minimal besser</span>}
        {money && <span className="font-normal">{money}</span>}
      </div>
    );
  }
  return (
    <div ref={panel} role="alert" data-testid="correction" className="flex w-full max-w-md flex-col items-center gap-1.5 rounded-lg border-4 border-neg bg-sheet px-2 py-2 text-center">
      <div className="text-lg font-black leading-tight">
        <span className="text-neg">{given ? `Falsch: ${ACTION_LABEL[given]}.` : "Zeit abgelaufen."}</span> <span className="whitespace-nowrap text-pos">Richtig: {ACTION_LABEL[q.answer]}.</span>
      </div>
      <p className="text-sm leading-snug">{reason({ hand, up, answer: q.answer, allowed: q.allowed, rules, tc: q.tc })}</p>
      {!chartOpen && <ChartStrip rules={rules} hand={hand} up={up} allowed={q.allowed} />}
      <button onClick={onNext} className={`${chartOpen ? "min-h-11" : "min-h-12"} w-full rounded border-2 border-ink bg-ink text-lg font-bold text-sheet`}>
        Weiter <kbd className="ml-1 border border-sheet/60 px-1 font-sans text-xs font-normal pointer-coarse:hidden">Space</kbd>
      </button>
      {money && <div className="text-xs text-ink/75">Diese Runde: {money} (das Ergebnis ändert nichts am Fehler)</div>}
    </div>
  );
}
