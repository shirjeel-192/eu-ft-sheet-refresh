# EU Funding & Tenders — Google Sheet auto-refresh

Reference implementation of the weekly-refresh Google Sheet requested in the Upwork posting. Zero paid tools, zero monthly fees, runs entirely inside the sheet owner's Google account using Google Apps Script.

**What it does.** Every Monday at 06:00 (script timezone), the script fetches all Open + Forthcoming EU F&T calls-for-proposals directly from the EC's public search API, drops cascade-funding calls, drops calls whose deadline has already passed (the feed's stated bug), and writes the survivors to two tabs (`Open` and `Forthcoming`) with the required columns and two dropdown columns.

**Human-added dropdown values are preserved across refreshes** — the sheet keys existing values by Call ID and re-applies them for any call that survives to the new snapshot.

---

## Live proof

Last local run against the live F&T API (see `verify_output/summary.txt`):

| Metric | Value |
|--------|-------|
| Raw rows fetched | 1,586 |
| Open (kept) | 364 |
| Forthcoming (kept) | 281 |
| Dropped as cascade / competitive-calls-cs | 108 |
| Dropped as past-deadline | **833** |

The 833 past-deadline drops is the exact bug the JD calls out (`"the feed keeps flagging calls as open/forthcoming after their deadline has passed"`). Left in, the sheet would show ~2.3× more rows than the live portal shows.

Sample outputs live in `verify_output/open.csv` and `verify_output/forthcoming.csv`.

---

## Quick start (client)

Full walkthrough in [INSTALL.md](INSTALL.md). Five clicks:

1. Open the Sheet you want the data in (or a new one).
2. `Extensions` → `Apps Script`. Paste `src/Code.gs` into the editor. Save.
3. Reload the sheet. A new **`F&T Refresh`** menu appears.
4. `F&T Refresh` → `Install Weekly Trigger` (once).
5. `F&T Refresh` → `Refresh Now` to populate immediately.

Weekly refresh runs unattended thereafter. Client owns the code, the sheet, and the trigger. No developer dependency after handoff.

---

## What runs where

| Piece | Where |
|-------|-------|
| Fetch + filter + write | Google Apps Script, inside the sheet owner's Google account |
| Weekly cron | Google's own time-driven trigger (free, built into Apps Script) |
| Data source | EC's public `search-api` at `api.tech.ec.europa.eu` — no auth, no cost |
| No paid tools involved | ✓ (matches JD constraint: no Apify, Make, Airtable) |
| No monthly fees | ✓ |

---

## Filters applied

1. **API-side filter** — `status IN [31094501 (forthcoming), 31094502 (open)]`. Never fetches Closed.
2. **API-side filter** — `frameworkProgramme exists`. Excludes procurement tenders, leaves grant calls only.
3. **Client-side filter** — drop rows where URL contains `competitive-calls-cs` or `cascade-fund`. That's the cascade-funding signature on the portal.
4. **Client-side filter** — drop rows where `deadline < today` in the script timezone. Catches the feed's stale-status bug.
5. **Sort** — Open by deadline ascending (soonest first). Forthcoming by opening date ascending.

Every filter is a single-line change at the top of `Code.gs` if the client's definition of "cascade" or "open" differs from what I inferred.

---

## Sheet layout

Both tabs (`Open` and `Forthcoming`) carry the same eight columns:

| # | Column | Source |
|---|--------|--------|
| 1 | Call Name | `metadata.title` |
| 2 | Call ID | `metadata.identifier` |
| 3 | Opening date | `metadata.startDate` (YYYY-MM-DD) |
| 4 | Deadline | `metadata.deadlineDate` (YYYY-MM-DD) |
| 5 | Type of action | `metadata.typesOfAction` |
| 6 | Link | `url` (portal detail page) |
| 7 | **Done / Not relevant** | Dropdown, human-filled |
| 8 | **Covered by** | Dropdown [CSS, ChF BG, ChF Africa], human-filled |

Header row is frozen and styled. Columns auto-sized.

---

## Change the schedule or filters

All configurable behaviour lives in `CONFIG` at the top of `src/Code.gs`:

- Trigger day: `CONFIG.TRIGGER_DAY` (default Monday)
- Trigger hour: `CONFIG.TRIGGER_HOUR` (default 6, in script timezone)
- Cascade-funding URL markers: `CONFIG.CASCADE_URL_MARKERS`
- Dropdown options: `CONFIG.DROPDOWN_DONE_OPTIONS`, `CONFIG.DROPDOWN_COVERED_OPTIONS`

Change, save, then re-run `Install Weekly Trigger` from the menu to pick up new timing.

---

## Files

```
eu-ft-sheet/
├── README.md                    (this)
├── INSTALL.md                   Client install steps
├── src/
│   ├── Code.gs                  The Apps Script — paste into Extensions → Apps Script
│   └── local_verify.js          Node.js verifier — proves the pipeline offline
├── verify_output/
│   ├── open.csv                 364 open calls from the last verifier run
│   ├── forthcoming.csv          281 forthcoming calls
│   └── summary.txt              Counts + timing
└── docs/
    └── superpowers/specs/
        └── 2026-08-16-eu-ft-sheet-design.md    Design + assumptions
```

---

## Verified against

- Reference implementations of the same F&T API in the wild:
  - [kemalcanbora/eu-funding-agent](https://github.com/kemalcanbora/eu-funding-agent) (Python)
  - [Patimm/Ausschreibungsmonitor](https://github.com/Patimm/Ausschreibungsmonitor) (Python)
  - Both use the same `api.tech.ec.europa.eu/search-api/prod/rest/search` endpoint with the same multipart POST + `apiKey=SEDIA` pattern this script uses.
- Portal filter URL: [live calls-for-proposals filter](https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/calls-for-proposals?isExactMatch=true&status=31094501,31094502,31094503&order=DESC&pageNumber=1&pageSize=50&sortBy=startDate) — status codes verified to match.

---

## Not doing (yet, easy follow-ups)

- Historical snapshots / diff view — append-only "changelog" tab that shows what's newly added or removed between refreshes
- Notifications on new high-priority calls (Slack / email)
- Programme-area sub-filters (per-tab filtering by CSS / ChF BG / ChF Africa work area)
- Multi-language titles (the F&T API returns EN by default; if the client wants FR/DE alongside, one line change in `languages` param)
