"use client";

import { ReactNode, RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Answer, Category, Engine, NumberQ, Outcome, PlayQ, PlaySteps, Question, Recall, RecallQ, checkAnswer, fmtDecks, fmtRecall, fmtSigned } from "@/lib/engine";
import { sfx } from "@/lib/sound";
import { music } from "@/lib/music";
import {
  BET_PRESETS,
  CATEGORY_LABEL,
  EXERCISES,
  HAND_TYPES,
  TRAIN_ASPECTS,
  PRESETS,
  SessionRecord,
  Settings,
  chipValues,
  decksOf,
  matchBetPreset,
  fmtEdge,
  heard,
  houseEdge,
  matchPreset,
  ruleTags,
  rulesOf,
  clearHistory,
  loadHistory,
  loadSettings,
  saveHistory,
  saveSettings,
  scoringOf,
  toggleMute,
  DEFAULT_SETTINGS,
} from "@/lib/settings";
import { ACTION_LABEL, Action } from "@/lib/strategy";
import { Card, handTotal, upValue } from "@/lib/cards";
import {
  BarChart3,
  ChevronDown,
  CornerDownLeft,
  Pause,
  Play,
  RotateCcw,
  Settings as SettingsIcon,
  TableProperties,
  Volume2,
  VolumeX,
} from "lucide-react";
import { actionSheet, feltVars, playVars } from "@/lib/palette";
import { MistakeRecord, assessMistake, fmtUnits } from "@/lib/review";
import { StatsView } from "./StatsView";
import { CreditsView } from "./CreditsView";
import { MistakeTable } from "./MistakeTable";
import { TimeLimit } from "./TimeLimit";
import { ChartsPanel } from "./ChartsPanel";
import { FrameGraph } from "./FrameGraph";
import { CardLookContext, PlayingCard, cardEdges } from "./PlayingCard";
import { BetView, ChipStack, chipsFor } from "./Chips";
import { DrillPage } from "./DrillPage";
import { LimitRow, OptionGrid, OptionRow, SessionRow, SystemRow } from "./homeRows";
import { SettingsPanel } from "./SettingsPanel";
import { ScaleConfirm } from "./ScaleConfirm";
import { UpdateNotice } from "./UpdateNotice";
import { FreshPage } from "./FreshPage";
import { Chip, Segmented, picked } from "./controls";
import { ChartDock, useChartOpen } from "./BasicChart";
import { askedHand } from "@/lib/basicChart";
import { PlayFeedback } from "./PlayFeedback";

type Status = "home" | "running" | "paused" | "done" | "stats" | "credits";
type Phase = "flash" | "answer" | "feedback";

interface Stats {
  score: number;
  /** bankroll mode: dollars */
  bank: number;
  /** bankroll mode: current wager in units */
  units: number;
  correct: number;
  total: number;
  streak: number;
  bestStreak: number;
  byCat: Partial<Record<Category, { c: number; t: number }>>;
  mistakes: MistakeRecord[];
  times: number[];
  /** EV given up on wrong decisions, in units */
  evLost: number;
  /** play / insurance decisions */
  decisions: number;
}

const emptyStats = (bank = 0): Stats => ({ score: 0, bank, units: 1, correct: 0, total: 0, streak: 0, bestStreak: 0, byCat: {}, mistakes: [], times: [], evLost: 0, decisions: 0 });

const CAT_LABEL = CATEGORY_LABEL as Record<Category, string>;

const dollars = (n: number) => {
  const a = Math.round(Math.abs(n) * 100) / 100;
  return `$${a.toLocaleString(undefined, { minimumFractionDigits: Number.isInteger(a) ? 0 : 2, maximumFractionDigits: 2 })}`;
};
const fmtMoney = (n: number, signed = false) => {
  const v = dollars(n);
  if (!signed) return n < 0 ? `−${v}` : v;
  return n > 0 ? `+${v}` : n < 0 ? `−${v}` : "$0";
};

/** How long quick add shows the count to remember. */
const COUNT_MS = 1600;
/** How long a round you're sitting out stays on the table. */
const SIT_OUT_MS = 5000;

/** A plain button, and the one that carries on. */
const BUTTON = "paper paper-button px-5 py-2.5 text-sm";
const BUTTON_MAIN = "paper paper-button px-7 py-2.5 font-cut text-2xl leading-none [--sheet:var(--color-cut-yellow)]";

const ACTION_KEYS: Record<Action, string> = { H: "H", S: "S", D: "D", P: "P", R: "R" };

const fmtTime = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

function handValueLabel(cards: Card[]) {
  const { total, soft } = handTotal(cards);
  if (total > 21) return `Bust (${total})`;
  return soft && total < 21 ? `soft ${total}` : String(total);
}

const sentence = (x: string) => x[0].toUpperCase() + x.slice(1);

function answerLabel(q: Question, a: Answer | null): string {
  if (a === null) return "No answer";
  if (q.kind === "play") return ACTION_LABEL[a as Action];
  if (q.kind === "insurance") return a ? "Insure" : "No insurance";
  if (q.kind === "bet") return a === 0 ? "Sit out" : `${a} units`;
  if (q.kind === "recall") return sentence(fmtRecall(a as Recall));
  if (q.tray) return `${fmtDecks(a as number)} decks`;
  const [x, y] = Array.isArray(a) ? a : [a as number];
  return y === undefined ? fmtSigned(x) : `${fmtSigned(x)} / TC ${fmtSigned(y)}`;
}

function correctLabel(q: Question): string {
  if (q.kind === "play") return ACTION_LABEL[q.answer];
  if (q.kind === "insurance") return q.answer ? "Insure" : "No insurance";
  if (q.kind === "bet") return q.answer === 0 ? "Sit out" : `${q.answer} units`;
  if (q.kind === "recall") return sentence(fmtRecall(q.answer));
  if (q.tray) return `${fmtDecks(q.answer)} decks`;
  return q.second ? `${fmtSigned(q.answer)} / TC ${fmtSigned(q.second.answer)}` : fmtSigned(q.answer);
}

