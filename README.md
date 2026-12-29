# 건강 (health app: 운동 + 식단)

## Goal
A personal workout log for the 매드게르만 (Madcow 5x5) program that the user uses on iPhone, Galaxy Tab and PC, with the same data on every device.

## Done when
- After entering 5RMs, the app shows each session's sets.
- The user can check off sets, mark a failed lift and finish a session in a few taps, with a rest timer.
- Body weight and InBody numbers are logged, and the 기록 tab shows estimated 1RM, the big-three total and weight trends.

## Deadline
None set.

## Decisions (2026-12-27)
- Calorie tracking (v1.6.0, the user's request; reverses the earlier "no food logging"). See "Meals" below.
- A separate app with the same stack as 먼지장부 (`C:\Users\jinch\budget-app`):
  - a PWA on GitHub Pages;
  - a Google Sheet behind an Apps Script web app, POST only, protected by a token;
  - the URL and token are entered once per device through a `#url=...&token=...` setup link.
  - 먼지장부's code is not touched.
- Both apps are on the same origin (`jinchang0504-png.github.io`), so they share localStorage and Cache Storage:
  - every localStorage key here starts with `fit.`;
  - the service worker only deletes caches starting with `fit-`;
  - 먼지장부's worker deletes all other caches when it updates. That's accepted: this app's cache refills on the next open.
- Two programs, picked in 설정 (v1.1.0, user's request).
- 매드게르만 follows 파워게르만's Excel exactly (v1.2.0, 2026-12-27). The user sent "매드게르만 5x5 프로그램 by 파워게르만.xlsx", which is based on the StrongLifts Madcow sheet. It is not in the repo; a local copy is at `C:\Users\jinch\fitness-tests\xlsx\mg.xlsx`.
  - Input: the record and its reps, converted with Brzycki: 1RM = w / (1.0278 − 0.0278 r), and 5RM = 1RM × (1.0278 − 0.0278 × 5).
  - Weights:
    - The week-1 top set is round(5RM / 1.025^3): the 5RM is reached in week 4, the Excel's PRWEEK default. The earlier "week 3" came from the blog post and was wrong for this Excel.
    - Week w's top set is round(start × 1.025^(w−1)).
    - Ramp sets are round(top × (1 − 0.125k)).
    - Weights round to 2.5 kg, since the smallest plate is 1.25 kg.
  - Mon (A):
    - squat: 5×5 ramp, then "최대한 많이" at the 2nd set's weight;
    - bench: 5×5 ramp, plus 딥스;
    - Pendlay row: 5×5 ramp, plus 턱걸이.
  - Wed (B):
    - deadlift: 75 / 87.5 / 100 % × 5, then next week's top × 3;
    - OHP: 4×5 ramp, then "최대한 많이" at 62.5 %, plus 업라이트로우;
    - light squat: 50 / 62.5 / 75 % × 5, then "최대한 많이" at 62.5 %, then "자극 위주 반복" at 50 %.
  - Fri (C):
    - squat, bench and row: 4 ramp sets × 5, then next week's top × 3;
    - then squat "하이바 스쿼트" at 75 %, bench + 딥스, and row "최대한 많이" at 75 % + 턱걸이.
  - The plan is 12 weeks.
  - In the Excel, the 딥스 rows carry a copied bench weight. The app shows 딥스, 턱걸이 and 업라이트로우 as accessories without a weight, checked off by name.
  - In the data, a set with reps 0 is a labelled set ("최대한 많이" …), and lift `acc` is an accessory. Both are skipped in the 1RM charts. Code.gs accepts them from version 4 of the deployment.
  - The e2e test compares all 36 sessions with the Excel's cached values (its example inputs are squat 160, bench 100, deadlift 190, row 100, OHP 80, all ×5).
- 매드카우 is the original Madcow layout with the same weight maths (5RM in week 4). It runs until it stalls.
  - A: 5×5 ramp.
  - B: squat capped at A's 3rd set, then OHP and deadlift 4×5 ramps.
  - C: 4 ramp sets, a triple at next week's top, and a back-off 8 at 75 %.
- Deadlift stays. The user asked about swapping it, then decided to handle that themselves.
- Calendar (v1.1.0, user's request; replaces the old 오늘 tab):
  - 설정 sets the start date and 3 training days (default Mon/Wed/Fri). The calendar shows done days (green) and planned days (A/B/C).
  - On today's planned day the day card has a 시작 button, which opens the session screen. On a rest day there's "그래도 지금 하기" for the next session.
  - Missed days push the plan back (user's choice): the next session lands on the next training day, so nothing is skipped.
  - Changing training days re-plans the rest without resetting progress. "계획 새로 시작" restarts at week 1 with the chosen program, 5RMs and start date.
  - Config keys `program`, `days` (weekday bitmask, bit = getDay()) and `startDate` (yyyymmdd) are whitelisted in Code.gs (version 3 of the deployment).
- A failed lift drops that lift's line 10% for the rest of the plan (counted from failed sessions since the plan started).
- v1.3.0 decisions (2026-12-27): the user asked what makes this app different from store apps and picked one feature per angle.
  - Look: black + orange (#FF6B00) gym style, approved from mockups.
    - A first-run wizard (program → 5RM + old records → days and per-day time + start date → projection).
    - 설정 is a list with inline expanding rows.
  - No daily weigh-ins (the user doesn't want them). Body numbers come from InBody entries only.
  - Goal "490 복귀":
    - The old 1RMs are squat 170 / bench 130 / deadlift 190 (config `old:*`), and the old muscle is 47 (`oldMuscle`).
    - `projection()` finds the first plan week whose top ×5 (Brzycki) reaches each old record and the total, then turns weeks into dates with `schedule()`.
    - "Now" is the best done-set e1RM, AMRAP reps included (capped at 12). Fails push the dates back.
    - 매드카우 looks 12 weeks ahead.
  - "최대한 많이" sets take typed reps (`got`).
  - 60-minute pace (the user hates sessions over an hour):
    - Light sets (< 80 % of that lift's top) and accessory sets rest 90 s.
    - Heavy rest is shortened (≥ 120 s) when the estimate passes 60 min.
    - A banner offers "보조운동 빼기".
    - The session's `minutes` are saved.
  - Calendar + push:
    - The app sends the next 12 sessions (`calQueue`).
    - Apps Script `tick` (15-minute trigger, `setupTriggers`) places them on training days at the per-day times `t0..t6` in a calendar of its own named "운동", with a 30-minute reminder. It re-places daily, so missed days move even if the app isn't opened, and labels a slid session "밀린 운동".
    - It pushes about 45 minutes before today's session. VAPID is this app's own pair: the public key is in index.html, the private one in Script Properties and `fitness-tests\vapid.json`. The text comes from the `pushText` action.
  - The coach weekly review is a Roadie schedule (Fri 22:00, john-paul-jones) reading the Sheet through `fitness-tests\coach_data.py`.
- v1.4.0 (2026-12-27): accessories are the user's own.
  - The Excel's 딥스/턱걸이/업라이트로우 were removed at the user's request.
  - A per-day routine (`routine` tab: day, name, part, order) is set in 설정 → 보조운동 루틴. "+ 보조운동" in a session adds a today-only one.
  - The picker: a bottom sheet with 6 part tabs (가슴·등·어깨·팔·하체·복근), search, and "직접 입력". Custom names show under "내 운동". The `EXERCISES` library has 109 entries with equipment.
  - Each accessory set is logged as weight × reps (`{lift:'acc', name, w, r, done}`), prefilled from the last session with that name (`lastSets`).

## Structure (v1.7.0-1.8.0, the user's request)
- The app is 건강; 운동 and 식단 sit under it as equals. Tabs: 건강 / 운동 / 식단 / 설정.
  - 건강 (`v-home`, the first screen): one calendar for both areas (A/B/C = workouts; a line under the day = calories within the target, red = over, grey = not fully logged). Below it, the selected day's 운동 and 식단, then 체중 · 인바디. A card shows when the Sheet isn't connected.
  - 운동 (`v-log`): today's or the next session, the 490 goal, charts and past workouts.
  - 설정 is grouped into 운동 / 식단 / 앱.
- New name and icon (orange heart with a barbell). An iPhone keeps the old name and icon until the app is added to the home screen again, and re-adding starts with empty storage: connect and upload first.
- The repo, URL, Sheet and Google Calendar keep their names (fitness-app, "운동").

## Meals (v1.6.0)
- Goal: calorie tracking. Defaults 2,400 kcal (about 300 under an estimated 2,700 maintenance) and 160 g protein, in config `kcalTarget` / `proteinTarget`.
- Input: a photo with an optional memo, text, typed-in numbers, or one tap on an earlier meal ("다시 넣기").
- The analysis runs on the user's PC with their own Claude Code subscription (`meal_worker.py`, model opus). Gemini was rejected: Hong Kong isn't on its list of available regions.
  - The phone sends `mealAdd` (photo shrunk to 1024 px). The worker polls `mealNext` every 10 s, runs `claude -p` with no tools, and sends `mealResult`. The app polls every 5 s while a meal waits and the tab is open.
  - Measured 2026-12-27: 24-25 s from tap to result, of which Claude is about 11 s.
  - The photo is deleted from the Sheet once the meal is done. The Sheet's version history may keep it for a while.
  - After 3 tries a meal is marked `error`. A usage limit doesn't count as a try: the worker pauses 5 minutes and the app says so.
- When Claude can't tell what something is (pork or chicken), the result carries `ask` with full replacement items, so a tap changes the numbers at once.
- Accuracy is unknown: there was no meal with known calories to compare with. `calibrate()` corrects the target from two weigh-ins at least 14 days apart, when 70% of the days between are fully logged (2+ meals). At most 150 kcal per step, and only when the user taps.
- Days with fewer than 2 meals stay out of averages. An unlogged day is not a zero.
- Alert at 21:30 when fewer than 2 meals are logged that day (`mealReminder` in `tick`, off with config `mealAlert` 0). It starts after the first meal ever logged.
- The worker is the Windows scheduled task "운동 식단 분석" (`install_worker.ps1`: at logon, plus a check every 5 minutes).
  - Log: `C:\Users\jinch\fitness-tests\meal_worker.log`.
  - Stop for good: `Unregister-ScheduledTask -TaskName '운동 식단 분석'`, then end `pythonw.exe`.
  - After changing `meal_worker.py`, end `pythonw.exe` so the task starts the new code.

## Files
- `meal_worker.py`, `install_worker.ps1`: the meal analysis on the PC (`--test` = self-check, `--try photo.jpg` = one estimate).
- `index.html`: the whole app.
  - Pure logic (`planSession`, `topAt`, `schedule`, `failCounts`, `programWeeks`, `projection`, `paceEstimate`, `fitRest`, `lastSets`, `EXERCISES`) sits near the top.
  - The self-check runs at `index.html?test` and sets the tab title to TEST OK.
- `sw.js`, `manifest.webmanifest`, icons.
- `Code.gs`: the Apps Script backend (`@OnlyCurrentDoc`, so it can only touch its own Sheet).
  - Sheet tabs: `sessions` (+ `minutes`), `body`, `config`, `routine`, `queue`, `push`, `meals`, `photos`.
  - Actions: `list`, `add`, `delete` (sessions/body/routine), `config`, `calQueue`, `pushSubscribe`, `pushText`, `pushTest`, `mealAdd`, `mealSet`, `mealDelete`, `mealNext`, `mealResult`.
  - Time trigger: `tick` every 15 minutes (`setupTriggers`, run once from the editor).

- The end-to-end test lives outside the repo at `C:\Users\jinch\fitness-tests\e2e.py`. It runs against a mocked API in WebKit and Edge at 320, 390 and 430 px.

## Status and next steps (2026-12-27)
- Built locally. The self-check and the end-to-end test pass in WebKit and Edge at 320/390/430 px. The end-to-end test covers:
  - setup;
  - the generated weights;
  - checking sets, with the session surviving a reload;
  - a fail and the 10% drop;
  - weight and InBody logging;
  - the charts;
  - offline queueing and flushing;
  - deleting a session.
- Published (user approved, 2026-12-27): public repo https://github.com/jinchang0504-png/fitness-app, live at https://jinchang0504-png.github.io/fitness-app/. The live `?test` self-check shows TEST OK. Commits use the GitHub noreply email (repo-local git config). To update: commit and push to `main`.
- Google side done (2026-12-27). Claude drove it in the user's Aside browser; the user clicked the permission grant.
  - The Sheet is "운동" with an Apps Script project "운동 API". It's deployed as a web app (run as me, access: anyone) under the deployment now at version 7 ("운동 v7 식단"). Its description has changed with each version; the URL never did.
  - The URL, token and setup link are not in the repo. They're in `C:\Users\jinch\fitness-tests\` (url.txt, token.txt, setup-link.txt, setup-qr.png), which is outside OneDrive and git. The token is also in Apps Script > Project Settings > Script properties.
  - To change Code.gs:
    1. Paste the new code into the editor and save.
    2. Deploy > Manage deployments > edit the active deployment > Version: New version.
    - Don't make a new deployment: that changes the URL.
  - The live checks (`fitness-tests\api_check.py`) pass:
    - a wrong token gets `unauthorized`;
    - add, list and delete work;
    - adding the same id twice stores it once;
    - Korean text round-trips;
    - `=1+1` is stored as text;
    - bad numbers and bad config keys are rejected.
  - The setup link connects the live app to the real API (checked headless).
  - Found during the live checks: Sheets turned the yyyy-mm-dd text into a date cell. Since version 2, readAll formats a non-string `date` back to yyyy-mm-dd.
- v1.1.0 (2026-12-27): calendar, program choice, start date, training days. The self-check and the e2e test (with the clock fixed to Monday 2026-12-28) pass in WebKit and Edge at 320/390/430 px; live `?test` OK; live config accepts the new keys and rejects out-of-range values.
- v1.2.0 (2026-12-27): 매드게르만 matches the Excel. The e2e test (all 36 sessions equal the Excel's values) passes in WebKit and Edge at 320/390/430 px; live `?test` OK; live API stores labelled sets and accessories.
- v1.3.0 + v1.4.0 (2026-12-27):
  - live `?test` OK;
  - e2e (wizard, routine picker, accessory sets and prefill, AMRAP reps, pace banner and skip, fail, 기록 goal, InBody, offline, Excel oracle) passes in WebKit and Edge at 320/390/430 px;
  - live API checks include the routine and accessory sets;
  - Apps Script version 6 is on the same URL.
- v1.4.1 (2026-12-27): iPhone lessons from 먼지장부.
  - Every field is ≥ 16 px, so iOS doesn't zoom on focus.
  - `color-scheme: dark`, so iPhone light mode can't lighten native controls.
  - Audio: `audioSession.type = 'ambient'` (follows the silent switch, never stops the user's music), and the AudioContext is suspended when the app is left.
  - Body padding while the rest timer shows, and the timer hides while typing.
  - No service-worker reload during a session, while typing, or with the wizard or picker open.
  - 44 px calendar cells and 40 px small buttons.
  - An install hint in Safari (dismissable).
  - 주소 accepts a whole setup link.
  - The user chose not to keep the screen awake: they keep it on themselves. iOS Shortcuts automation was skipped for now.
  - e2e checks font sizes, colour scheme, timer clearance, the install hint and the setup-link paste.
- v1.5.0 (2026-12-27): consistency pass after the user's first iPhone run (moving tab bar, sets that could be added but not removed).
  - Bars: on iOS standalone, short pages get a viewport shorter by the status bar. The page now always fills the screen, and the bars are pinned from the top with the real `screen.height` (`pinBars`, `html.ios-app`).
  - Everything that can be added or turned on can be undone: accessory sets, 보조운동 빼기 / 다시 넣기, 운동 취소, push off. An untouched session is forgotten on leaving (`cur.touched`).
  - A session clock left running over 6 hours restarts and saves no `minutes` (the server rejects > 600, which would have dropped the workout).
  - Typed numbers are stored on every keystroke, and a background sync doesn't redraw a box being typed in.
  - Routine changes reach a session in progress; duplicate accessories are refused.
  - All 설정 fields save on change. The word is 운동, not 세션. Dates read "12/29 화". Every ✕ is 40 px. The goal number follows the old records.
  - The calendar moves to the new day when the app stays open overnight; tapping the month title goes to today.
- Google permission granted 2026-12-27: `tick` trigger registered, and the "운동" calendar placed and removed test events. `coach_data.py` works.
- v1.6.0 (2026-12-27): the 식단 tab. e2e passes in WebKit and Edge at 320/390/430 px; `fitness-tests\meal_check.py` passes on the live API (v7); `live_meal.py` ran two real photos through the PC and back; the worker restarted by itself after being killed.
  - Not checked: the camera on the real iPhone, the 21:30 push, a real Claude usage limit.
- v1.7.0 (2026-12-27): the 건강 restructure. e2e passes in WebKit and Edge at 320/390/430 px.
- v1.8.1 (2026-12-30): Safari on iOS shows a "링크 복사" button with the whole setup link (the address bar loses the secret part), and pasting an address without it gets a clear message.
- v1.8.0 (2026-12-27): the calendar moved to the first screen and shows meals too. e2e passes in WebKit and Edge at 320/390/430 px.
- **Left**: connect the iPhone home-screen app (paste the setup link into 설정 → 구글 시트 연결 → 주소), turn on push there, and register the Roadie coach schedule (needs the user to sign in to Roadie; `coach_data.py` already includes meals).
- Earlier, now done — waiting on the user: the Google permission grant for Calendar, triggers and external requests. `setupTriggers` was started from the editor, and the "Google에서 인증하지 않은 앱" screen is open in the Aside browser; the user clicks "운동 API(안전하지 않음) 앱으로 이동" and then allows.
- Next:
  1. After the grant, check that the `tick` trigger exists and the "운동" calendar has events at the right times; run `pushTest`.
  2. Write `coach_data.py` and create the Roadie schedule; do one manual run.
  3. The user scans setup-qr.png on the iPhone and the Tab, adds the app to the home screen, and turns on 설정 → 운동 알림 there.
  4. The user goes through the wizard with real 5RMs and sets the 보조운동 루틴.
- Not checked on a real phone yet: Add to Home Screen, the rest timer beep (iOS needs a tap first, and plays nothing in silent mode), and vibration (not on iOS).
