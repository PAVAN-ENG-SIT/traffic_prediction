# 🏝️ Telvara Traffic Intelligence

A machine-learning pipeline, a FastAPI backend, and a map-first web app that predicts and visualises traffic demand across **1,329 geohash-6 cells** in the simulated **Republic of Telvara**.

The web app opens directly on the map. There is no login, sidebar, or dashboard navigation.

* **Model:** LightGBM regressor, validation RMSE `0.056083` vs `0.104662` for a historical-average baseline (46.4% reduction).
* **Serving:** all `7 days × 96 fifteen-minute slots × 1,329 cells = 899,712` predictions are precomputed. The API answers with O(1) array indexing and no inference at request time.
* **Frontend:** Next.js 14, TypeScript, Tailwind CSS, **MapLibre GL JS** with the **MapTiler Streets** basemap, and Recharts.

---

## 📐 Architecture

```mermaid
graph TD
    subgraph ML Pipeline [ml/]
        A[training.csv] --> B[generate_locations.py]
        A --> C[train.py]
        B -->|1,329 geohashes| C
        C -->|precompute 899,712 predictions| D[precomputed.npy / locations.json / meta.json]
    end

    subgraph API [hf-space/]
        D -->|copied artifacts| E[FastAPI app.py]
    end

    subgraph Web [web/]
        E -->|REST: /meta /heatmap /day-curve| F[Next.js map page]
        G[scripts/generate_basemap.py] -->|telvara-cells.geojson, telvara-basemap.geojson| F
        F --> H[MapLibre GL JS + MapTiler Streets]
    end
```

---

## 📁 Repository structure

```
├── ml/                         # Training pipeline (train.py, generate_locations.py)
├── hf-space/                   # FastAPI traffic API (deployed to Hugging Face Spaces)
│   ├── app.py
│   ├── artifacts/              # precomputed.npy, locations.json, meta.json
│   └── Dockerfile
└── web/                        # Next.js map application (deployed to Vercel)
    ├── app/page.tsx            # The single map page
    ├── app/layout.tsx
    ├── components/
    │   ├── TelvaraMap.tsx      # MapLibre map, traffic overlay, island, roads, labels
    │   ├── LocationPanel.tsx   # Cell details, 24h demand curve, best time to travel, nearby
    │   ├── TimeControls.tsx    # Seven-day selector, time slider, play, "Now"
    │   ├── SearchBar.tsx       # Location search
    │   └── Legend.tsx
    ├── hooks/useHeatmap.ts     # Cached, de-duplicated, prefetching traffic data
    ├── lib/
    │   ├── api.ts              # Backend client
    │   ├── geo.ts              # Loads the static geography files
    │   ├── maptiler.ts         # MapTiler style URL, fallback style, map bounds
    │   ├── congestion.ts       # Levels, weekday labels, slot → time
    │   └── types.ts
    ├── public/
    │   ├── locations.json              # 1,329 locations (names, coordinates, regions)
    │   ├── telvara-cells.geojson       # Exact geohash-6 cell polygons (generated)
    │   └── telvara-basemap.geojson     # Island, shallows, streets, parks, buildings, labels (generated)
    ├── scripts/generate_basemap.py     # Regenerates the two GeoJSON files above
    └── .env.example
```

---

## 🛠️ 1. Traffic API (`hf-space/`)

```bash
cd hf-space
pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 7860 --reload
```

| Method | Path | Description |
| :--- | :--- | :--- |
| GET | `/health` | Liveness check |
| GET | `/meta` | Country metadata, congestion thresholds, validation scores |
| GET | `/locations` | All 1,329 locations with coordinates and names |
| POST | `/heatmap` | Demand for all cells at one `{dow, slot}` (`dow` 0=Mon … 6=Sun, `slot` 0–95) |
| POST | `/day-curve` | 96-slot demand curve for one location `{slug, dow}` |
| POST | `/predict` | Single prediction `{slug, dow, slot}` |

Set `WEB_ORIGIN` to your frontend origin in production to restrict CORS. The default is `*`.

To retrain the model, see `ml/`. The training CSV is not included in the repository (`ml/data/` is git-ignored). The precomputed artifacts are included, so the API runs without retraining.

---

## 🗺️ 2. Map web app (`web/`)

### Requirements
* Node.js 18.18 or later (Next.js 14)
* A MapTiler account and API key (free tier is sufficient)
* The traffic API running (step 1), or a deployed API URL

### Setup

```bash
cd web
npm install
cp .env.example .env.local
# edit .env.local (see "MapTiler API key" below)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The app opens directly on the map.

> **Lockfile note:** `package-lock.json` is not included. The previous lockfile listed `next-auth`, `leaflet` and `react-leaflet`, and it could not be regenerated in the environment where this version was prepared. `npm install` creates a new lockfile that matches `package.json`. Commit the generated file afterwards.

### Environment variables

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | Yes | Base URL of the traffic API, e.g. `http://localhost:7860` |
| `NEXT_PUBLIC_MAPTILER_KEY` | Recommended | MapTiler key. Without it, the map uses a plain background and shows a notice. The traffic overlay still works. |
| `NEXT_PUBLIC_MAPTILER_STYLE` | No | MapTiler style ID. Default `streets-v2-dark`. Also available: `streets-v2` (light). |

### MapTiler API key

1. Create an account at [cloud.maptiler.com](https://cloud.maptiler.com/) and sign in.
2. Open **Account → API keys** ([direct link](https://cloud.maptiler.com/account/keys/)) and copy the default key, or create a new one.
3. **Restrict the key** to the domains that serve the app (for example `localhost:3000` and your production domain) under the key's *Allowed domains* setting. The key is visible in the browser, so restriction is what protects it.
4. Put it in `web/.env.local`:
   ```
   NEXT_PUBLIC_MAPTILER_KEY=your_key_here
   ```
5. Restart `npm run dev`. Environment variables are read at build time, so restart after any change.

The key is never committed. `.env.local` is git-ignored.

### Regenerating the map geography

`web/public/telvara-cells.geojson` and `web/public/telvara-basemap.geojson` are generated from `web/public/locations.json`:

```bash
cd web
npm run generate:basemap      # or: python3 scripts/generate_basemap.py
```

The script uses only the Python standard library. It decodes each geohash-6 to its exact bounding box, so the drawn cells tile without overlap, and it checks that every stored coordinate is a geohash cell centre. The island outline is traced from the cell footprint. Streets, parks and buildings are generated deterministically inside the island. Telvara is fictional, so none of this is real-world data.

### Deployment (Vercel)
1. Import the repository and set the **Root Directory** to `web`.
2. Add `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_MAPTILER_KEY` and optionally `NEXT_PUBLIC_MAPTILER_STYLE`.
3. Add your Vercel domain to the MapTiler key's allowed domains.
4. Set `WEB_ORIGIN` on the API host to the Vercel origin.

---

## 📈 Model Performance & Validation

| Metric | Score |
| :--- | :--- |
| Validation RMSE | `0.056083` |
| Validation MAE | `0.029469` |
| Historical Baseline RMSE | `0.104662` |
| Error reduction | **46.4%** |

---

*Project created by Shiven Kumar, Surya Rajpurohit, Shashank Sharma, Pavan Teja.*
