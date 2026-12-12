# Vapict

**Quit vaping gradually by making every vape last longer.** If one disposable lasts you 4 days today, Vapict helps the next one last 7, then 10, until a single vape lasts 14 days or more. There's no hardware to buy. A few times a day your phone asks **"Did you puff?"** and you answer with one tap from the lock screen: **No**, **Yes (1–5)** or **Yes (6+)**.

**The main screen leads with your to-do list.** Your most urgent task, its deadline and what you lose if you miss it sit at the top, with a Done button; during a craving time that card turns red: *don't vape, do this instead*. How soon the vape runs out at your current rate sits just under it, only as the reason not to take a puff right now. The aim is to swap the puff for the task.

It runs in two places: **in a laptop browser** (Next.js) and **as a native iPhone app** (Capacitor). Both use the same code and talk to the same FastAPI backend.

| On the 3D vape | What it tells you | Engine |
|---|---|---|
| **01 Vape life** (front display) | Puffs left, when it will run out at your pace, today vs. your daily limit, the 4 → 14 day ladder | `TaperService` + `DepletionForecaster` |
| **02 Craving times** (right side) | Your two hardest times of day, learned from your check-ins, which unlock craving alerts | `RelapseWindowDetector` (circular KDE) |
| **03 Lung health** (mouthpiece) | Estimated lung-function loss and which habit drives it | `LungImpactModel` (gradient boosting) |
| **04 You vs. others** (left side) | Daily puffs compared to 10,000 vapers | `CohortPercentileRanker` (ECDF) |
| **News** (card at the bottom) | Today's health study picked for your habits; *All news* opens the full feed | `NewsCurator` (TF-IDF) |

Live: **https://vapict-app.vercel.app**

---

## How it works: two switches

Notifications are controlled by **two independent on/off switches** in the bell menu. You can use either one, both together, or neither (paused).

**Habit check-ins · "Did you puff?"** (`learning_enabled`, on by default). You choose when Vapict asks: every 1–4 hours while you're awake, or at set times (e.g. 2–3 PM, 8–9 PM).
* Each answer covers a time period and is taken off your vape's remaining puffs.
* Answers also update your burn rate, your projected run-out date and the craving-time model.
* Tapping the notification itself opens the app so you can type an exact count.
* Missed check-ins show up in the app as "Did you puff?" prompts for up to 24 hours.

**Craving times are learned per person.** The model trains only on your own answers:
* It needs at least 3 days and 8 answers before it shows anything.
* The smoothing width is picked for you by leave-one-day-out validation: each day is predicted from your other days and scored against what you actually reported.
* A craving time is only kept if it repeats: on at least half the days Vapict saw that time, you vaped faster than your own average there. The app shows this as "Happened on 3 of the 3 days Vapict checked".
* Vapict asks whether it got each craving time right ("Are you craving right now?" during one, or "Was 3:45 PM – 5:15 PM a craving time for you today?" after). The question sits in the top-right card on wide screens and in Craving times on phones. Your answer overrides what the check-ins said for that day, so a few "No"s drop a wrong time and a "Yes" keeps a right one. The app shows how often it was right by your answers.

**Craving alerts · during craving times** (`intervention_enabled`). Once your craving times are learned, this switch unlocks.
* The alert arrives as each craving time starts.
* **Turning alerts on does not turn check-ins off.** With both on, the craving model keeps learning as your habits change.
* With alerts on and check-ins off, a short "Did you vape in your craving time?" check-in follows each window instead, so the model still gets data. With both on, that extra check-in is skipped: the regular check-ins already cover the window, and asking twice would double-count puffs.

**To-do redirect.** Each craving alert tells you not to vape, points you at your own most urgent task and spells out what you lose if you miss it:

> *Don't vape. At this rate your vape runs out in 2 days. Focus on Finish problem set 4, due 8:00 PM, or you'll lose 2 hours of sleep tonight.*

