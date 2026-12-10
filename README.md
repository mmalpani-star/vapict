# Vapict

**An AI companion for smart vapes.** Vapict pairs with a vape over Bluetooth Low Energy and reads the telemetry from every puff. Behind the scenes, ML models turn that data into four plain-English sections, each opened by tapping a labelled part of a 3D vape. A separate news page links the user's habits to health research.

> Built for **Arbiter Hacks V1 · General Track**. It is 100% software: a realistic BLE GATT simulator stands in for the hardware, and a Web Bluetooth bridge is ready for a real device.

| Section (on-screen) | Question it answers | Engine |
|---|---|---|
| **01 Lung health** (mouthpiece) | *"What is this doing to me?"* e.g. `−12.7% Lung Efficiency — Driven by 187 puffs/day (2.2x typical) + 2.2 yrs of daily use at 5% nicotine salt` | `LungImpactModel`: gradient-boosted regressor + per-user ablation attributions |
| **02 Craving times** (right side) | *"When am I most likely to slip?"* e.g. `2:45 PM – 4:30 PM` and `10:30 PM – 12:30 AM`, with live countdowns | `RelapseWindowDetector`: recency-weighted von Mises circular KDE |
| **03 You vs. others** (left side) | *"How do I compare?"* e.g. `Top 10.1% of heaviest users · Cut 3 puffs/day to leave the top 10%` | `CohortPercentileRanker`: ECDF over a 10,000-user reference cohort |
| **04 Battery & pod** (front display) | *"When does my battery or pod die?"* e.g. `~17h 52m · Battery dies Today 10:15 PM` | `DepletionForecaster`: Poisson GBM hourly puff rollout × personalised drain regression |
| **Health news** (`/news`, NEWS ↗ button) | *"What does the science say about my habit?"* Today's pick plus every study, sorted by how well it matches the user | `NewsCurator`: TF-IDF habit-profile matcher over curated studies + live RSS |

---

## Quick start

Requirements: Python 3.11+ and Node 20+. You don't need API keys or hardware.

```bash
make setup        # backend venv + pip install, frontend npm install
make backend      # http://localhost:8000  (first boot seeds data + trains models in about 5 s)
make frontend     # http://localhost:3000  (in a second terminal)
make test         # 15 backend tests
```

Without `make`:

```bash
cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --port 8000
# new terminal
cd frontend && npm install && npm run dev
```

Set `VAPICT_OFFLINE=1` to skip the live RSS fetch (curated studies are always available). Set `NEXT_PUBLIC_API_URL` if the API is not on `localhost:8000`.

## The interface

The UI is styled like a piece of industrial hardware rather than a SaaS dashboard: matte obsidian `#0A0A0B`, off-white ink `#F4F4F5`, monospace tabular numerals, 1px hairline rules, and one signal accent, international orange `#FF4D2D`.

* **3D stage (full width):** an interactive model of the device (`react-three-fiber` + `drei`: `useGLTF`, `<Environment preset="city">` with an offline studio-light fallback, `<ContactShadows>`, damped orbit and idle levitation). The model is wired to live state:
  * **Puff / binge:** recoil tilt, an orange glow ring that traces the mouthpiece base, and rising vapor wisps sized by `puff_duration_ms`.
  * **Battery:** the front display panel and rim light glow emerald above 50%, amber at 20–50%, and pulsing crimson below 20%. The glow breathes harder during an active craving window.
  * **Labelled parts:** four clickable labels are pinned to the model: **01 Lung health** on the mouthpiece, **02 Craving times** on the right side, **03 You vs. others** on the left side and **04 Battery & pod** on the front display. Tapping one swings the camera to that part and opens only that section. On phones the labels show short names (Lungs, Cravings, Compare, Battery) and the camera pulls back so they stay on screen.
  * **HUD corners:** battery (with LED colour and "Good / Getting low / Very low"), pod level and nicotine; puffs today; and "Try it" demo buttons (Puff, Binge, +1 hour, +6 hours, Charge, New pod, Reset).
* **Section panel:** the opened section docks on the right (it sits under the vape on phones), with ✕ to close and tabs to jump between sections. All copy is plain English with no model names or statistics jargon:
  * *Lung health:* one big number, "your lungs work about 13% less well than someone who doesn't vape", and the top 3 causes as simple sentences.
  * *Craving times:* a countdown to the next craving time, the two daily windows ("you vape about 2× as much as usual"), and a simple day bar with a "now" marker.
  * *You vs. others:* "You vape more than 90 out of 100 people who vape", shown as a 10×10 dot grid, plus your puffs a day vs. a typical vaper.
  * *Battery & pod:* "Your battery will die in 17h 18m, around today at 10:35 PM", with puffs left for battery and pod.