export default function Trainer() {
  const [saved, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  // Settings added since these were loaded (the app updates in place while it's being worked on) get their defaults.
  const settings = useMemo<Settings>(() => ({ ...DEFAULT_SETTINGS, ...saved }), [saved]);
  const [loaded, setLoaded] = useState(false);
  const [history, setHistory] = useState<SessionRecord[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  // A UI scale being tried out. It isn't saved until it's confirmed.
  const [trialScale, setTrialScale] = useState<number | null>(null);
  const [showCharts, setShowCharts] = useState(false);
  const [showBetPicker, setShowBetPicker] = useState(false);
  const [chartOpen, toggleChart] = useChartOpen();

  const [status, setStatus] = useState<Status>("home");
  const [phase, setPhase] = useState<Phase>("answer");
  const [q, setQ] = useState<Question | null>(null);
  // Discard tray for the current round (kept through later decisions in the same hand).
  const [discards, setDiscards] = useState<Question["discards"] | null>(null);
  const [stats, setStats] = useState<Stats>(emptyStats);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    given: string;
    timeout: boolean;
    points: number;
    money?: number;
    outcome?: Outcome;
    /** a dealt-out round with no decision (count-only training) */
    watch?: boolean;
    /** a round the player has wonged out of */
    satOut?: boolean;
    /** accepted as a close call rather than the best play */
    close?: string;
  } | null>(
    null,
  );
  // Every play decision of this session as it was marked, and the one being looked at or played again.
  // The live game waits underneath, untouched.
  const [past, setPast] = useState<{ q: PlayQ; ok: boolean; given: Action | null; money?: number; outcome?: Outcome }[]>([]);
  const [look, setLook] = useState<{ at: number; mode: "seen" | "again" | "practice"; given: Action | null } | null>(null);
  const lookStart = useRef(0);
  const [flashIdx, setFlashIdx] = useState(0);
  const [inputs, setInputs] = useState<[string, string]>(["", ""]);
  /** chips (in dollars) placed on the betting circle for the current bet */
  const [placed, setPlaced] = useState<number[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [decisionLeft, setDecisionLeft] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statsInitial, setStatsInitial] = useState<number | undefined>(undefined);
  const [lastSession, setLastSession] = useState<number | undefined>(undefined);

  const engine = useRef<Engine | null>(null);
  const sessionStart = useRef(0);
  const qStart = useRef(0);
  const pausedAt = useRef(0);
  const endAt = useRef(0);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const input1 = useRef<HTMLInputElement>(null);
  const input2 = useRef<HTMLInputElement>(null);
  const nextQuestionRef = useRef<() => void>(() => {});
  const watchRef = useRef<(q: Question) => void>(() => {});
  // Playing a hand through: the hand in progress and its next decision.
  const stepsRef = useRef<PlaySteps | null>(null);
  const pendingRef = useRef<PlayQ | null>(null);
  const statsRef = useRef(stats);
  const tickRef = useRef<() => void>(() => {});

  // ---- persistence ----
  // Loaded after mount so the static export hydrates cleanly.
  useEffect(() => {
    const saved = loadSettings();
    // Set this now, so the first paint is already at the right size.
    document.documentElement.style.setProperty("--ui-scale", String(saved.uiScale));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSettings(saved);
    setHistory(loadHistory());
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) saveSettings(settings);
    engine.current?.update(settings);
    const on = heard(settings);
    sfx.configure(on.sound, settings.volume, settings.ambience);
    if (loaded) music.configure(on.music, settings.musicVolume);
  }, [settings, loaded]);

  const playing = status === "running" || status === "paused";
  useEffect(() => music.play(playing ? "game" : "menu"), [playing]);
  useEffect(() => {
    const presses = ["pointerdown", "pointerup", "keydown"];
    presses.forEach((e) => window.addEventListener(e, music.wake));
    document.addEventListener("visibilitychange", music.update);
    return () => {
      presses.forEach((e) => window.removeEventListener(e, music.wake));
      document.removeEventListener("visibilitychange", music.update);
      music.configure(false, 0);
    };
  }, []);

  const s = settings;
  const bankroll = scoringOf(s) === "bankroll";
  const practised = useMemo(() => {
    const hands = HAND_TYPES.filter((h) => s.hands[h.id]).map((h) => h.label);
    if (s.sessionType === "training") {
      const aspects = TRAIN_ASPECTS.filter((a) => s.train[a.id]);
      const usesHands = aspects.some((a) => a.usesHands);
      return ["Training", ...aspects.map((a) => a.label), ...(usesHands ? hands : [])];
    }
    const ex = EXERCISES.find((e) => e.id === s.exercise)!;
    return [ex.label];
  }, [s.sessionType, s.train, s.exercise, s.hands]);
  const startProblem = useMemo(() => new Engine(s).startProblem(), [s]);
  const canStart = startProblem === null;

  // ---- clock ----
  useEffect(() => {
    if (status !== "running") return;
    const id = setInterval(() => tickRef.current(), 100);
    return () => clearInterval(id);
  }, [status]);

  const clearAdvance = useCallback(() => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    advanceTimer.current = null;
  }, []);

  const sessionLimitMs = s.sessionMode === "timed" ? s.sessionMinutes * 60_000 : 0;
  // Placing chips takes longer than a play decision, so bets get extra time.
  const limitMs = (s.decisionLimit + (q?.kind === "bet" ? s.betLeeway : 0)) * 1000;

  // In quick add the limit is on seeing the cards, not on answering.
  const timed = q?.kind === "recall" ? phase === "flash" && flashIdx === 1 : phase === "answer";

  const finish = useCallback(() => {
    clearAdvance();
    setLook(null);
    const st = statsRef.current;
    const end = performance.now();
    endAt.current = status === "paused" ? pausedAt.current : end;
    setElapsed(endAt.current - sessionStart.current);
    setStatus("done");
    setLastSession(undefined);
    if (st.total > 0) {
      const date = Date.now();
      setLastSession(date);
      const rec: SessionRecord = {
        date,
        score: st.score,
        correct: st.correct,
        total: st.total,
        durationMs: endAt.current - sessionStart.current,
        drills: practised,
        mode: scoringOf(settings),
        net: scoringOf(settings) === "bankroll" ? st.bank - settings.bankroll : undefined,
        byCat: st.byCat,
        mistakes: st.mistakes,
        evLost: st.evLost,
        decisions: st.decisions,
        avgMs: st.times.length ? st.times.reduce((x, y) => x + y, 0) / st.times.length : undefined,
        unit: settings.unit,
      };
      setHistory((h) => {
        const next = [rec, ...h];
        saveHistory(next);
        return next;
      });
    }
  }, [practised, settings, status, clearAdvance]);

  const nextQuestion = useCallback(() => {
    clearAdvance();
    const e = engine.current!;
    try {
      // The engine sizes the correct play/bet from what the player can actually afford.
      e.bank = statsRef.current.bank;
      e.wager = statsRef.current.units;
      const nq = e.next();
      if (nq.shuffled) sfx.play("shuffle");
      setQ(nq);
      setDiscards(nq.discards ?? null);
      setFeedback(null);
      setInputs(["", ""]);
      setPlaced([]);
      if (nq.kind === "play" && nq.watch) {
        watchRef.current(nq);
      } else if (nq.kind === "recall" || (nq.kind === "number" && nq.flash.length)) {
        setFlashIdx(0);
        setPhase("flash");
      } else {
        setPhase("answer");
        qStart.current = performance.now();
      }
    } catch (err) {
      setError(String((err as Error).message));
      setStatus("home");
    }
  }, [clearAdvance]);

  const start = useCallback(
    (override?: Settings) => {
      const cfg = override ?? settings;
      if (!canStart) {
        setError(startProblem);
        return;
      }
      setError(null);
      engine.current = new Engine(cfg);
      stepsRef.current = null;
      pendingRef.current = null;
      statsRef.current = emptyStats(cfg.bankroll);
      setStats(statsRef.current);
      setPast([]);
      setLook(null);
      sessionStart.current = performance.now();
      setElapsed(0);
      setDecisionLeft(null);
      setStatus("running");
      nextQuestion();
    },
    [canStart, startProblem, settings, nextQuestion],
  );

  /** Sessions with betting ask for a betting strategy first. */
  const betsInSession = s.sessionType === "training" && s.train.bet;
  const requestStart = useCallback(() => {
    if (!canStart) {
      setError(startProblem);
      return;
    }
    if (betsInSession) setShowBetPicker(true);
    else start();
  }, [canStart, startProblem, betsInSession, start]);

  const pause = useCallback(() => {
    if (status !== "running") return;
    clearAdvance();
    pausedAt.current = performance.now();
    if (look) {
      qStart.current += pausedAt.current - lookStart.current;
      setLook(null);
    }
    setStatus("paused");
  }, [status, look, clearAdvance]);

  const resume = useCallback(() => {
    if (status !== "paused") return;
    const d = performance.now() - pausedAt.current;
    sessionStart.current += d;
    qStart.current += d;
    setStatus("running");
    // A correction stays up until it has been read (play corrections always wait for confirmation).
    const held = feedback && !feedback.ok && (settings.pauseOnMistake || (q?.kind === "play" && !q.watch));
    if (phase === "feedback" && !held) nextQuestionRef.current();
  }, [status, phase, feedback, q, settings.pauseOnMistake]);

  const advance = useCallback(() => {
    // Mid-hand: the next decision in the same hand comes before anything else.
    const pending = pendingRef.current;
    if (pending) {
      pendingRef.current = null;
      clearAdvance();
      setQ(pending);
      setFeedback(null);
      setPhase("answer");
      qStart.current = performance.now();
      return;
    }
    const st = statsRef.current;
    if ((s.sessionMode === "questions" && st.total >= s.sessionQuestions) || (bankroll && st.bank < s.unit)) finish();
    else nextQuestion();
  }, [s.sessionMode, s.sessionQuestions, s.unit, bankroll, finish, nextQuestion, clearAdvance]);

  /** Puts an earlier play on the table, as it was marked or to decide again. */
  const openLook = (at: number, mode: "seen" | "again") => {
    clearAdvance();
    if (!look) lookStart.current = performance.now();
    setLook({ at, mode, given: past[at].given });
  };
  /** Back to the live game: to the open question, or on from a play that was already marked. */
  const closeLook = useCallback(() => {
    qStart.current += performance.now() - lookStart.current;
    setLook(null);
    // A correction further on hasn't been put away yet, so that one comes back.
    if (phase === "feedback" && (feedback?.ok || look?.at === past.length - 1)) advance();
  }, [phase, feedback, look, past, advance]);
  const answerAgain = useCallback(
    (a: Action) => {
      if (look?.mode !== "again") return;
      sfx.play(checkAnswer(past[look.at].q, a) ? "correct" : "wrong");
      setLook({ ...look, mode: "practice", given: a });
    },
    [look, past],
  );

  useEffect(() => {
    nextQuestionRef.current = advance;
    statsRef.current = stats;
    // Count-only training: deal the round out with correct play, then move on.
    watchRef.current = (wq) => {
      if (wq.kind !== "play") return;
      const prev = statsRef.current;
      const sitting = s.sessionType === "training" && s.train.bet && prev.units === 0;
      const outcome = engine.current!.playOut(wq, wq.answer, sitting ? 0 : Math.max(1, prev.units));
      const money = bankroll && !sitting ? outcome.net * s.unit : undefined;
      if (money) {
        const next = { ...prev, bank: prev.bank + money };
        statsRef.current = next;
        setStats(next);
      }
      // Sitting out is all about counting the cards you aren't playing, so there's longer to take them in.
      const satOut = sitting && s.wongOut;
      setFeedback({ ok: true, given: "", timeout: false, points: 0, money, outcome, watch: true, satOut });
      setPhase("feedback");
      advanceTimer.current = setTimeout(advance, satOut ? SIT_OUT_MS : Math.max(1500, s.autoAdvanceMs * 2));
    };
  });

  const submit = useCallback(
    (a: Answer | null) => {
      if (!q || look || phase !== "answer" || status !== "running") return;
      const rt = Math.max(0, performance.now() - qStart.current);
      const ok = a !== null && checkAnswer(q, a);
      const prev = statsRef.current;
      const bonus = Math.round(50 * Math.min(1, Math.max(0, 1 - (rt - 800) / 4200)));
      const points = ok ? Math.round((100 + bonus) * (1 + Math.min(prev.streak, 10) * 0.1)) : 0;
      const cat = prev.byCat[q.category] ?? { c: 0, t: 0 };
      const streak = ok ? prev.streak + 1 : 0;

      // Training (and bankroll) hands are played out so you see the result and the cards count.
      // Bankroll mode also settles them for money; bet answers set the next wager.
      let money: number | undefined;
      let outcome: Outcome | undefined;
      let units = prev.units;
      if (q.kind === "bet" && a !== null) units = a as number;
      if (q.kind === "bet" && a === null && bankroll) units = Math.min(units, Math.floor(prev.bank / s.unit));
      if (q.kind === "bet") engine.current!.sittingOut = units === 0;
      if ((q.kind === "play" || q.kind === "insurance") && (bankroll || s.sessionType === "training")) {
        const sitting = s.sessionType === "training" && s.train.bet && prev.units === 0;
        const stake = sitting ? 0 : Math.max(1, prev.units);
        if (s.playThrough) {
          // One decision at a time: later decisions in the hand come back as questions.
          const later = q.kind === "play" && q.step && stepsRef.current;
          const g = later ? stepsRef.current! : engine.current!.playSteps(q, a as Action | boolean | null, stake);
          const r = later ? g.next((a as Action | null) ?? q.answer) : g.next(undefined as never);
          if (r.done) {
            outcome = r.value;
            stepsRef.current = null;
          } else {
            stepsRef.current = g;
            pendingRef.current = r.value;
          }
        } else {
          outcome = engine.current!.playOut(q, a as Action | boolean | null, stake);
        }
        if (bankroll && outcome) money = sitting ? 0 : outcome.net * s.unit;
      } else if (bankroll) {
        money = (q.kind === "number" || q.kind === "recall") && !ok ? -s.unit : 0;
      }

      const mistake = ok ? undefined : assessMistake(q, a, answerLabel(q, a), correctLabel(q), rt, s);
      // A close call is marked right but still gives up a little EV, which counts towards EV lost.
      const near = ok && q.kind === "play" && a !== q.answer ? q.close?.find((c) => c.a === a) : undefined;

      const next: Stats = {
        score: prev.score + points,
        bank: prev.bank + (money ?? 0),
        units,
        correct: prev.correct + (ok ? 1 : 0),
        total: prev.total + 1,
        streak,
        bestStreak: Math.max(prev.bestStreak, streak),
        byCat: { ...prev.byCat, [q.category]: { c: cat.c + (ok ? 1 : 0), t: cat.t + 1 } },
        mistakes: ok ? prev.mistakes : [...prev.mistakes, mistake!],
        times: [...prev.times, rt],
        evLost: prev.evLost + (mistake?.evLoss ?? 0) + (near?.gap ?? 0),
        decisions: prev.decisions + (q.kind === "play" || q.kind === "insurance" ? 1 : 0),
      };
      statsRef.current = next;
      setStats(next);
      const close = near && q.kind === "play" ? `Close call: ${ACTION_LABEL[q.answer]} is best by ${near.gap.toFixed(3)}u` : undefined;
      setFeedback({ ok, given: answerLabel(q, a), timeout: a === null, points, money, outcome, close });
      if (q.kind === "play") setPast((p) => [...p, { q, ok, given: a as Action | null, money, outcome }]);
      if (q.kind === "bet" && a !== null && a !== 0) sfx.play("chips");
      sfx.play(ok ? "correct" : "wrong", q.kind === "bet" ? 120 : 0);
      setPhase("feedback");

      // The tray is marked up afterwards, which is worth a look, so give it a moment.
      const reveals = q.kind === "number" && !!q.tray;
      const base = reveals ? Math.max(1400, s.autoAdvanceMs) : s.autoAdvanceMs;
      const heldPlay = q.kind === "play" && !q.watch && !ok;
      // Mid-hand there is no result to read yet.
      const delay = ok ? (pendingRef.current ? Math.min(500, base) : base) : heldPlay || s.pauseOnMistake ? -1 : Math.max(1500, base);
      if (delay >= 0) advanceTimer.current = setTimeout(advance, delay);
    },
    [q, look, phase, status, s, bankroll, advance],
  );

  // ---- betting with chips ----
  const placedUnits = placed.reduce((a, b) => a + b, 0) / s.unit;
  const betActions = {
    add: (v: number) => {
      if (phase !== "answer" || q?.kind !== "bet") return;
      sfx.play("chip");
      setPlaced((p) => [...p, v]);
    },
    undo: () => setPlaced((p) => p.slice(0, -1)),
    clear: () => setPlaced([]),
    rebet: () => {
      if (stats.units > 0) {
        sfx.play("chips");
        setPlaced(chipsFor(stats.units, s.unit));
      }
    },
    sitOut: () => s.wongOut && submit(0),
    deal: () => {
      if (placedUnits > 0 && !(bankroll && placedUnits * s.unit > stats.bank)) submit(placedUnits);
    },
  };
  const betRef = useRef(betActions);
  useEffect(() => {
    betRef.current = betActions;
  });

  // ---- flash sequence for count drills ----
  useEffect(() => {
    if (status !== "running" || phase !== "flash" || !q) return;
    if (q.kind === "recall") {
      // Quick add: the count first, then the whole hand for as long as the time limit. After a pause it gets what was left.
      const left = limitMs || s.addTime;
      const wait = flashIdx ? left - (performance.now() - qStart.current) : COUNT_MS;
      const id = setTimeout(() => {
        qStart.current = performance.now();
        if (flashIdx) setPhase("answer");
        else setFlashIdx(1);
      }, wait);
      return () => clearTimeout(id);
    }
    if (q.kind !== "number") return;
    const id = setTimeout(() => {
      if (flashIdx + s.flashGroup >= q.flash.length) {
        setPhase("answer");
        qStart.current = performance.now();
      } else setFlashIdx(flashIdx + s.flashGroup);
    }, s.flashSpeed);
    return () => clearTimeout(id);
  }, [status, phase, flashIdx, q, s.flashGroup, s.flashSpeed, s.addTime, limitMs]);

  // ---- decision limit & session limit ----
  useEffect(() => {
    tickRef.current = () => {
      const t = performance.now();
      const el = t - sessionStart.current;
      setElapsed(el);
      if (sessionLimitMs && el >= sessionLimitMs) {
        finish();
        return;
      }
      if (look) return;
      if (s.decisionLimit > 0 && timed) {
        const left = limitMs - (t - qStart.current);
        setDecisionLeft(left);
        if (left <= 0 && phase === "answer") submit(null);
      } else setDecisionLeft(null);
    };
  });

  // focus numeric input
  useEffect(() => {
    if (phase === "answer" && q?.kind === "number") input1.current?.focus();
  }, [phase, q]);

  const submitNumbers = () => {
    if (!q || q.kind !== "number") return;
    const x = parseFloat(inputs[0]);
    if (Number.isNaN(x)) return input1.current?.focus();
    if (q.second) {
      const y = parseFloat(inputs[1]);
      if (Number.isNaN(y)) return input2.current?.focus();
      submit([x, y]);
    } else submit(x);
  };

  const resetSession = () => {
    clearAdvance();
    setShowSettings(false);
    start();
  };

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      const typing = target.tagName === "INPUT" || target.tagName === "SELECT";
      if (showBetPicker) return;
      if (e.key === "Escape" && (status === "stats" || status === "credits") && !showSettings && !showCharts) {
        setStatus("home");
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (showSettings || showCharts) {
          setShowSettings(false);
          setShowCharts(false);
          resume();
        }
        else if (look) closeLook();
        else if (status === "running") pause();
        else if (status === "paused") resume();
        return;
      }
      if (showSettings || showBetPicker) return;
      if (!typing && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        setSettings(toggleMute);
        return;
      }
      if (target.tagName !== "SELECT" && (e.key === "c" || e.key === "C")) {
        e.preventDefault();
        if (showCharts) {
          setShowCharts(false);
          resume();
        } else {
          pause();
          setShowCharts(true);
        }
        return;
      }
      if (showCharts) return;
      if (status === "home" || status === "done") {
        if (e.key === "Enter" && !typing) {
          if (status === "home") requestStart();
          else start();
        }
        return;
      }
      if (status === "paused") {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          resume();
        }
        return;
      }
      if (!q) return;
      if (look) {
        if (look.mode === "again") {
          const a = (Object.keys(ACTION_KEYS) as Action[]).find((x) => ACTION_KEYS[x] === e.key.toUpperCase());
          if (a && past[look.at].q.allowed.includes(a)) answerAgain(a);
        } else if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          closeLook();
        }
        return;
      }
      if (phase === "feedback") {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          advance();
        }
        return;
      }
      if (phase !== "answer" || typing) return;
      const k = e.key.toUpperCase();
      if (q.kind === "play") {
        const a = (Object.keys(ACTION_KEYS) as Action[]).find((x) => ACTION_KEYS[x] === k);
        if (a && q.allowed.includes(a)) submit(a);
      } else if (q.kind === "insurance") {
        if (k === "Y" || k === "I") submit(true);
        if (k === "N") submit(false);
      } else if (q.kind === "bet") {
        const b = betRef.current;
        const n = Number(e.key);
        const values = chipValues(s.unit);
        if (n >= 1 && n <= values.length) b.add(values[n - 1]);
        else if (e.key === "0") b.sitOut();
        else if (e.key === "Backspace") b.undo();
        else if (k === "X") b.clear();
        else if (k === "R") b.rebet();
        else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          b.deal();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, phase, q, showSettings, showCharts, showBetPicker, pause, resume, start, requestStart, advance, submit, s.unit, look, past, closeLook, answerAgain]);

  // Everything is sized in rem, so the root font size scales the whole interface (see globals.css).
  useEffect(() => {
    document.documentElement.style.setProperty("--ui-scale", String(trialScale ?? s.uiScale));
  }, [s.uiScale, trialScale]);

  const best = useMemo(() => history.reduce((m, h) => (h.mode === "bankroll" ? m : Math.max(m, h.score)), 0), [history]);
  const accuracy = stats.total ? Math.round((stats.correct / stats.total) * 100) : 0;

  // A play decision gets the chart bar, and once answered its own kind of feedback.
  const seen = look && past[look.at];
  const livePlay = q?.kind === "play" && !q.watch ? q : null;
  const playQ = seen ? seen.q : livePlay;
  const shownQ = seen ? seen.q : q;
  const shownPhase: Phase = look ? (look.mode === "again" ? "answer" : "feedback") : phase;
  const marked: { ok: boolean; money?: number; outcome?: Outcome } | null =
    look && seen
      ? look.mode === "again"
        ? null
        : look.mode === "seen"
          ? seen
          : { ok: look.given !== null && checkAnswer(seen.q, look.given) }
      : livePlay && phase === "feedback" && feedback && !feedback.watch
        ? feedback
        : null;
  const given = look ? look.given : (livePlay?.allowed.find((a) => ACTION_LABEL[a] === feedback?.given) ?? null);
  // A play just marked right moves on by itself, so "the one before" is that one; a correction is on the table already.
  const before = look ? look.at - 1 : past.length - (livePlay && phase === "feedback" && !feedback?.ok ? 2 : 1);
  const wrongPlay = !!marked && !marked.ok;

  const cardLook = { fourColor: s.fourColor, back: s.cardBack, pattern: s.backPattern, face: s.cardFace };

  if (!loaded) return <main className="min-h-dvh" />;

  return (
    <CardLookContext.Provider value={cardLook}>
    <main
      // Home and a session fill the window exactly; every other screen can scroll.
      className={`safe-area bg-felt relative flex flex-col text-ink ${status === "home" || status === "running" || status === "paused" ? "h-dvh overflow-hidden" : "min-h-dvh"}`}
      style={{ ...feltVars(s.felt), ...playVars(s.playColors) } as React.CSSProperties}
    >
      <FreshPage
        idle={status === "home" && !showSettings && !showCharts && !showBetPicker}
        onBeforeReload={() => {
          // Flushed, so the session is in the history before the page goes.
          if (status === "running" || status === "paused") flushSync(finish);
        }}
      />
      {status === "home" && (
        <Home
          s={s}
          setSettings={setSettings}
          canStart={canStart}
          problem={startProblem}
          onStart={requestStart}
          onSettings={() => setShowSettings(true)}
          onCharts={() => setShowCharts(true)}
          onStats={() => {
            setStatsInitial(undefined);
            setStatus("stats");
          }}
          error={error}
        />
      )}

      {(status === "running" || status === "paused") && q && (
        <div className={`flex min-h-0 flex-1 flex-col ${chartOpen ? "wide:flex-row" : ""}`}>
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <Hud
            s={s}
            stats={stats}
            accuracy={accuracy}
            elapsed={elapsed}
            sessionLimitMs={sessionLimitMs}
            paused={status === "paused"}
            onPause={() => (status === "paused" ? resume() : pause())}
            onReset={resetSession}
            onSettings={() => {
              pause();
              setShowSettings(true);
            }}
            onCharts={() => {
              pause();
              setShowCharts(true);
            }}
            onToggleSound={() => setSettings(toggleMute)}
          />
          {s.decisionLimit > 0 && <TimeLimit left={timed && !look ? decisionLeft : null} limit={limitMs} rang={phase === "feedback" && !!feedback?.timeout} />}

          {/* A tap anywhere on the table moves on from a right answer without waiting. */}
          <div
            className="stage relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4"
            data-play={playQ ? (wrongPlay && !chartOpen ? "strip" : wrongPlay || (look && marked) ? "held" : look ? "again" : "zone") : undefined}
            onClick={(e) => {
              if (!look && phase === "feedback" && status === "running" && feedback?.ok && !(e.target as Element).closest("button, input, label")) advance();
            }}
          >
          {discards && status !== "paused" && (
            // Like the tray at the dealer's right: judge decks left from it for the true count.
            <div className="pointer-events-none absolute left-8 top-1/2 hidden -translate-y-1/2 roomy:block" title="Discard tray">
              <DiscardTray tray={discards} decks={decksOf(s)} reveal={false} height="min(22.5rem, 100cqh - 6rem)" />
            </div>
          )}
          <div className="flex min-h-[100cqh] flex-col items-center justify-center gap-3 py-2 short:grid short:grid-cols-[minmax(0,1fr)_14rem] short:justify-items-center short:gap-x-4">
            {status === "paused" ? (
              <button onClick={resume} className="paper paper-button px-12 py-7 text-center">
                <div className="font-cut text-5xl leading-none">Paused</div>
                <div className="mt-2 text-sm pointer-coarse:hidden">Space to resume</div>
                <div className="mt-2 hidden text-sm pointer-coarse:block">Tap to resume</div>
              </button>
            ) : (
              <QuestionView
                key={look ? `look:${look.at}:${look.mode}` : q.id}
                q={shownQ ?? q}
                s={s}
                phase={shownPhase}
                flashIdx={flashIdx}
                inputs={inputs}
                setInputs={setInputs}
                input1={input1}
                input2={input2}
                onAnswer={look ? (a) => answerAgain(a as Action) : submit}
                onSubmitNumbers={submitNumbers}
                tray={discards ? <FlatTray tray={discards} decks={decksOf(s)} /> : null}
                outcome={look ? marked?.outcome : phase === "feedback" ? feedback?.outcome : undefined}
                wrong={look ? wrongPlay : phase === "feedback" && feedback?.ok === false}
                bet={{
                  placed,
                  lastUnits: stats.units,
                  bank: bankroll ? stats.bank : undefined,
                  ...betActions,
                }}
                wagerUnits={s.sessionType === "training" && s.train.bet ? stats.units : undefined}
              />
            )}

            <div data-slot="feedback" className={`flex max-w-xl flex-col items-center text-center ${playQ ? "w-full" : "min-h-[5.25rem]"} ${playQ && !marked && !look && !q.notice ? "hidden" : ""}`}>
              {feedback && status === "running" && feedback.watch && bankroll && !!feedback.money && (
                <div className={`paper px-3 py-1 font-pencil text-xl leading-none ${feedback.money > 0 ? "text-pos" : "text-neg"}`}>{fmtMoney(feedback.money, true)}</div>
              )}
              {feedback?.satOut && status === "running" && (
                <button onClick={advance} className="paper paper-button px-3 py-1.5 text-sm font-semibold pointer-coarse:px-6 pointer-coarse:py-2">
                  Next <kbd className="ml-1 border border-ink/45 px-1 font-sans font-normal pointer-coarse:hidden">Space</kbd>
                </button>
              )}
              {look?.mode === "again" && (
                <button onClick={closeLook} className="paper paper-button min-h-11 px-4 text-sm">
                  Übung, zählt nicht. <span className="font-bold underline underline-offset-2">Zum Spiel</span>
                </button>
              )}
              {marked && playQ && status === "running" && (
                <PlayFeedback
                  key={`${playQ.id}:${stats.total}:${look?.mode}`}
                  q={playQ}
                  rules={rulesOf(s)}
                  ok={marked.ok}
                  given={given}
                  money={bankroll && marked.money !== undefined && (marked.money !== 0 || marked.outcome) ? fmtMoney(marked.money, true) : undefined}
                  outcome={marked.outcome}
                  chartOpen={chartOpen}
                  look={look ? (look.mode === "seen" ? "seen" : "practice") : undefined}
                  onHold={clearAdvance}
                  onNext={look ? closeLook : advance}
                  onAgain={() => openLook(look ? look.at : past.length - 1, "again")}
                />
              )}
              {feedback && status === "running" && !feedback.watch && !playQ && (
                <Verdict key={`${q.id}:${stats.total}`} party={feedback.ok && stats.streak > 0 && stats.streak % 5 === 0}>
                  <span className={`stamped rounded border-[0.16rem] border-current px-2.5 py-0.5 text-2xl leading-tight ${feedback.ok ? "text-pos" : "text-neg"}`}>
                    {feedback.ok ? (bankroll ? "Correct" : `+${feedback.points}`) : correctLabel(q)}
                  </span>
                  {feedback.timeout && <span className="text-lg font-semibold">Time&apos;s up</span>}
                  {bankroll && feedback.money !== undefined && (feedback.money !== 0 || feedback.outcome) && (
                    <span className={`font-pencil text-2xl leading-none ${feedback.money > 0 ? "text-pos" : feedback.money < 0 ? "text-neg" : ""}`}>{fmtMoney(feedback.money, true)}</span>
                  )}
                  {bankroll && q.kind === "bet" && feedback.given !== "No answer" && <span className="text-sm">Wager {fmtMoney(stats.units * s.unit)}</span>}
                  {feedback.close && <div className="basis-full text-xs text-warn">{feedback.close}</div>}
                  {s.showExplanations && (feedback.ok ? s.autoAdvanceMs >= 800 : s.sessionType !== "training") && <div className="text-xs">{q.explain}</div>}
                  {!feedback.ok && s.pauseOnMistake && (
                    <button onClick={advance} className="text-sm font-semibold hover:text-ink/70 pointer-coarse:px-6 pointer-coarse:py-2">
                      Next <kbd className="ml-1 border border-ink/45 px-1 font-sans font-normal pointer-coarse:hidden">Space</kbd>
                    </button>
                  )}
                </Verdict>
              )}
              {q.notice && !look && phase !== "feedback" && <div className="paper px-3 py-1 text-sm [--sheet:var(--color-cut-orange)]">{q.notice}</div>}
            </div>
          </div>
          </div>
          {!playQ && (
            // In the corner of the table where there's room, otherwise in a row of its own under the cards.
            <div className="z-20 flex shrink-0 justify-center pb-3 sm:absolute sm:bottom-4 sm:right-5 sm:pb-0 [@media(max-height:34rem)]:sm:left-5 [@media(max-height:34rem)]:sm:right-auto">
              <button onClick={finish} className="paper paper-button px-4 py-2 text-sm font-semibold [--sheet:var(--color-cut-red)]">
                End session
              </button>
            </div>
          )}
          </div>
          {playQ && (
            <ChartDock
              rules={rulesOf(s)}
              id={playQ.id}
              hand={askedHand(playQ)}
              up={upValue(playQ.dealer)}
              allowed={playQ.allowed}
              // An explanation or a hand played again needs the room.
              wrong={wrongPlay || !!look}
              open={chartOpen}
              onToggle={toggleChart}
              keys={!showSettings && !showCharts && !showBetPicker}
              onBack={before >= 0 && status === "running" ? () => openLook(before, "seen") : undefined}
              onEnd={finish}
            />
          )}
        </div>
      )}

      {status === "stats" && (
        <StatsView
          history={history}
          initial={statsInitial}
          onBack={() => setStatus("home")}
          onDelete={(date) => {
            const next = history.filter((h) => h.date !== date);
            saveHistory(next);
            setHistory(next);
          }}
        />
      )}

      {status === "credits" && <CreditsView onBack={() => setStatus("home")} />}

      {status === "done" && (
        <Summary
          onReview={
            lastSession !== undefined
              ? () => {
                  setStatsInitial(lastSession);
                  setStatus("stats");
                }
              : undefined
          }
          s={s}
          stats={stats}
          accuracy={accuracy}
          durationMs={elapsed}
          best={best}
          onAgain={() => start()}
          onHome={() => setStatus("home")}
        />
      )}

      {showBetPicker && (
        <BetStrategyPicker
          s={s}
          onCancel={() => setShowBetPicker(false)}
          onStart={(next) => {
            setShowBetPicker(false);
            setSettings(next);
            start(next);
          }}
        />
      )}

      {showCharts && (
        <ChartsPanel
          s={s}
          onColors={(playColors) => setSettings({ ...s, playColors })}
          q={status === "running" || status === "paused" ? q : null}
          onClose={() => {
            setShowCharts(false);
            resume();
          }}
        />
      )}

      {showSettings && (
        <SettingsPanel
          settings={s}
          uiScale={trialScale ?? s.uiScale}
          onUiScale={(v) => setTrialScale(v === s.uiScale ? null : v)}
          onChange={setSettings}
          onClose={() => {
            setShowSettings(false);
            resume();
          }}
          onResetSession={resetSession}
          onClearHistory={() => {
            clearHistory();
            setHistory([]);
          }}
          onCredits={() => {
            setShowSettings(false);
            setStatus("credits");
            window.scrollTo(0, 0);
          }}
          inSession={playing}
        />
      )}

      {s.frameGraph && <FrameGraph onClose={() => setSettings({ ...s, frameGraph: false })} />}

      {s.updates && <UpdateNotice show={status === "home" && !showSettings && !showCharts && !showBetPicker} onNever={() => setSettings({ ...s, updates: false })} />}

      {trialScale !== null && (
        <ScaleConfirm
          scale={trialScale}
          previous={s.uiScale}
          onKeep={() => {
            setSettings({ ...s, uiScale: trialScale });
            setTrialScale(null);
          }}
          onRevert={() => setTrialScale(null)}
        />
      )}
    </main>
    </CardLookContext.Provider>
  );
}

