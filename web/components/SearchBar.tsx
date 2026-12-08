"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import type { Location, CongestionConfig } from "@/lib/types";
import { getLevel } from "@/lib/congestion";

interface Props {
  locations: Location[];
  congestion: CongestionConfig;
  demands: number[];
  onSelect: (loc: Location) => void;
}

export default function SearchBar({ locations, congestion, demands, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen]   = useState(false);
  const inputRef          = useRef<HTMLInputElement>(null);
  const containerRef      = useRef<HTMLDivElement>(null);

  const q = query.trim().toLowerCase();

  const suggestions: Location[] = q.length === 0
    ? []
    : locations
        .filter((l) => l.name.toLowerCase().includes(q) || l.region.toLowerCase().includes(q))
        .slice(0, 8);

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setQuery(v);
    setOpen(v.trim().length > 0);
  }, []);

  const handleSelect = useCallback(
    (loc: Location) => {
      setQuery(loc.name);
      setOpen(false);
      onSelect(loc);
      inputRef.current?.blur();
    },
    [onSelect]
  );

  const handleClear = useCallback(() => {
    setQuery("");
    setOpen(false);
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  return (
    <div ref={containerRef} className="relative w-full max-w-xl mx-auto">
      <div className="relative">
        <svg
          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5 pointer-events-none"
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
        </svg>

        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={handleChange}
          onFocus={() => { if (q.length > 0) setOpen(true); }}
          placeholder="Search locations in Telvara…"
          className="w-full bg-slate-800/80 border border-slate-600 rounded-xl
                     pl-10 pr-10 py-3.5 text-white placeholder-slate-500
                     focus:outline-none focus:ring-2 focus:ring-blue-500/60 focus:border-blue-500
                     transition text-base"
        />

        {query.length > 0 && (
          <button
            onClick={handleClear}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition"
            aria-label="Clear search"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {open && suggestions.length > 0 && (
        <ul className="absolute z-50 mt-1 w-full bg-slate-800 border border-slate-600 rounded-xl shadow-2xl overflow-hidden">
          {suggestions.map((loc) => {
            const demand = demands[loc.idx] ?? 0;
            const level  = getLevel(demand, congestion);
            return (
              <li key={loc.slug}>
                <button
                  onMouseDown={(e) => { e.preventDefault(); handleSelect(loc); }}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-slate-700 transition text-left"
                >
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: level.color }} />
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold text-white truncate">{loc.name}</span>
                    <span className="block text-xs text-slate-400">{loc.region}</span>
                  </span>
                  <span className="text-xs text-slate-500 flex-shrink-0">
                    {Math.round(demand * 100)}%
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {open && q.length > 0 && suggestions.length === 0 && (
        <div className="absolute z-50 mt-1 w-full bg-slate-800 border border-slate-600
                        rounded-xl px-4 py-3 text-slate-400 text-sm shadow-2xl">
          No locations found for &quot;{query}&quot;
        </div>
      )}
    </div>
  );
}
