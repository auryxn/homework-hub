const CDP = 'http://127.0.0.1:9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listTargets() {
  return await (await fetch(CDP + '/json/list')).json();
}

function findAssignmentsFrame(list) {
  return list.find((x) => x.type === 'iframe' && x.url.includes('assignments.edu.cloud.microsoft'));
}

async function evalOnTarget(target, expression) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let c = 0;
  const pend = new Map();
  const send = (m, p = {}) => new Promise((res, rej) => {
    const id = ++c;
    pend.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method: m, params: p }));
  });
  ws.addEventListener('message', (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    const p = pend.get(m.id);
    if (!p) return;
    pend.delete(m.id);
    m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
  });
  await send('Runtime.enable');
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  ws.close();
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500));
  return r.result?.value;
}

// New Teams renders the left rail asynchronously; a freshly started app can take
// 30-60s before the Assignments entry exists, so never give up after one try.
const CLICK_EXPR = `(function(){
  var nodes = document.querySelectorAll('button,a,[role="menuitem"],[role="tab"],[role="link"]');
  for (var i = 0; i < nodes.length; i++) {
    var n = nodes[i];
    var s = ((n.getAttribute('aria-label') || '') + ' ' + (n.innerText || '') + ' ' + (n.getAttribute('title') || '')).trim();
    if (/^(assignments|задания)\\b/i.test(s)) { n.click(); return s.slice(0, 60); }
  }
  return '';
})()`;

const deadline = Date.now() + 90_000;
let clickedOn = '';

while (Date.now() < deadline) {
  let list = [];
  try { list = await listTargets(); } catch { list = []; }

  if (findAssignmentsFrame(list)) {
    console.log('[teams-app] Assignments frame is open');
    process.exit(0);
  }

  if (!clickedOn) {
    const pages = list.filter((x) => x.type === 'page' && x.url.includes('teams.microsoft.com'));
    for (const p of pages) {
      try {
        const hit = await evalOnTarget(p, CLICK_EXPR);
        if (hit) {
          console.log('[teams-app] clicked Assignments on:', p.title, '->', hit);
          clickedOn = hit;
          break;
        }
      } catch (e) {
        // target not ready yet
      }
    }
  }

  await sleep(3000);
}

console.error('[teams-app] Assignments frame did not appear in 90s; open Teams and click Assignments once');
process.exit(1);