// ---------------------------------------------------------------------------

/** The marked answer, with a jingle for every fifth in a row. */
function Verdict({ party, children }: { party: boolean; children: ReactNode }) {
  useEffect(() => {
    if (party) sfx.play("win");
  }, [party]);
  return <div className="paper flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2">{children}</div>;
}

/** House edge on a small scale: green where the player is ahead, amber to red as it grows. */
function EdgeMeter({ edge }: { edge: number }) {
  const [lo, hi] = [-0.5, 2.5];
  const pos = Math.min(1, Math.max(0, (edge - lo) / (hi - lo)));
  const ahead = edge < 0;
  return (
    <div
      className="flex items-center gap-2"
      title={`Estimated house edge with perfect basic strategy${ahead ? " (negative: the player has the edge)" : ""}. Scale ${lo}% to ${hi}%.`}
    >
      <span className="whitespace-nowrap text-xs text-ink/75">House edge</span>
      {/* Green where you're ahead, then worse and worse. */}
      <div className="relative h-2.5 w-12 @md:w-20" style={{ background: "linear-gradient(90deg, var(--color-cut-green) 17%, var(--color-cut-yellow) 17% 50%, var(--color-cut-red) 50%)" }}>
        <div className="absolute -top-1 h-4 w-[0.16rem] -translate-x-1/2 rounded-full bg-ink" style={{ left: `${pos * 100}%` }} />
      </div>
      <span className="font-pencil text-lg leading-none">
        {ahead ? "−" : ""}
        {Math.abs(edge).toFixed(2)}%
      </span>
    </div>
  );
}

