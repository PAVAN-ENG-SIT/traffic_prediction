"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchHeatmap } from "@/lib/api";

const SLOTS_PER_DAY = 96; // 15-minute intervals, verified against the backend array shape (7, 96, 1329)
const PREFETCH_CONCURRENCY = 6;

export interface HeatmapState {
  demands: number[];
  loading: boolean;
  error: string | null;
}

/**
 * Single owner of backend traffic data.
 *
 * - Caches every (dow, slot) response, so revisiting a time is instant.
 * - Deduplicates in-flight requests, so a slot is never fetched twice at once.
 * - Prefetches the rest of the selected day in the background with bounded concurrency.
 * - Ignores stale responses when the user moves on before a request finishes.
 */
export function useHeatmap(dow: number, slot: number): HeatmapState {
  const cacheRef = useRef(new Map<string, number[]>());
  const inflightRef = useRef(new Map<string, Promise<number[]>>());
  const requestedKeyRef = useRef("");
  const [state, setState] = useState<HeatmapState>({ demands: [], loading: true, error: null });

  const getDemands = useCallback((d: number, s: number): Promise<number[]> => {
    const key = `${d}:${s}`;
    const cached = cacheRef.current.get(key);
    if (cached) return Promise.resolve(cached);
    const inflight = inflightRef.current.get(key);
    if (inflight) return inflight;

    const request = fetchHeatmap(d, s)
      .then((res) => {
        cacheRef.current.set(key, res.demands);
        return res.demands;
      })
      .finally(() => {
        inflightRef.current.delete(key);
      });
    inflightRef.current.set(key, request);
    return request;
  }, []);

  // Load the requested slot.
  useEffect(() => {
    const key = `${dow}:${slot}`;
    requestedKeyRef.current = key;

    const cached = cacheRef.current.get(key);
    if (cached) {
      setState({ demands: cached, loading: false, error: null });
      return;
    }

    setState((prev) => ({ ...prev, loading: true }));
    getDemands(dow, slot)
      .then((demands) => {
        if (requestedKeyRef.current === key) setState({ demands, loading: false, error: null });
      })
      .catch(() => {
        if (requestedKeyRef.current === key) {
          setState({ demands: [], loading: false, error: "Traffic data is unavailable right now." });
        }
      });
  }, [dow, slot, getDemands]);

  // Prefetch the remaining slots of the selected day.
  useEffect(() => {
    let cancelled = false;
    const pending: number[] = [];
    for (let s = 0; s < SLOTS_PER_DAY; s++) {
      if (!cacheRef.current.has(`${dow}:${s}`)) pending.push(s);
    }

    let cursor = 0;
    const worker = async () => {
      while (!cancelled && cursor < pending.length) {
        const s = pending[cursor++];
        try {
          await getDemands(dow, s);
        } catch {
          // Failures are reported when the user actually requests that slot.
        }
      }
    };
    for (let k = 0; k < PREFETCH_CONCURRENCY; k++) void worker();

    return () => {
      cancelled = true;
    };
  }, [dow, getDemands]);

  return state;
}