* **Answer "No" to "Did you puff?"** and Vapict praises you and points at the same task: *"Good! Focus on Finish problem set 4, due 8:00 PM, so you don't lose 2 hours of sleep tonight."* On the lock screen this arrives as a notification; in the app it shows as a card.
* **Every task needs all three parts:** the task, when it's due, and what you lose if you miss it.
* **The wording:**
  * When you're on pace, the alert starts with *"Don't vape. You're on track for your 7-day goal."* instead.
  * Consequences are written as you'd say them ("lose marks"); a leading "I" is dropped so they fit "or you'll …".
  * With no open tasks, the alert says to get up, drink some water and wait 5 minutes.
* **Task order:**
  * Open tasks come first, earliest deadline first.
  * Deadlines are free text: "8:00 PM", "20:30" and "Tonight before midnight" are understood; anything else sorts after them.
  * New profiles start with 2 example tasks, so the preview works straight away.
* **Lock-screen button:** **Task done ✓** completes the task without opening the app.
* **The text always matches:** the server writes the alert text, and the app shows that exact text in the notification, in the in-app alert, and in the preview (To-do panel and 02 Craving times).
* **Changes reach your phone straight away:** a notification's id includes its text. So when a task, its deadline, or your pace changes, the app swaps out the old scheduled alert for the new wording.

**Successful days (04 You vs. others).** Each day, Vapict estimates your puffs from your answers and compares them with your daily limit (the puffs a day that make this vape last its goal). The section shows how many days you stayed under it, your streak, and the last 14 days.

### Real puffs vs. the number on the box
Box ratings ("5000 puffs") are usually optimistic, so Vapict re-estimates capacity in three stages:
1. **`box`:** the rated number, until there's data.
2. **`your_estimate`:** on your first vape, after about 8 covered waking hours, capacity becomes `min(rated, max(logged, daily_rate × how long one usually lasts))`.
3. **`last_vapes`:** once a vape ends empty, later vapes use `rated × median(real ÷ rated)` from your history.

**Gaps between check-ins.** When you don't answer, the missing waking hours are filled with a Bayesian hourly rate. The prior is 85 puffs/day, and it is updated with what you've logged, so a skipped check-in is neither counted as zero nor double-counted.

**Ladder.** Each new vape aims for 3 days longer than the last one that hit its goal (≥90% of the target), capped at 14 days. Pace is **overusing** when your daily rate is more than 5% above `capacity ÷ target days`.

---

## Quick start

```bash
make setup          # python venv + npm install
make backend        # FastAPI on :8000  (first boot seeds the cohort + trains the lung model, ~5 s)
make frontend       # Next.js dev server on :3000
make test           # backend tests
```

Open http://localhost:3000. You'll get the onboarding sheet: pick your vape, how long one lasts, and how often to be asked. On a laptop, reminders use the browser Notification API: a system notification when the tab is in the background, and the in-app check-in sheet when it's in front. They only fire while the tab is open.

## iPhone app (iOS)

The frontend is a static export (`output: "export"` → `frontend/out/`), which Capacitor copies into the Xcode project in `frontend/ios/`.

```bash
cd frontend
NEXT_PUBLIC_API_URL=https://your-api.example.com npm run build   # bake in the API URL
npx cap sync ios                 # copy out/ + the notifications plugin into ios/
npx cap open ios                 # Xcode → pick an iPhone or simulator → Run
```

Or run `make ios`, which builds with whatever `NEXT_PUBLIC_API_URL` is set in your shell. You need the full Xcode app; dependencies come from Swift Package Manager, so CocoaPods isn't needed.