* **Guide (section by section):** the header button starts a 6-step tour in a single card (Back/Next, clickable progress, ←/→/Esc). Each step opens its section on the vape; the last highlights the Try-it buttons.
* **Health news (`/news`):** the **NEWS ↗** button at the top left opens a separate page in a new tab: today's pick, "what we looked at in your vaping" (plain labels such as *many puffs in a row* and *vaping late at night*), and every story sorted by match, with an All / Studies / News filter.
* **Deep links for presenting:** `?section=lungs|cravings|compare|battery` and `?guide=1&step=3` (open the tour at a given step).

3D model: ["Vape BerryCloud Conzept"](https://sketchfab.com/3d-models/vape-berrycloud-conzept-6bd202815aeb49b982e0ae3d89269b4e) by Fabio Rinaldo Roloff, licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/). It ships in `frontend/public/models/vape.glb`.

## 60-second demo script

1. Open the dashboard. The status bar shows the paired **Vapict Pod S1** over a simulated GATT link, with voltage, wattage and puffs today.
2. Tap **BINGE** on the stage. The device recoils, the mouthpiece ring flares orange, and vapor rises while 10–16 real 18-byte GATT packets are ingested. Lung health, your rank vs. others and the battery countdown all update.
3. Tap **+6 hours** a few times. The simulated clock advances and the user puffs naturally along their own circadian curve. As the battery drains, the device LED shifts from emerald to amber to pulsing crimson. When you reach a craving time, the HUD shows **Craving time now**.
4. Tap a label on the vape (e.g. **01 Lung health** on the mouthpiece) to swing the camera there and open that section. Press **Guide** for a step-by-step tour, or **NEWS ↗** for health news in a new tab.
5. Open **04 Battery & pod**. The forecaster expects the battery to die *inside* tonight's craving window. A naive constant-rate estimate would be about 2 hours late.
6. **Charge** / **New pod** send status heartbeats. **Reset** regenerates 30 days of history and retrains the models.

---

## Architecture

```
 ┌──────────────┐  18-byte GATT notify   ┌─────────────────────────── FastAPI ───────────────────────────┐
 │ Real device  │──Web Bluetooth (hex)──▶│ POST /api/ble/puff ─┐                                         │
 │ (optional)   │                        │                     ├─▶ decode + CRC-8 ─▶ SQLite ble_packets  │
 └──────────────┘                        │ POST /api/ble/simulate | fast-forward | charge | swap-pod     │
 ┌──────────────┐                        │     (BleSimulator: physics + behaviour model ─▶ encode)       │
 │ Next.js + R3F│◀── GET /api/dashboard ─│                                                               │
 │ 3D vape with │    every 4 s           │  inference.build_dashboard():                                 │
 │ 4 tap-to-open│                        │   features ─▶ LungImpactModel ─▶ RelapseWindowDetector        │
 └──────────────┘                        │            ─▶ DepletionForecaster ─▶ CohortPercentileRanker   │
                                         │            ─▶ NewsCurator                                     │
                                         └───────────────────────────────────────────────────────────────┘
```

```
vapict/
├── backend/
│   ├── app/
│   │   ├── main.py              FastAPI app, CORS, lifespan bootstrap (seed + train if stale), live RSS thread
│   │   ├── database.py          SQLAlchemy: users, ble_packets, cohort_stats, news_articles
│   │   ├── schemas.py           Pydantic: BLE packets, simulator requests, 5 typed dashboard cards
│   │   ├── ble_simulator.py     GATT codec · Li-ion/e-liquid physics · circadian behaviour model
│   │   ├── ml/
│   │   │   ├── features.py      shared feature code (circular KDE, hourly lag features) to avoid train/serve skew
│   │   │   ├── generate_data.py 10k cohort + dose-response labels + 30-day user history
│   │   │   ├── train.py         trains + saves both GBMs, writes metrics.json
│   │   │   ├── inference.py     the 4 engines + dashboard assembly
│   │   │   └── news_curator.py  curated studies, RSS fetch, TF-IDF habit matcher
│   │   └── routers/             dashboard.py, ble.py
│   └── tests/test_ml_and_api.py
└── frontend/src/
    ├── app/news/page.tsx        health news page (opens in a new tab)
    ├── app/page.tsx             3D stage + docked section panel, polling, puff signals, Web Bluetooth
    ├── components/              VapeStage3D (R3F scene + labelled hotspots), StageHud, SectionPanel, GuideTour,
    │                            BleStatusHeader, sections/{Lung,Craving,Compare,Battery}Section
    └── lib/                     api.ts, ble.ts (Web Bluetooth), focus.ts (sections, camera keys, guide copy), led.ts, types.ts
public/models/vape.glb           CC BY 3D model
```

## BLE GATT profile

| | UUID |
|---|---|
| Vapict service | `7a9c0001-4f1b-4c8e-9a3d-5e2b7f6c1d01` |
| Telemetry characteristic (notify) | `7a9c0002-4f1b-4c8e-9a3d-5e2b7f6c1d01` |
| Control characteristic (write) | `7a9c0003-4f1b-4c8e-9a3d-5e2b7f6c1d01` |

Each telemetry notification is **18 bytes, little-endian**, so it fits the default 23-byte ATT MTU without negotiation:

| Offset | Type | Field |
|---|---|---|
| 0 | u8 | protocol version (1) |
| 1 | u8 | flags: bit0 heartbeat · bit1 simulated · bit2 binge |
| 2 | u16 | sequence number |
| 4 | u32 | unix timestamp (s) |
| 8 | u16 | `puff_duration_ms` |
| 10 | u16 | `coil_wattage` × 10 |
| 12 | u16 | `battery_voltage_mv` |
| 14 | u16 | `e_liquid_remaining_pct` × 100 |
| 16 | u8 | `nicotine_strength_pct` × 10 |
| 17 | u8 | CRC-8 (poly 0x07) over bytes 0–16 |

Every packet goes through `encode → CRC → decode` before storage, whatever its source (simulator, REST or Web Bluetooth). Corrupt frames are rejected with `422`. `GET /api/ble/gatt` returns this profile as JSON.

---

## The models

### 1 · LungImpactModel
* **Data:** 10,000 synthetic adult vapers. The marginals are set to published ranges for adult e-cigarette users (PATH Study / NHANES, puff-topography studies): lognormal daily puffs (median ≈ 85), draws of about 3 s, a 72/28 split between pods and open systems, and the matching wattage and nicotine-salt distributions.
* **Label:** a saturating dose-response curve in *aerosol-volume-years* (puffs × draw length × √power × tenure), with a nicotine factor and a penalty for draws over 3.2 s, plus Gaussian noise.
* **Model:** `HistGradientBoostingRegressor` on `daily_puffs, avg_puff_duration_ms, coil_wattage, nicotine_strength_pct, tenure_days`.
* **Explanation:** single-feature *ablation* per user: re-predict with each habit set to the cohort median. The two largest drops become the one-line reason, and the attribution bar shows each habit's share.

| Metric (20% hold-out, n=2,000) | Value |
|---|---|
| RMSE | **0.79 pts** (mean-predictor baseline 5.33) |
| MAE | 0.62 pts |
| R² | **0.978** |
| 5-fold CV RMSE | 0.81 ± 0.02 |
| Calibration slope / intercept | **1.007** / −0.03 |

Decile reliability: predicted vs. actual means agree within 0.2 pts across all ten deciles (`backend/data/models/metrics.json`).

### 2 · RelapseWindowDetector
* Von Mises (circular) kernel density over puff time-of-day, bandwidth 30 min. Because it is circular, windows that cross midnight (e.g. 10:30 PM – 12:30 AM) are handled correctly.
* Puffs are weighted by recency (half-life 7 days) and by session length, so binge clusters count more than isolated puffs.
* Peak-finding: take the global maximum and expand while density stays above half the peak's height over the median, keeping each window between 45 min and 2.5 h. Then mask that window plus a 90-minute guard band and take the second peak. Times are rounded to 15 minutes.
* Each window reports its *lift* (× the user's average rate), typical puffs in the window, and whether it is active or upcoming with a live countdown.

### 3 · DepletionForecaster
Most run-out estimates divide what's left by the current puff rate. Vapict predicts the *shape* of the next hours instead:
1. **Hourly puff model:** Poisson-loss `HistGradientBoostingRegressor` on hour-of-day (sin/cos), weekend flag, lags 1/2/3/24 h, the same-hour 7-day mean, and the **relapse-window density** from detector 2. It is rolled out recursively for up to 120 h.
2. **Personalised drain regression:** least squares through the origin on consecutive packets, Δbattery% ~ β·(W·s) and Δliquid% ~ β·(W·s). It learns this device's drain from voltage and pod readings, and recovers the simulator's physics within 2%.
3. **Energy per puff by hour:** draws during craving windows are longer, so they drain faster.

| Metric (last 5 days held out, 121 h) | RMSE (puffs/hour) |
|---|---|
| **Vapict Poisson GBM** | **6.91** |
| Same-hour 7-day mean | 7.17 |
| Constant rate | 8.42 |
| Seasonal naive (lag-24 h) | 9.88 |

Predicted total puffs over the test window: 984 vs. 964 actual (+2%). The margin over the same-hour 7-day mean is small. Most of the gain over a naive estimate comes from modelling time of day, which is why the card shows the naive constant-rate estimate next to the forecast.

### 4 · CohortPercentileRanker
An exact empirical CDF over the 10,000 cohort rows in SQLite. The user's *recency-weighted* daily puffs are ½ × last 24 h + ½ × 7-day average, so the card reacts to today's behaviour live but stays anchored to the week. The card also reports how many puffs/day separate the user from the top-10% line.

### 5 · NewsCurator
* **Corpus:** 14 curated, real peer-reviewed studies and public-health reports. Examples: NEJM *Hidden Formaldehyde in E-Cigarette Aerosols*, EHP *Metal Concentrations … Metallic Coils*, AJPM *Association of E-Cigarette Use With Respiratory Disease Among Adults*, CDC MMWR on EVALI, and Sleep Med Rev on nicotine and sleep. Links resolve via PubMed search on the exact title. On boot, live Google News RSS items for vaping-health queries are added when they pass a cautionary-keyword filter.
* **Habit profile:** telemetry is mapped to weighted signals: late-night share, long-draw share, coil wattage, nicotine strength, heavy use, binge sessions in the last 24 h, and tenure. The weighted keyword expansion is scored against the corpus by TF-IDF cosine similarity.
* **One per day:** near-ties are rotated by a hash of the date. The card names the habit the chosen article matched best (e.g. *"Picked for your late-night vaping pattern"*).

---

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/dashboard/{user_id}` | All 5 cards + BLE status (typed `Dashboard` schema) |
| POST | `/api/ble/puff` | Ingest one packet, as `raw_hex` (GATT frame) or decoded fields |
| POST | `/api/ble/simulate` | `{"mode": "single" \| "binge"}`: stream simulated puffs |
| POST | `/api/ble/fast-forward` | `{"hours": 1–72}`: advance the user's clock with natural puffs |
| POST | `/api/ble/charge`, `/api/ble/swap-pod` | Status heartbeats |
| POST | `/api/ble/reset` | Re-seed 30 days of history and retrain |
| GET | `/api/news/{user_id}` | Today's pick + full evidence library ranked for the user's habit profile |
| GET | `/api/ble/gatt` | GATT profile JSON |
| GET | `/api/metrics` | Training metrics (`metrics.json`) |

Interactive docs: http://localhost:8000/docs

## Tests

`make test` runs 15 tests covering: GATT round-trip and CRC rejection, the OCV curve, per-puff drain, dose-response monotonicity, the circular KDE across midnight, recovery of two planted craving windows, ECDF correctness, the bounds of all 5 cards, models beating their baselines, a binge raising puffs/lung impact and draining the battery, raw-hex ingestion and bad-CRC rejection, news feed ranking, fast-forward and charge, and a 404 for an unknown user.

## Honest limitations

* All training data is **synthetic**. It is calibrated to published population ranges, but it is not patient data. The lung figure is a *modelled population-level estimate*, not a spirometry reading or a diagnosis, and the UI says so on the card and in the footer.
* The demo user's 30-day history is generated from the same behaviour model the simulator uses. Web Bluetooth pairing needs Chrome or Edge on a device that speaks the Vapict GATT profile above.
* Free help quitting in the US: **1-800-QUIT-NOW**.

## Deployment (Vercel)

Live at **https://vapict-app.vercel.app** (also https://vadict.vercel.app). Two Vercel projects are linked to this repo and redeploy on every push to `main`:

| Project | Root | What |
|---|---|---|
| `vapict` | `frontend/` | Next.js site; `NEXT_PUBLIC_API_URL` points at the API project |
| `vadict-api` | `backend/` | FastAPI as a Python function (`backend/index.py`); demo DB + models live in `/tmp` and are seeded/trained on a cold start (a few seconds) |

Because the API is serverless, demo state is per instance and resets when an instance is recycled.
