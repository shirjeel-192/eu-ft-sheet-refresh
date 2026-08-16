# Install steps

Everything runs inside your own Google account. No external services, no OAuth, no billing.

## 1. Prepare the sheet

Open the Google Sheet you want the data in. Either:
- Reuse an existing one you already own, or
- Create a new one at [sheets.new](https://sheets.new)

## 2. Paste the Apps Script

1. In the sheet, click **Extensions → Apps Script**. A code editor opens in a new tab.
2. Delete any placeholder code in `Code.gs`.
3. Copy the entire contents of `src/Code.gs` from this repo and paste it into the editor.
4. Click the **Save** icon (or `Ctrl/Cmd + S`).

That's the whole install — no other files, no libraries to enable.

## 3. Add the custom menu

Close the Apps Script tab. In your sheet, reload the page (`Ctrl/Cmd + R`).

A new menu appears in the sheet's menu bar:

```
File   Edit   View   ...   Help   F&T Refresh
```

If you don't see it after reload, wait a few seconds and reload again. Google needs a moment to load the script the first time.

## 4. Install the weekly trigger

1. Click **F&T Refresh → Install Weekly Trigger**.
2. Google will pop up an authorization prompt the first time — click **Continue**, choose your account, then **Allow**.
3. A confirmation dialog appears: `Weekly refresh installed. Runs every Monday at 6:00 in the script timezone.`

The trigger runs automatically every Monday at 06:00. You'll see it in **Extensions → Apps Script → Triggers** if you want to inspect it.

## 5. Populate now

Click **F&T Refresh → Refresh Now** to populate the sheet immediately (takes ~90 seconds for a full pull of ~1,600 calls).

Two new tabs appear:
- **Open** — 300+ open calls, sorted by deadline (soonest first)
- **Forthcoming** — 200+ forthcoming calls, sorted by opening date

Each row has eight columns. The last two are dropdowns you fill in as you triage.

---

## Ongoing

Every Monday at 06:00, the sheet refreshes itself. Your `Done / Not relevant` and `Covered by` selections are preserved for any Call ID that's still in the new snapshot.

To trigger a manual refresh: **F&T Refresh → Refresh Now**.

To change the day / hour: edit `CONFIG.TRIGGER_DAY` and `CONFIG.TRIGGER_HOUR` at the top of `Code.gs`, then re-run `Install Weekly Trigger`.

To remove the trigger: **F&T Refresh → Remove Weekly Trigger**.

---

## Troubleshooting

**"Authorization required" every time**

The script needs `UrlFetch` (to call the F&T API) and `SpreadsheetApp` (to write the sheet). Google prompts once on first run — click Allow. If it re-prompts, the script may have been re-installed; the Allow flow is safe to repeat.

**Timezone looks wrong**

The script writes dates in ISO format (YYYY-MM-DD) and computes "today" against the Apps Script project timezone. To change it: `Apps Script → Project Settings → Time zone`.

**Sheet stays empty after Refresh Now**

Open **Extensions → Apps Script → Executions** and click the latest `weeklyRefresh` run. Any error is logged there. Most common cause: the sheet's F&T Refresh menu wasn't picked up because the sheet wasn't reloaded after paste. Reload and try again.

**"HTTP 429" or "rate limited"**

The F&T API doesn't authenticate per user, so rate limits apply to Google's outbound IPs. Rare. Wait 5 min, retry. If it recurs, drop `CONFIG.PAGE_SIZE` from 100 to 50.

**Cascade calls sneaking through**

The script drops URLs containing `competitive-calls-cs` or `cascade-fund`. If the client's F&T bucket uses another marker, add it to `CONFIG.CASCADE_URL_MARKERS` (comma-separated).
