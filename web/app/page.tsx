
"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";

import SearchBar from "@/components/SearchBar";
import TimeControls from "@/components/TimeControls";
import Legend from "@/components/Legend";
import LocationPanel from "@/components/LocationPanel";

import { useHeatmap } from "@/hooks/useHeatmap";
import {
  fetchLocations,
  fetchMeta,
  currentTimeToSlot,
} from "@/lib/api";

import type { BasemapStatus } from "@/lib/maptiler";
import type { Location, Meta } from "@/lib/types";

// Explicitly define the props accepted by TelvaraMap.
type TelvaraMapProps = {
  locations: Location[];
  meta: Meta;
  demands: number[];
  selectedLocation: Location | null;
  onCellClick: (loc: Location) => void;
  onBasemapStatus?: (status: BasemapStatus) => void;
};

// MapLibre needs window, so load it only on the client.
const TelvaraMap = dynamic<TelvaraMapProps>(
  () => import("@/components/TelvaraMap"),
  {
    ssr: false,
    loading: () => (
      <div className="absolute inset-0 animate-pulse bg-slate-900" />
    ),
  }
);

const PLAY_INTERVAL_MS = 120;

const FALLBACK_META: Meta = {
  country: "Republic of Telvara",
  capital: "Veramid",
  regions: ["Veramid", "Norvel", "Santhara", "Pruvan", "Mirenkov"],
  bbox: {
    lat_min: -5.49,
    lat_max: -5.24,
    lng_min: 90.59,
    lng_max: 90.97,
  },
  center: {
    lat: -5.362,
    lng: 90.78,
  },
  cell_count: 1329,
  congestion: {
    free: {
      max: 0.05,
      label: "Free flowing",
      color: "#22c55e",
    },
    light: {
      max: 0.15,
      label: "Light traffic",
      color: "#86efac",
    },
    moderate: {
      max: 0.30,
      label: "Moderate",
      color: "#fbbf24",
    },
    heavy: {
      max: 0.55,
      label: "Heavy traffic",
      color: "#f97316",
    },
    severe: {
      max: 0.80,
      label: "Very heavy",
      color: "#ef4444",
    },
    critical: {
      max: 1.00,
      label: "Severely congested",
      color: "#991b1b",
    },
  },
  val_rmse: "—",
  val_mae: "—",
  baseline_rmse: "—",
};

const BASEMAP_NOTES: Partial<Record<BasemapStatus, string>> = {
  "no-key":
    "No MapTiler key set. Showing a plain basemap. Add NEXT_PUBLIC_MAPTILER_KEY to web/.env.local.",
  fallback:
    "MapTiler could not be loaded (check the key and its allowed domains). Showing a plain basemap.",
};

