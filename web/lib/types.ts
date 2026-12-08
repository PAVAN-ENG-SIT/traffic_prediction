export interface Location {
  idx: number;
  geohash6: string;
  name: string;
  slug: string;
  region: string;
  lat: number;
  lng: number;
}

export interface CongestionLevel {
  key: string;
  label: string;
  color: string;
}

export interface CongestionConfig {
  [key: string]: { max: number; label: string; color: string };
}

export interface Meta {
  country: string;
  capital: string;
  regions: string[];
  bbox: { lat_min: number; lat_max: number; lng_min: number; lng_max: number };
  center: { lat: number; lng: number };
  cell_count: number;
  congestion: CongestionConfig;
  val_rmse: string;
  val_mae: string;
  baseline_rmse: string;
}

export interface HeatmapData {
  dow: number;
  slot: number;
  demands: number[];
}

export interface DayCurveData {
  location: Location;
  dow: number;
  curve: number[]; // 96 values
}
