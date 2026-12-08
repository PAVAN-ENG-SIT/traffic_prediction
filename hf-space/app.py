from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import numpy as np
import json
import os

app = FastAPI(title="Telvara Traffic API", version="1.0.0")

WEB_ORIGIN = os.getenv("WEB_ORIGIN", "*")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[WEB_ORIGIN] if WEB_ORIGIN != "*" else ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Load artifacts once at startup
# ---------------------------------------------------------------------------
_artifacts_dir = os.path.join(os.path.dirname(__file__), "artifacts")

PRECOMPUTED: np.ndarray = np.load(
    os.path.join(_artifacts_dir, "precomputed.npy"), mmap_mode="r"
)  # shape: (7, 96, 1329) float32

with open(os.path.join(_artifacts_dir, "locations.json")) as f:
    LOCATIONS: list[dict] = json.load(f)

with open(os.path.join(_artifacts_dir, "meta.json")) as f:
    META: dict = json.load(f)

GH_IDX:  dict[str, int] = {loc["geohash6"]: loc["idx"] for loc in LOCATIONS}
SLG_IDX: dict[str, int] = {loc["slug"]:     loc["idx"] for loc in LOCATIONS}


def get_level(demand: float) -> dict:
    for key, cfg in META["congestion"].items():
        if demand <= cfg["max"]:
            return {"key": key, "label": cfg["label"], "color": cfg["color"]}
    return {"key": "severe", "label": "Severely congested", "color": "#991b1b"}


# ---------------------------------------------------------------------------
# Request / response models
# ---------------------------------------------------------------------------
class HeatmapReq(BaseModel):
    dow:  int = Field(..., ge=0, le=6)
    slot: int = Field(..., ge=0, le=95)


class DayCurveReq(BaseModel):
    slug: str
    dow:  int = Field(..., ge=0, le=6)


class PredictReq(BaseModel):
    slug: str
    dow:  int = Field(..., ge=0, le=6)
    slot: int = Field(..., ge=0, le=95)


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/health")
def health():
    return {"status": "ok", "country": "Telvara", "cells": len(LOCATIONS)}


@app.get("/meta")
def meta():
    return META


@app.get("/locations")
def locations():
    return LOCATIONS


@app.post("/heatmap")
def heatmap(body: HeatmapReq):
    """Returns demand for all 1329 locations at one (dow, slot). Array index = location idx."""
    demands = PRECOMPUTED[body.dow, body.slot, :].tolist()
    return {"dow": body.dow, "slot": body.slot, "demands": demands}


@app.post("/day-curve")
def day_curve(body: DayCurveReq):
    """Returns 96-slot demand curve for one location on one day-of-week."""
    if body.slug not in SLG_IDX:
        raise HTTPException(404, f"Location '{body.slug}' not found")
    idx   = SLG_IDX[body.slug]
    curve = PRECOMPUTED[body.dow, :, idx].tolist()
    return {"location": LOCATIONS[idx], "dow": body.dow, "curve": curve}


@app.post("/predict")
def predict(body: PredictReq):
    """Single prediction for a named location at a specific (dow, slot)."""
    if body.slug not in SLG_IDX:
        raise HTTPException(404, f"Location '{body.slug}' not found")
    idx    = SLG_IDX[body.slug]
    demand = float(PRECOMPUTED[body.dow, body.slot, idx])
    hour   = body.slot // 4
    minute = (body.slot % 4) * 15
    return {
        "location":   LOCATIONS[idx],
        "dow":        body.dow,
        "slot":       body.slot,
        "time":       f"{hour}:{minute:02d}",
        "demand":     round(demand, 4),
        "congestion": get_level(demand),
    }
