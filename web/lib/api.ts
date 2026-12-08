import type { HeatmapData, DayCurveData, Meta, Location } from "./types";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:7860";

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json() as Promise<T>;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json() as Promise<T>;
}

export function fetchMeta(): Promise<Meta> {
  return getJson<Meta>("/meta");
}

/** Demand for all 1,329 cells at one (dow, slot). Array index = location idx. */
export function fetchHeatmap(dow: number, slot: number): Promise<HeatmapData> {
  return postJson<HeatmapData>("/heatmap", { dow, slot });
}

/** 96-slot (15-minute) demand curve for one location on one day of week. */
export function fetchDayCurve(slug: string, dow: number): Promise<DayCurveData> {
  return postJson<DayCurveData>("/day-curve", { slug, dow });
}

/** Resolve the current local time to (dow 0=Mon..6=Sun, slot 0..95). */
export function currentTimeToSlot(): { dow: number; slot: number } {
  const now = new Date();
  const dow = (now.getDay() + 6) % 7;
  const totalMinutes = now.getHours() * 60 + now.getMinutes();
  const slot = Math.floor(totalMinutes / 15) % 96;
  return { dow, slot };
}

/** Location names and coordinates, served as a static file. */
export async function fetchLocations(): Promise<Location[]> {
  const res = await fetch("/locations.json");
  if (!res.ok) throw new Error("Failed to load locations.json");
  return res.json() as Promise<Location[]>;
}