export default function TrafficMapPage() {
  // Bootstrap data
  const [locations, setLocations] = useState<Location[]>([]);
  const [meta, setMeta] = useState<Meta>(FALLBACK_META);
  const [apiOffline, setApiOffline] = useState(false);
  const [basemapStatus, setBasemapStatus] =
    useState<BasemapStatus>("maptiler");
  const [locationsError, setLocationsError] = useState(false);

  // Time state
  const [dow, setDow] = useState(0);
  const [slot, setSlot] = useState(0);
  const [playing, setPlaying] = useState(false);

  // UI state
  const [selectedLocation, setSelectedLocation] =
    useState<Location | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);

  const {
    demands,
    loading: trafficLoading,
    error: trafficError,
  } = useHeatmap(dow, slot);

  // Set the initial time.
  useEffect(() => {
    const now = currentTimeToSlot();
    setDow(now.dow);
    setSlot(now.slot);
  }, []);

  // Fetch locations and metadata.
  useEffect(() => {
    fetchLocations()
      .then(setLocations)
      .catch(() => setLocationsError(true));

    fetchMeta()
      .then(setMeta)
      .catch(() => setApiOffline(true));
  }, []);

  // Play traffic simulation.
  useEffect(() => {
    if (!playing) return;

    const id = setInterval(() => {
      setSlot((s) => (s + 1) % 96);
    }, PLAY_INTERVAL_MS);

    return () => clearInterval(id);
  }, [playing]);

  const handleDowChange = useCallback((d: number) => {
    setPlaying(false);
    setDow(d);
  }, []);

  const handleSlotChange = useCallback((s: number) => {
    setPlaying(false);
    setSlot(s);
  }, []);

  const handleNow = useCallback(() => {
    setPlaying(false);

    const now = currentTimeToSlot();
    setDow(now.dow);
    setSlot(now.slot);
  }, []);

  const handleCellClick = useCallback((loc: Location) => {
    setSelectedLocation(loc);
    setPlaying(false);
  }, []);

  const handleClosePanel = useCallback(() => {
    setSelectedLocation(null);
  }, []);

  const handleBasemapStatus = useCallback(
    (status: BasemapStatus) => {
      setBasemapStatus(status);
    },
    []
  );

  const ready = locations.length > 0;
  const basemapNote = BASEMAP_NOTES[basemapStatus];

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-[#070b14] text-slate-200">
      {/* Header */}
      <header className="relative z-30 flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-white/5 bg-[#0b1120] px-4 py-3 md:px-6">
        <div className="mr-auto flex items-center gap-3">
          <span
            className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-500/15 text-emerald-400"
            aria-hidden="true"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 17c3-4 6 2 9-2s6 2 9-2M3 7c3-4 6 2 9-2s6 2 9-2"
              />
            </svg>
          </span>

          <div className="leading-tight">
            <h1 className="text-base font-semibold text-white">
              Telvara
            </h1>
            <p className="text-xs text-slate-400">
              Traffic Intelligence
            </p>
          </div>

          <button
            onClick={() => setAboutOpen((v) => !v)}
            className="ml-1 rounded p-1 text-slate-500 transition hover:text-slate-200"
            aria-label="About this map"
            aria-expanded={aboutOpen}
          >
            <svg
              className="h-4 w-4"
              fill="currentColor"
              viewBox="0 0 20 20"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0zm-7-4a1 1 0 1 1 2 0 1 1 0 0 1-2 0zM9 9a1 1 0 0 0 0 2v3a1 1 0 0 0 1 1h1a1 1 0 1 0 0-2V9a1 1 0 0 0-1-1H9z"
              />
            </svg>
          </button>
        </div>

        <div className="order-last w-full md:order-none md:w-96">
          {ready ? (
            <SearchBar
              locations={locations}
              congestion={meta.congestion}
              demands={demands}
              onSelect={handleCellClick}
            />
          ) : (
            <div className="h-10 animate-pulse rounded-xl bg-slate-800/60" />
          )}
        </div>

        {aboutOpen && (
          <div className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-sm text-slate-400">
            Telvara is a simulated country. Traffic is predicted by a
            LightGBM model trained on anonymised mobility data, with one
            prediction per 15-minute slot for each of 1,329 geohash-6 cells.

            <span className="mt-1 block text-slate-500">
              Validation RMSE {meta.val_rmse} · MAE {meta.val_mae} ·
              Baseline RMSE {meta.baseline_rmse}
            </span>
          </div>
        )}
      </header>

      {/* Time controls */}
      <div className="relative z-20 border-b border-white/5 bg-[#0b1120]/90 px-4 py-3 md:px-6">
        <TimeControls
          dow={dow}
          slot={slot}
          playing={playing}
          onDowChange={handleDowChange}
          onSlotChange={handleSlotChange}
          onTogglePlay={() => setPlaying((v) => !v)}
          onNow={handleNow}
        />
      </div>

      {/* Map */}
      <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <TelvaraMap
          locations={locations}
          meta={meta}
          demands={demands}
          selectedLocation={selectedLocation}
          onCellClick={handleCellClick}
          onBasemapStatus={handleBasemapStatus}
        />

        {/* Status messages */}
        <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-sm flex-col gap-2">
          {apiOffline && (
            <div className="rounded-lg border border-amber-700/60 bg-amber-950/80 px-3 py-2 text-xs text-amber-300 backdrop-blur">
              Traffic API offline. Start the backend at{" "}
              <code className="text-amber-200">
                {process.env.NEXT_PUBLIC_API_URL ?? "localhost:7860"}
              </code>.
            </div>
          )}

          {locationsError && (
            <div className="rounded-lg border border-red-800/60 bg-red-950/80 px-3 py-2 text-xs text-red-300 backdrop-blur">
              Could not load location data (<code>/locations.json</code>).
            </div>
          )}

          {trafficError && (
            <div className="rounded-lg border border-red-800/60 bg-red-950/80 px-3 py-2 text-xs text-red-300 backdrop-blur">
              {trafficError}
            </div>
          )}

          {basemapNote && (
            <div className="rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs text-slate-300 backdrop-blur">
              {basemapNote}
            </div>
          )}

          {trafficLoading && !trafficError && (
            <div className="w-fit rounded-full border border-slate-700 bg-slate-900/90 px-3 py-1 text-xs text-slate-400 backdrop-blur">
              Loading traffic…
            </div>
          )}
        </div>

        {/* Desktop legend */}
        <div className="absolute bottom-6 left-3 z-10 hidden sm:block">
          <Legend congestion={meta.congestion} />
        </div>

        {/* Selected location panel */}
        {selectedLocation && (
          <LocationPanel
            location={selectedLocation}
            meta={meta}
            dow={dow}
            slot={slot}
            allDemands={demands}
            allLocations={locations}
            onClose={handleClosePanel}
            onSelectNearby={setSelectedLocation}
          />
        )}
      </main>

      {/* Mobile legend */}
      <div className="border-t border-white/5 bg-[#0b1120] px-4 py-2 sm:hidden">
        <Legend congestion={meta.congestion} />
      </div>
    </div>
  );
}
