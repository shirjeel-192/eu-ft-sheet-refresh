# Submission bundle — EU F&T Google Sheet auto-refresh

Everything you need to submit is in this repo. Do the two actions below (~15 min) and paste the resulting links into your Upwork proposal.

---

## Action 1 — Create a demo Sheet + share it read-only (~10 min)

1. Open [sheets.new](https://sheets.new) → rename it `EU F&T calls — demo (Shirjeel)` (or whatever you prefer).
2. `Extensions` → `Apps Script`.
3. Delete the placeholder code in `Code.gs`.
4. Copy the entire contents of `src/Code.gs` from this repo and paste it in.
5. Click **Save**.
6. Close the Apps Script tab, reload the Sheet.
7. Click **F&T Refresh → Refresh Now**. Approve the OAuth prompt (Continue → your account → Allow). Takes ~90 seconds.
8. Sheet fills with the Open + Forthcoming tabs.
9. **Click Share (top right) → General access → Anyone with the link — Viewer → Copy link.**
10. Paste that link into the Upwork proposal template below in place of `{SHEET_LINK}`.

Optional: click **F&T Refresh → Install Weekly Trigger** so the demo sheet auto-refreshes weekly. Not strictly required — but a reviewer coming back a week later sees fresh data.

---

## Action 2 — Record a short Loom (~5 min)

**Tabs to have open before recording:**
- Tab 1 — GitHub repo: https://github.com/shirjeel-192/eu-ft-sheet-refresh
- Tab 2 — the demo Sheet you just created
- Tab 3 — the live portal filter URL: https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/calls-for-proposals?isExactMatch=true&status=31094501,31094502&order=DESC&pageNumber=1&pageSize=50&sortBy=startDate

**Script (target ~75 seconds):**

### [0:00–0:15] Landing on GitHub README

> "Hi, I'm Shirjeel. Built a working end-to-end version of your EU Funding & Tenders auto-refresh sheet. Google Apps Script only, no paid tools, no monthly fees — matches the constraints you set. Everything's on GitHub and I made a shared demo Sheet you can open right now. Walking through both in 75 seconds."

### [0:15–0:40] Switch to Sheet — Open tab

Point at first few rows. Point at the header row.

> "Live pull against the EU portal's own search API. Three hundred and sixty-four Open calls in this pull, sorted by deadline soonest first. The two rightmost columns are the dropdowns you asked for — Done / Not relevant and Covered by CSS / ChF BG / ChF Africa. Any human values you enter here survive the weekly refresh — the script keys them by Call ID."

Click over to the Forthcoming tab briefly.

> "Forthcoming tab, sorted by opening date. Two hundred and eighty-one calls."

### [0:40–1:05] Switch to portal filter URL

Point at the "no closed calls" and "no cascade" filters that were applied.

> "The filters matter because the portal's own feed keeps flagging calls as open after their deadline has passed. My last run dropped 833 of those. Also dropped 108 cascade / competitive-calls stubs. Without those two filters the sheet would show more than 2× the calls the live portal actually shows."

### [1:05–1:15] Back to GitHub

> "Whole build is one Code.gs file plus a local Node verifier so I could prove the pipeline offline before pushing to Apps Script. Install steps are in INSTALL.md — five clicks, no libraries. Happy to answer anything on Upwork."

*End recording.*

Loom → Share settings → Anyone with link — Viewer → copy URL → paste into proposal in place of `{LOOM_LINK}`.

---

## Final proposal to paste into Upwork

Since the JD has no separate custom questions, it's just the cover letter.

---

Built the sheet end-to-end already so you can look at it before deciding.

- **Demo sheet (view-only):** {SHEET_LINK}
- **Code repo:** https://github.com/shirjeel-192/eu-ft-sheet-refresh
- **Loom walkthrough (~75 sec):** {LOOM_LINK}

Runs entirely inside your Google account via Google Apps Script — no Apify, no Make, no Airtable, no monthly fees. Weekly trigger set to Mondays 06:00 in the script's timezone (configurable in one place).

**Filters applied:**
- API-side: `status IN [Open, Forthcoming]` + `frameworkProgramme exists` (excludes procurement tenders)
- Client-side: drops URLs matching `competitive-calls-cs` or `cascade-fund` (cascade funding)
- Client-side: drops any row where `deadline < today` in the script's timezone — this is the feed's stated bug and my last run against the live portal dropped 833 stale rows this way

**Sheet layout matches your spec exactly** — two tabs (Open sorted by deadline ascending, Forthcoming by opening date ascending), the eight columns you listed including the two dropdowns you fill in. Dropdown values are preserved across weekly refreshes by Call ID.

**Client install is five clicks:**
1. Paste `src/Code.gs` into your Sheet's Apps Script editor
2. Reload the sheet — `F&T Refresh` menu appears
3. `Install Weekly Trigger` (once)
4. `Refresh Now` to populate immediately
5. Optionally change schedule/filters at the top of `Code.gs`

Full walkthrough in `INSTALL.md`. Change frequency / filters / dropdown options at the top of the file — no other edits needed.

**About the build.** Verified the data pipeline against the live F&T API before writing the Apps Script — I wrote a Node.js verifier (`src/local_verify.js`) that hits the same endpoint with the same multipart POST, applies the same filters, and dumps the projected sheet output to CSV. It's in the repo under `verify_output/`. Prevents the "works in my Sheet but the API changed" class of bug.

**About me.** Director of Engineering at RevdUp (YC W20 backed) — build automation and data pipelines full-time. Also finishing an MSc in Geoinformatics and Spatial Data Science at Uni Münster in parallel. Available now to hand off and iterate.

Two questions for you if we get to a chat:
1. Do you want cascade-fund URL markers I'm not covering? I've matched two — happy to extend.
2. Do you want a third view or a filter alongside the two tabs — e.g., a per-programme-area cut (CSS / ChF BG / ChF Africa)? Trivial to add now.

Best,
Shirjeel

---

## Rate

**Bid $35/hr.** JD is intermediate-level and the deliverable is small in scope. Priced to be competitive without underselling.

## Cleanup after submit

Both the demo sheet and the GitHub repo become portfolio pieces — no need to delete either. If the demo sheet's `Refresh Now` starts triggering on someone else's account, remove the weekly trigger from `Apps Script → Triggers`.
