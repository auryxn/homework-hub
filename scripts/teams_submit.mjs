#!/usr/bin/env node
/**
 * teams_submit.mjs <assignmentId> <teamsId> <classId> <title> <repoUrl> [--turn-in]
 *
 * Открывает задание по прямому URL (classId + teamsId), прикрепляет ссылку
 * через Attach -> Link -> Attach и, с --turn-in, нажимает Turn in.
 * Без --turn-in только прикрепляет ссылку — проверяемый режим.
 */
const CDP = 'http://127.0.0.1:9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [, , assignmentId, teamsId, classId, title, repoUrl, ...flags] = process.argv;
const TURN_IN = flags.includes('--turn-in');

if (!assignmentId || !teamsId || !classId || !title || !repoUrl) {
  console.error('usage: teams_submit.mjs <assignmentId> <teamsId> <classId> <title> <repoUrl> [--turn-in]');
  process.exit(2);
}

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

async function evaluate(send, expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result ? r.result.value : undefined;
}

async function ensureFrame() {
  let targets = await list();
  if (frameOf(targets)) return frameOf(targets);
  const page = targets.find((t) => t.type === 'page' && (t.url || '').includes('teams.microsoft.com'));
  if (!page) throw new Error('Teams page not found (is the app running with CDP?)');
  const c = await conn(page);
  await evaluate(c.send, "(function(){var bs=document.querySelectorAll('button,a,[role=menuitem]');for(var i=0;i<bs.length;i++){var b=bs[i];var s=((b.getAttribute('aria-label')||'')+' '+(b.innerText||'')).trim();if(/^(assignments|задания)/i.test(s)){b.click();return true;}}return false;})()");
  c.ws.close();
  for (let i = 0; i < 25; i++) { await sleep(1000); targets = await list(); if (frameOf(targets)) return frameOf(targets); }
  throw new Error('Assignments frame did not open');
}

// клик по элементу, у которого текст/aria-label содержит need
async function clickBy(send, need, exact) {
  const expr = "(function(){var need=" + JSON.stringify(need) + ";var exact=" + (exact ? 'true' : 'false') + ";var els=Array.from(document.querySelectorAll('button,[role=button],[role=menuitem],a,li'));for(var i=0;i<els.length;i++){var el=els[i];var t=((el.getAttribute('aria-label')||'')+' '+(el.innerText||'')).trim().replace(/\\s+/g,' ');if(!t)continue;var ok=exact?(t===need):(t.indexOf(need)>=0);if(ok){el.click();return t.slice(0,60);}}return '';})()";
  return await evaluate(send, expr);
}

