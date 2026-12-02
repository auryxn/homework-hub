#!/usr/bin/env node
/**
 * scan_grades.mjs — читает вкладку Completed в Teams и сохраняет оценки в data/grades.json.
 * Оценки в карточках выглядят как "60/100 points" или "9 / 10".
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const CDP = 'http://127.0.0.1:9222';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'grades.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const list = async () => (await fetch(CDP + '/json/list')).json();
const frameOf = (ts) => ts.find((t) => t.type === 'iframe' && (t.url || '').includes('assignments.edu.cloud.microsoft'));

async function conn(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pend = new Map();
  ws.addEventListener('message', (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    const p = pend.get(m.id); if (!p) return; pend.delete(m.id);
    m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
  });
  const send = (method, params) => new Promise((res, rej) => {
    const i = ++id; pend.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  await send('Runtime.enable', {});
  return { ws, send };
}

async function ensureFrame() {
  let targets = await list();
  if (frameOf(targets)) return frameOf(targets);
  const page = targets.find((t) => t.type === 'page' && (t.url || '').includes('teams.microsoft.com'));
  if (!page) throw new Error('Teams page not found');
  const c = await conn(page);
  await c.send('Runtime.evaluate', { expression: "(function(){var bs=document.querySelectorAll('button,a,[role=menuitem]');for(var i=0;i<bs.length;i++){var s=((bs[i].getAttribute('aria-label')||'')+' '+(bs[i].innerText||'')).trim();if(/^(assignments|задания)/i.test(s)){bs[i].click();return true;}}return false;})()" });
  c.ws.close();
  for (let i = 0; i < 25; i++) { await sleep(1000); targets = await list(); if (frameOf(targets)) return frameOf(targets); }
  throw new Error('Assignments frame did not open');
}

async function main() {
  const frame = await ensureFrame();
  const { ws, send } = await conn(frame);
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 200));
    return r.result ? r.result.value : undefined;
  };

  await ev("(function(){var bs=Array.from(document.querySelectorAll('button,[role=tab],a'));for(var i=0;i<bs.length;i++){var s=((bs[i].innerText||'')+' '+(bs[i].getAttribute('aria-label')||'')).trim();if(/^Completed/i.test(s)||/^Выполнено/i.test(s)){bs[i].click();return true;}}return false;})()");
  await sleep(4000);

  const raw = await ev("(function(){var out=[];document.querySelectorAll('[role=listitem]').forEach(function(el){var t=(el.innerText||'').replace(/\\s+/g,' ').trim();if(t&&t.length<300)out.push(t);});return out;})()");
  ws.close();

  const items = [];
  for (const text of raw || []) {
    const grade = text.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+)\s*(?:points|балл)?/i);
    const subjectMatch = text.match(/2026\s+\S+\s+S\d+\s+([A-Za-zА-Яа-я .&-]+?)\s+(?:Turned in|Submitted|\d|$)/);
    const title = text.split(/\s{2,}| Submitted at | Turned in /)[0].replace(/\s+/g, ' ').slice(0, 120);
    items.push({
      title,
      subject: subjectMatch ? subjectMatch[1].trim() : '',
      grade: grade ? Number(grade[1]) : null,
      max: grade ? Number(grade[2]) : null,
      percent: grade ? Math.round(Number(grade[1]) / Number(grade[2]) * 100) : null,
      raw: text.slice(0, 240),
    });
  }

  const graded = items.filter((i) => i.percent != null);
  const bySubject = {};
  for (const i of graded) {
    const key = i.subject || 'Без предмета';
    bySubject[key] = bySubject[key] || { sum: 0, count: 0, items: 0 };
    bySubject[key].sum += i.percent;
    bySubject[key].count += 1;
  }
  const summary = {};
  for (const [k, v] of Object.entries(bySubject)) {
    summary[k] = { avg: Math.round(v.sum / v.count), graded: v.count };
  }

  const payload = {
    updated_at: new Date().toISOString(),
    total: items.length,
    graded: graded.length,
    items,
    bySubject: summary,
  };
  fs.writeFileSync(OUT, JSON.stringify(payload, null, 2));
  console.log('grades:', graded.length, 'of', items.length, '->', OUT);
  for (const [k, v] of Object.entries(summary)) console.log(' ', k, v.avg + '%', '(' + v.graded + ')');
}

main().catch((err) => { console.error('[grades] ERROR', err.message); process.exit(1); });
