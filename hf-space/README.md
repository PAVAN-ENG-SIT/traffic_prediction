---
title: Telvara Traffic API
emoji: 🏝
colorFrom: blue
colorTo: green
sdk: docker
pinned: false
---

# Telvara Traffic Intelligence API

FastAPI backend for the Republic of Telvara traffic congestion prediction system.

All 7 × 96 × 1329 = 899,712 predictions are precomputed at training time and stored in
`artifacts/precomputed.npy`. The API serves predictions via pure array indexing — no
model inference occurs at runtime.

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Liveness check |
| GET | `/meta` | Country info + congestion thresholds |
| GET | `/locations` | All 1329 location dicts |
| POST | `/heatmap` | All demands for a given (dow, slot) |
| POST | `/day-curve` | 96-slot demand curve for one location + dow |
| POST | `/predict` | Single prediction for a location + time |

## Deploy instructions

1. Create a new Space at [huggingface.co](https://huggingface.co) → SDK: **Docker**.
2. Clone the Space repo:
   ```bash
   git clone https://huggingface.co/spaces/YOUR_HF_USERNAME/telvara-traffic-api
   ```
3. Copy the contents of `hf-space/` into the repo (including `artifacts/`).
4. Track the large binary with Git LFS:
   ```bash
   git lfs track "artifacts/*.npy"
   git add .gitattributes
   git add .
   git commit -m "Add Telvara Traffic API"
   git push
   ```
5. The Space builds automatically. Your API base URL will be:
   ```
   https://YOUR_HF_USERNAME-telvara-traffic-api.hf.space
   ```
6. In Space Settings → **Variables**, set:
   ```
   WEB_ORIGIN=https://your-app.vercel.app
   ```

## Local development

```bash
pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 7860 --reload
```

Then test:
```bash
curl http://localhost:7860/health
curl -X POST http://localhost:7860/heatmap -H "Content-Type: application/json" -d '{"dow":2,"slot":68}'
curl -X POST http://localhost:7860/predict -H "Content-Type: application/json" -d '{"slug":"velore","dow":2,"slot":68}'
```
