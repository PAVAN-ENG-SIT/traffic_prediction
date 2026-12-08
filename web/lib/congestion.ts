import type { CongestionConfig, CongestionLevel } from "./types";

export function getLevel(demand: number, congestion: CongestionConfig): CongestionLevel {
  for (const [key, cfg] of Object.entries(congestion)) {
    if (demand <= cfg.max) {
      return { key, label: cfg.label, color: cfg.color };
    }
  }
  return { key: "severe", label: "Severely congested", color: "#991b1b" };
}

export const DOW_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DOW_FULL   = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function slotToTime(slot: number): string {
  const hour   = Math.floor(slot / 4);
  const minute = (slot % 4) * 15;
  return `${hour}:${String(minute).padStart(2, "0")}`;
}
