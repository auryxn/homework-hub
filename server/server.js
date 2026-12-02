'use strict';

/*
 * Homework Hub — local server (pure Node stdlib, no npm deps).
 *
 * Run:   node server/server.js
 * Env:   PORT (default 8787), HOST (default 127.0.0.1)
 *
 * Serves the static UI from ../web and a small JSON API backed by
 * ../data/assignments.json (atomic writes: temp file + rename).
 *
 * Local only, no auth, CORS restricted to localhost origins.
 */

const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '8787', 10);
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'assignments.json');
const SCHEDULE_FILE = path.join(path.dirname(DATA_FILE), 'schedule.json');
const WORK_FILE = path.join(path.dirname(DATA_FILE), 'work.json');
const JOBS_DIR = path.join(DATA_DIR, 'jobs');
const LOGS_DIR = path.join(DATA_DIR, 'logs');
const WEB_DIR = path.join(ROOT, 'web');
const FILES_DIR = path.join(DATA_DIR, 'files');
const SPAWN_SCRIPT = path.join(ROOT, 'scripts', 'spawn_agent.sh');

// Subject -> repo folder mapping. MUST match scripts/commit_to_repo.sh and README.
const SUBJECTS = {
  'Basics of IP Law': 'basics-of-ip-law',
  'OS And Syst Software': 'os-and-syst-software',
  'Machine Learning': 'machine-learning',
  'Soft Engineering': 'soft-engineering',
  'Multithread Java': 'multithread-java',
  'Web Dev .NET': 'web-dev-net',
  'Backend Node.js': 'backend-node-js'
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

const DEFAULT_DATA = {
  assignments: [],
  meta: { version: 1, source: 'default', updated_at: new Date().toISOString() }
};

// ---------- data layer ----------

async function ensureDirs() {
  for (const d of [DATA_DIR, JOBS_DIR, LOGS_DIR, FILES_DIR]) {
    await fsp.mkdir(d, { recursive: true });
  }
}

async function loadData() {
  try {
    const raw = await fsp.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.assignments)) {
      throw new Error('bad shape');
    }
    if (!parsed.meta) parsed.meta = {};
    return parsed;
  } catch (err) {
    // Missing or corrupt file: create a default with an empty list rather than crash.
    if (err.code !== 'ENOENT') {
      console.error('[homework-hub] data file unreadable, recreating:', err.message);
    }
    await saveData(DEFAULT_DATA);
    return JSON.parse(JSON.stringify(DEFAULT_DATA));
  }
}

async function saveData(data) {
  // Atomic write: temp file in the same dir, then rename over the target.
  const tmp = path.join(DATA_DIR, `.assignments.${process.pid}.${Date.now()}.tmp`);
  const body = JSON.stringify(data, null, 2) + '\n';
  await fsp.writeFile(tmp, body, 'utf8');
  await fsp.rename(tmp, DATA_FILE);
}

// ---------- schedule layer ----------

async function loadSchedule() {
  try {
    const raw = await fsp.readFile(SCHEDULE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.classes)) throw new Error('bad shape');
    if (!parsed.meta) parsed.meta = {};
    return parsed;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[homework-hub] schedule unreadable, resetting:', err.message);
    }
    const empty = { classes: [], meta: {} };
    await saveSchedule(empty);
    return JSON.parse(JSON.stringify(empty));
  }
}

async function saveSchedule(data) {
  const tmp = path.join(DATA_DIR, `.schedule.${process.pid}.${Date.now()}.tmp`);
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  await fsp.rename(tmp, SCHEDULE_FILE);
}

function classId(c) {
  const date = String(c.date || '').slice(0, 10);
  const hm = c.start ? String(c.start).slice(11, 16) : String(c.start || '').replace(/^.*T?/, '').slice(0, 5);
  return [date, hm, slugify(c.subject || c.course || 'class'), slugify(c.groups || 'all')].join('__');
}

