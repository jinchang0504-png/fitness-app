# 운동 (workout app)

## Goal
A personal workout log for the 매드게르만 (Madcow 5x5) program that the user uses on iPhone, Galaxy Tab and PC, with the same data on every device.

## Done when
- After entering 5RMs, the app shows each session's sets.
- The user can check off sets, mark a failed lift and finish a session in a few taps, with a rest timer.
- Body weight and InBody numbers are logged, and the 기록 tab shows estimated 1RM, the big-three total and weight trends.

## Deadline
None set.

## Decisions (2026-12-27)
- No food or calorie tracking. Photo calorie analysis needs AI, and the user dropped food logging instead of adding AI.
- A separate app with the same stack as 먼지장부 (`C:\Users\jinch\budget-app`):
  - a PWA on GitHub Pages;
  - a Google Sheet behind an Apps Script web app, POST only, protected by a token;
  - the URL and token are entered once per device through a `#url=...&token=...` setup link.
  - 먼지장부's code is not touched.
- Both apps are on the same origin (`jinchang0504-png.github.io`), so they share localStorage and Cache Storage:
  - every localStorage key here starts with `fit.`;
  - the service worker only deletes caches starting with `fit-`;
  - 먼지장부's worker deletes all other caches when it updates. That's accepted: this app's cache refills on the next open.
- The plan uses the standard Madcow formula:
  - Day A: 5×5 ramping in 12.5% steps.
  - Day B: squat capped at A's 3rd set, plus OHP and deadlift ramping to their top.
  - Day C: 4 ramp sets, a triple at +2.5%, and a back-off 8.
  - +2.5% a week; plates round to 2.5 kg.
- Two programs, picked in 설정 (v1.1.0, user's request):
  - Both use the structure above. They differ only in what is known for sure:
    - 매드게르만: the top set reaches the entered 5RM in week 3, and the plan is 12 weeks.
    - 매드카우: the 5RM arrives in week 4, and the plan runs until it stalls.
  - The user will send 파워게르만's Excel; match its numbers when it arrives.
  - Deadlift stays. The user asked about swapping it, then decided to handle that themselves.
- Calendar (v1.1.0, user's request; replaces the old 오늘 tab):
  - 설정 sets the start date and 3 training days (default Mon/Wed/Fri). The calendar shows done days (green) and planned days (A/B/C).
  - On today's planned day the day card has a 시작 button, which opens the session screen. On a rest day there's "그래도 지금 하기" for the next session.
  - Missed days push the plan back (user's choice): the next session lands on the next training day, so nothing is skipped.
  - Changing training days re-plans the rest without resetting progress. "계획 새로 시작" restarts at week 1 with the chosen program, 5RMs and start date.
  - Config keys `program`, `days` (weekday bitmask, bit = getDay()) and `startDate` (yyyymmdd) are whitelisted in Code.gs (version 3 of the deployment).
- A failed lift drops that lift's line 10% for the rest of the plan (counted from failed sessions since the plan started).
- The design is plain on purpose; a look or character comes later if the user asks.

## Files
- `index.html`: the whole app.
  - Pure logic (`planSession`, `schedule`, `failCounts`, `liftWeeks`, `avg7`) sits near the top.
  - The self-check runs at `index.html?test` and sets the tab title to TEST OK.
- `sw.js`, `manifest.webmanifest`, icons.
- `Code.gs`: the Apps Script backend (`@OnlyCurrentDoc`, so it can only touch its own Sheet).
  - Sheet tabs: `sessions`, `body`, `config`.
  - Actions: `list`, `add`, `delete`, `config`.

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
  - The Sheet is "운동" with an Apps Script project "운동 API". It's deployed as a web app (run as me, access: anyone) under the deployment now at version 3 ("운동 v3 달력·프로그램 설정"). Its description has changed with each version; the URL never did.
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
- Next:
  1. The user scans setup-qr.png on the iPhone and the Tab, then adds the app to the home screen.
  2. The user measures their 5RMs (and does an InBody) and enters them in 설정.
- Not checked on a real phone yet: Add to Home Screen, the rest timer beep (iOS needs a tap first, and plays nothing in silent mode), and vibration (not on iOS).
