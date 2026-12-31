import { chartCode, playFor, sectionOf } from "./basicChart";
import { Card, handTotal, value } from "./cards";
import { chartPlay } from "./evDeviations";
import { ACTION_LABEL, Action, Allowed, Rules } from "./strategy";

/** One short German sentence or two on why a play is right, for someone who is still learning. */

interface Spot {
  hand: Card[];
  /** dealer upcard, 2..11 */
  up: number;
  answer: Action;
  /** the plays on offer */
  allowed: Action[];
  rules: Rules;
  /** true count, when the hand is being played by the count */
  tc?: number;
}

const limits = (allowed: Action[]): Allowed => ({
  canDouble: allowed.includes("D"),
  canSplit: allowed.includes("P"),
  canSurrender: allowed.includes("R"),
});

/** The reason the chart's play is right. Only ever called when `answer` is the chart's play for this hand. */
function chartReason({ hand, up, answer, allowed, rules }: Spot): string {
  const { total, soft } = handTotal(hand);
  const section = sectionOf(hand, allowed);
  const weak = up <= 6;
  const card = up === 11 ? "ein Ass" : `eine ${up}`;
  const name = soft ? `Soft ${total}` : String(total);
  const pair = section === "pairs" ? value(hand[0]) : null;

  if (answer === "P") {
    if (pair === 1) return "Jedes Ass ist ein sehr guter Start. Zusammen wären die beiden nur Soft 12.";
    if (pair === 8) return "16 ist eine sehr schlechte Hand. Zwei Hände, die mit je einer 8 beginnen, sind viel besser.";
    return weak
      ? `Der Dealer ist mit ${card.replace("eine", "einer").replace("ein Ass", "einem Ass")} schwach. Mach aus der Hand zwei, das bringt im Schnitt mehr als eine ${name}.`
      : `Zwei Hände, die mit je einer ${pair} beginnen, sind gegen ${card} im Schnitt besser als eine ${name}.`;
  }
  if (answer === "R") {
    const bj = rules.enhc && up >= 10 ? " Nur bei einem Blackjack des Dealers ist der ganze Einsatz weg." : "";
    return `Gegen ${card} verliert diese ${name} so oft, dass Aufgeben billiger ist: Du bekommst den halben Einsatz zurück.${bj}`;
  }
  if (answer === "D") {
    const once = "Verdopple, du bekommst genau eine Karte.";
    if (pair === 5) return `Zwei 5er sind zusammen 10, ein guter Start: nicht trennen. ${once}`;
    if (soft) return `Mit dem Ass kann dich eine Karte nicht über 21 bringen, und gegen ${card} lohnt sich mehr Einsatz. ${once}`;
    return `Mit ${total} gegen ${card} stehst du gut da: Jetzt lohnt sich mehr Einsatz. ${once}`;
  }
  if (answer === "S") {
    if (pair === 10) return "20 ist eine der stärksten Hände. Trenne sie nie.";
    if (section === "pairs") return `${total} ist gegen ${card} als eine Hand besser als getrennt. Bleib stehen.`;
    if (soft) return total >= 19 ? `${name} ist schon stark. Eine weitere Karte macht sie selten besser.` : `18 reicht gegen ${card}: Weiterziehen bringt im Schnitt weniger.`;
    if (total >= 17) return `Mit ${total} bringen dich die meisten Karten über 21. Bleib stehen.`;
    if (weak && total >= 12) return `Der Dealer zeigt ${card} und überkauft sich damit oft. Riskiere nicht, selbst zuerst über 21 zu kommen.`;
    return `Mit diesen Karten ist Stehen gegen ${card} etwas besser als Ziehen.`;
  }
  // Hit
  const keep = section === "pairs" ? (pair === 5 ? "Zwei 5er sind zusammen 10, ein guter Start: nicht trennen. " : "Nicht trennen. ") : "";
  if (soft) {
    const no = "Mit dem Ass kann dich die nächste Karte nicht über 21 bringen.";
    if (total >= 18) return `${keep}18 reicht gegen ${card} meist nicht. ${no}`;
    return `${keep}${name} ist noch keine gute Hand. ${no}`;
  }
  if (total <= 11) return `${keep}Mit ${total} kannst du dich nicht überkaufen. Eine Karte kann nur helfen.`;
  if (weak) return `${keep}Gegen ${card} überkauft sich der Dealer nicht oft genug, um mit ${total} stehen zu bleiben.`;
  if (total >= 17) return `${keep}Gegen ${card} ist Ziehen hier etwas besser als Stehen.`;
  return `${keep}Gegen ${card} kommt der Dealer meist auf 17 oder mehr. Mit ${total} reicht Stehenbleiben dann nur, wenn er sich überkauft.`;
}

export function reason(spot: Spot): string {
  const { hand, up, answer, allowed, rules, tc } = spot;
  const code = chartCode(rules, hand, up, allowed);
  const cell = code && playFor(code, allowed);
  if (cell && cell !== answer) {
    // Not what the chart says: either these particular cards, or the count.
    if (chartPlay(hand, up, rules, limits(allowed)) === answer)
      return `Ausnahme: Bei genau diesen Karten ist ${ACTION_LABEL[answer]} etwas besser als ${ACTION_LABEL[cell]} aus der Tabelle.`;
    const count = tc !== undefined ? ` (TC ${tc > 0 ? "+" : ""}${tc})` : "";
    return `Wegen des Zählstands${count} ist hier ${ACTION_LABEL[answer]} besser. Ohne Zählen wäre es ${ACTION_LABEL[cell]}.`;
  }
  const text = chartReason(spot);
  // The chart's first choice isn't on offer, so this is its fallback.
  const first = code === "D" || code === "Ds" ? "D" : code === "R" || code === "Rs" || code === "Rp" ? "R" : null;
  return first && first !== answer ? `${ACTION_LABEL[first]} geht hier nicht. ${text}` : text;
}