function mondayOf(date) {
  const d = new Date(String(date).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return null;
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function withClassDerived(c) {
  const startMs = c.start ? Date.parse(c.start) : NaN;
  const endMs = c.end ? Date.parse(c.end) : NaN;
  const now = Date.now();
  return Object.assign({}, c, {
    id: c.id || classId(c),
    upcoming: !Number.isNaN(startMs) && startMs > now,
    running: !Number.isNaN(startMs) && !Number.isNaN(endMs) && startMs <= now && endMs >= now
  });
}

async function loadWork() {
  try {
    const raw = await fsp.readFile(WORK_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.shifts)) throw new Error('bad shape');
    return parsed;
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[homework-hub] work schedule unreadable, resetting:', err.message);
    const empty = { shifts: [], meta: {} };
    await saveWork(empty);
    return JSON.parse(JSON.stringify(empty));
  }
}

async function saveWork(data) {
  const tmp = path.join(DATA_DIR, `.work.${process.pid}.${Date.now()}.tmp`);
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  await fsp.rename(tmp, WORK_FILE);
}

// ---------- derived helpers ----------

function withDerived(a) {
  const now = Date.now();
  const dueMs = a.due ? Date.parse(a.due) : NaN;
  const overdue = Boolean(a.due) && !Number.isNaN(dueMs) && dueMs < now && a.status !== 'done';
  return Object.assign({}, a, { overdue });
}

function groupByDue(list) {
  // Ascending by due date; nulls last.
  const sorted = list.slice().sort((x, y) => {
    const dx = x.due ? Date.parse(x.due) : Infinity;
    const dy = y.due ? Date.parse(y.due) : Infinity;
    if (dx !== dy) return dx - dy;
    return String(x.title).localeCompare(String(y.title));
  });
  const groups = [];
  const index = new Map();
  for (const a of sorted) {
    const key = a.due ? a.due.slice(0, 10) : 'no-due';
    if (!index.has(key)) {
      const g = { date: key === 'no-due' ? null : key, items: [] };
      index.set(key, g);
      groups.push(g);
    }
    index.get(key).items.push(a);
  }
  return groups;
}

function groupByStatus(list) {
  return {
    not_started: list.filter((a) => a.status === 'not_started'),
    in_progress: list.filter((a) => a.status === 'in_progress'),
    done: list.filter((a) => a.status === 'done')
  };
}

// A job keeps its pid after it finishes, and macOS can reuse that pid later.
// Only treat the job as live when the pid still runs OUR launcher for THIS id.
function isAgentProcess(pid, id) {
  if (!pid) return false;
  try {
    const cmd = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
    return cmd.includes('spawn_agent.sh') && cmd.includes(String(id));
  } catch (_) {
    return false;
  }
}

// On boot, any job still marked "running" without a live launcher is stale
// (Mac reboot, crash, kill -9). Otherwise the UI would show a phantom agent.
function reconcileJobs() {
  let files = [];
  try { files = fs.readdirSync(JOBS_DIR).filter((f) => f.endsWith('.json')); } catch (_) { return; }
  for (const f of files) {
    const p = path.join(JOBS_DIR, f);
    try {
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (j.status === 'running' && !isAgentProcess(j.agent_pid, j.id)) {
        j.status = 'failed';
        j.note = (j.note ? j.note + '; ' : '') + 'stale: launcher process not found at startup';
        j.finished_at = j.finished_at || new Date().toISOString();
        fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
        console.log('[homework-hub] stale job:', j.id);
      }
    } catch (_) { /* skip broken job file */ }
  }
}

function slugify(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || crypto.randomBytes(4).toString('hex');
}

// ---------- agent spawn ----------

async function spawnAgent(a) {
  const now = new Date().toISOString();
  const folder = SUBJECTS[a.subject] || slugify(a.subject);
  const sessionKey = 'agent:main:subject-' + folder;
  const jobPath = path.join(JOBS_DIR, `${a.id}.json`);

  // Don't relaunch if an agent for this assignment is genuinely still running.
  // A finished/failed job keeps its old pid, and that pid may be recycled by
  // the OS later — only a job in "running" state with a live pid blocks a relaunch.
  try {
    const prev = JSON.parse(await fsp.readFile(jobPath, 'utf8'));
    if (prev && prev.status === 'running' && isAgentProcess(prev.agent_pid, a.id)) {
      return prev.agent_pid;
    }
  } catch (_) { /* no prior job */ }

  // Attachment manifest for the agent prompt (absolute paths so it can just read them).
  const fileList = (Array.isArray(a.files) ? a.files : []).map((f) => {
    // Stored paths come as either 'files/<id>/<name>' or 'data/files/<id>/<name>'.
    let relRaw = String(f.path || '').replace(/^data\//, '').replace(/^files\//, '');
    const abs = relRaw
      ? path.normalize(path.join(FILES_DIR, relRaw))
      : path.join(FILES_DIR, a.id, safeFileName(f.name || 'file'));
    let exists = false; let size = 0;
    try { const st = fs.statSync(abs); exists = st.isFile(); size = st.size; } catch (_) {}
    return { name: f.name || path.basename(abs), path: abs, size, exists };
  }).filter((f) => f.exists);

  const job = {
    id: a.id,
    assignment_id: a.id,
    title: a.title,
    subject: a.subject,
    repo_folder: folder,
    repo_path: a.repo_path || (folder + '/' + a.id),
    status: 'running',
    requested_at: now,
    started_at: now,
    agent_session: sessionKey
  };

  // Spawn the local agent launcher detached; real OpenClaw agent runs inside
  // spawn_agent.sh, which also writes finished_at/exit_code back into this job.
  let pid = null;
  try {
    const logPath = path.join(LOGS_DIR, `agent-${a.id}.log`);
    const out = fs.openSync(logPath, 'a');
    const child = spawn('bash', [SPAWN_SCRIPT, a.id, a.subject, a.title], {
      cwd: ROOT,
      detached: true,
      env: Object.assign({}, process.env, {
        HOMEWORK_HUB_FILES: JSON.stringify(fileList),
        HOMEWORK_HUB_DESC: String(a.description || ''),
        HOMEWORK_HUB_DUE: String(a.due || ''),
        HOMEWORK_HUB_POINTS: a.points == null ? '' : String(a.points)
      }),
      stdio: ['ignore', out, out]
    });
    child.unref();
    pid = child.pid;
    fs.closeSync(out);
  } catch (err) {
    console.error('[homework-hub] spawn failed:', err.message);
  }
  job.agent_pid = pid;
  await fsp.writeFile(jobPath, JSON.stringify(job, null, 2) + '\n', 'utf8');
  return pid;
}

// ---------- http helpers ----------

function corsHeaders(req) {
  const origin = req.headers.origin || '';
  const ok = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : 'http://127.0.0.1:8787',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin'
  };
}

function sendJson(req, res, code, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  }, corsHeaders(req)));
  res.end(body);
}

