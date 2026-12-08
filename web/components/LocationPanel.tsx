"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ReferenceLine, ResponsiveContainer,
} from "recharts";
import type { Location, Meta } from "@/lib/types";
import { getLevel, DOW_FULL, slotToTime } from "@/lib/congestion";
import { fetchDayCurve } from "@/lib/api";

// Module-level cache: curves survive closing and reopening the panel.
const curveCache = new Map<string, number[]>();

interface Props {
  location: Location;
  meta: Meta;
  dow: number;
  slot: number;
  allDemands: number[];          // current heatmap demands for nearby chips
  allLocations: Location[];
  onClose: () => void;
  onSelectNearby: (loc: Location) => void;
}

export default function LocationPanel({
  location, meta, dow, slot, allDemands, allLocations, onClose, onSelectNearby,
}: Props) {
  const [curve, setCurve]       = useState<number[] | null>(null);

  const demand = allDemands[location.idx] ?? 0;
  const level  = getLevel(demand, meta.congestion);

  // ---- fetch day curve (cached per location+dow) --------------------------
  useEffect(() => {
    let cancelled = false;
    const key = `${location.slug}:${dow}`;
    const cached = curveCache.get(key);
    // Clear the previous location's curve so it never shows under the new name.
    setCurve(cached ?? null);
    if (cached) return;

    fetchDayCurve(location.slug, dow)
      .then((d) => {
        curveCache.set(key, d.curve);
        if (!cancelled) setCurve(d.curve);
      })
      .catch(() => {
        if (!cancelled) setCurve(null);
      });
    return () => {
      cancelled = true;
    };
  }, [location.slug, dow]);

  // ---- best 1h window ------------------------------------------------------
  const bestWindow = useMemo(() => {
    if (!curve) return null;
    let bestStart = 0, bestAvg = Infinity;
    for (let i = 0; i <= 92; i++) {
      const avg = (curve[i] + curve[i+1] + curve[i+2] + curve[i+3]) / 4;
      if (avg < bestAvg) { bestAvg = avg; bestStart = i; }
    }
    return {
      start: slotToTime(bestStart),
      end:   slotToTime(bestStart + 4),
      avg:   Math.round(bestAvg * 100),
    };
  }, [curve]);

  // ---- chart data ----------------------------------------------------------
  const chartData = useMemo(
    () =>
      curve
        ? curve.map((v, i) => ({
            time:   slotToTime(i),
            demand: Math.round(v * 100),
          }))
        : [],
    [curve]
  );

  // ---- 4 nearest locations -------------------------------------------------
  const nearby = useMemo(() => {
    return [...allLocations]
      .map((l) => ({
        loc: l,
        dist:
          (l.lat - location.lat) ** 2 + (l.lng - location.lng) ** 2,
      }))
      .filter((x) => x.loc.idx !== location.idx)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 4)
      .map((x) => x.loc);
  }, [allLocations, location]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => { if (e.key === "Escape") onClose(); },
    [onClose]
  );

  return (
    <div
      role="dialog"
      aria-label={`Traffic details for ${location.name}`}
      onKeyDown={handleKeyDown}
      className="panel-slide-up absolute inset-x-0 bottom-0 z-20 max-h-[70%]
                 overflow-y-auto rounded-t-2xl border-t border-slate-700 bg-slate-900/95
                 shadow-2xl backdrop-blur
                 md:inset-y-0 md:bottom-auto md:left-auto md:right-0 md:w-96 md:max-h-none
                 md:rounded-none md:border-l md:border-t-0"
    >
      {/* drag handle */}
      <div className="flex justify-center pt-3 pb-1">
        <div className="w-10 h-1 rounded-full bg-slate-600" />
      </div>

      <div className="px-5 pb-8 space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-white leading-tight">{location.name}</h2>
            <span className="text-sm text-slate-400">
              <span className="inline-block bg-slate-800 text-slate-300 rounded px-2 py-0.5 text-xs mt-1">
                {location.region}
              </span>
            </span>
          </div>
          <button
            onClick={onClose}
            aria-label="Close panel"
            className="text-slate-400 hover:text-white transition flex-shrink-0 mt-1"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Congestion badge + gauge */}
        <div className="bg-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span
              className="text-lg font-bold uppercase tracking-wider px-3 py-1 rounded-lg"
              style={{ backgroundColor: level.color + "33", color: level.color }}
            >
              {level.label}
            </span>
            <span className="text-3xl font-bold text-white">{Math.round(demand * 100)}%</span>
          </div>

          <div className="h-3 bg-slate-700 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${demand * 100}%`, backgroundColor: level.color }}
            />
          </div>

          <p className="text-sm text-slate-400">
            On <strong className="text-slate-200">{DOW_FULL[dow]}</strong> at{" "}
            <strong className="text-slate-200">{slotToTime(slot)}</strong>
          </p>
        </div>

        {/* Day curve chart */}
        <div>
          <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-3">
            24-Hour Demand Curve — {DOW_FULL[dow]}
          </h3>
          {curve ? (
            <ResponsiveContainer width="100%" height={160}>
              <AreaChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
                <defs>
                  <linearGradient id="demandGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor={level.color} stopOpacity={0.5} />
                    <stop offset="95%" stopColor={level.color} stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                <XAxis
                  dataKey="time"
                  ticks={["0:00","4:00","8:00","12:00","16:00","20:00","23:45"]}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  interval="preserveStartEnd"
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: "#1e293b", border: "1px solid #475569", borderRadius: 8 }}
                  labelStyle={{ color: "#e2e8f0" }}
                  formatter={(v: number) => [`${v}%`, "Demand"]}
                />
                <ReferenceLine
                  x={slotToTime(slot)}
                  stroke="#ffffff"
                  strokeDasharray="4 2"
                  strokeWidth={1.5}
                />
                <Area
                  type="monotone"
                  dataKey="demand"
                  stroke={level.color}
                  strokeWidth={2}
                  fill="url(#demandGrad)"
                  dot={false}
                  activeDot={{ r: 4, fill: level.color }}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-40 flex items-center justify-center text-slate-500 text-sm animate-pulse">
              Loading curve…
            </div>
          )}
        </div>

        {/* Best time */}
        {bestWindow && (
          <div className="bg-slate-800/70 rounded-xl p-4 flex items-center gap-3">
            <span className="text-2xl">✈️</span>
            <div>
              <p className="text-sm font-semibold text-white">Best time to travel</p>
              <p className="text-sm text-slate-400">
                {bestWindow.start}–{bestWindow.end}{" "}
                <span className="text-green-400">(avg {bestWindow.avg}% demand)</span>
              </p>
            </div>
          </div>
        )}

        {/* Nearby locations */}
        <div>
          <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-3">
            Nearby Locations
          </h3>
          <div className="flex flex-wrap gap-2">
            {nearby.map((loc) => {
              const d = allDemands[loc.idx] ?? 0;
              const lv = getLevel(d, meta.congestion);
              return (
                <button
                  key={loc.slug}
                  onClick={() => onSelectNearby(loc)}
                  className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700
                             border border-slate-700 rounded-lg px-3 py-1.5
                             text-sm text-white transition"
                >
                  <span
                    className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ backgroundColor: lv.color }}
                  />
                  {loc.name}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