function IconButton({ onClick, title, children }: { onClick: () => void; title: string; children: ReactNode }) {
  return (
    <button onClick={onClick} title={title} className="flex h-11 w-11 items-center justify-center rounded-lg active:bg-ink/15">
      {children}
    </button>
  );
}

function Hud({
  s,
  stats,
  accuracy,
  elapsed,
  sessionLimitMs,
  paused,
  onPause,
  onReset,
  onSettings,
  onCharts,
  onToggleSound,
}: {
  s: Settings;
  stats: Stats;
  accuracy: number;
  elapsed: number;
  sessionLimitMs: number;
  paused: boolean;
  onPause: () => void;
  onReset: () => void;
  onSettings: () => void;
  onCharts: () => void;
  onToggleSound: () => void;
}) {
  const clock = sessionLimitMs ? fmtTime(sessionLimitMs - elapsed) : fmtTime(elapsed);
  return (
    <header className="@container relative z-10 shrink-0 text-sm">
      {/* One line when there's room; otherwise the score drops below the buttons. */}
      <div className="flex flex-wrap items-center justify-between gap-y-1.5 px-3 pt-2 @3xl:px-5 @3xl:pt-3">
      <div className={`paper order-2 flex w-full items-center justify-between gap-3 whitespace-nowrap px-4 py-1 font-pencil text-lg leading-tight @md:w-auto @md:justify-start @md:gap-5 @3xl:order-none ${s.zenHud ? "opacity-0 hover:opacity-100" : ""}`}>
        {scoringOf(s) === "bankroll" ? (
          <>
            <span className={`font-medium ${stats.bank < s.bankroll ? "text-neg" : "text-ink"}`}>{fmtMoney(stats.bank)}</span>
            <span className="text-ink/75">{stats.units === 0 ? "sitting out" : `bet ${fmtMoney(stats.units * s.unit)}`}</span>
          </>
        ) : (
          <>
            <span className="font-medium text-ink">{stats.score.toLocaleString()}</span>
            {/* EV lost only means something when you're deciding how to play hands. */}
            {(s.sessionType === "training" && (s.train.strategy || s.train.deviations)) && (
              <>
                <span className="text-ink/75" title="Expected value given up by your plays, in betting units">
                  <span className="hidden @md:inline">EV lost</span><span className="@md:hidden">−</span> {fmtUnits(stats.evLost)}
                </span>
                <span className="hidden text-ink/75 @md:inline" title="EV given up per hand decided">
                  {fmtUnits(stats.decisions ? stats.evLost / stats.decisions : 0)}/hand
                </span>
              </>
            )}
          </>
        )}
        <span className="text-ink/75">
          {stats.correct}/{stats.total}
        </span>
        <span className="text-ink/75">{accuracy}%</span>
        {stats.streak > 1 && <span className="text-pos">{stats.streak} streak</span>}
      </div>
      <div className="paper flex w-full items-center justify-between gap-3 px-2 @3xl:w-auto">
        {s.showClock && <span className="pl-1.5 font-pencil text-lg leading-none">{clock}</span>}
        {s.sessionMode === "questions" && (
          <span className="font-pencil text-lg leading-none">
            {stats.total}/{s.sessionQuestions}
          </span>
        )}
        <div className="ml-auto flex items-center">
          <IconButton onClick={onPause} title={paused ? "Resume (Esc)" : "Pause (Esc)"}>
            {paused ? <Play size="1rem" /> : <Pause size="1rem" />}
          </IconButton>
          <IconButton onClick={onCharts} title="Charts (C)">
            <TableProperties size="1rem" />
          </IconButton>
          <MuteButton s={s} onClick={onToggleSound} />
          <IconButton onClick={onReset} title="Reset session">
            <RotateCcw size="1rem" />
          </IconButton>
          <IconButton onClick={onSettings} title="Settings">
            <SettingsIcon size="1rem" />
          </IconButton>
        </div>
      </div>
      </div>
    </header>
  );
}

