# EU Funding & Tenders — Google Sheet Auto-Refresh (design)

Owner: Shirjeel Ahmed
Date: 2026-08-16
Status: draft, pending user approval

## Purpose

Deliver a Google Sheet in the client's Drive that lists open + forthcoming EU Funding & Tenders calls, refreshes weekly via Google Apps Script, filters out cascade funding, and drops calls whose deadline has already passed (the F&T feed keeps flagging them "open").

Client explicitly wants:
- Zero paid tools (no Apify, Make, Airtable)
- Zero monthly fees
- Runs entirely inside their Google account

## Non-goals

- Historical archive of past calls
- Notifications (email / Slack)
- Multi-user permissioning inside the sheet
- Anything requiring OAuth to an external service

## Data source

The F&T Portal (`ec.europa.eu/info/funding-tenders/opportunities/portal/...`) exposes a public JSON search API. The source view URL provided by the client uses filter `status=31094501,31094502,31094503` — the three status codes are:

| Code | Meaning |
|------|---------|
| 31094501 | Forthcoming |
| 31094502 | Open |
| 31094503 | Closed |

We query only `31094501,31094502` (drop Closed at the API layer). Cascade funding and deadline-passed filtering happen client-side in Apps Script.

## Architecture

Single `.gs` file, five entry points:

| Function | Purpose |
|----------|---------|
| `fetchCalls()` | POST to F&T search endpoint, paginate, return normalized JSON records |
| `applyFilters()` | Drop cascade funding, drop deadline-passed rows, split into `open` + `forthcoming` |
| `writeToSheet()` | Preserve human dropdown values by Call ID, clear rows, write new data |
| `setupDropdowns()` | Idempotent data-validation setup on the two dropdown columns |
| `weeklyRefresh()` | The trigger entry point — chains all four |

One-time setup:
| Function | Purpose |
|----------|---------|
| `installTrigger()` | Installs the weekly time-driven trigger (runs once via custom menu) |
| `onOpen()` | Adds a `F&T Refresh` custom menu on sheet open — Manual Refresh + Install Trigger |

## Sheet layout

Two tabs in the same file:

| Tab | Rows | Sort |
|-----|------|------|
| **Open** | Calls with status = Open (31094502), deadline ≥ today | Deadline ascending |
| **Forthcoming** | Calls with status = Forthcoming (31094501) | Opening date ascending |

Columns (identical on both tabs, in order):

1. Call Name
2. Call ID
3. Opening date
4. Deadline
5. Type of action
6. Link (URL to the portal page for that call)
7. Done / Not relevant — dropdown [blank, `Done`, `Not relevant`]
8. Covered by — dropdown [blank, `CSS`, `ChF BG`, `ChF Africa`]

## Human-value preservation

**Contract:** column 7 (Done/Not relevant) and column 8 (Covered by) MUST survive weekly refreshes for any Call ID that is still present in the new API response.

**Mechanism:** before wiping the sheet, `writeToSheet()` builds a map `{callId → (col7, col8)}` from the current rows. After writing the fresh data, it walks the new rows and re-applies dropdown values for any Call ID it recognizes.

Calls that disappear from the API response (moved to Closed) also disappear from the sheet — that's expected. Human values for those calls are lost. Preserving them across state transitions is out of scope for this build.

## Filtering rules

Deadline-passed filter — the JD's stated bug:

The F&T feed keeps flagging calls as Open/Forthcoming even after their deadline has passed. We compute `today >= deadlineDate` in Apps Script and drop the row. `today` uses the sheet owner's Script timezone (defaults to Europe/Brussels for our sheet).

Cascade funding filter:

Cascade funding calls have `topicSubmissionCriteria` or `callType` (need to verify exact field name) containing "cascade" (case-insensitive). We drop those before writing.

## Weekly trigger

Time-driven trigger installed by `installTrigger()`:
- Frequency: weekly, Mondays at 06:00 in the script's timezone
- Entry point: `weeklyRefresh()`
- Failure handling: if the API call fails, we log to Stackdriver and skip the refresh (sheet keeps last week's data rather than showing empty)

Frequency change: single constant `REFRESH_HOUR_UTC` + `REFRESH_DAY_OF_WEEK` at the top of the file.

## Error handling

- API 5xx / timeout → log + skip write, sheet keeps prior state (loud in logs, quiet on the sheet)
- API returns 0 results → treat as suspicious, log a warning, do NOT wipe the sheet
- Deadline field missing → drop the row with a logged warning (safer than assuming it's still valid)
- Duplicate Call IDs → keep the first, log the collision

## Deployment / handoff

Client-side install steps (documented in README):

1. Client opens their target Sheet (creates one if not existing)
2. Extensions → Apps Script → paste `Code.gs` contents
3. Reload the sheet → menu `F&T Refresh` appears
4. Click `Install Weekly Trigger` (runs `installTrigger()` once)
5. Click `Refresh Now` to populate immediately

Weekly refresh runs unattended thereafter. Client owns the code and the trigger — no dependency on the developer's account.

## Assumptions

1. The F&T Portal API is stable and public. Documented enough to reverse-engineer from the source-view URL provided.
2. Apps Script's `UrlFetchApp` daily quota (100k calls/day for regular Google accounts, 20k for consumer) is far above what a weekly cron needs.
3. Client's account has Apps Script access enabled (default for Workspace and consumer accounts).
4. Cascade funding calls are identifiable via a text field in the API response; if not, we'll need the client to provide a list of program codes to exclude.
5. Script timezone matches client's local time — we set Europe/Brussels as the default; changeable via project settings.

## Success criteria

Passes if all of:

- Sheet displays open calls at top of Open tab, forthcoming at top of Forthcoming tab
- No closed calls anywhere
- No cascade funding calls anywhere
- No calls with deadline < today anywhere
- Dropdown selections survive a manual refresh
- Weekly trigger is visible in the sheet owner's trigger list after `Install Weekly Trigger` runs once

## Testing plan

Because Apps Script only runs inside Google's env, we test in two layers:

**Layer 1 (local, before pushing to Apps Script):** Node.js script (`src/local_verify.js`) that hits the same API endpoint the Apps Script will hit, applies the same filters, and prints the projected sheet output. Proves the API + filter logic works.

**Layer 2 (in Apps Script):** demo sheet in my Drive with the script installed. Run `weeklyRefresh()` manually, verify the sheet matches the live portal.

## Out of scope for this build (but easy follow-ups)

- Historical snapshots (append-only log tab)
- Slack / email notifications on new high-priority calls
- Multi-tab sub-filtering (e.g., a tab per program area)
- Auto-highlight of newly-added calls since last refresh
