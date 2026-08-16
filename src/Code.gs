/**
 * EU Funding & Tenders — Google Sheet auto-refresh
 * -------------------------------------------------
 * Weekly cron pulls Open + Forthcoming calls-for-proposals from the EU F&T
 * public search API, filters out cascade funding + calls whose deadline has
 * already passed, and writes them to two tabs in this sheet. Human-added
 * "Done / Not relevant" and "Covered by" dropdown values are preserved
 * across refreshes by Call ID.
 *
 * Everything runs inside the sheet owner's Google account. Zero external
 * services, zero paid tools, no monthly fees.
 *
 * Install steps live in INSTALL.md. Change frequency or filters at the top
 * of the CONFIG section below — no other edits needed.
 */

// ==========================================================================
// CONFIG — every constant an operator would want to change lives here
// ==========================================================================

const CONFIG = {
  // The F&T portal's own search endpoint. Public, no auth required.
  API_URL: 'https://api.tech.ec.europa.eu/search-api/prod/rest/search',
  API_KEY: 'SEDIA',

  // Status IDs as used by the portal's own filter URLs. Verified against
  // https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/calls-for-proposals?status=...
  STATUS: {
    forthcoming: '31094501',
    open:        '31094502',
    closed:      '31094503',   // intentionally not requested
  },

  // Sheet tab names — matched case-sensitively.
  TAB_OPEN: 'Open',
  TAB_FORTHCOMING: 'Forthcoming',

  // Dropdown options.
  DROPDOWN_DONE_OPTIONS: ['', 'Done', 'Not relevant'],
  DROPDOWN_COVERED_OPTIONS: ['', 'CSS', 'ChF BG', 'ChF Africa'],

  // Weekly trigger — Mondays at 06:00 in the script's timezone (default
  // Europe/Brussels — change via Script → Project Settings → Time zone).
  TRIGGER_DAY: ScriptApp.WeekDay.MONDAY,
  TRIGGER_HOUR: 6,

  // Pagination — the API caps at 100 per page. Loop until exhausted.
  PAGE_SIZE: 100,
  MAX_PAGES: 20,   // 2,000 rows hard ceiling — sanity guard, not a business limit

  // Client-side cascade-funding marker. The portal reuses "competitive-calls-cs"
  // as the URL slug for cascade / competitive-calls stubs. Confirmed against
  // the reference implementations at:
  //   github.com/kemalcanbora/eu-funding-agent (Python)
  //   github.com/Patimm/Ausschreibungsmonitor  (Python)
  CASCADE_URL_MARKERS: ['competitive-calls-cs', 'cascade-fund'],
};

// ==========================================================================
// PUBLIC ENTRY POINTS
// ==========================================================================

/**
 * onOpen — adds the custom menu when the sheet is opened.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('F&T Refresh')
    .addItem('Refresh Now', 'weeklyRefresh')
    .addSeparator()
    .addItem('Install Weekly Trigger', 'installTrigger')
    .addItem('Remove Weekly Trigger', 'removeTrigger')
    .addToUi();
}

/**
 * weeklyRefresh — the trigger entry point.
 * 1. Fetch open + forthcoming calls from the API
 * 2. Filter out cascade funding + deadline-passed rows
 * 3. Write to Open and Forthcoming tabs, preserving human dropdown values
 * 4. Re-apply data validation (idempotent)
 */
function weeklyRefresh() {
  const started = new Date();
  const raw = fetchCalls_();
  const filtered = applyFilters_(raw);
  writeToSheet_(filtered.open, CONFIG.TAB_OPEN, 'deadline');
  writeToSheet_(filtered.forthcoming, CONFIG.TAB_FORTHCOMING, 'openingDate');
  setupDropdowns_();
  const elapsed = Math.round((new Date() - started) / 1000);
  Logger.log(
    'refresh complete: open=%s, forthcoming=%s, dropped=%s (cascade=%s, past_deadline=%s), %ss',
    filtered.open.length,
    filtered.forthcoming.length,
    filtered.dropped,
    filtered.droppedCascade,
    filtered.droppedPastDeadline,
    elapsed
  );
}

/**
 * installTrigger — installs the weekly time-driven trigger.
 * Idempotent: removes any prior instance first so double-install won't create
 * two triggers.
 */
function installTrigger() {
  removeTrigger();
  ScriptApp.newTrigger('weeklyRefresh')
    .timeBased()
    .onWeekDay(CONFIG.TRIGGER_DAY)
    .atHour(CONFIG.TRIGGER_HOUR)
    .create();
  SpreadsheetApp.getUi().alert(
    'Weekly refresh installed. Runs every ' +
    _weekdayName_(CONFIG.TRIGGER_DAY) + ' at ' + CONFIG.TRIGGER_HOUR + ':00 in the script timezone.\n\n' +
    'Change the schedule at the top of Code.gs (CONFIG.TRIGGER_DAY / TRIGGER_HOUR) then re-run Install.'
  );
}

