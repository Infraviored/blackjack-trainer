"use client";

import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";

const RELOADED_KEY = "bj-reloaded-for";
const EVERY_MS = 5 * 60_000;

const assetsOf = (doc: Document) =>
  [...doc.querySelectorAll("script[src], link[rel=stylesheet]")]
    .map((e) => e.getAttribute("src") ?? e.getAttribute("href") ?? "")
    .filter((u) => u.includes("/_next/static/"));

/** The files the site has now that this tab was not loaded with, as one string; null when the tab is up to date. */
async function newerVersion(): Promise<string | null> {
  try {
    const res = await fetch(location.pathname, { cache: "no-store" });
    if (!res.ok) return null;
    const mine = new Set(assetsOf(document));
    const theirs = assetsOf(new DOMParser().parseFromString(await res.text(), "text/html"));
    return theirs.filter((u) => !mine.has(u)).join() || null;
  } catch {
    return null; // offline: stay with what is here
  }
}

/**
 * A tab left open for hours keeps running the version it was opened with. This looks for a newer one whenever the
 * tab comes back, and now and then: it reloads by itself when `idle`, and otherwise shows a bar to do it.
 */
export function FreshPage({ idle, onBeforeReload }: { idle: boolean; onBeforeReload: () => void }) {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    if (isTauri() || process.env.NODE_ENV !== "production") return;
    const look = () => {
      if (document.visibilityState === "visible") void newerVersion().then(setVersion);
    };
    look();
    const timer = setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pageshow", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pageshow", look);
    };
  }, []);

  useEffect(() => {
    if (!version || !idle) return;
    try {
      // Once per version, so a stale cache can't make it reload for ever.
      if (sessionStorage.getItem(RELOADED_KEY) === version) return;
      sessionStorage.setItem(RELOADED_KEY, version);
    } catch {
      return;
    }
    location.reload();
  }, [version, idle]);

  if (!version || idle) return null;
  return (
    <button
      type="button"
      onClick={() => {
        onBeforeReload();
        location.reload();
      }}
      className="z-30 min-h-11 w-full shrink-0 border-b-2 border-ink bg-cut-yellow px-3 text-sm font-bold text-ink"
    >
      Neue Version da: Sitzung speichern und neu laden
    </button>
  );
}
