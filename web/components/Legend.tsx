"use client";

import type { CongestionConfig } from "@/lib/types";

interface Props {
  congestion: CongestionConfig;
}

export default function Legend({ congestion }: Props) {
  return (
    <div className="pointer-events-none rounded-lg border border-white/10 bg-slate-950/75 px-3 py-2 text-xs text-slate-200 shadow-lg backdrop-blur">
      <div className="mb-1.5 font-semibold uppercase tracking-wider text-slate-400">Traffic</div>
      <ul className="space-y-1">
        {Object.entries(congestion).map(([key, cfg]) => (
          <li key={key} className="flex items-center gap-2">
            <span
              className="inline-block h-3 w-3 shrink-0 rounded-sm"
              style={{ backgroundColor: cfg.color }}
            />
            <span>{cfg.label}</span>
          </li>
        ))}
        <li className="flex items-center gap-2 text-slate-400">
          <span className="inline-block h-3 w-3 shrink-0 rounded-sm bg-slate-700" />
          <span>No data</span>
        </li>
      </ul>
    </div>
  );
}