async function main() {
  const frame = await ensureFrame();
  const { ws, send } = await conn(frame);
  try {
    const directUrl = 'https://assignments.edu.cloud.microsoft/classes/' + classId + '/assignments/' + teamsId;
    await send('Page.enable', {}).catch(() => {});
    await send('Page.navigate', { url: directUrl });
    await sleep(7000);

    const url = await evaluate(send, 'location.href');
    if (!String(url).includes(teamsId)) throw new Error('wrong assignment opened: ' + url);
    console.log('[submit] opened', assignmentId, String(url).slice(0, 110));

    // уже сдано — не трогаем
    const state0 = String(await evaluate(send, "(function(){return (document.body.innerText||'').replace(/\\s+/g,' ');})()"));
    if (state0.indexOf('Undo turn in') >= 0 || /Turned in|Returned|Turn in again/i.test(state0)) {
      console.log('[submit] already turned in, skipping:', assignmentId);
      return 0;
    }

    // жёсткая проверка: ссылка должна реально открываться, иначе не прикрепляем
    const head = await fetch(repoUrl, { method: 'GET', redirect: 'follow' }).catch(() => null);
    if (!head || head.status !== 200) throw new Error('repo url is not reachable (status ' + (head ? head.status : 'n/a') + '): ' + repoUrl);

    // если ссылка уже прикреплена ранее — не дублируем, идём сразу к Turn in
    const preBody = String(await evaluate(send, "(function(){return (document.body.innerText||'');})()"));
    const already = preBody.indexOf('github.com') >= 0;
    if (already) console.log('[submit] link already attached, skipping attach step');

    if (!already) {
    const attach = await clickBy(send, 'Open Attach menu', false) || await clickBy(send, 'Attach', false);
    if (!attach) throw new Error('attach button not found');
    await sleep(1800);
    const link = await clickBy(send, 'Link', true) || await clickBy(send, 'Link', false);
    if (!link) throw new Error('link menu item not found');
    await sleep(2200);

    const filled = await evaluate(send, "(function(){function set(el,v){var d=Object.getOwnPropertyDescriptor(el.constructor.prototype,'value');d.set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}var url=document.querySelector('input[placeholder^=\"https\"]');if(!url)return 'no-url-input';set(url," + JSON.stringify(repoUrl) + ");var desc=document.querySelector('input[placeholder=\"Enter description\"]');if(desc)set(desc,'Решение в репозитории');return url.value;})()");
    if (filled !== repoUrl) throw new Error('url input not filled: ' + filled);

    const attached = await evaluate(send, "(function(){var bs=Array.from(document.querySelectorAll('button,[role=button]'));for(var i=0;i<bs.length;i++){var t=(bs[i].innerText||'').trim();if(t==='Attach'){bs[i].click();return true;}}return false;})()");
    if (!attached) throw new Error('attach confirm button not found');
    await sleep(4500);

    const body = await evaluate(send, "(function(){return (document.body.innerText||'').replace(/\\s+/g,' ');})()");
    if (String(body).indexOf('github.com') < 0) throw new Error('attachment not visible after attach');
    }

    if (!TURN_IN) {
      console.log('[submit] link attached, turn-in skipped (no --turn-in)');
      return 0;
    }

    // Turn in в Teams не всегда показывает подтверждение: кнопка срабатывает сразу
    const turn = await evaluate(send, "(function(){var bs=Array.from(document.querySelectorAll('button,[role=button]'));for(var i=0;i<bs.length;i++){var t=(bs[i].innerText||'').trim().replace(/\\s+/g,' ');if(/^Turn in$/i.test(t)){bs[i].click();return 'exact';}}for(var j=0;j<bs.length;j++){var a=(bs[j].getAttribute('aria-label')||'');if(/^Turn in/i.test(a)){bs[j].click();return 'aria';}}return '';})()");
    if (!turn) throw new Error('turn in button not found');
    await sleep(5000);
    let afterTurn = String(await evaluate(send, "(function(){return (document.body.innerText||'').replace(/\\s+/g,' ').slice(0,400);})()"));
    if (!/Turned in|Undo turn in/i.test(afterTurn)) {
      await evaluate(send, "(function(){var dlg=document.querySelector('[role=dialog]');var root=dlg||document;var bs=Array.from(root.querySelectorAll('button,[role=button]'));for(var i=0;i<bs.length;i++){var t=(bs[i].innerText||'').trim();if(/^turn in$/i.test(t)){bs[i].click();return true;}}return false;})()");
      await sleep(5000);
      afterTurn = String(await evaluate(send, "(function(){return (document.body.innerText||'').replace(/\\s+/g,' ').slice(0,400);})()"));
    }
    if (!/Turned in|Undo turn in/i.test(afterTurn)) throw new Error('turn in did not complete: ' + afterTurn.slice(0, 160));
    const after = await evaluate(send, "(function(){return (document.body.innerText||'').replace(/\\s+/g,' ').slice(0,300);})()");
    console.log('[submit] after turn in:', String(after).slice(0, 180));
    return 0;
  } finally {
    ws.close();
  }
}

main().then((code) => process.exit(code || 0)).catch((err) => { console.error('[submit] ERROR', err.message); process.exit(1); });
