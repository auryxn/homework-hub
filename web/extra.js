/* Homework Hub — calendar, focus timer, progress. Uses data from /api/assignments. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p2 = (n) => String(n).padStart(2, '0');
  const key = (d) => { const x = new Date(d); return x.getFullYear() + '-' + p2(x.getMonth() + 1) + '-' + p2(x.getDate()); };
  const col = (s) => (window.HHGraph && HHGraph.color ? HHGraph.color(s) : '#2383e2');
  const ST = { not_started: 'Не начато', in_progress: 'Выполняется', done: 'Выполнено' };
  const mdy = (d, o) => new Date(d).toLocaleDateString('ru-RU', o || { day: 'numeric', month: 'long' });

  /* ---------- calendar (week) ---------- */
  let anchor = new Date();
  function cal(data, host, refresh) {
    const items = (data.assignments || []).filter((a) => a.due);
    const mon = new Date(anchor); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
    const days = [...Array(7)].map((_, i) => { const d = new Date(mon); d.setDate(d.getDate() + i); return d; });
    const wd = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'], tk = key(new Date());
    host.innerHTML = '<div class="wknav"><button class="btn" data-w="-1" aria-label="Прошлая неделя">←</button><button class="btn" data-w="0">Сегодня</button><button class="btn" data-w="1" aria-label="Следующая неделя">→</button><span class="muted">' + mdy(days[0]) + ' — ' + mdy(days[6]) + '</span></div><div class="wk">' +
      days.map((d, i) => {
        const k = key(d);
        return '<div class="wkd' + (k === tk ? ' now' : '') + '" data-k="' + k + '"><b>' + wd[i] + ' ' + d.getDate() + '</b>' +
          items.filter((a) => key(a.due) === k).sort((a, b) => a.due.localeCompare(b.due)).map((a) =>
            '<div class="wchip' + (a.status === 'done' ? ' done' : '') + (a.overdue ? ' late' : '') + '" draggable="true" tabindex="0" data-id="' + esc(a.id) + '" style="--c:' + col(a.subject) + '" title="' + esc(a.subject) + ' · ' + esc(ST[a.status] || a.status) + '"><span class="muted">' + new Date(a.due).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) + '</span> ' + esc(a.title) + '</div>').join('') + '</div>';
      }).join('') + '</div><p class="muted">Перетащите задание на другой день, чтобы перенести дедлайн (время сохранится). Следующий скан Teams может вернуть срок из Teams.</p>';
    host.onclick = (e) => {
      const w = e.target.closest('[data-w]'), c = e.target.closest('.wchip');
      if (w) { anchor = w.dataset.w === '0' ? new Date() : new Date(anchor.getTime() + 7 * 864e5 * +w.dataset.w); cal(data, host, refresh); }
      else if (c) location.href = 'assignment.html?id=' + encodeURIComponent(c.dataset.id);
    };
    host.onkeydown = (e) => { const c = e.target.closest && e.target.closest('.wchip'); if (c && e.key === 'Enter') c.click(); };
    host.ondragstart = (e) => { const c = e.target.closest('.wchip'); if (c) e.dataTransfer.setData('text/plain', c.dataset.id); };
    host.ondragover = (e) => { if (e.target.closest('.wkd')) e.preventDefault(); };
    host.ondrop = async (e) => {
      const d = e.target.closest('.wkd'); if (!d) return; e.preventDefault();
      const a = items.find((x) => x.id === e.dataTransfer.getData('text/plain')); if (!a || key(a.due) === d.dataset.k) return;
      const [y, m, dd] = d.dataset.k.split('-').map(Number), nd = new Date(a.due); nd.setFullYear(y, m - 1, dd);
      try {
        const r = await fetch('/api/assignments/' + encodeURIComponent(a.id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ due: nd.toISOString() }) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
      } catch (err) { alert('Не удалось перенести: ' + err.message); }
      refresh();
    };
  }

  /* ---------- focus timer (keeps running across tabs) ---------- */
  let store = { d: {}, a: {} };
  try { store = JSON.parse(localStorage.getItem('hh_focus')) || store; } catch (_) {}
  const saveStore = () => { try { localStorage.setItem('hh_focus', JSON.stringify(store)); } catch (_) {} };
  const F = { left: 1500, run: false, mode: 'work', id: '', redraw: null };
  const fmt = (s) => p2(Math.floor(s / 60)) + ':' + p2(s % 60);
  const sumWeek = () => { let t = 0; for (let i = 0; i < 7; i++) { const d = new Date(); d.setDate(d.getDate() - i); t += store.d[key(d)] || 0; } return t; };
  function beep() { try { const a = new AudioContext(), o = a.createOscillator(); o.connect(a.destination); o.start(); o.stop(a.currentTime + .4); } catch (_) {} }
  setInterval(() => {
    if (!F.run) return;
    F.left--;
    if (F.left <= 0) {
      if (F.mode === 'work') { const k = key(new Date()); store.d[k] = (store.d[k] || 0) + 25; if (F.id) store.a[F.id] = (store.a[F.id] || 0) + 25; saveStore(); }
      F.mode = F.mode === 'work' ? 'break' : 'work'; F.left = F.mode === 'work' ? 1500 : 300; F.run = false; beep();
      try { new Notification('Homework Hub', { body: F.mode === 'break' ? 'Время перерыва!' : 'Пора за работу!' }); } catch (_) {}
      document.title = 'Homework Hub'; if (F.redraw) F.redraw(); return;
    }
    const c = document.getElementById('clk'); if (c) c.textContent = fmt(F.left);
    document.title = fmt(F.left) + ' · Homework Hub';
  }, 1000);
  function focus(data, host) {
    const open = (data.assignments || []).filter((a) => a.status !== 'done');
    F.redraw = () => focus(data, host);
    host.innerHTML = '<div class="focus"><select id="f-t" aria-label="Задание для фокуса"><option value="">— без задания —</option>' +
      open.map((a) => '<option value="' + esc(a.id) + '"' + (a.id === F.id ? ' selected' : '') + '>' + esc(a.title) + '</option>').join('') + '</select>' +
      '<div class="clock" id="clk">' + fmt(F.left) + '</div><div class="muted">' + (F.mode === 'work' ? 'Фокус 25 мин' : 'Перерыв 5 мин') + '</div>' +
      '<div class="fbtns"><button class="btn btn-start" id="f-go">' + (F.run ? 'Пауза' : 'Старт') + '</button><button class="btn" id="f-rs">Сброс</button><button class="btn" id="f-md">' + (F.mode === 'work' ? 'К перерыву' : 'К работе') + '</button></div>' +
      '<p class="muted">Сегодня в фокусе: ' + (store.d[key(new Date())] || 0) + ' мин · за неделю: ' + sumWeek() + ' мин' + (F.id && store.a[F.id] ? ' · на этом задании: ' + store.a[F.id] + ' мин' : '') + '</p></div>';
    host.onchange = (e) => { if (e.target.id === 'f-t') { F.id = e.target.value; F.redraw(); } };
    host.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'f-go') { F.run = !F.run; if (F.run && window.Notification && Notification.permission === 'default') { try { Notification.requestPermission(); } catch (_) {} } }
      else if (b.id === 'f-rs') { F.run = false; F.left = F.mode === 'work' ? 1500 : 300; }
      else if (b.id === 'f-md') { F.run = false; F.mode = F.mode === 'work' ? 'break' : 'work'; F.left = F.mode === 'work' ? 1500 : 300; }
      else return;
      document.title = 'Homework Hub'; F.redraw();
    };
  }

  /* ---------- progress ---------- */
  const grade = (g) => { const m = /(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/.exec(g || ''); return m ? [parseFloat(m[1].replace(',', '.')), parseFloat(m[2].replace(',', '.'))] : null; };
  function stats(data, host) {
    const all = data.assignments || [], done = all.filter((a) => a.status === 'done'), open = all.filter((a) => a.status !== 'done');
    let ge = 0, gp = 0; all.forEach((a) => { const g = grade(a.grade); if (g) { ge += g[0]; gp += g[1]; } });
    const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return d; });
    const cnt = days.map((d) => open.filter((a) => a.due && key(a.due) === key(d)).length), mx = Math.max(1, ...cnt);
    const subs = [...new Set(all.map((a) => a.subject || 'Без предмета'))];
    host.onclick = null; host.onchange = null;
    host.innerHTML = '<div class="kp"><div><b>' + done.length + '/' + all.length + '</b>выполнено</div><div><b>' + open.filter((a) => a.overdue).length + '</b>просрочено</div><div><b>' + open.filter((a) => a.status === 'in_progress').length + '</b>в работе</div><div><b>' + (gp ? Math.round(ge / gp * 100) + '%' : '—') + '</b>баллы (' + ge + '/' + gp + ')</div><div><b>' + sumWeek() + '</b>мин фокуса за неделю</div></div>' +
      '<h2 class="group-head">Дедлайны на 7 дней</h2><div class="bar">' + cnt.map((c, i) => '<div><i style="height:' + c / mx * 90 + 'px"></i>' + c + '<br>' + days[i].toLocaleDateString('ru-RU', { weekday: 'short' }) + '</div>').join('') + '</div>' +
      '<h2 class="group-head">По предметам</h2>' + subs.map((s) => {
        const a = all.filter((x) => (x.subject || 'Без предмета') === s), k = a.filter((x) => x.status === 'done').length;
        let e = 0, q = 0; a.forEach((x) => { const g = grade(x.grade); if (g) { e += g[0]; q += g[1]; } });
        return '<div class="subrow"><span class="badge" style="--c:' + col(s) + '">' + esc(s) + '</span> <span class="muted">' + k + '/' + a.length + ' выполнено' + (q ? ' · оценки ' + Math.round(e / q * 100) + '%' : '') + '</span><div class="pr" style="--c:' + col(s) + '"><i style="width:' + (a.length ? k / a.length * 100 : 0) + '%"></i></div></div>';
      }).join('');
  }

  window.HHExtra = { render: (kind, data, host, refresh) => ({ cal, focus, stats })[kind](data, host, refresh) };
})();
