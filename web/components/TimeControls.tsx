"use client";

import { DOW_FULL, DOW_LABELS, slotToTime } from "@/lib/congestion";

interface Props {
  dow: number;
  slot: number;
  playing: boolean;
  onDowChange: (dow: number) => void;
  onSlotChange: (slot: number) => void;
  onTogglePlay: () => void;
  onNow: () => void;
}

export default function TimeControls({
  dow,
  slot,
  playing,
  onDowChange,
  onSlotChange,
  onTogglePlay,
  onNow,
}: Props) {
  return (
    <div className="flex flex-col gap-3">
      {/* Seven-day selector */}
      <div role="tablist" aria-label="Day of week" className="flex gap-1.5 overflow-x-auto pb-1">
        {DOW_FULL.map((full, i) => {
          const active = dow === i;
          const weekend = i >= 5;
          return (
            <button
              key={full}
              role="tab"
              aria-selected={active}
              onClick={() => onDowChange(i)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition
                ${active
                  ? "bg-emerald-500 text-slate-950 shadow"
                  : weekend
                    ? "bg-slate-800 text-amber-300 hover:bg-slate-700"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
            >
              <span className="hidden sm:inline">{full}</span>
              <span className="sm:hidden">{DOW_LABELS[i]}</span>
            </button>
          );
        })}
      </div>

      {/* Time slider */}
      <div className="flex items-center gap-3">
        <button
          onClick={onTogglePlay}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-700 text-white transition hover:bg-slate-600"
          aria-label={playing ? "Pause" : "Play"}
        >
          {playing ? (
            <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M6 4h3v12H6zM11 4h3v12h-3z" />
            </svg>
          ) : (
            <svg className="ml-0.5 h-4 w-4" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5 3.5v13l11-6.5z" />
            </svg>
          )}
        </button>

        <input
          type="range"
          min={0}
          max={95}
          step={1}
          value={slot}
          onChange={(e) => onSlotChange(Number(e.target.value))}
          aria-label="Time of day"
          className="flex-1 accent-emerald-500"
        />

        <span className="w-12 shrink-0 text-right font-mono text-sm text-slate-200" aria-live="polite">
          {slotToTime(slot)}
        </span>

        <button
          onClick={onNow}
          className="shrink-0 rounded-md border border-slate-600 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
        >
          Now
        </button>
      </div>
    </div>
  );
}
