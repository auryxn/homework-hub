import fs from 'node:fs';
import path from 'node:path';

const HOME = process.env.HOME;
const HUB = path.join(HOME, '.openclaw/workspace/projects/homework-hub');
const DATA = path.join(HUB, 'data/assignments.json');
const FILES = path.join(HUB, 'data/files');
const CDP = 'http://127.0.0.1:9222';
const FORCE = process.argv.includes('--all');
const DRY = process.argv.includes('--dry');
const ONLY = (() => { const i = process.argv.indexOf('--id'); return i >= 0 ? process.argv[i + 1] : null; })();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listTargets() {
  return await (await fetch(CDP + '/json/list')).json();
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let c = 0;
  const pend = new Map();
  const events = [];
  const send = (m, p = {}) => new Promise((res, rej) => {
    const id = ++c;
    pend.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method: m, params: p }));
  });
  ws.addEventListener('message', (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.method) { events.push(m); return; }
    const q = pend.get(m.id);
    if (!q) return;
    pend.delete(m.id);
    m.error ? q.rej(new Error(JSON.stringify(m.error))) : q.res(m.result);
  });
  return { ws, send, events };
}

function sanitize(name) {
  const s = String(name || 'file').replace(/[\\/:*?"<>|]/g, '_').slice(0, 180);
  return s || 'file';
}

const ver = await (await fetch(CDP + '/json/version')).json();
const br = await connect(ver.webSocketDebuggerUrl);
await br.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/teams-dl', eventsEnabled: true });

let list = await listTargets();
const frame = list.find((x) => x.type === 'iframe' && x.url.includes('assignments.edu.cloud.microsoft'));
if (!frame) {
  console.error('[files] Assignments iframe is not open. Run scan_teams_app.sh first.');
  process.exit(1);
}
const f = await connect(frame.webSocketDebuggerUrl);
await f.send('Runtime.enable');

const ev = async (expr) => {
  const r = await f.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 700));
  return r.result?.value;
};

const openOptions = "(function(){var bs=document.querySelectorAll('button');for(var i=0;i<bs.length;i++){if((bs[i].getAttribute('aria-label')||'').indexOf('Open options for resource')>=0){bs[i].click();return true}}return false})()";
const clickDownload = "(function(){var is=document.querySelectorAll('[role=menuitem]');for(var i=0;i<is.length;i++){if((is[i].innerText||'').trim()==='Download'){is[i].click();return true}}return false})()";

const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
let total = 0;

for (const a of data.assignments) {
  if (ONLY && a.id !== ONLY) continue;
  if (!FORCE && a.status === 'done') continue;
  if (!a.teams_id || !a.class_id) continue;
  if (!FORCE && a.files && a.files.length) continue;

  const detail = 'https://assignments.edu.cloud.microsoft/classes/' + a.class_id + '/assignments/' + a.teams_id + '?returnPath=%2Fclasses%2Fall%2Flist';
  await ev('location.href=' + JSON.stringify(detail));
  await sleep(4500);

  const listExpr = "JSON.stringify(Array.from(document.querySelectorAll('button[data-test=\"attachment\"]')).map(function(b){return b.getAttribute('aria-label')}))";
  let labels = [];
  try { labels = JSON.parse(await ev(listExpr)); } catch (e) { labels = []; }
  console.log('[files]', a.id, 'attachments:', labels.length);
  if (!labels.length) continue;
  if (DRY) continue;

  const dir = path.join(FILES, a.id);
  fs.mkdirSync(dir, { recursive: true });

  for (let i = 0; i < labels.length; i++) {
    await ev('location.href=' + JSON.stringify(detail));
    await sleep(2200);
    const clickExpr = "(function(){var bs=document.querySelectorAll('button[data-test=\"attachment\"]');if(bs.length<=" + i + ")return false;bs[" + i + "].click();return true})()";
    if (!(await ev(clickExpr))) continue;
    await sleep(1800);
    if (!(await ev(openOptions))) { console.log('[files] no options menu for', labels[i]); continue; }
    await sleep(700);
    const before = br.events.length;
    if (!(await ev(clickDownload))) { console.log('[files] no Download item for', labels[i]); continue; }

    let begin = null;
    for (let t = 0; t < 24; t++) {
      await sleep(250);
      begin = br.events.slice(before).find((e) => e.method === 'Browser.downloadWillBegin');
      if (begin) break;
    }
    if (!begin) { console.log('[files] no download event for', labels[i]); continue; }

    const filename = sanitize(begin.params.suggestedFilename);
    const dest = path.join(dir, filename);
    if (fs.existsSync(dest) && !FORCE) {
      console.log('[files] exists', filename);
      continue;
    }

    const cookies = (await br.send('Storage.getCookies')).cookies.filter((c) => c.name === 'SPOIDCRL');
    const cookie = cookies.map((c) => c.name + '=' + c.value).join('; ');
    const res = await fetch(begin.params.url, {
      headers: {
        Cookie: cookie,
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36 Edg/156.0.0.0'
      }
    });
    if (!res.ok) { console.log('[files] fetch failed', res.status, filename); continue; }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(dest, buf);

    a.files = a.files || [];
    if (!a.files.find((x) => x.name === filename)) {
      a.files.push({
        name: filename,
        path: 'files/' + a.id + '/' + filename,
        url: '/files/' + a.id + '/' + filename,
        size: buf.length,
        added_at: new Date().toISOString(),
        source: 'teams'
      });
    }
    a.updated_at = new Date().toISOString();
    fs.writeFileSync(DATA, JSON.stringify(data, null, 2));
    total++;
    console.log('[files] saved', filename, buf.length, 'bytes');
    await sleep(800);
  }
}

br.ws.close();
f.ws.close();
console.log('[files] done, downloaded', total, 'file(s)');
