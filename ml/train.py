"""
Telvara Traffic Intelligence — training pipeline.

Steps:
  1. Load training.csv
  2. Generate / load locations
  3. 80/20 temporal split (days 1-49 / 50-61)
  4. Engineer features (no look-ahead)
  5. Train LightGBM with early stopping, report val RMSE/MAE vs naive baseline
  6. Retrain on full dataset (all 61 days) with final agg tables
  7. Precompute ALL 7×96×1329 predictions into float32 array
  8. Save artifacts: precomputed.npy, locations.json, meta.json

Usage:
    pip install -r requirements.txt
    python train.py
"""
import json
import os
import sys
import time

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.metrics import mean_absolute_error, mean_squared_error

# Project-local import
sys.path.insert(0, os.path.dirname(__file__))
from generate_locations import build_locations

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
BASE = os.path.dirname(os.path.abspath(__file__))
DATA_PATH = os.path.join(BASE, "data", "training.csv")
ARTIFACTS = os.path.join(BASE, "artifacts")
os.makedirs(ARTIFACTS, exist_ok=True)

TRAIN_DAYS = 49

FEATURE_COLS = [
    "lat", "lng", "hour", "minute", "slot", "dow",
    "sin_slot", "cos_slot", "sin_dow", "cos_dow",
    "gh_mean", "gh_std", "gh_median", "gh_hour_mean", "gh_dow_mean", "hr_dow_mean",
]