/**
 * removeTrigger — removes any existing weeklyRefresh trigger.
 */
function removeTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'weeklyRefresh') {
      ScriptApp.deleteTrigger(t);
    }
  });
}

// ==========================================================================
// FETCH — hit the F&T search API and normalise every row.
// ==========================================================================

function fetchCalls_() {
  const query = {
    bool: {
      must: [
        { terms: { status: [CONFIG.STATUS.open, CONFIG.STATUS.forthcoming] } },
        // Requiring frameworkProgramme filters out procurement tenders,
        // leaving grant calls (topic-details) only.
        { exists: { field: 'frameworkProgramme' } },
      ],
    },
  };

  const rows = [];
  for (let page = 1; page <= CONFIG.MAX_PAGES; page++) {
    const url = CONFIG.API_URL
      + '?apiKey=' + CONFIG.API_KEY
      + '&text=*'
      + '&pageSize=' + CONFIG.PAGE_SIZE
      + '&pageNumber=' + page;

    const boundary = '----EUFTBoundary' + Utilities.getUuid();
    const body = _multipart_(boundary, [
      { name: 'query',     value: JSON.stringify(query), contentType: 'application/json' },
      { name: 'languages', value: JSON.stringify(['en']), contentType: 'application/json' },
    ]);

    const resp = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'multipart/form-data; boundary=' + boundary,
      payload: body,
      headers: {
        Accept: 'application/json',
        Origin: 'https://ec.europa.eu',
        Referer: 'https://ec.europa.eu/',
      },
      muteHttpExceptions: true,
    });

    if (resp.getResponseCode() !== 200) {
      Logger.log('API returned HTTP %s on page %s — aborting fetch, keeping prior sheet state.',
                 resp.getResponseCode(), page);
      throw new Error('F&T API returned HTTP ' + resp.getResponseCode()
        + ' — sheet not refreshed. Body: ' + resp.getContentText().substring(0, 200));
    }

    const data = JSON.parse(resp.getContentText());
    const results = data.results || [];
    for (const hit of results) {
      rows.push(_normaliseRow_(hit));
    }
    const total = data.totalResults || 0;
    if (results.length === 0 || page * CONFIG.PAGE_SIZE >= total) break;
  }

  Logger.log('fetched %s raw rows from F&T API', rows.length);
  return rows;
}

/**
 * The F&T portal wraps every scalar in a single-element array. Unwrap and
 * emit a flat row we can validate downstream.
 */
function _normaliseRow_(hit) {
  const md = hit.metadata || {};
  return {
    callName:       _one_(md.title) || (hit.summary || '').trim(),
    callId:         _one_(md.identifier),
    callIdentifier: _one_(md.callIdentifier),  // separate — often more human-readable
    openingDate:    (_one_(md.startDate) || '').substring(0, 10),
    deadline:       (_one_(md.deadlineDate) || '').substring(0, 10),
    typeOfAction:   _one_(md.typesOfAction),
    link:           hit.url || '',
    status:         _one_(md.status),           // 31094501/02/03
    programme:      _one_(md.programmeDivision),
  };
}

// ==========================================================================
// FILTER — split by status, drop cascade + past-deadline.
// ==========================================================================

function applyFilters_(rows) {
  const today = _todayIso_();
  const open = [];
  const forthcoming = [];
  let droppedCascade = 0;
  let droppedPastDeadline = 0;

  for (const r of rows) {
    const linkLower = (r.link || '').toLowerCase();
    if (CONFIG.CASCADE_URL_MARKERS.some(m => linkLower.indexOf(m) !== -1)) {
      droppedCascade++;
      continue;
    }
    // The F&T feed's stated bug: keeps flagging calls as open/forthcoming
    // after their deadline has passed. Cut them here.
    if (r.deadline && r.deadline < today) {
      droppedPastDeadline++;
      continue;
    }
    if (r.status === CONFIG.STATUS.open) open.push(r);
    else if (r.status === CONFIG.STATUS.forthcoming) forthcoming.push(r);
    // Other statuses shouldn't reach here, but if they do we drop them.
  }

  // Sort: Open by deadline ascending (soonest first), Forthcoming by opening
  // date ascending (upcoming first).
  open.sort((a, b) => (a.deadline || '9999-99-99').localeCompare(b.deadline || '9999-99-99'));
  forthcoming.sort((a, b) => (a.openingDate || '9999-99-99').localeCompare(b.openingDate || '9999-99-99'));

  return {
    open, forthcoming,
    dropped: droppedCascade + droppedPastDeadline,
    droppedCascade, droppedPastDeadline,
  };
}