* **API URL:** inside the app, the page isn't served from your laptop, so the API must be reachable over **HTTPS** (e.g. the deployed Vercel API). To test against a local backend, use a tunnel (`cloudflared`, `ngrok`) and build with that URL.
* **Notifications** (`ios/App/App/Info.plist`):
  * Permission is requested at runtime, from onboarding or the bell menu.
  * `UIBackgroundModes: fetch` lets iOS wake the app to top up the schedule.
  * Lock-screen actions: `VAPE_CHECKIN` has No / Yes, a little (1–5) / Yes, a lot (6+); `CRAVING_ALERT` has Task done ✓.
  * iOS keeps at most 64 pending local notifications, so the backend plans a rolling 48-hour window of at most 60. The app re-syncs that window every time it opens or refreshes. The sync only cancels notifications that left the plan and only adds new ones, so switching check-ins on or off never disturbs the craving alerts (and the other way round).
* **Layout:** built for 375–430 px wide phones, with safe-area padding for the notch and home bar. Inputs are 16 px so iOS doesn't zoom in when you tap them.

## Notifications on the web (laptop and iPhone Home Screen)

Vapict sends check-ins and craving alerts as **Web Push**, so they show up as normal system notifications (a macOS banner in the top-right corner, an iPhone lock-screen notification) even when Vapict is closed.

* **Laptop:** open the site in Chrome, Edge, Firefox or Safari and tap **Allow notifications** (bell menu or onboarding). On macOS, the browser itself also needs permission: System Settings → Notifications → your browser → Allow.
* **iPhone (iOS 16.4+):** in Safari, tap Share → **Add to Home Screen**, open Vapict from the Home Screen, log in, then tap **Allow notifications** in the bell menu. iPhones only allow web notifications for Home Screen apps.
* **How it's sent:** `public/sw.js` (the service worker) shows each push, with **No / Yes, a little** buttons on check-ins and **Task done ✓** on craving alerts (button support depends on the browser; iPhone shows none, and a tap opens the app). The server keeps one subscription per browser in `push_subscriptions`. Every few minutes `POST /api/push/tick` (called by `.github/workflows/push-tick.yml`) sends each device what came due: the craving alert while you're inside a craving time (once per window), and the latest check-in. Each subscription remembers what it was sent, so ticks never repeat a notification.
* **Keys:** set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` on the API project (P-256 key pair, base64url). Optional `VAPID_SUBJECT` (defaults to the site URL). Without keys, push is off and the open tab shows reminders itself.
* **Test profile:** with `ADMIN_KEY` set on the API, `POST /api/admin/test-profile` (header `X-Admin-Key`, body `username`, `password`, optional `timezone`, `starts_in_minutes`, `days`) creates a login with a few days of answers. The model learns a craving time that starts around `starts_in_minutes` from now, and craving alerts are switched on, so you can test notifications straight away.

## Architecture

```
backend/
  main.py                      FastAPI app: CORS, DomainError → HTTP, routers
  core/                        config (DATA_DIR / DATABASE_URL), clock + time zones, SQLAlchemy models, bootstrap
  domain/
    taper_engine.py            TaperService + DevicePreset: start vape, check-ins, capacity calibration, pace, ladder
    todo_service.py            TodoService: tasks, deadline ordering, starter tasks
    craving_alert.py           CravingAlertComposer: pace + next task → craving-alert copy
    notification_scheduler.py  NotificationPolicyService: independent check-in / craving-alert switches, schedule validation, next 48 h of triggers, due prompts
    timeline.py                awake segments / interval maths
  ml/
    facade.py                  AnalyticsFacade.evaluate(user_id) → immutable Insights
    depletion_forecaster.py    Poisson HGBR hourly rollout to "empty at"
    relapse_windows.py         coverage-normalised von Mises KDE → top-2 craving windows
    lung_impact.py             HGBR + ablation attributions
    cohort_ranker.py           ECDF over the 10,000-row reference cohort
    news_curator.py            TF-IDF habit matcher over curated studies + RSS
  routers/                     thin HTTP layer (device, checkin, schedule, dashboard)
  schemas.py                   frozen Pydantic request/response models