# ---------------------------------------------------------------------------
# Feature engineering
# ---------------------------------------------------------------------------
def engineer_features(df: pd.DataFrame, locations_df: pd.DataFrame,
                       agg_tables: dict | None = None,
                       is_train: bool = True) -> tuple[pd.DataFrame, dict]:
    df = df.copy()

    df["hour"]   = df["timestamp"].str.split(":").str[0].astype(int)
    df["minute"] = df["timestamp"].str.split(":").str[1].astype(int)
    df["slot"]   = df["hour"] * 4 + df["minute"] // 15
    df["dow"]    = (df["day"] - 1) % 7

    df["sin_slot"] = np.sin(2 * np.pi * df["slot"] / 96)
    df["cos_slot"] = np.cos(2 * np.pi * df["slot"] / 96)
    df["sin_dow"]  = np.sin(2 * np.pi * df["dow"] / 7)
    df["cos_dow"]  = np.cos(2 * np.pi * df["dow"] / 7)

    geo_lookup = locations_df.set_index("geohash6")[["lat", "lng"]].to_dict("index")
    df["lat"] = df["geohash6"].map(lambda g: geo_lookup[g]["lat"])
    df["lng"] = df["geohash6"].map(lambda g: geo_lookup[g]["lng"])

    if is_train:
        gh_stats = df.groupby("geohash6")["demand"].agg(["mean", "std", "median"]).rename(
            columns={"mean": "gh_mean", "std": "gh_std", "median": "gh_median"})
        gh_hr    = df.groupby(["geohash6", "hour"])["demand"].mean().rename("gh_hour_mean")
        gh_dow   = df.groupby(["geohash6", "dow"])["demand"].mean().rename("gh_dow_mean")
        hr_dow   = df.groupby(["hour", "dow"])["demand"].mean().rename("hr_dow_mean")
        global_mean = df["demand"].mean()
        agg_tables = {
            "gh_stats": gh_stats,
            "gh_hr": gh_hr,
            "gh_dow": gh_dow,
            "hr_dow": hr_dow,
            "global_mean": global_mean,
        }

    df = df.merge(agg_tables["gh_stats"].reset_index(), on="geohash6", how="left")
    df = df.merge(agg_tables["gh_hr"].reset_index(), on=["geohash6", "hour"], how="left")
    df = df.merge(agg_tables["gh_dow"].reset_index(), on=["geohash6", "dow"], how="left")
    df = df.merge(agg_tables["hr_dow"].reset_index(), on=["hour", "dow"], how="left")

    gm = agg_tables["global_mean"]
    for col in ["gh_mean", "gh_std", "gh_median", "gh_hour_mean", "gh_dow_mean", "hr_dow_mean"]:
        df[col] = df[col].fillna(gm)

    return df, agg_tables


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main() -> None:
    # ---- 1. Load data -------------------------------------------------------
    if not os.path.exists(DATA_PATH):
        print(f"ERROR: {DATA_PATH} not found. Place training.csv in ml/data/", file=sys.stderr)
        sys.exit(1)

    print("Loading training.csv …")
    t0 = time.time()
    df = pd.read_csv(DATA_PATH)
    print(f"  {len(df):,} rows loaded in {time.time()-t0:.1f}s")
    print(f"  Columns: {list(df.columns)}")
    print(f"  Days range: {df['day'].min()} – {df['day'].max()}")

    # ---- 2. Locations -------------------------------------------------------
    geohashes = df["geohash6"].unique().tolist()
    print(f"\nBuilding {len(geohashes)} locations …")
    locations = build_locations(geohashes)
    locations_df = pd.DataFrame(locations)
    print(f"  {len(locations_df)} locations, sample: {locations[0]}")

    # ---- 3. Temporal split --------------------------------------------------
    train_df = df[df["day"] <= TRAIN_DAYS].copy()
    test_df  = df[df["day"] >  TRAIN_DAYS].copy()
    print(f"\nTemporal split: train={len(train_df):,} rows (days 1-{TRAIN_DAYS})  "
          f"test={len(test_df):,} rows (days {TRAIN_DAYS+1}-{df['day'].max()})")

    # ---- 4. Feature engineering (train only for agg tables) -----------------
    print("\nEngineering features …")
    train_feats, agg_tables = engineer_features(train_df, locations_df, is_train=True)
    test_feats,  _          = engineer_features(test_df,  locations_df, agg_tables, is_train=False)

    X_train, y_train = train_feats[FEATURE_COLS], train_feats["demand"]
    X_test,  y_test  = test_feats[FEATURE_COLS],  test_feats["demand"]
    print(f"  Train features: {X_train.shape}  |  Test: {X_test.shape}")

    # ---- 5. LightGBM with early stopping ------------------------------------
    print("\nTraining LightGBM …")
    model = lgb.LGBMRegressor(
        n_estimators=2000,
        learning_rate=0.03,
        num_leaves=128,
        min_child_samples=200,
        subsample=0.8,
        colsample_bytree=0.8,
        random_state=42,
        n_jobs=-1,
    )
    model.fit(
        X_train, y_train,
        eval_set=[(X_test, y_test)],
        callbacks=[lgb.early_stopping(50), lgb.log_evaluation(200)],
    )

    preds = model.predict(X_test).clip(0, 1)
    val_rmse = float(np.sqrt(mean_squared_error(y_test, preds)))
    val_mae  = float(mean_absolute_error(y_test, preds))

    # Naive baseline: predict gh_mean for each row
    baseline_preds = test_feats["gh_mean"].values.clip(0, 1)
    baseline_rmse  = float(np.sqrt(mean_squared_error(y_test, baseline_preds)))

    print(f"\n{'='*50}")
    print(f"  Val RMSE  : {val_rmse:.6f}")
    print(f"  Val MAE   : {val_mae:.6f}")
    print(f"  Baseline RMSE (gh_mean): {baseline_rmse:.6f}")
    improvement = (baseline_rmse - val_rmse) / baseline_rmse * 100
    print(f"  Improvement over baseline: {improvement:.1f}%")
    print(f"{'='*50}\n")

    # ---- 6. Retrain on ALL data with final agg tables -----------------------
    print("Retraining on full dataset for production artifacts …")
    full_feats, full_agg_tables = engineer_features(df, locations_df, is_train=True)
    X_full, y_full = full_feats[FEATURE_COLS], full_feats["demand"]

    prod_model = lgb.LGBMRegressor(
        n_estimators=model.best_iteration_ + 50,  # slightly more than best validation iteration
        learning_rate=0.03,
        num_leaves=128,
        min_child_samples=200,
        subsample=0.8,
        colsample_bytree=0.8,
        random_state=42,
        n_jobs=-1,
    )
    prod_model.fit(X_full, y_full, callbacks=[lgb.log_evaluation(200)])
    print(f"  Production model trained with {prod_model.n_estimators} trees")

    # ---- 7. Precompute all 7×96×1329 predictions ----------------------------
    print(f"\nPrecomputing {7*96*len(locations_df):,} predictions …")
    n_loc = len(locations_df)
    precomputed = np.zeros((7, 96, n_loc), dtype=np.float32)

    # Build per-geohash lookup for fast agg feature access
    gh_stats_dict = full_agg_tables["gh_stats"].to_dict("index")
    gh_hr_dict    = full_agg_tables["gh_hr"].to_dict()
    gh_dow_dict   = full_agg_tables["gh_dow"].to_dict()
    hr_dow_dict   = full_agg_tables["hr_dow"].to_dict()
    global_mean   = full_agg_tables["global_mean"]

    t_precompute = time.time()
    iteration = 0
    total_iters = 7 * 96

    for dow_val in range(7):
        for slot_val in range(96):
            hour_val   = slot_val // 4
            minute_val = (slot_val % 4) * 15

            sin_slot = np.sin(2 * np.pi * slot_val / 96)
            cos_slot = np.cos(2 * np.pi * slot_val / 96)
            sin_dow  = np.sin(2 * np.pi * dow_val / 7)
            cos_dow  = np.cos(2 * np.pi * dow_val / 7)

            rows = []
            for _, loc_row in locations_df.iterrows():
                gh = loc_row["geohash6"]
                stats = gh_stats_dict.get(gh, {})
                rows.append({
                    "lat":          loc_row["lat"],
                    "lng":          loc_row["lng"],
                    "hour":         hour_val,
                    "minute":       minute_val,
                    "slot":         slot_val,
                    "dow":          dow_val,
                    "sin_slot":     sin_slot,
                    "cos_slot":     cos_slot,
                    "sin_dow":      sin_dow,
                    "cos_dow":      cos_dow,
                    "gh_mean":      stats.get("gh_mean",   global_mean),
                    "gh_std":       stats.get("gh_std",    0.0),
                    "gh_median":    stats.get("gh_median", global_mean),
                    "gh_hour_mean": gh_hr_dict.get((gh, hour_val), global_mean),
                    "gh_dow_mean":  gh_dow_dict.get((gh, dow_val), global_mean),
                    "hr_dow_mean":  hr_dow_dict.get((hour_val, dow_val), global_mean),
                })

            batch = pd.DataFrame(rows)
            batch_preds = prod_model.predict(batch[FEATURE_COLS]).clip(0, 1).astype(np.float32)
            precomputed[dow_val, slot_val, :] = batch_preds

            iteration += 1
            if iteration % 100 == 0 or iteration == total_iters:
                elapsed = time.time() - t_precompute
                eta = elapsed / iteration * (total_iters - iteration)
                print(f"  {iteration}/{total_iters} ({iteration/total_iters*100:.0f}%)  "
                      f"elapsed={elapsed:.0f}s  eta={eta:.0f}s")

    print(f"  Precompute done in {time.time()-t_precompute:.1f}s")
    print(f"  Array shape: {precomputed.shape}  dtype: {precomputed.dtype}")
    print(f"  Array size: {precomputed.nbytes / 1e6:.1f} MB")

    # ---- 8. Save artifacts --------------------------------------------------
    print("\nSaving artifacts …")

    np.save(os.path.join(ARTIFACTS, "precomputed.npy"), precomputed)
    print(f"  precomputed.npy → {ARTIFACTS}")

    locations_path = os.path.join(ARTIFACTS, "locations.json")
    with open(locations_path, "w") as f:
        json.dump(locations, f, indent=2)
    print(f"  locations.json → {ARTIFACTS}")

    # Copy locations.json to web/public/
    web_public = os.path.join(BASE, "..", "web", "public", "locations.json")
    os.makedirs(os.path.dirname(web_public), exist_ok=True)
    with open(web_public, "w") as f:
        json.dump(locations, f, indent=2)
    print(f"  locations.json → web/public/")

    meta = {
        "country": "Telvara",
        "capital": "Veramid",
        "regions": ["Norvel", "Santhara", "Pruvan", "Mirenkov", "Veramid"],
        "bbox": {
            "lat_min": -5.485, "lat_max": -5.238,
            "lng_min": 90.588, "lng_max": 90.972,
        },
        "center": {"lat": -5.362, "lng": 90.780},
        "cell_count": len(locations),
        "congestion": {
            "free":       {"max": 0.05, "label": "Free flowing",       "color": "#22c55e"},
            "light":      {"max": 0.15, "label": "Light traffic",      "color": "#86efac"},
            "moderate":   {"max": 0.30, "label": "Moderate",           "color": "#fbbf24"},
            "heavy":      {"max": 0.55, "label": "Heavy traffic",      "color": "#f97316"},
            "very_heavy": {"max": 0.80, "label": "Very heavy",         "color": "#ef4444"},
            "severe":     {"max": 1.00, "label": "Severely congested", "color": "#991b1b"},
        },
        "val_rmse": f"{val_rmse:.6f}",
        "val_mae":  f"{val_mae:.6f}",
        "baseline_rmse": f"{baseline_rmse:.6f}",
    }

    meta_path = os.path.join(ARTIFACTS, "meta.json")
    with open(meta_path, "w") as f:
        json.dump(meta, f, indent=2)
    print(f"  meta.json → {ARTIFACTS}")

    # ---- Done ---------------------------------------------------------------
    print(f"\n{'='*50}")
    print("ALL ARTIFACTS SAVED SUCCESSFULLY")
    print(f"  precomputed.npy shape : {precomputed.shape}")
    print(f"  locations count       : {len(locations)}")
    print(f"  val RMSE              : {val_rmse:.6f}")
    print(f"  val MAE               : {val_mae:.6f}")
    print(f"  baseline RMSE         : {baseline_rmse:.6f}")
    print(f"{'='*50}\n")

    # Sanity check
    loaded = np.load(os.path.join(ARTIFACTS, "precomputed.npy"))
    assert loaded.shape == (7, 96, len(locations)), f"Shape mismatch: {loaded.shape}"
    print("Shape assertion passed.")


if __name__ == "__main__":
    main()
