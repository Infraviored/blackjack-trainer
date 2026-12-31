"use client";

import { Minus, Plus } from "lucide-react";
import { ReactNode } from "react";
import { sfx } from "@/lib/sound";

export function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="border-b border-dashed border-ink/35 py-5 first:pt-0">
      <h3 className="mb-3 font-cut text-xl leading-none">{title}</h3>
      <div className="space-y-3">{children}</div>
      {note && <p className="mt-3 text-xs leading-relaxed text-ink/70">{note}</p>}
    </section>
  );
}

export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-32">
        <div className="text-sm">{label}</div>
        {hint && <div className="text-xs text-ink/70">{hint}</div>}
      </div>
      <div className="max-w-full">{children}</div>
    </div>
  );
}

/** An on/off switch. */
export function Toggle({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      disabled={disabled}
      onClick={() => {
        sfx.play("click");
        onChange(!value);
      }}
      className={`h-11 w-16 rounded-lg border text-sm font-semibold disabled:opacity-35 ${value ? "border-ink bg-cut-green" : "border-ink/30 bg-ink/10"}`}
    >
      {value ? "On" : "Off"}
    </button>
  );
}

/** Takes up its bold width either way, so choosing something never nudges its neighbours. */
export function Steady({ children }: { children: ReactNode }) {
  return (
    <span className="grid justify-items-center">
      <span className="invisible font-semibold [grid-area:1/1]" aria-hidden>
        {children}
      </span>
      <span className="[grid-area:1/1]">{children}</span>
    </span>
  );
}

/** The look of an option that can be picked: filled in when it is. */
export const picked = (on: boolean) => (on ? "border-ink bg-cut-yellow font-semibold" : "border-ink/25 bg-white");

/** A row of options, one of them picked. */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex max-w-full flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          title={o.title}
          aria-pressed={o.value === value}
          onClick={() => {
            if (o.value === value) return;
            sfx.play("pencil");
            onChange(o.value);
          }}
          className={`flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-lg border px-2.5 text-[0.8125rem] ${picked(o.value === value)}`}
        >
          <Steady>{o.label}</Steady>
        </button>
      ))}
    </div>
  );
}

export function Stepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  format,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const go = (v: number) => {
    sfx.play("click");
    onChange(clamp(v));
  };
  const btn = "paper paper-button flex h-11 w-11 items-center justify-center [--sheet:var(--color-cut-yellow)]";
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Decrease" className={btn} onClick={() => go(value - step)}>
        <Minus size="0.8125rem" strokeWidth={3} />
      </button>
      <span className="min-w-18 whitespace-nowrap text-center font-pencil text-lg leading-none">{format ? format(value) : value}</span>
      <button type="button" aria-label="Increase" className={btn} onClick={() => go(value + step)}>
        <Plus size="0.8125rem" strokeWidth={3} />
      </button>
    </div>
  );
}

/** An option that can be switched on and off by itself. */
export function Chip({ active, onClick, children, title }: { active: boolean; onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        sfx.play(active ? "click" : "snip");
        onClick();
      }}
      title={title}
      aria-pressed={active}
      className={`min-h-11 min-w-11 rounded-lg border px-3 text-sm ${picked(active)}`}
    >
      <Steady>{children}</Steady>
    </button>
  );
}