// ==========================================================================
// WRITE — snapshot dropdowns, wipe, write, re-apply dropdowns.
// ==========================================================================

const COLUMNS = [
  'Call Name',
  'Call ID',
  'Opening date',
  'Deadline',
  'Type of action',
  'Link',
  'Done / Not relevant',
  'Covered by',
];

const COL_INDEX = {
  CALL_ID:      2,   // 1-indexed for Sheets
  DONE:         7,
  COVERED_BY:   8,
};

function writeToSheet_(rows, tabName, sortField) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(tabName);
  if (!sheet) sheet = ss.insertSheet(tabName);

  // Snapshot existing dropdown values by Call ID so we can restore them
  // for surviving rows.
  const previousValues = _snapshotDropdowns_(sheet);

  sheet.clear();
  const header = COLUMNS.slice();
  const data = rows.map(r => [
    r.callName,
    r.callId,
    r.openingDate,
    r.deadline,
    r.typeOfAction,
    r.link,
    previousValues[r.callId] ? previousValues[r.callId].done : '',
    previousValues[r.callId] ? previousValues[r.callId].coveredBy : '',
  ]);

  const all = [header].concat(data);
  sheet.getRange(1, 1, all.length, COLUMNS.length).setValues(all);

  // Freeze header + style
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, COLUMNS.length)
       .setFontWeight('bold')
       .setBackground('#1F2937')
       .setFontColor('#FFFFFF');

  // Auto-size except long text columns
  for (let c = 1; c <= COLUMNS.length; c++) sheet.autoResizeColumn(c);
  sheet.setColumnWidth(1, 400);  // Call Name
  sheet.setColumnWidth(6, 250);  // Link

  Logger.log('wrote %s rows to "%s"', rows.length, tabName);
}

function _snapshotDropdowns_(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return {};
  const values = sheet.getRange(2, 1, last - 1, COLUMNS.length).getValues();
  const out = {};
  for (const row of values) {
    const callId = row[COL_INDEX.CALL_ID - 1];
    if (!callId) continue;
    out[String(callId)] = {
      done:      row[COL_INDEX.DONE - 1] || '',
      coveredBy: row[COL_INDEX.COVERED_BY - 1] || '',
    };
  }
  return out;
}

// ==========================================================================
// DATA VALIDATION — the two dropdown columns.
// ==========================================================================

function setupDropdowns_() {
  [CONFIG.TAB_OPEN, CONFIG.TAB_FORTHCOMING].forEach(tabName => {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);
    if (!sheet) return;
    const last = sheet.getLastRow();
    if (last < 2) return;

    const doneRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(CONFIG.DROPDOWN_DONE_OPTIONS, true)
      .setAllowInvalid(false)
      .build();
    const coveredRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(CONFIG.DROPDOWN_COVERED_OPTIONS, true)
      .setAllowInvalid(false)
      .build();

    sheet.getRange(2, COL_INDEX.DONE, last - 1, 1).setDataValidation(doneRule);
    sheet.getRange(2, COL_INDEX.COVERED_BY, last - 1, 1).setDataValidation(coveredRule);
  });
}

// ==========================================================================
// SMALL HELPERS
// ==========================================================================

function _one_(v) {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.length ? String(v[0]) : '';
  return String(v);
}

function _todayIso_() {
  const tz = Session.getScriptTimeZone() || 'Europe/Brussels';
  return Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
}

function _weekdayName_(day) {
  const map = {
    [ScriptApp.WeekDay.MONDAY]:    'Monday',
    [ScriptApp.WeekDay.TUESDAY]:   'Tuesday',
    [ScriptApp.WeekDay.WEDNESDAY]: 'Wednesday',
    [ScriptApp.WeekDay.THURSDAY]:  'Thursday',
    [ScriptApp.WeekDay.FRIDAY]:    'Friday',
    [ScriptApp.WeekDay.SATURDAY]:  'Saturday',
    [ScriptApp.WeekDay.SUNDAY]:    'Sunday',
  };
  return map[day] || 'Monday';
}

/**
 * Build a multipart/form-data body. Apps Script's UrlFetchApp accepts a
 * blob-like payload for multipart but the ergonomics for JSON parts are
 * clunky — building the raw body ourselves keeps behaviour identical to
 * the curl request we verified against the live API.
 */
function _multipart_(boundary, parts) {
  const CRLF = '\r\n';
  let body = '';
  for (const p of parts) {
    body += '--' + boundary + CRLF;
    body += 'Content-Disposition: form-data; name="' + p.name + '"' + CRLF;
    body += 'Content-Type: ' + p.contentType + CRLF + CRLF;
    body += p.value + CRLF;
  }
  body += '--' + boundary + '--' + CRLF;
  return body;
}