function MuteButton({ s, onClick }: { s: Settings; onClick: () => void }) {
  const on = heard(s);
  const audible = on.sound || on.music;
  return (
    <IconButton onClick={onClick} title={audible ? "Mute (M)" : "Unmute (M)"}>
      {audible ? <Volume2 size="1rem" /> : <VolumeX size="1rem" />}
    </IconButton>
  );
}

function TcBadge({ tc }: { tc: number }) {
  return <div className="paper px-4 py-1 text-sm">TC {fmtSigned(tc)}</div>;
}

function ActionButton({
  label,
  k,
  hint,
  onClick,
  sheet,
  ink,
  fill,
}: {
  label: string;
  k?: string;
  hint: boolean;
  onClick: () => void;
  /** background colour */
  sheet?: string;
  /** and of the writing on it */
  ink?: string;
  /** fills its cell of the play grid */
  fill?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      style={{ "--sheet": sheet, color: ink } as React.CSSProperties}
      className={`paper paper-button flex flex-col items-center justify-center whitespace-nowrap px-2 py-1.5 font-cut leading-tight ${
        fill ? "text-3xl last:odd:col-span-2" : "min-w-fit max-w-36 flex-1 text-xl @md/stage:px-3 @md/stage:py-2 @md/stage:text-2xl short:px-2 short:py-1 short:text-xl pointer-coarse:min-h-14"
      }`}
    >
      <span>{label}</span>
      {hint && k && (
        <kbd className="mt-0.5 border border-current/50 px-1.5 font-sans text-[0.625rem] leading-tight pointer-coarse:hidden">{k}</kbd>
      )}
    </button>
  );
}


type Tray = NonNullable<NumberQ["tray"]>;

/** Remembers which deal was last voiced, so a re-render never repeats the sound. */
let lastDealSound = "";

