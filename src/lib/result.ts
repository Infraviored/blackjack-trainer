import { handTotal } from "./cards";
import type { Outcome } from "./engine";

export type Ending = "win" | "loss" | "push";

const WORD: Record<Ending, string> = { win: "Gewonnen", loss: "Verloren", push: "Unentschieden" };
const endingOf = (n: number): Ending => (n > 0 ? "win" : n < 0 ? "loss" : "push");

/** How a round ended, in one line: "Gewonnen" and "Du 19, Dealer überkauft (24)". */
export function resultLine(o: Outcome): { ending: Ending; word: string; detail: string } {
  const ending = endingOf(o.net);
  const word = WORD[ending];
  const dealer = handTotal(o.dealer).total;
  const theirs = dealer > 21 ? `Dealer überkauft (${dealer})` : `Dealer ${dealer}`;
  if (o.hands.length > 1) {
    return { ending, word, detail: `${o.hands.map((h, i) => `Hand ${i + 1} ${WORD[endingOf(h.result)].toLowerCase()}`).join(", ")}. ${theirs}` };
  }
  const [h] = o.hands;
  const mine = handTotal(h.cards).total;
  if (h.note === "Surrendered") return { ending, word: "Aufgegeben", detail: "Der halbe Einsatz kommt zurück." };
  if (h.note === "Too slow") return { ending, word, detail: "Zu langsam." };
  if (h.note === "Push, both blackjack") return { ending, word, detail: "Beide haben Blackjack." };
  if (h.note === "Dealer blackjack") return { ending, word, detail: `Du ${mine}, Dealer hat Blackjack` };
  if (h.note.startsWith("Blackjack pays")) return { ending, word, detail: "Du hast Blackjack." };
  if (mine > 21) return { ending, word, detail: `Du hast dich überkauft (${mine})` };
  return { ending, word, detail: `Du ${mine}, ${theirs}` };
}
