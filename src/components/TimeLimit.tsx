"use client";

import { useEffect, useRef } from "react";
import { sfx } from "@/lib/sound";

/** The time left for a decision, as a bar along the top. It ticks each second and rings when time is up. */
export function TimeLimit({ left, limit, rang }: {
  /** milliseconds left, or null when nothing is being timed */
  left: number | null;
  limit: number;
  rang: boolean;
}) {
  const second = left === null ? null : Math.ceil(left / 1000);
  const last = useRef<number | null>(null);
  useEffect(() => {
    // Not on the first figure: that's the question appearing.
    if (second !== null && second > 0 && last.current !== null && second < last.current) sfx.ambient("tick", second * 1000 <= Math.max(1000, limit / 3) ? 0.9 : 0.5);
    last.current = second;
  }, [second, limit]);
  useEffect(() => {
    if (rang) sfx.play("alarm");
  }, [rang]);
  if (left === null) return null;
  return <div className="pointer-events-none absolute left-0 top-0 z-10 h-1.5 bg-cut-red" style={{ width: `${Math.max(0, (left / limit) * 100)}%` }} />;
}
