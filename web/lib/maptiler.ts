import type { StyleSpecification } from "maplibre-gl";

/**
 * MapTiler configuration.
 *
 * NEXT_PUBLIC_MAPTILER_KEY is embedded in the browser bundle by design (MapTiler keys
 * are public). Restrict it to your domains in the MapTiler dashboard.
 */
const KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY?.trim() ?? "";
const STYLE_ID = process.env.NEXT_PUBLIC_MAPTILER_STYLE?.trim() || "streets-v2-dark";

/** Where the basemap came from. Reported to the UI so it can explain missing tiles. */
export type BasemapStatus = "maptiler" | "fallback" | "no-key";

/** MapTiler Streets style URL, or null when no key is configured. */
export function maptilerStyleUrl(): string | null {
  if (!KEY) return null;
  return (
    `https://api.maptiler.com/maps/${encodeURIComponent(STYLE_ID)}/style.json` +
    `?key=${encodeURIComponent(KEY)}`
  );
}

/**
 * Plain background style used when MapTiler is unavailable. The Telvara layers still
 * render, but there are no base tiles.
 */
export const FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  name: "Telvara fallback",
  sources: {},
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#0b1220" } },
  ],
};

/** Initial view: the island bounding box (SW, NE), with a small margin. */
export const TELVARA_BOUNDS: [[number, number], [number, number]] = [
  [90.575, -5.495],
  [90.985, -5.228],
];

/** Panning limit, a little wider than the island. */
export const TELVARA_MAX_BOUNDS: [[number, number], [number, number]] = [
  [90.5, -5.56],
  [91.06, -5.16],
];
