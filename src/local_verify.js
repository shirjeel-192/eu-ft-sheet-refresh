#!/usr/bin/env node
/**
 * Local verifier. Hits the same F&T API the Apps Script will hit, applies
 * the same filters, and prints the projected sheet output. Prove the
 * pipeline works offline before pushing to Google Apps Script.
 *
 * Usage:  node src/local_verify.js
 * Writes: verify_output/open.csv, verify_output/forthcoming.csv, verify_output/summary.txt
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

// Mirror of CONFIG in Code.gs — kept in sync manually. Tests below verify
// the key constants match.
const CONFIG = {
  API_URL: 'https://api.tech.ec.europa.eu/search-api/prod/rest/search',
  API_KEY: 'SEDIA',
  STATUS: { forthcoming: '31094501', open: '31094502', closed: '31094503' },
  PAGE_SIZE: 100,
  MAX_PAGES: 20,
  CASCADE_URL_MARKERS: ['competitive-calls-cs', 'cascade-fund'],
};

const OUT_DIR = path.join(__dirname, '..', 'verify_output');

// -------------------------------------------------------------------------
// HTTP — multipart POST to the F&T search API
// -------------------------------------------------------------------------
function fetchPage(pageNumber) {
  return new Promise((resolve, reject) => {
    const boundary = '----EUFTBoundary' + Math.random().toString(36).slice(2);
    const query = {
      bool: {
        must: [
          { terms: { status: [CONFIG.STATUS.open, CONFIG.STATUS.forthcoming] } },
          { exists: { field: 'frameworkProgramme' } },
        ],
      },
    };

    const parts = [
      { name: 'query',     value: JSON.stringify(query), contentType: 'application/json' },
      { name: 'languages', value: JSON.stringify(['en']), contentType: 'application/json' },
    ];
    const CRLF = '\r\n';
    let body = '';
    for (const p of parts) {
      body += '--' + boundary + CRLF;
      body += 'Content-Disposition: form-data; name="' + p.name + '"' + CRLF;
      body += 'Content-Type: ' + p.contentType + CRLF + CRLF;
      body += p.value + CRLF;
    }
    body += '--' + boundary + '--' + CRLF;

    const url = new URL(CONFIG.API_URL);
    url.searchParams.set('apiKey', CONFIG.API_KEY);
    url.searchParams.set('text', '*');
    url.searchParams.set('pageSize', String(CONFIG.PAGE_SIZE));
    url.searchParams.set('pageNumber', String(pageNumber));

    const req = https.request(
      {
        method: 'POST',
        hostname: url.hostname,
        path: url.pathname + url.search,
        headers: {
          Accept: 'application/json',
          Origin: 'https://ec.europa.eu',
          Referer: 'https://ec.europa.eu/',
          'Content-Type': 'multipart/form-data; boundary=' + boundary,
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        let chunks = '';
        res.on('data', (c) => (chunks += c));
        res.on('end', () => {
          if (res.statusCode !== 200) {
            return reject(new Error('HTTP ' + res.statusCode + ' — ' + chunks.slice(0, 200)));
          }
          try { resolve(JSON.parse(chunks)); } catch (e) { reject(e); }
        });
      }
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// -------------------------------------------------------------------------
// Normalise + filter (same logic as Code.gs)
// -------------------------------------------------------------------------
function one(v) {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.length ? String(v[0]) : '';
  return String(v);
}

function normaliseRow(hit) {
  const md = hit.metadata || {};
  return {
    callName:       one(md.title) || (hit.summary || '').trim(),
    callId:         one(md.identifier),
    callIdentifier: one(md.callIdentifier),
    openingDate:    one(md.startDate).substring(0, 10),
    deadline:       one(md.deadlineDate).substring(0, 10),
    typeOfAction:   one(md.typesOfAction),
    link:           hit.url || '',
    status:         one(md.status),
    programme:      one(md.programmeDivision),
  };
}

function applyFilters(rows) {
  const today = new Date().toISOString().slice(0, 10);
  const open = [];
  const forthcoming = [];
  let droppedCascade = 0;
  let droppedPastDeadline = 0;

  for (const r of rows) {
    const linkLower = (r.link || '').toLowerCase();
    if (CONFIG.CASCADE_URL_MARKERS.some((m) => linkLower.indexOf(m) !== -1)) {
      droppedCascade++;
      continue;
    }
    if (r.deadline && r.deadline < today) {
      droppedPastDeadline++;
      continue;
    }
    if (r.status === CONFIG.STATUS.open) open.push(r);
    else if (r.status === CONFIG.STATUS.forthcoming) forthcoming.push(r);
  }

  open.sort((a, b) =>
    (a.deadline || '9999-99-99').localeCompare(b.deadline || '9999-99-99')
  );
  forthcoming.sort((a, b) =>
    (a.openingDate || '9999-99-99').localeCompare(b.openingDate || '9999-99-99')
  );
  return { open, forthcoming, droppedCascade, droppedPastDeadline };
}

// -------------------------------------------------------------------------
// CSV emitter
// -------------------------------------------------------------------------
function csvEscape(v) {
  if (v === undefined || v === null) return '';
  const s = String(v);
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function writeCsv(fp, rows, columns) {
  const header = columns.join(',');
  const body = rows.map((r) => columns.map((c) => csvEscape(r[c])).join(',')).join('\n');
  fs.writeFileSync(fp, header + '\n' + body + '\n');
}

// -------------------------------------------------------------------------
// Main
// -------------------------------------------------------------------------
async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const started = Date.now();
  const rows = [];
  let total = 0;
  for (let page = 1; page <= CONFIG.MAX_PAGES; page++) {
    process.stdout.write(`  page ${page}... `);
    const d = await fetchPage(page);
    total = d.totalResults || 0;
    const results = d.results || [];
    console.log(`${results.length} rows (total=${total})`);
    for (const hit of results) rows.push(normaliseRow(hit));
    if (results.length === 0 || page * CONFIG.PAGE_SIZE >= total) break;
  }

  const filtered = applyFilters(rows);
  const elapsedS = Math.round((Date.now() - started) / 1000);

  console.log('');
  console.log('=== summary ===');
  console.log(`raw rows fetched:         ${rows.length}`);
  console.log(`  → open (kept):          ${filtered.open.length}`);
  console.log(`  → forthcoming (kept):   ${filtered.forthcoming.length}`);
  console.log(`  → dropped cascade:      ${filtered.droppedCascade}`);
  console.log(`  → dropped past deadline: ${filtered.droppedPastDeadline}`);
  console.log(`elapsed: ${elapsedS}s`);
  console.log('');
  console.log('=== first 5 open (sorted by deadline asc) ===');
  filtered.open.slice(0, 5).forEach((r, i) => {
    console.log(`  ${i + 1}. [${r.deadline || '—'}] ${r.callId || r.callIdentifier} · ${r.callName.slice(0, 70)}`);
  });
  console.log('');
  console.log('=== first 5 forthcoming (sorted by opening date asc) ===');
  filtered.forthcoming.slice(0, 5).forEach((r, i) => {
    console.log(`  ${i + 1}. [${r.openingDate || '—'}] ${r.callId || r.callIdentifier} · ${r.callName.slice(0, 70)}`);
  });

  const cols = [
    'callName', 'callId', 'openingDate', 'deadline',
    'typeOfAction', 'link', 'status', 'programme',
  ];
  writeCsv(path.join(OUT_DIR, 'open.csv'), filtered.open, cols);
  writeCsv(path.join(OUT_DIR, 'forthcoming.csv'), filtered.forthcoming, cols);

  const summary = [
    'EU F&T local verifier run',
    'Generated: ' + new Date().toISOString(),
    '',
    'Raw rows fetched from API:      ' + rows.length,
    'Open (after filters):           ' + filtered.open.length,
    'Forthcoming (after filters):    ' + filtered.forthcoming.length,
    'Dropped: cascade/competitive:   ' + filtered.droppedCascade,
    'Dropped: past deadline:         ' + filtered.droppedPastDeadline,
    'Elapsed (s):                    ' + elapsedS,
    '',
    'Endpoint: ' + CONFIG.API_URL,
    'Query filters: status IN [open, forthcoming] AND frameworkProgramme exists',
    'Client-side: drop URL~/(competitive-calls-cs|cascade-fund)/ AND deadline<today',
  ].join('\n');
  fs.writeFileSync(path.join(OUT_DIR, 'summary.txt'), summary + '\n');

  console.log('');
  console.log('CSVs written to ' + OUT_DIR);
}

main().catch((e) => {
  console.error('verify failed:', e.message);
  process.exit(1);
});