frontend/src/
  services/
    apiClient.ts               every fetch() in the app
    nativeNotifications.ts     NativeNotificationBridge: the only code that touches @capacitor/*
    localStore.ts              profile id, login token + offline outbox for check-ins
  hooks/useVapictSession.ts    state + actions: startNewVape, logPeriodCheckin, updateNotificationSchedule, setLearningEnabled, setInterventionEnabled
  components/                  presentational: VapeStage3D, VapeOnboardingModal, CheckinDrawer, ScheduleControlPanel,
                               GuideDrawer, TodoPanel, CravingAlertSheet, SectionPanel + sections/, AppHeader, TaperHud
```

* **Optional accounts, same data everywhere.** Each install starts with an anonymous id in local storage. **Save progress** (person icon, top right) attaches a username + password to that same profile, so nothing is lost; **Log in** on any other laptop or phone loads it. Passwords are hashed with scrypt; the bearer token is kept on the device and only its SHA-256 is stored. Once a profile has an account, every request for it needs that account's token, so the id alone is no longer enough. Logging out leaves the data in the account and gives the device a fresh, empty profile.
* **Idempotent check-ins.** Every check-in carries a `client_ref`, so a check-in sent twice (a notification action, then an offline retry) is stored once.
* **Offline answers.** Answers given while offline wait in an outbox and are sent on the next refresh.
* **Server-planned notifications.** The server plans the notifications and the bridge mirrors them exactly into the OS: it cancels what's pending, then schedules with `allowWhileIdle`. Notification ids are stable hashes, so re-syncing is safe.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/device/presets` | 15000 / 9000 / 5000-puff disposables and a 350-puff pod (or `custom`) |
| POST | `/api/device/start` | Start a vape: preset or custom puffs, how long one lasts today, optional goal; closes the previous vape |
| POST | `/api/checkin` | `did_you_puff`, `puffs_taken`, optional `period_start/end`, `estimated`, `source`, `client_ref`; a "no" returns a praise `message` |
| POST | `/api/schedule` | `learning_enabled`, `intervention_enabled` (independent; alerts need learned craving windows), `interval` or `windows` mode, wake/sleep times |
| GET | `/api/dashboard/{user_id}` | Taper status, notification state (settings, upcoming, due, `composed_craving_alert`), insights, `todos` |
| GET | `/api/todos/{user_id}` | Tasks, open first, earliest deadline first |
| POST | `/api/todos` | `user_id`, `title`, `deadline`, `consequence` (all required) |
| PATCH | `/api/todos/{todo_id}/toggle` | `user_id`, optional `completed` (omit to flip) |
| DELETE | `/api/todos/{todo_id}?user_id=…` | Delete a task |
| POST | `/api/auth/register` | `user_id`, `username`, `password`: save this profile to an account; returns a token |
| POST | `/api/auth/login` | `username`, `password`: returns the profile id and a token |
| GET | `/api/auth/me` · POST `/api/auth/logout` | Who this token belongs to · end this device's session |
| POST | `/api/auth/password` | `current_password`, `new_password`: change the signed-in account's password |
| POST | `/api/craving/feedback` | `user_id`, `day`, `start_minute`, `end_minute`, `accurate`: say whether a predicted craving time was right (today back to 2 days ago; answering again changes the answer) |
| GET | `/api/push/config` | Whether Web Push is on, and the VAPID public key |
| POST | `/api/push/subscribe` · `/api/push/unsubscribe` | Register this browser for notifications on a profile · remove it |
| POST | `/api/push/test` | Push the craving alert as it reads now to every device on the profile |
| GET/POST | `/api/push/tick` | Send whatever came due (called every few minutes; safe to repeat) |
| POST | `/api/admin/test-profile` | Seed a ready-to-test login (needs `ADMIN_KEY`) |

Every user-scoped route accepts `Authorization: Bearer <token>`; it is required once the profile has an account.
| GET | `/api/news/{user_id}` | Health news ranked for the user's habits |

Interactive docs: http://localhost:8000/docs

## The models

* **RelapseWindowDetector:**
  * Check-in periods are sampled every 5 minutes.
  * Puff density (recency-weighted, half-life 7 days) is divided by *observed* density. The result is a puffs-per-hour rate by time of day, not a map of when you happen to answer.
  * Windows must be at least 15% above your average rate.
  * It needs at least 6 check-ins across 2 days, including 3 with puffs.
  * Because the kernel is circular, windows that cross midnight work.
* **DepletionForecaster:**
  * Once there are ≥24 observed hours over ≥2 days, a Poisson `HistGradientBoostingRegressor` learns your hourly rate.
  * Before that, it uses your average rate shaped by waking hours.
  * Either way it rolls out hour by hour until the vape is empty, up to 60 days.
* **LungImpactModel:** `HistGradientBoostingRegressor` on daily puffs, nicotine % and years vaping, trained on a 10,000-row synthetic cohort. On the hold-out set, RMSE is 0.73 points (vs 4.01 for a mean predictor) and R² is 0.967. Per-user ablation shows which habit matters most.
* **CohortPercentileRanker:** exact ECDF of daily puffs over the cohort.
* **NewsCurator:** check-in habits are mapped to signals (late night, binge check-ins, heavy use, burning through vapes, nicotine, tenure), which are matched by TF-IDF to curated studies plus live RSS.

## Tests

`make test` runs the backend suite (36 tests) against a fake clock:
* presets;
* validation and idempotent check-ins;
* gap filling;
* first-vape capacity calibration;
* overusing pace;
* craving windows (per-user validated, recurring on most days) unlocking alerts at the start of each window, running alongside check-ins, with slip check-ins only when check-ins are off;
* blocked transitions;
* window validation, and switching check-ins off and back on;
* due prompts;
* the ladder and `last_vapes` capacity across two vapes;
* lung and cohort monotonicity;
* the news feed;
* to-dos: starter tasks only for new profiles, ordering, ownership, and the exact craving-alert wording for each case (too fast / on pace, missing deadline or consequence, no tasks), including alerts being replaced when a task is completed;
* the "Good! Focus on …" praise after a "No", and successful days counted per user;
* accounts: saving keeps existing data, logging in elsewhere returns the same profile, saved profiles reject missing or foreign tokens, logout ends the session;
* Web Push: a seeded test profile learns a craving time that includes now, the alert is pushed once (not again on the next tick), expired subscriptions are dropped, and a browser that logs into another profile moves to it.

`cd frontend && npm run typecheck && npm run build` checks the app.

## Deployment

| Vercel project | Root | What |
|---|---|---|
| `vapict` | `frontend/` | Static export; `NEXT_PUBLIC_API_URL` points at the API |
| `vadict-api` | `backend/` | FastAPI as a Python function (`backend/index.py`) |

On Vercel, SQLite lives in `/tmp` and is wiped when an instance recycles. For real users, set **`DATABASE_URL`** on the API project to a Postgres database (Neon, Supabase, Vercel Postgres); `postgres://` URLs are accepted. Tables are created on first start; a Postgres advisory lock stops two cold starts from seeding the reference data twice. Locally, data is stored in `backend/data/vapict_v3.db`.

## Honest limitations

* Puff counts are self-reported, and the range buttons record estimates (3 for "1–5", 8 for "6+"). Capacity calibration and gap filling keep the totals sensible, but they are estimates.
* The lung figure is a modelled population-level estimate from synthetic data calibrated to published ranges. It is not a diagnosis.
* Web Push timing depends on the scheduler: GitHub runs the 5-minute job late at busy times, so a notification can arrive several minutes after its time (craving alerts are still only sent while the craving time lasts). On iPhone, web notifications need the Home Screen app.
* Free help quitting in the US: **1-800-QUIT-NOW**.