function sendText(req, res, code, text, type) {
  res.writeHead(code, Object.assign({
    'Content-Type': type || 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(text)
  }, corsHeaders(req)));
  res.end(text);
}

function streamLog(req, res, logPath) {
  // Server-Sent Events stream of the agent log file (tail -f style).
  res.writeHead(200, Object.assign({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  }, corsHeaders(req)));
  let offset = 0;
  try { offset = fs.statSync(logPath).size; } catch (_) { offset = 0; }
  let closed = false;
  const tick = () => {
    if (closed) return;
    fs.stat(logPath, (err, st) => {
      if (closed) return;
      if (!err && st.size < offset) offset = 0; // truncated/rotated
      const len = (!err && st.size > offset) ? (st.size - offset) : 0;
      if (len > 0) {
        const buf = Buffer.alloc(len);
        fs.open(logPath, 'r', (e2, fd) => {
          if (e2) return;
          fs.read(fd, buf, 0, len, offset, (e3) => {
            fs.close(fd, () => {});
            if (e3) return;
            offset += len;
            const chunk = buf.toString('utf8');
            res.write('data: ' + JSON.stringify({ chunk }) + '\n\n');
          });
        });
      } else {
        res.write(': keepalive\n\n');
      }
    });
  };
  tick();
  const iv = setInterval(tick, 1500);
  req.on('close', () => { closed = true; clearInterval(iv); try { res.end(); } catch (_) {} });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    let tooBig = false;
    req.on('data', (c) => {
      buf += c;
      if (buf.length > 2 * 1024 * 1024) { tooBig = true; req.destroy(); }
    });
    req.on('end', () => {
      if (tooBig) return reject(new Error('payload too large'));
      if (!buf) return resolve({});
      try { resolve(JSON.parse(buf)); }
      catch (e) { reject(new Error('invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

// Binary-safe body reader for uploads, with a size cap.
function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) { reject(new Error('payload too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonMaybe(req) {
  const buf = await readRawBody(req, 2 * 1024 * 1024);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); }
  catch (e) { throw new Error('invalid JSON body'); }
}

// Serve data/files/<...> read-only (attachment downloads).
function serveDataFile(req, res, urlPath) {
  const rel = decodeURIComponent(urlPath.replace(/^\/files\//, ''));
  const full = path.normalize(path.join(FILES_DIR, rel));
  if (!full.startsWith(FILES_DIR + path.sep)) return sendText(req, res, 403, 'Forbidden');
  let data;
  try { data = require('fs').readFileSync(full); }
  catch (_) { return sendText(req, res, 404, 'Not found'); }
  const ext = path.extname(full).toLowerCase();
  const type = MIME[ext] || ({
    '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.doc': 'application/msword', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.zip': 'application/zip', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.md': 'text/markdown; charset=utf-8'
  }[ext]) || 'application/octet-stream';
  const rawName = path.basename(full);
  const asciiName = rawName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  const name = asciiName || 'file';
  const encoded = encodeURIComponent(rawName);
  res.writeHead(200, Object.assign({
    'Content-Type': type,
    'Content-Length': data.length,
    'Content-Disposition': 'inline; filename="' + name + '"; filename*=UTF-8\'\'' + encoded
  }, corsHeaders(req)));
  res.end(data);
}

function safeFileName(name) {
  const base = String(name || 'file').replace(/[\\/\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim();
  return (base || 'file').slice(0, 180);
}

async function serveStatic(req, res, urlPath) {
  let rel = urlPath === '/' ? '/index.html' : urlPath;
  rel = decodeURIComponent(rel.split('?')[0]);
  // Browsers ask for /favicon.ico on every page; serve the SVG icon instead of a 404.
  if (rel === '/favicon.ico') rel = '/favicon.svg';
  const full = path.normalize(path.join(WEB_DIR, rel));
  if (!full.startsWith(WEB_DIR + path.sep) && full !== WEB_DIR) {
    return sendText(req, res, 403, 'Forbidden');
  }
  try {
    const data = await fsp.readFile(full);
    const type = MIME[path.extname(full).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, Object.assign({
      'Content-Type': type,
      'Content-Length': data.length
    }, corsHeaders(req)));
    res.end(data);
  } catch (err) {
    sendText(req, res, 404, 'Not found');
  }
}

// ---------- routes ----------

async function handleApi(req, res, urlPath) {
  const m = req.method.toUpperCase();
  const url = new URL(req.url || '/', 'http://' + (req.headers.host || 'localhost'));

  // GET /api/health
  if (m === 'GET' && urlPath === '/study.ics') {
    const icsPath = path.join(DATA_DIR, 'study.ics');
    try {
      const buf = await fsp.readFile(icsPath);
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename=study.ics', 'Cache-Control': 'no-store' });
      return res.end(buf);
    } catch (_) { return sendJson(res, 404, { ok: false, error: 'ics not generated yet' }); }
  }

  if (m === 'GET' && urlPath === '/api/grades') {
    try {
      const raw = await fsp.readFile(path.join(DATA_DIR, 'grades.json'), 'utf8');
      return sendJson(req, res, 200, JSON.parse(raw));
    } catch (_) { return sendJson(req, res, 200, { updated_at: null, total: 0, graded: 0, items: [], bySubject: {} }); }
  }

  if (m === 'GET' && urlPath === '/api/health') {
    let count = 0;
    try { count = (await loadData()).assignments.length; } catch (_) {}
    return sendJson(req, res, 200, {
      ok: true, status: 'ok', time: new Date().toISOString(),
      pid: process.pid, assignments: count, version: 1
    });
  }

  // GET /api/subjects
  if (m === 'GET' && urlPath === '/api/subjects') {
    const data = await loadData();
    const list = Object.keys(SUBJECTS).map((s) => {
      const mine = data.assignments.filter((a) => a.subject === s);
      return {
        subject: s,
        repo_folder: SUBJECTS[s],
        total: mine.length,
        open: mine.filter((a) => a.status !== 'done').length,
        done: mine.filter((a) => a.status === 'done').length
      };
    });
    return sendJson(req, res, 200, { subjects: list });
  }

  // GET /api/schedule[?from=YYYY-MM-DD&to=YYYY-MM-DD]
  if (m === 'GET' && urlPath === '/api/schedule') {
    const sch = await loadSchedule();
    const from = (url.searchParams.get('from') || '').slice(0, 10);
    const to = (url.searchParams.get('to') || '').slice(0, 10);
    const list = sch.classes
      .filter((c) => (!from || String(c.date) >= from) && (!to || String(c.date) <= to))
      .map(withClassDerived)
      .sort((x, y) => String(x.start).localeCompare(String(y.start)));
    return sendJson(req, res, 200, { classes: list, count: list.length, meta: sch.meta || {} });
  }

  // POST /api/schedule — replace/merge the timetable (used by scripts/import_schedule_xlsx.py)
  if (m === 'POST' && urlPath === '/api/schedule') {
    const body = await readBody(req);
    const incoming = Array.isArray(body) ? body : (body.classes || [body['class'] || body]);
    const items = Array.isArray(incoming) ? incoming : [incoming];
    if (!items.length || !items[0] || typeof items[0] !== 'object') {
      return sendJson(req, res, 400, { ok: false, error: 'expected a class object or list' });
    }
    const sch = await loadSchedule();
    const replace = Boolean(body && body.replace_weeks);
    const touchedWeeks = new Set();
    const results = [];
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const rec = withClassDerived(Object.assign({}, raw, {
        subject: raw.subject || raw.course || '',
        source: raw.source || 'xlsx'
      }));
      if (!rec.id) rec.id = classId(rec);
      const existing = sch.classes.find((c) => c.id === rec.id);
      if (existing) Object.assign(existing, rec);
      else sch.classes.push(rec);
      if (replace && rec.date) {
        const wk = mondayOf(rec.date);
        if (wk) touchedWeeks.add(wk);
      }
      results.push({ id: rec.id, action: existing ? 'updated' : 'created' });
    }
    if (replace && touchedWeeks.size) {
      const before = sch.classes.length;
      const keep = new Set(items.map((r) => classId(withClassDerived(Object.assign({}, r, {
        subject: r.subject || r.course || ''
      })))));
      sch.classes = sch.classes.filter((c) => {
        const id = c.id || classId(c);
        if (keep.has(id)) return true;
        const wk = c.date ? mondayOf(c.date) : null;
        return !(wk && touchedWeeks.has(wk));
      });
      results.push({ removed: before - sch.classes.length });
    }
    sch.meta = Object.assign({}, sch.meta, {
      updated_at: new Date().toISOString(),
      source_file: (body && body.source_file) || sch.meta.source_file || null
    });
    await saveSchedule(sch);
    return sendJson(req, res, 200, { ok: true, results, count: sch.classes.length, weeks: [...touchedWeeks] });
  }

  // GET /api/work[?from=YYYY-MM-DD&to=YYYY-MM-DD]
  if (m === 'GET' && urlPath === '/api/work') {
    const w = await loadWork();
    const from = (url.searchParams.get('from') || '').slice(0, 10);
    const to = (url.searchParams.get('to') || '').slice(0, 10);
    const shifts = w.shifts
      .filter((x) => (!from || String(x.date) >= from) && (!to || String(x.date) <= to))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return sendJson(req, res, 200, { shifts, count: shifts.length, meta: w.meta || {} });
  }

  // POST /api/work — add shifts: {shifts:[{date,start,end,note,kind}]} or single object
  if (m === 'POST' && urlPath === '/api/work') {
    const body = await readBody(req);
    const incoming = Array.isArray(body) ? body : (body.shifts || [body.shift || body]);
    const items = Array.isArray(incoming) ? incoming : [incoming];
    if (!items.length || !items[0] || typeof items[0] !== 'object') {
      return sendJson(req, res, 400, { ok: false, error: 'expected a shift object or list' });
    }
    const w = await loadWork();
    const results = [];
    for (const raw of items) {
      if (!raw || !raw.date) continue;
      const date = String(raw.date).slice(0, 10);
      const rec = {
        id: slugify([date, raw.start || '', raw.end || '', raw.kind || 'shift'].join(' ')),
        date,
        start: raw.start || null,
        end: raw.end || null,
        kind: raw.kind || 'shift',
        note: raw.note || ''
      };
      const existing = w.shifts.find((x) => x.id === rec.id);
      if (existing) Object.assign(existing, rec);
      else w.shifts.push(rec);
      results.push({ id: rec.id, action: existing ? 'updated' : 'created' });
    }
    w.meta = Object.assign({}, w.meta, { updated_at: new Date().toISOString() });
    await saveWork(w);
    return sendJson(req, res, 200, { ok: true, results, count: w.shifts.length });
  }

  // DELETE /api/work/:id — remove one shift
  const mWork = urlPath.match(/^\/api\/work\/([^/]+)$/);
  if (mWork && m === 'DELETE') {
    const id = decodeURIComponent(mWork[1]);
    const w = await loadWork();
    const before = w.shifts.length;
    w.shifts = w.shifts.filter((x) => x.id !== id);
    await saveWork(w);
    return sendJson(req, res, 200, { ok: true, removed: before - w.shifts.length });
  }

  // GET /api/assignments
  if (m === 'GET' && urlPath === '/api/assignments') {
    const data = await loadData();
    const withD = data.assignments.map(withDerived);
    return sendJson(req, res, 200, {
      assignments: withD,
      by_due: groupByDue(withD),
      by_status: groupByStatus(withD),
      overdue: withD.filter((a) => a.overdue),
      count: withD.length,
      meta: data.meta || {}
    });
  }

  // POST /api/assignments  (create or update — used by the daily scanner)
  if (m === 'POST' && urlPath === '/api/assignments') {
    const body = await readBody(req);
    const incoming = Array.isArray(body) ? body : (body.assignments || [body.assignment || body]);
    const items = Array.isArray(incoming) ? incoming : [incoming];
    if (!items.length || !items[0] || typeof items[0] !== 'object') {
      return sendJson(req, res, 400, { ok: false, error: 'expected an assignment object or list' });
    }
    const data = await loadData();
    const now = new Date().toISOString();
    const results = [];
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const id = raw.id || slugify(raw.title || 'assignment');
      let existing = data.assignments.find((a) => a.id === id);
      if (existing) {
        Object.assign(existing, raw, { id, updated_at: now });
        results.push({ id, action: 'updated' });
      } else {
        const created = Object.assign({
          id,
          title: raw.title || id,
          subject: raw.subject || 'Soft Engineering',
          course: raw.course || '',
          due: raw.due || null,
          points: typeof raw.points === 'number' ? raw.points : null,
          status: raw.status || 'not_started',
          description: raw.description || '',
          files: Array.isArray(raw.files) ? raw.files : [],
          repo_path: raw.repo_path || null,
          repo_url: raw.repo_url || null,
          teams_url: raw.teams_url || null,
          created_at: now,
          updated_at: now
        }, raw);
        created.id = id;
        data.assignments.push(created);
        results.push({ id, action: 'created' });
      }
    }
    data.meta = Object.assign({}, data.meta, { updated_at: now });
    await saveData(data);
    return sendJson(req, res, 200, { ok: true, results });
  }

  // Routes with :id
  const mId = urlPath.match(/^\/api\/assignments\/([^/]+)(?:\/(start|done|reset|delete|log|status|files))?$/);
  if (mId) {
    const id = decodeURIComponent(mId[1]);
    const action = mId[2] || null;

    // PUT /api/assignments/:id — user edit from the web UI (whitelisted fields).
    if (m === 'PUT' && !action) {
      const body = await readBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return sendJson(req, res, 400, { ok: false, error: 'expected an object' });
      }
      const data = await loadData();
      const idx = data.assignments.findIndex((x) => x.id === id);
      if (idx === -1) return sendJson(req, res, 404, { ok: false, error: 'not found' });
      const a = data.assignments[idx];
      const out = {};
      const trim = (v) => (typeof v === 'string' ? v.trim() : v);
      if ('title' in body) {
        const t = trim(body.title);
        if (!t || typeof t !== 'string') return sendJson(req, res, 400, { ok: false, error: 'title required' });
        out.title = t.slice(0, 300);
      }
      if ('subject' in body) out.subject = body.subject ? String(trim(body.subject)).slice(0, 120) : null;
      if ('course' in body) out.course = String(trim(body.course) || '').slice(0, 200);
      if ('description' in body) out.description = String(body.description == null ? '' : body.description).slice(0, 20000);
      if ('due' in body) {
        if (body.due === null || body.due === '') out.due = null;
        else {
          const t = Date.parse(body.due);
          if (Number.isNaN(t)) return sendJson(req, res, 400, { ok: false, error: 'bad due date' });
          out.due = new Date(t).toISOString();
        }
      }
      if ('points' in body) {
        if (body.points === null || body.points === '') out.points = null;
        else {
          const n = Number(body.points);
          if (!Number.isFinite(n) || n < 0 || n > 10000) return sendJson(req, res, 400, { ok: false, error: 'bad points' });
          out.points = n;
        }
      }
      if ('status' in body) {
        const ST = ['not_started', 'in_progress', 'done'];
        if (!ST.includes(body.status)) return sendJson(req, res, 400, { ok: false, error: 'bad status' });
        out.status = body.status;
      }
      if ('files' in body) {
        if (!Array.isArray(body.files)) return sendJson(req, res, 400, { ok: false, error: 'files must be an array' });
        out.files = body.files.filter((f) => f && typeof f === 'object').map((f) => ({
          name: safeFileName(f.name),
          path: String(f.path || ''),
          url: String(f.url || ''),
          size: Number(f.size) || 0,
          source: String(f.source || 'manual')
        })).slice(0, 100);
      }
      if ('repo_url' in body) out.repo_url = body.repo_url ? String(trim(body.repo_url)).slice(0, 500) : null;
      if ('teams_url' in body) out.teams_url = body.teams_url ? String(trim(body.teams_url)).slice(0, 2000) : null;
      if (!Object.keys(out).length) return sendJson(req, res, 400, { ok: false, error: 'nothing to update' });
      out.updated_at = new Date().toISOString();
      Object.assign(a, out);
      data.meta = Object.assign({}, data.meta, { updated_at: out.updated_at });
      await saveData(data);
      return sendJson(req, res, 200, { ok: true, assignment: withDerived(a) });
    }

    // POST /api/assignments/:id/files?name=<filename> — upload one file (raw bytes body).
    if (m === 'POST' && action === 'files') {
      const q = new URL('http://x' + (req.url || '')).searchParams;
      const name = safeFileName(q.get('name'));
      if (!name) return sendJson(req, res, 400, { ok: false, error: 'bad file name' });
      const buf = await readRawBody(req, 50 * 1024 * 1024);
      if (!buf.length) return sendJson(req, res, 400, { ok: false, error: 'empty file' });
      const data = await loadData();
      const a = data.assignments.find((x) => x.id === id);
      if (!a) return sendJson(req, res, 404, { ok: false, error: 'not found' });
      const dir = path.join(FILES_DIR, id);
      await fsp.mkdir(dir, { recursive: true });
      let target = path.join(dir, name);
      let n = 1;
      while (require('fs').existsSync(target)) {
        const ext = path.extname(name);
        target = path.join(dir, path.basename(name, ext) + ' (' + n + ')' + ext);
        n++;
      }
      await fsp.writeFile(target, buf);
      const rel = path.relative(FILES_DIR, target).split(path.sep).join('/');
      const entry = {
        name: path.basename(target),
        path: 'files/' + rel,
        url: '/files/' + rel,
        size: buf.length,
        added_at: new Date().toISOString(),
        source: 'upload'
      };
      if (!Array.isArray(a.files)) a.files = [];
      a.files.push(entry);
      a.updated_at = entry.added_at;
      data.meta = Object.assign({}, data.meta, { updated_at: entry.added_at });
      await saveData(data);
      return sendJson(req, res, 200, { ok: true, file: entry, files: a.files });
    }

    // DELETE /api/assignments/:id/files?name=<filename> — remove an attached file.
    if (m === 'DELETE' && action === 'files') {
      const q = new URL('http://x' + (req.url || '')).searchParams;
      const name = String(q.get('name') || '');
      if (!name) return sendJson(req, res, 400, { ok: false, error: 'name required' });
      const data = await loadData();
      const a = data.assignments.find((x) => x.id === id);
      if (!a) return sendJson(req, res, 404, { ok: false, error: 'not found' });
      if (!Array.isArray(a.files)) a.files = [];
      const idx2 = a.files.findIndex((f) => f && f.name === name);
      if (idx2 === -1) return sendJson(req, res, 404, { ok: false, error: 'file not found' });
      const removed = a.files.splice(idx2, 1)[0];
      const relRaw = String(removed.path || '').replace(/^files\//, '');
      const full = relRaw
        ? path.normalize(path.join(FILES_DIR, relRaw))
        : path.join(FILES_DIR, id, safeFileName(name));
      if (full.startsWith(FILES_DIR + path.sep)) {
        try { await fsp.unlink(full); } catch (_) { /* already gone */ }
      }
      a.updated_at = new Date().toISOString();
      data.meta = Object.assign({}, data.meta, { updated_at: a.updated_at });
      await saveData(data);
      return sendJson(req, res, 200, { ok: true, removed: removed.name, files: a.files });
    }

    // DELETE /api/assignments/:id  (also POST .../delete) — remove an assignment.
    if ((m === 'DELETE' && !action) || (m === 'POST' && action === 'delete')) {
      const data = await loadData();
      const idx = data.assignments.findIndex((x) => x.id === id);
      if (idx === -1) return sendJson(req, res, 404, { ok: false, error: 'not found' });
      const removed = data.assignments.splice(idx, 1)[0];
      data.meta = Object.assign({}, data.meta, { updated_at: new Date().toISOString() });
      await saveData(data);
      return sendJson(req, res, 200, { ok: true, id, deleted: removed.title });
    }

    // GET /api/assignments/:id/log — tail of the agent log (JSON, ?tail=N).
    if (m === 'GET' && action === 'log') {
      const q = new URL(req.url, 'http://x').searchParams;
      const stream = q.get('stream') === '1';
      const logPath = path.join(LOGS_DIR, `agent-${id}.log`);
      if (stream) return streamLog(req, res, logPath);
      let text = '';
      try { text = await fsp.readFile(logPath, 'utf8'); } catch (_) { text = ''; }
      const lines = text.split('\n');
      const tail = parseInt(q.get('tail') || '400', 10) || 400;
      const out = lines.slice(Math.max(0, lines.length - tail)).join('\n');
      return sendJson(req, res, 200, { ok: true, id, log: out, bytes: text.length });
    }

    // GET /api/assignments/:id/status — live agent status from the job file.
    if (m === 'GET' && action === 'status') {
      const jobPath = path.join(JOBS_DIR, `${id}.json`);
      let job = null;
      try { job = JSON.parse(await fsp.readFile(jobPath, 'utf8')); } catch (_) {}
      const data = await loadData();
      const a = data.assignments.find((x) => x.id === id);
      let running = false;
      if (job && job.status === 'running' && isAgentProcess(job.agent_pid, id)) {
        running = true;
      }
      return sendJson(req, res, 200, {
        ok: true, id,
        status: a ? a.status : null,
        job_status: job ? job.status || null : null,
        agent: job ? { pid: job.agent_pid || null, session: job.agent_session || null,
          started_at: job.started_at || null, finished_at: job.finished_at || null,
          exit_code: job.exit_code != null ? job.exit_code : null } : null,
        running
      });
    }

    if (m === 'GET' && !action) {
      const data = await loadData();
      const a = data.assignments.find((x) => x.id === id);
      if (!a) return sendJson(req, res, 404, { ok: false, error: 'not found' });
      return sendJson(req, res, 200, withDerived(a));
    }

    if (m === 'POST' && action === 'start') {
      const data = await loadData();
      const a = data.assignments.find((x) => x.id === id);
      if (!a) return sendJson(req, res, 404, { ok: false, error: 'not found' });
      a.status = 'in_progress';
      a.updated_at = new Date().toISOString();
      data.meta = Object.assign({}, data.meta, { updated_at: a.updated_at });
      await saveData(data);
      const pid = await spawnAgent(a);
      return sendJson(req, res, 200, {
        ok: true, id, status: a.status,
        agentPid: pid, repo_path: a.repo_path || null,
        log: `data/logs/agent-${id}.log`
      });
    }

    if (m === 'POST' && action === 'done') {
      const body = await readBody(req);
      const data = await loadData();
      const a = data.assignments.find((x) => x.id === id);
      if (!a) return sendJson(req, res, 404, { ok: false, error: 'not found' });
      a.status = 'done';
      if (body && body.repo_url) a.repo_url = String(body.repo_url);
      if (body && body.repo_path) a.repo_path = String(body.repo_path);
      a.updated_at = new Date().toISOString();
      data.meta = Object.assign({}, data.meta, { updated_at: a.updated_at });
      await saveData(data);
      return sendJson(req, res, 200, { ok: true, id, status: a.status, repo_url: a.repo_url || null });
    }

    // Convenience reset back to not_started (used by tooling/tests).
    if (m === 'POST' && action === 'reset') {
      const data = await loadData();
      const a = data.assignments.find((x) => x.id === id);
      if (!a) return sendJson(req, res, 404, { ok: false, error: 'not found' });
      a.status = 'not_started';
      a.repo_url = null;
      a.updated_at = new Date().toISOString();
      data.meta = Object.assign({}, data.meta, { updated_at: a.updated_at });
      await saveData(data);
      return sendJson(req, res, 200, { ok: true, id, status: a.status });
    }

    return sendJson(req, res, 405, { ok: false, error: 'method not allowed' });
  }

  return sendJson(req, res, 404, { ok: false, error: 'no such API route' });
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      return res.end();
    }
    if (urlPath.startsWith('/files/')) {
      return serveDataFile(req, res, urlPath);
    }
    if (urlPath === '/study.ics') {
      const icsBuf = await fsp.readFile(path.join(DATA_DIR, 'study.ics'));
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename=study.ics', 'Cache-Control': 'no-store' });
      return res.end(icsBuf);
    }
    if (urlPath.startsWith('/api/')) {
      return await handleApi(req, res, urlPath);
    }
    return await serveStatic(req, res, urlPath);
  } catch (err) {
    console.error('[homework-hub] request error:', err && err.stack || err);
    try {
      sendJson(req, res, 500, { ok: false, error: String(err.message || err) });
    } catch (_) { /* headers already sent */ }
  }
});

(async function main() {
  await ensureDirs();
  await loadData(); // creates a default file if missing
  reconcileJobs();
  server.listen(PORT, HOST, () => {
    console.log(`[homework-hub] listening on http://${HOST}:${PORT}`);
    console.log(`[homework-hub] data: ${DATA_FILE}`);
    console.log(`[homework-hub] web:  ${WEB_DIR}`);
  });
})();

process.on('SIGINT', () => { console.log('\n[homework-hub] shutting down'); server.close(() => process.exit(0)); });
process.on('SIGTERM', () => { server.close(() => process.exit(0)); });
