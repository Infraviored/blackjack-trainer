import type { PlayQ } from "./engine";
import { chartHand, evsFor } from "./evDeviations";
import { upValue } from "./cards";
import type { Action, Rules } from "./strategy";

/** The stake the averages are told for: easier to picture than a share of a bet. */
export const STAKE = 10;

/** What each play on offer brings on average, in euros on a stake of `STAKE`, best first. */
export function averages(q: PlayQ, rules: Rules): { a: Action; euros: number }[] {
  const can = (a: Action) => q.allowed.includes(a);
  const hand = chartHand(q.hand, { canDouble: can("D"), canSplit: can("P"), canSurrender: can("R") });
  const at = (tc: number) => {
    const evs = evsFor(hand, upValue(q.dealer), rules, tc);
    return q.allowed.flatMap((a) => (evs[a] === undefined ? [] : [{ a, euros: evs[a]! * STAKE }])).sort((x, y) => y.euros - x.euros);
  };
  const counted = at(q.tc ?? 0);
  // A count-based play outside the practised range is marked by the chart, so the numbers must be the chart's too.
  return counted[0]?.a === q.answer ? counted : at(0);
}

export const fmtEuros = (n: number) => `${n < 0 ? "−" : "+"}${Math.abs(n).toFixed(2).replace(".", ",")} €`;