function QuestionView({
  q,
  s,
  phase,
  flashIdx,
  inputs,
  setInputs,
  input1,
  input2,
  onAnswer,
  onSubmitNumbers,
  outcome,
  wrong,
  bet,
  wagerUnits,
  tray,
}: {
  q: Question;
  /** the discard tray laid flat, when the count is being kept */
  tray: ReactNode;
  s: Settings;
  bet: {
    placed: number[];
    lastUnits: number;
    bank?: number;
    add: (v: number) => void;
    undo: () => void;
    clear: () => void;
    rebet: () => void;
    sitOut: () => void;
    deal: () => void;
  };
  /** training with betting: the chips riding on this hand */
  wagerUnits?: number;
  phase: Phase;
  flashIdx: number;
  inputs: [string, string];
  setInputs: (v: [string, string]) => void;
  input1: RefObject<HTMLInputElement | null>;
  input2: RefObject<HTMLInputElement | null>;
  onAnswer: (a: Answer) => void;
  onSubmitNumbers: () => void;
  outcome?: Outcome;
  /** the answer just given was wrong */
  wrong: boolean;
}) {
  const fc = s.fourColor;
  const disabled = phase !== "answer";
  // Voice the deal: once when the hand appears and once when it's played out.
  const dealt = q.kind === "play" || q.kind === "insurance";
  useEffect(() => {
    if (!dealt) return;
    const key = `${q.id}:${outcome ? "out" : "deal"}`;
    if (lastDealSound === key) return;
    lastDealSound = key;
    sfx.play(outcome ? "flip" : "card");
    if (outcome && outcome.net > 0) sfx.play("chips");
  });

  // Each flashed card group gets a card sound.
  useEffect(() => {
    if (q.kind === "number" && phase === "flash") sfx.play("card");
    if (q.kind === "recall" && phase === "flash") sfx.play(flashIdx ? "card" : "pencil");
  }, [q, phase, flashIdx]);

  if (q.kind === "play" || q.kind === "insurance") {
    // Every hand on the table: several after a split, with the one being decided lit.
    const hands = outcome ? outcome.hands.map((h) => h.cards) : q.kind === "play" && q.step ? q.step.hands : [q.hand];
    const active = !outcome && q.kind === "play" && q.step && hands.length > 1 ? q.step.active : null;
    const cols = Math.min(hands.length, 2);
    const vars = {
      "--hands": hands.length,
      "--cols": cols,
      "--rows": Math.ceil(hands.length / cols),
      "--extra": q.others.length ? 1 : 0,
      "--bet": wagerUnits !== undefined ? 1 : 0,
    } as React.CSSProperties;
    return (
      <>
        <div className="table-cards flex w-full flex-col items-center gap-3 short:row-span-2" data-tray={tray ? "" : undefined} style={vars}>
          <div className="flex flex-col items-center gap-1.5">
            <CardRow n={outcome ? outcome.dealer.length : 2}>
              {outcome ? (
                outcome.dealer.map((c, i) => <PlayingCard key={i} card={c} fourColor={fc} />)
              ) : (
                <>
                  <PlayingCard card={q.dealer} fourColor={fc} />
                  <PlayingCard />
                </>
              )}
            </CardRow>
            <div className="flex h-5 items-center text-xs">{outcome && <span className="paper px-2 leading-5">Dealer: {handTotal(outcome.dealer).total}</span>}</div>
          </div>
          <div className={`flex min-h-8 w-full items-center justify-center short:min-h-6 ${tray || (q.showTc && q.tc !== undefined) ? "" : "hidden"}`}>
            {q.showTc && q.tc !== undefined ? <TcBadge tc={q.tc} /> : tray}
          </div>
          {q.others.length > 0 && (
            <div className="card-row card-row-small" style={{ "--n": q.others.length } as React.CSSProperties}>
              {q.others.map((c, i) => (
                <PlayingCard key={i} card={c} size="small" fourColor={fc} />
              ))}
            </div>
          )}
          <div className="grid grid-cols-[repeat(var(--c),auto)] justify-center gap-x-4 gap-y-2">
            {hands.map((cards, hi) => {
              const result = outcome?.hands[hi];
              return (
                <div key={hi} className={`flex flex-col items-center gap-1.5 ${active === null || hi === active ? "" : "opacity-40"}`}>
                  <CardRow n={cards.length}>
                    {cards.map((c, i) => (
                      <PlayingCard key={i} card={c} fourColor={fc} />
                    ))}
                  </CardRow>
                  <div className={`h-5 whitespace-nowrap px-2 text-xs leading-5 ${result || active !== null ? "paper" : ""}`}>
                    {result ? `Du: ${handTotal(cards).total}` : active === null ? null : hi === active ? `Hand ${hi + 1} of ${hands.length}` : handValueLabel(cards)}
                    {result && scoringOf(s) === "bankroll" && wagerUnits !== 0 && (
                      <span className={`ml-2 ${wrong ? "text-ink/75" : result.result > 0 ? "text-pos" : result.result < 0 ? "text-neg" : "text-ink/75"}`}>
                        {fmtMoney(result.result * s.unit, true)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {wagerUnits === undefined && outcome?.insurance !== undefined && scoringOf(s) === "bankroll" && (
            <div className="paper px-2 text-xs leading-5">
              Insurance <span className={outcome.insurance > 0 ? "text-pos" : "text-neg"}>{fmtMoney(outcome.insurance * s.unit, true)}</span>
            </div>
          )}
          {wagerUnits !== undefined && (
            // The betting circle in front of the player, as on a real table.
            <div className="flex flex-col items-center gap-1" title="Your bet on this hand">
              <div className="cutout flex h-[4.75rem] w-[4.75rem] items-end justify-center rounded-full pb-[0.875rem] low:hidden">
                {wagerUnits > 0 && <ChipStack chips={chipsFor(wagerUnits, s.unit)} unit={s.unit} size={44} />}
              </div>
              <span className="paper px-2 text-xs leading-5">
                {wagerUnits > 0 ? `Bet $${wagerUnits * s.unit}` : "Sitting out"}
                {outcome?.insurance !== undefined && scoringOf(s) === "bankroll" && wagerUnits > 0 && (
                  <>
                    {" · Insurance "}
                    <span className={outcome.insurance > 0 ? "text-pos" : "text-neg"}>{fmtMoney(outcome.insurance * s.unit, true)}</span>
                  </>
                )}
              </span>
            </div>
          )}
        </div>
        {/* Once a play is marked, the feedback takes the buttons' place. */}
        {!(q.kind === "play" && !q.watch && disabled) && (
        <div
          className={
            q.kind === "play"
              ? `grid h-44 w-full max-w-md auto-rows-fr grid-cols-2 gap-2 ${q.watch ? "invisible" : ""}`
              : `flex w-full max-w-xl flex-wrap justify-center gap-1.5 @md/stage:gap-2 ${disabled ? "pointer-events-none opacity-60" : ""}`
          }
        >
          {q.kind === "play" ? (
            (["H", "S", "D", "P", "R"] as Action[]).map((a) =>
              q.allowed.includes(a) ? (
                <ActionButton key={a} fill label={ACTION_LABEL[a]} k={ACTION_KEYS[a]} hint={s.keyHints} {...actionSheet(a)} onClick={() => onAnswer(a)} />
              ) : null,
            )
          ) : (
            <>
              <div className="flex w-full justify-center"><span className="paper px-3 py-0.5 text-sm">Insurance?</span></div>
              <ActionButton label="Insure" k="Y" sheet="var(--color-cut-green)" hint={s.keyHints} onClick={() => onAnswer(true)} />
              <ActionButton label="No" k="N" sheet="var(--color-cut-red)" hint={s.keyHints} onClick={() => onAnswer(false)} />
            </>
          )}
        </div>
        )}
      </>
    );
  }

  if (q.kind === "bet") {
    return (
      <>
      <div className="flex w-full justify-center short:col-span-2 roomy:hidden">{tray}</div>
      <BetView
        q={q}
        unit={s.unit}
        placed={bet.placed}
        lastUnits={bet.lastUnits}
        bank={bet.bank}
        canSitOut={s.wongOut}
        reserve={s.keepDoubleReserve}
        disabled={disabled}
        keyHints={s.keyHints}
        onAdd={bet.add}
        onUndo={bet.undo}
        onClear={bet.clear}
        onRebet={bet.rebet}
        onSitOut={bet.sitOut}
        onDeal={bet.deal}
      />
      </>
    );
  }

  if (q.kind === "recall" && phase === "flash")
    return (
      <div key={flashIdx} className={flashIdx ? "flash-cards flex gap-2" : ""} style={{ "--n": q.hand.length } as React.CSSProperties}>
        {flashIdx ? (
          q.hand.map((c, i) => <PlayingCard key={i} card={c} fourColor={fc} />)
        ) : (
          <div className="paper flex flex-col items-center gap-4 px-12 py-8 text-center low:py-5">
            <div className="font-cut text-3xl leading-tight">Remember this count</div>
            <div className="font-pencil text-8xl leading-none">{fmtSigned(q.answer.count)}</div>
          </div>
        )}
      </div>
    );
  if (q.kind === "recall") return <RecallView q={q} s={s} disabled={disabled} wrong={wrong} inputs={inputs} setInputs={setInputs} onAnswer={onAnswer} />;

  // number question
  if (phase === "flash") {
    const group = q.flash.slice(flashIdx, flashIdx + s.flashGroup);
    return (
      <div className="flex flex-col items-center gap-6">
        <div key={flashIdx} className="flash-cards flex gap-2" style={{ "--n": Math.min(s.flashGroup, q.flash.length) } as React.CSSProperties}>
          {group.map((c, i) => (
            <PlayingCard key={i} card={c} fourColor={fc} />
          ))}
        </div>
        <div className="paper px-3 py-0.5 font-pencil text-lg leading-tight">
          {Math.min(flashIdx + s.flashGroup, q.flash.length)}/{q.flash.length}
        </div>
      </div>
    );
  }

  return (
    <form
      className={`paper flex flex-col items-center gap-4 px-10 py-7 low:gap-2.5 low:py-4 short:py-3 ${q.tray ? "short:grid short:grid-cols-[auto_auto] short:gap-x-10" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmitNumbers();
      }}
    >
      {q.tray && (
        <div className="short:row-span-3">
          <DiscardTray tray={q.tray} decks={decksOf(s)} reveal={phase === "feedback"} height="clamp(6rem, 100cqh - 27rem, 22rem)" />
        </div>
      )}
      <div className="text-center">
        <div className="font-cut text-3xl leading-tight">{q.prompt}</div>
        {q.sub && <div className="mt-1 text-sm text-ink/75">{q.sub}</div>}
      </div>
      <input
        ref={input1}
        value={inputs[0]}
        disabled={disabled}
        inputMode="decimal"
        autoComplete="off"
        onChange={(e) => setInputs([e.target.value.replace(/[^0-9.+-]/g, ""), inputs[1]])}
        onKeyDown={(e) => {
          if (e.key === "Enter" && q.second && !inputs[1]) {
            e.preventDefault();
            input2.current?.focus();
          }
        }}
        className={NUMBER_INPUT}
        placeholder="0"
      />
      {!disabled && !q.tray && (
        // Number pads on phones have no minus.
        <button
          type="button"
          // Pressing it mustn't put the keyboard away.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setInputs([flipSign(inputs[0]), inputs[1]])}
          className={SIGN_BUTTON}
        >
          + / −
        </button>
      )}
      {q.second && (
        <>
          <div className="text-center">
            <div className="font-cut text-2xl leading-tight">{q.second.prompt}</div>
            {q.second.sub && <div className="text-sm text-ink/75">{q.second.sub}</div>}
          </div>
          <input
            ref={input2}
            value={inputs[1]}
            disabled={disabled}
            inputMode="decimal"
            autoComplete="off"
            onChange={(e) => setInputs([inputs[0], e.target.value.replace(/[^0-9.+-]/g, "")])}
            className={NUMBER_INPUT}
            placeholder="0"
          />
        </>
      )}
      {!disabled && (
        <button className="paper paper-button flex items-center gap-2 px-6 py-2 font-cut text-xl leading-none [--sheet:var(--color-cut-yellow)] pointer-coarse:px-8 pointer-coarse:py-3">
          Submit <CornerDownLeft size="0.8125rem" />
        </button>
      )}
    </form>
  );
}

const NUMBER_INPUT =
  "w-40 border-b-[0.16rem] border-dashed border-ink bg-transparent px-2 pb-1 pt-0 text-center font-pencil text-5xl leading-none outline-none placeholder:text-ink/30 focus:border-solid";
const SIGN_BUTTON = "paper paper-button hidden px-5 py-2 text-lg leading-none pointer-coarse:block";
const flipSign = (x: string) => (x.startsWith("-") ? x.slice(1) : `-${x.replace(/^\+/, "")}`);

/**
 * Quick add, once the cards have gone: the hand's total, then the count from the start. The total is typed and then
 * called hard or soft, which moves on to the count. It's kept as "h16" or "s18", so a pause doesn't lose the place.
 */
function RecallView({ q, s, disabled, wrong, inputs, setInputs, onAnswer }: {
  q: RecallQ;
  s: Settings;
  disabled: boolean;
  wrong: boolean;
  inputs: [string, string];
  setInputs: (v: [string, string]) => void;
  onAnswer: (a: Answer) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [total, count] = inputs;
  const called = /^[hs]/.test(total);
  const [nudge, setNudge] = useState(false);
  useEffect(() => {
    if (!disabled) field.current?.focus();
  }, [disabled, called]);

  const call = (kind: "h" | "s") => {
    if (total) setInputs([kind + total, ""]);
    field.current?.focus();
  };
  const submit = () => {
    if (!called) return setNudge(!!total);
    const n = parseFloat(count);
    if (Number.isNaN(n)) return field.current?.focus();
    onAnswer({ total: Number(total.slice(1)), soft: total[0] === "s", count: n });
  };

  return (
    <form
      className="paper flex flex-col items-center gap-4 px-10 py-7 low:gap-2.5 low:py-4 short:py-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="text-center">
        <div className="font-cut text-3xl leading-tight">{called ? "What was the count?" : "What did the hand add up to?"}</div>
        <div className="mt-1 text-sm text-ink/75">{called ? `You said ${total[0] === "s" ? "soft" : "hard"} ${total.slice(1)}` : nudge ? "Now pick hard or soft" : "Type the total, then pick hard or soft"}</div>
      </div>
      {wrong && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {q.hand.map((c, i) => (
            <PlayingCard key={i} size="sm" card={c} fourColor={s.fourColor} />
          ))}
        </div>
      )}
      {/* One field for both, so a phone's keyboard stays up in between. */}
      <input
        ref={field}
        value={called ? count : total}
        disabled={disabled}
        inputMode="decimal"
        autoComplete="off"
        aria-label={called ? "Count" : "Hand total"}
        onChange={(e) => {
          const v = e.target.value;
          if (called) return setInputs([total, v.replace(/[^0-9.+-]/g, "")]);
          const digits = v.replace(/\D/g, "").slice(0, 2);
          const letter = v.match(/[hs]/i)?.[0].toLowerCase() ?? "";
          setInputs([digits && letter + digits, ""]);
        }}
        className={NUMBER_INPUT}
        placeholder="0"
      />
      {!disabled && !called && (
        <div className="flex gap-3">
          {(
            [
              ["h", "Hard", "var(--color-cut-blue)"],
              ["s", "Soft", "var(--color-cut-yellow)"],
            ] as const
          ).map(([kind, name, sheet]) => (
            <button
              key={kind}
              type="button"
              disabled={!total}
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => call(kind)}
              style={{ "--sheet": sheet } as React.CSSProperties}
              className="paper paper-button flex flex-col items-center px-6 py-2 font-cut text-xl leading-none pointer-coarse:px-8 pointer-coarse:py-3"
            >
              {name}
              {s.keyHints && <kbd className="mt-1 border border-current/50 px-1.5 font-sans text-[0.625rem] leading-tight pointer-coarse:hidden">{kind.toUpperCase()}</kbd>}
            </button>
          ))}
        </div>
      )}
      {!disabled && called && (
        <>
          <button type="button" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => setInputs([total, flipSign(count)])} className={SIGN_BUTTON}>
            + / −
          </button>
          <button className="paper paper-button flex items-center gap-2 px-6 py-2 font-cut text-xl leading-none [--sheet:var(--color-cut-yellow)] pointer-coarse:px-8 pointer-coarse:py-3">
            Submit <CornerDownLeft size="0.8125rem" />
          </button>
        </>
      )}
    </form>
  );
}

/** Side-on discard tray: the stack's height is all you get, plus a one-deck stack for scale. */
function DiscardTray({ tray, decks, reveal, height }: { tray: Tray; decks: number; reveal: boolean; /** any CSS length */ height: string }) {
  const played = tray.played / tray.total;
  return (
    <div className="flex items-end gap-6" style={{ "--h": height } as React.CSSProperties}>
      <div className="flex flex-col items-center gap-1.5">
        <div className="cutout relative h-(--h) w-[calc(var(--h)/2)] rounded-[0.2rem] border-x-[0.4rem] border-b-[0.5rem] border-kraft">
          <div className="absolute inset-x-1 bottom-0 rounded-sm" style={{ height: `${played * 100}%`, background: cardEdges("top") }} />
          {reveal &&
            Array.from({ length: decks - 1 }, (_, i) => (
              // Marked in decks left, which is what was asked.
              <div key={i} className="absolute inset-x-0 z-10 border-t-2 border-dashed border-cut-red" style={{ bottom: `${((i + 1) / decks) * 100}%` }}>
                <span className="absolute -right-6 -top-3 font-pencil text-lg leading-none text-neg">{decks - i - 1}</span>
              </div>
            ))}
        </div>
        <span className="paper px-2 text-xs leading-5">Discards</span>
      </div>
      {decks > 1 && (
        <div className="flex flex-col items-center gap-1.5">
          <div className="w-[calc(var(--h)/5.5)] rounded-sm" style={{ height: `calc(var(--h) / ${decks})`, background: cardEdges("top") }} />
          <span className="paper whitespace-nowrap px-2 text-xs leading-5">1 deck</span>
        </div>
      )}
    </div>
  );
}

/** The same tray laid on its side, for windows with no room beside the cards. */
function FlatTray({ tray, decks }: { tray: Tray; decks: number }) {
  return (
    <div className="flex w-full max-w-sm items-center gap-3 roomy:hidden" title="Discard tray">
      <span className="paper px-2 text-xs leading-5">Discards</span>
      <div className="flex-1">
        <div className="cutout relative h-6 rounded-[0.2rem] border-y-[0.16rem] border-r-[0.3rem] border-kraft">
          <div className="absolute inset-y-0.5 left-0 rounded-sm" style={{ width: `${(tray.played / tray.total) * 100}%`, background: cardEdges("right") }} />
        </div>
        {decks > 1 && (
          <div className="mt-1 flex items-center gap-1.5">
            <div className="h-1.5 rounded-sm" style={{ width: `${100 / decks}%`, background: cardEdges("right") }} />
            <span className="paper px-1.5 text-[0.6875rem] leading-4">1 deck</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** A row of table cards that fans out instead of wrapping when it's short of room. */
function CardRow({ n, children }: { n: number; children: ReactNode }) {
  return (
    <div className="card-row" style={{ "--n": n } as React.CSSProperties}>
      {children}
    </div>
  );
}

function Home({
  s,
  setSettings,
  canStart,
  problem,
  onStart,
  onSettings,
  onCharts,
  onStats,
  error,
}: {
  s: Settings;
  setSettings: (s: Settings) => void;
  onStats: () => void;
  canStart: boolean;
  problem: string | null;
  onStart: () => void;
  onSettings: () => void;
  onCharts: () => void;
  error: string | null;
}) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings({ ...s, [k]: v });
  const training = s.sessionType === "training";
  const handsMatter = s.train.strategy || s.train.deviations;
  const bankrollMode = s.scoreMode === "bankroll";
  // The counting system only changes anything when cards are being counted.
  const countingOpen = s.train.count || s.train.bet || s.train.deviations;
  const preset = matchPreset(s);
  const [allPresets, setAllPresets] = useState(false);
  const label = "mb-2 whitespace-nowrap text-sm font-semibold";

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-2 px-3 pt-2">
      <header className="flex shrink-0 items-center justify-between gap-2">
        <h1 className="min-w-0 font-cut text-2xl font-black leading-none text-white">Joe’s Blackjack Trainer</h1>
        <div className="paper flex shrink-0 px-1">
          {/* Only the desktop app can close itself; on the website there's the tab. */}
          {isTauri() && (
            <button onClick={() => void invoke("quit")} className="min-h-11 px-2 text-sm">
              Quit
            </button>
          )}
          <IconButton onClick={onStats} title="Stats and session reviews">
            <BarChart3 size="1.125rem" />
          </IconButton>
          <IconButton onClick={onCharts} title="Charts (C)">
            <TableProperties size="1.125rem" />
          </IconButton>
          <MuteButton s={s} onClick={() => setSettings(toggleMute(s))} />
          <IconButton onClick={onSettings} title="Settings">
            <SettingsIcon size="1.125rem" />
          </IconButton>
        </div>
      </header>

      {/* Only the list scrolls, so Start is always in reach. */}
      <div className="paper min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 sm:px-5">
        <div role="tablist" aria-label="What to practise" className="mb-4 grid grid-cols-2 gap-1">
          {(
            [
              ["training", "Training"],
              ["exercise", "Drills"],
            ] as const
          ).map(([v, name]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={s.sessionType === v}
              onClick={() => set("sessionType", v)}
              className={`min-h-11 rounded-lg border font-cut text-xl leading-none ${picked(s.sessionType === v)}`}
            >
              {name}
            </button>
          ))}
        </div>

        {!training ? (
          <div className="@container flex min-w-0 flex-col gap-4">
            <DrillPage s={s} set={set} setSettings={setSettings} />
          </div>
        ) : (
          <div className="@container/page flex min-w-0 flex-col gap-4">
            <div>
              <div className={label}>Train</div>
              <div className="flex flex-wrap gap-2">
                {TRAIN_ASPECTS.map((a) => (
                  <Chip key={a.id} active={s.train[a.id]} onClick={() => set("train", { ...s.train, [a.id]: !s.train[a.id] })}>
                    {a.label}
                  </Chip>
                ))}
              </div>
            </div>

            <div className={handsMatter ? "" : "pointer-events-none opacity-35"}>
              <div className={label}>Hands</div>
              <div className="flex flex-wrap gap-2">
                {HAND_TYPES.map((h) => (
                  <Chip key={h.id} active={s.hands[h.id]} onClick={() => set("hands", { ...s.hands, [h.id]: !s.hands[h.id] })}>
                    {h.label}
                  </Chip>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <div className="text-sm font-semibold">House rules</div>
                <EdgeMeter edge={houseEdge(s)} />
              </div>
              <div className="flex flex-wrap gap-2">
                {PRESETS.filter((p) => allPresets || p.main || p.id === preset?.id).map((p) => (
                  <Chip
                    key={p.id}
                    active={preset?.id === p.id}
                    title={`${p.region}: ${p.blurb}. House edge ≈ ${fmtEdge(houseEdge(p.rules))}`}
                    onClick={() => setSettings({ ...s, ...p.rules, presetId: p.id })}
                  >
                    {p.name}
                  </Chip>
                ))}
                {!preset && (
                  <Chip active onClick={onSettings}>
                    Custom
                  </Chip>
                )}
                <button type="button" onClick={() => setAllPresets((x) => !x)} aria-expanded={allPresets} className="flex min-h-11 items-center gap-1 px-2 text-sm text-ink/80">
                  {allPresets ? "Fewer" : `More (${PRESETS.filter((p) => !p.main && p.id !== preset?.id).length})`}
                  <ChevronDown size="0.875rem" className={allPresets ? "rotate-180" : ""} />
                </button>
                <button type="button" onClick={onSettings} className="min-h-11 px-2 text-sm text-ink/80 underline underline-offset-4">
                  Edit rules
                </button>
              </div>
              <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink/80">{ruleTags(s).join(", ")}.</p>
            </div>

            {/* Rows that don't apply dim rather than disappear, so nothing shifts. */}
            <OptionGrid>
              <SessionRow s={s} setSettings={setSettings} />
              <LimitRow s={s} set={set} label="Per hand" />
              <OptionRow label="Score">
                <Segmented
                  value={s.scoreMode}
                  // Points is about drilling the best decisions, so it starts on targeted hands;
                  // bankroll is about results, so its cards are always dealt naturally.
                  onChange={(v) => setSettings({ ...s, scoreMode: v, dealing: v === "points" ? "targeted" : "natural" })}
                  options={[
                    { value: "points", label: "Points" },
                    { value: "bankroll", label: "Bankroll" },
                  ]}
                />
              </OptionRow>
              <OptionRow label="Bankroll" open={bankrollMode}>
                <Segmented value={s.bankroll} onChange={(v) => set("bankroll", v)} options={[100, 200, 500, 1000].map((n) => ({ value: n, label: fmtMoney(n) }))} />
              </OptionRow>
              <OptionRow label="Dealing" open={!bankrollMode} title={bankrollMode ? "Bankroll sessions are always dealt naturally" : undefined}>
                <Segmented
                  value={bankrollMode ? "natural" : s.dealing}
                  onChange={(v) => set("dealing", v)}
                  options={[
                    { value: "targeted", label: "Targeted", title: "Deals the hand types you picked to practise, so every round is a decision" },
                    { value: "natural", label: "Natural", title: "Deals straight from the shoe like a real table, so some rounds need no decision" },
                  ]}
                />
              </OptionRow>
              <OptionRow label="Decisions" open={handsMatter} title={handsMatter ? undefined : "Only used when hands are being played"}>
                <Segmented
                  value={s.playThrough ? "all" : "first"}
                  onChange={(v) => set("playThrough", v === "all")}
                  options={[
                    { value: "first", label: "First only", title: "Make the first decision; the rest of the hand is played for you" },
                    { value: "all", label: "Whole hand", title: "Make every decision: each hit, and each hand after a split" },
                  ]}
                />
              </OptionRow>
              <OptionRow label="Counting" open={countingOpen} title={countingOpen ? undefined : "Only used when cards are being counted"}>
                <SystemRow s={s} set={set} />
              </OptionRow>
            </OptionGrid>
          </div>
        )}
      </div>

      <div className="shrink-0 pb-3">
        {(error || problem) && <p className="paper mb-2 px-3 py-1 text-center text-sm text-neg">{error ?? problem}</p>}
        <button onClick={onStart} disabled={!canStart} className="paper paper-button flex min-h-14 w-full items-center justify-center gap-3 font-cut text-4xl font-black leading-none [--sheet:var(--color-cut-yellow)]">
          Start <Play size="1.5rem" fill="currentColor" />
        </button>
      </div>
    </div>
  );
}

function BetStrategyPicker({
  s,
  onStart,
  onCancel,
}: {
  s: Settings;
  onStart: (next: Settings) => void;
  onCancel: () => void;
}) {
  const current = matchBetPreset(s);
  // Options: the presets, plus the user's own ramp when it isn't one of them.
  const options: { id: string; name: string; blurb: string; bet: Pick<Settings, "ramp" | "wongOut" | "wongOutBelow"> }[] = [
    ...BET_PRESETS,
    ...(current ? [] : [{ id: "custom", name: "Custom", blurb: "Your own ramp from Settings", bet: { ramp: s.ramp, wongOut: s.wongOut, wongOutBelow: s.wongOutBelow } }]),
  ];
  const [sel, setSel] = useState(current?.id ?? "custom");
  const choice = options.find((o) => o.id === sel) ?? options[0];
  const go = () => onStart(choice.id === "custom" ? s : { ...s, ...choice.bet, betPreset: choice.id });

  // Keys: 1–6 or arrows pick, Enter starts, Escape cancels. A ref keeps the listener current.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyRef.current = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= options.length) setSel(options[n - 1].id);
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const i = options.findIndex((o) => o.id === sel);
        const next = (i + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
        setSel(options[next].id);
      } else if (e.key === "Enter") go();
      else if (e.key === "Escape") onCancel();
      else return;
      e.preventDefault();
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tc = ["≤1", "2", "3", "4", "5", "6+"];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-[min(1.5rem,2vw)]" onMouseDown={onCancel}>
      <div
        className="flex max-h-full w-full max-w-lg rounded-lg bg-sheet"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Choose a betting strategy"
      >
        <div className="@container w-full overflow-y-auto p-4 sm:p-7">
        <h2 className="font-cut text-3xl leading-tight">Choose your betting strategy</h2>
        <p className="mt-1 text-xs text-ink/75">
          You&apos;ll place chips before each hand. One unit is ${s.unit}.
        </p>

        <div className="mt-5 space-y-2">
          {options.map((o, i) => {
            const on = o.id === sel;
            return (
              <button
                key={o.id}
                onClick={() => setSel(o.id)}
                onDoubleClick={() => onStart(o.id === "custom" ? s : { ...s, ...o.bet, betPreset: o.id })}
                className={`flex w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border px-4 py-3 text-left ${picked(on)}`}
              >
                {s.keyHints && <kbd className="pointer-coarse:hidden rounded bg-ink/10 px-1.5 font-sans text-[0.625rem] text-ink/80">{i + 1}</kbd>}
                <div className="min-w-0 flex-1 basis-40">
                  <div className="text-sm font-semibold">{o.name}</div>
                  <div className="text-[0.6875rem] text-ink/75">{o.blurb}</div>
                </div>
                <div className="flex shrink-0 gap-1">
                  {o.bet.ramp.map((u, k) => (
                    <div key={k} className="flex w-7 flex-col items-center border border-ink/30 py-0.5" title={`TC ${tc[k]}: ${u} unit${u === 1 ? "" : "s"}`}>
                      <span className="text-[0.5625rem]">{tc[k]}</span>
                      <span className="font-pencil text-base leading-none">{u}</span>
                    </div>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
        <div className="mt-6 flex justify-end">
          <div className="flex gap-2">
            <button onClick={onCancel} className={BUTTON}>
              Cancel
            </button>
            <button onClick={go} className={BUTTON_MAIN}>
              Start
            </button>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}

function Summary({
  onReview,
  s,
  stats,
  accuracy,
  durationMs,
  best,
  onAgain,
  onHome,
}: {
  onReview?: () => void;
  s: Settings;
  stats: Stats;
  accuracy: number;
  durationMs: number;
  best: number;
  onAgain: () => void;
  onHome: () => void;
}) {
  const avg = stats.times.length ? stats.times.reduce((a, b) => a + b, 0) / stats.times.length : 0;
  const cats = Object.entries(stats.byCat) as [Category, { c: number; t: number }][];
  const bankroll = scoringOf(s) === "bankroll";
  const net = stats.bank - s.bankroll;
  const heading = bankroll ? (stats.bank < s.unit ? "Busted" : net >= 0 ? "Walked away up" : "Walked away down") : stats.score >= best && stats.score > 0 ? "New best" : "Session complete";
  const good = bankroll ? net >= 0 : stats.score >= best && stats.score > 0;
  useEffect(() => {
    if (good && stats.total) sfx.play("win");
  }, [good, stats.total]);
  const line = (k: string, v: ReactNode) => (
    <div key={k} className="flex items-baseline gap-2">
      <span>{k}</span>
      <span className="flex-1 border-b-2 border-dotted border-ink/40" />
      <span className="font-pencil text-xl leading-none">{v}</span>
    </div>
  );
  return (
    <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-4 py-8">
      <div className="w-full">
        <div className="paper @container space-y-5 px-6 py-7 text-sm">
          <div className="text-center">
            <div className="font-cut text-2xl leading-tight">Joe’s Blackjack Trainer</div>
            <div className="text-xs text-ink/75">
              {practisedLine(s)}, {fmtTime(durationMs)}
            </div>
          </div>
          <div className="border-y-2 border-dashed border-ink/45 py-4 text-center">
            <div className="font-cut text-6xl font-black leading-none">{bankroll ? fmtMoney(stats.bank) : stats.score.toLocaleString()}</div>
            {bankroll ? <div className={`mt-1 font-pencil text-2xl leading-none ${net >= 0 ? "text-pos" : "text-neg"}`}>{fmtMoney(net, true)}</div> : <div className="mt-1 text-xs">points</div>}
            <span className={`stamped mt-3 inline-block rounded border-[0.18rem] border-current px-3 py-1 text-2xl leading-none ${good ? "text-pos" : bankroll ? "text-neg" : "text-[#3a5f9f]"}`}>{heading}</span>
          </div>
          <div className="space-y-1.5">
            {line("Accuracy", `${accuracy}%`)}
            {line("Answered", `${stats.correct}/${stats.total}`)}
            {line("Best streak", stats.bestStreak)}
            {line("Average time", `${(avg / 1000).toFixed(1)}s`)}
            {stats.decisions > 0 && line("EV lost", `${fmtUnits(stats.evLost)} (${fmtMoney(stats.evLost * s.unit)})`)}
          </div>
          {cats.length > 0 && (
            <div className="space-y-2 border-t-2 border-dashed border-ink/45 pt-4">
              {cats.map(([k, v]) => {
                const pct = Math.round((v.c / v.t) * 100);
                return (
                  <div key={k} className="flex items-center gap-3 text-xs">
                    <span className="w-24">{CAT_LABEL[k]}</span>
                    <div className="h-2.5 flex-1 bg-ink/10">
                      <div className={`h-full ${pct >= 90 ? "bg-cut-green" : pct >= 70 ? "bg-cut-yellow" : "bg-cut-red"}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-10 text-right font-pencil text-lg leading-none">{pct}%</span>
                  </div>
                );
              })}
            </div>
          )}
          {stats.mistakes.length > 0 && (
            <div className="border-t-2 border-dashed border-ink/45 pt-4">
              <div className="mb-1 font-semibold">Mistakes</div>
              <div className="-mr-2 max-h-52 overflow-y-auto pr-2">
                <MistakeTable rows={stats.mistakes.map((m, i) => ({ key: i, situation: m.situation, given: m.given, correct: m.correct, ev: m.evLoss, title: m.explain }))} />
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <button onClick={onAgain} className={`${BUTTON_MAIN} flex items-center gap-2`}>
          Again <CornerDownLeft size="0.9375rem" />
        </button>
        <button onClick={onHome} className={BUTTON}>
          Home
        </button>
        {onReview && (
          <button onClick={onReview} className={BUTTON}>
            Review session
          </button>
        )}
      </div>
    </div>
  );
}

/** What the session was, for the top of the summary. */
const practisedLine = (s: Settings) => (s.sessionType === "training" ? "Training" : EXERCISES.find((e) => e.id === s.exercise)!.label);
