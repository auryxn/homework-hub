/* Homework Hub — vanilla JS, no dependencies. */
(function () {
  'use strict';

  const API = '';

  const STATUS_LABEL = {
    not_started: 'Не начато',
    in_progress: 'Выполняется',
    done: 'Выполнено'
  };

  const STATUS_CLASS = {
    not_started: 'pill-not-started',
    in_progress: 'pill-in-progress',
    done: 'pill-done'
  };

  // ---------- utils ----------
  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmtDue(iso) {
    if (!iso) return { text: 'без срока', cls: 'due-none' };
    const d = new Date(iso);
    if (isNaN(d.getTime())) return { text: 'без срока', cls: 'due-none' };
    const now = Date.now();
    const diff = d.getTime() - now;
    const txt = d.toLocaleString('ru-RU', {
      day: '2-digit', month: 'long', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
    let cls = 'due-ok';
    let rel = '';
    const days = Math.floor(Math.abs(diff) / 86400000);
    if (diff < 0) { cls = 'due-late'; rel = days === 0 ? 'сегодня' : days + ' дн. назад'; }
    else if (diff < 2 * 86400000) { cls = 'due-soon'; rel = 'менее 2 дней'; }
    else { rel = 'через ' + days + ' дн.'; }
    return { text: txt, cls, rel };
  }

  function localDT(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  async function getJSON(url) {
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
    return r.json();
  }

  async function putJSON(url, body) {
    const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
    return r.json();
  }

  async function postJSON(url) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
    return r.json();
  }

  async function delJSON(url) {
    const r = await fetch(url, { method: 'DELETE', headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
    return r.json();
  }

  function subjectBadge(subject) {
    const cls = 'subj-' + String(subject || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return '<span class="badge ' + cls + '">' + esc(subject) + '</span>';
  }

  function statusPill(a) {
    if (a.overdue) return '<span class="pill pill-overdue">Просрочено</span>';
    return '<span class="pill ' + (STATUS_CLASS[a.status] || '') + '">' + esc(STATUS_LABEL[a.status] || a.status) + '</span>';
  }

  // ---------- card actions ----------
  function actionsHTML(a) {
    if (a.status === 'in_progress') {
      return '<button class="btn btn-term" data-term="' + esc(a.id) + '">⯈ Терминал агента</button>';
    }
    if (a.status === 'done') {
      return '<button class="btn btn-term" data-term="' + esc(a.id) + '">⯈ Терминал</button>' +
        '<button class="btn btn-del" data-del="' + esc(a.id) + '">Удалить</button>';
    }
    return '<button class="btn btn-start" data-start="' + esc(a.id) + '">Начать выполнять</button>';
  }

  function progressHTML(a) {
    const p = Number(a.progress);
    if (a.status === 'done') return '<div class="progress-mini">✓ готово</div>';
    if (!p) return '';
    return '<div class="progress-mini"><div class="pr" style="flex:1"><i style="width:' + Math.min(100, p) + '%"></i></div>' + Math.round(p) + '%</div>';
  }

  // ---------- card ----------
  function card(a) {
    const due = fmtDue(a.due);
    const sc = subjectColor(a.subject);
    const subjCls = sc ? 'subj-' + sc.toLowerCase().replace(/[^a-z0-9]+/g, '-') : '';
    const node = el(
      '<article class="card ' + subjCls + '" data-id="' + esc(a.id) + '">' +
        '<div class="card-top">' +
          subjectBadge(a.subject) +
          statusPill(a) +
        '</div>' +
        '<h3 class="card-title">' + esc(a.title) + '</h3>' +
        '<div class="card-due ' + due.cls + '">⏰ ' + esc(due.text) +
          (due.rel ? ' <span class="rel">(' + esc(due.rel) + ')</span>' : '') + '</div>' +
        progressHTML(a) +
        '<div class="card-foot">' +
          '<span class="points">' + (a.points != null ? esc(a.points) + ' б.' : '—') + '</span>' +
          '<span class="card-actions">' + actionsHTML(a) + '</span>' +
        '</div>' +
      '</article>'
    );
    node.addEventListener('click', (e) => {
      if (e.target.closest('[data-start],[data-term],[data-del]')) return;
      location.href = 'assignment.html?id=' + encodeURIComponent(a.id);
    });
    const start = node.querySelector('[data-start]');
    if (start) start.addEventListener('click', async (e) => {
      e.stopPropagation();
      start.disabled = true;
      start.textContent = 'Запуск…';
      try {
        await postJSON('/api/assignments/' + encodeURIComponent(a.id) + '/start');
        location.href = 'agent.html?id=' + encodeURIComponent(a.id);
        return;
      } catch (err) {
        start.textContent = 'Ошибка';
        console.error(err);
      }
      setTimeout(() => refresh(a.id), 500);
    });
    const term = node.querySelector('[data-term]');
    if (term) term.addEventListener('click', (e) => {
      e.stopPropagation();
      location.href = 'agent.html?id=' + encodeURIComponent(a.id);
    });
    const del = node.querySelector('[data-del]');
    if (del) del.addEventListener('click', async (e) => {
      e.stopPropagation();
      del.disabled = true; del.textContent = 'Удаление…';
      try { await delJSON('/api/assignments/' + encodeURIComponent(a.id)); }
      catch (err) { console.error(err); }
      refresh();
    });
    return node;
  }

  // ---------- views ----------
  let STATE = { active: 'home', q: '', layout: 'board' };

  const SUBJECTS = ['Soft Engineering', 'OS And Syst Software', 'Multithread Java',
    'Machine Learning', 'Basics of IP Law', 'Web Dev .NET', 'Backend Node.js',
    'Networks', 'Web Development', 'Basics of BA-PM', 'SQL And Data Processing'];

  function multi(s){ return String(s||'').split(',').map(x=>x.trim()).filter(Boolean); }

  function subjectColor(subject){
    const s = String(subject||'').toLowerCase();
    for (const k of SUBJECTS) if (s.includes(k.toLowerCase())) return k;
    return null;
  }

  function matches(a, q){
    if (!q) return true;
    const hay = [a.title, a.subject, a.course, a.description, a.id].join(' ').toLowerCase();
    return hay.includes(q.toLowerCase());
  }

  function statBlock(items){
    const now = Date.now();
    const active = items.filter(a => a.status !== 'done');
    const overdue = items.filter(a => a.status !== 'done' && a.due && new Date(a.due).getTime() < now);
    const week = items.filter(a => { const t = a.due ? new Date(a.due).getTime() : 0; return a.status !== 'done' && t > now && t < now + 7*86400000; });
    const done = items.filter(a => a.status === 'done');
    const pct = items.length ? Math.round(done.length / items.length * 100) : 0;
    return el('<div class="kp">' +
      '<div><b>' + active.length + '</b><span>активных</span></div>' +
      '<div><b style="color:var(--red)">' + overdue.length + '</b><span>просрочено</span></div>' +
      '<div><b>' + week.length + '</b><span>на этой неделе</span></div>' +
      '<div><b>' + pct + '%</b><span>выполнено · ' + done.length + '/' + items.length + '</span>' +
        '<div class="pr" style="margin-top:8px"><i style="width:' + pct + '%;background:var(--acc)"></i></div></div>' +
    '</div>');
  }

  // ---------- home (ядро) ----------
  function fmtDT(iso){
    if(!iso) return '';
    const d = new Date(iso);
    return d.toLocaleString('ru-RU', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });
  }

  function gradesBlock(g){
    if(!g || !g.bySubject || !Object.keys(g.bySubject).length){
      return '<div class="muted">Оценок пока нет — дождись ночного скана.</div>';
    }
    const rows = Object.entries(g.bySubject).sort((a,b) => b[1].avg - a[1].avg);
    return rows.map(function(pair){
      const name = pair[0], v = pair[1];
      return '<div class="row-item"><span class="time">' + v.avg + '%</span><span>' + esc(name) +
        '</span><span class="muted">' + v.graded + ' оц.</span></div>';
    }).join('') +
      '<div class="muted" style="margin-top:8px">Обновлено ' + esc((g.updated_at || '').slice(0,16).replace('T',' ')) + '</div>';
  }
  function renderHome(data, host, schedule, grades){
    const items = data.assignments || [];
    const now = Date.now();
    const active = items.filter(a => a.status !== 'done');
    const overdue = active.filter(a => a.due && new Date(a.due).getTime() < now);
    const soon = active.filter(a => a.due && new Date(a.due).getTime() >= now)
      .sort((x,y) => new Date(x.due) - new Date(y.due)).slice(0, 4);

    const classes = (schedule && schedule.classes) || [];
    const upcoming = classes.filter(c => new Date(c.end).getTime() >= now).slice(0, 4);
    const current = classes.find(c => new Date(c.start).getTime() <= now && new Date(c.end).getTime() >= now);

    const done = items.filter(a => a.status === 'done').length;
    const pct = items.length ? Math.round(done / items.length * 100) : 0;

    const card = (title, body, cls) => '<section class="card ' + (cls||'') + '"><h3>' + title + '</h3>' + body + '</section>';

    const nowBlock = current
      ? '<div class="now-line"><span class="dot"></span><b>' + esc(current.subject) + '</b> до ' + esc(current.end.slice(11,16)) + (current.room ? ' · ' + esc(current.room) : '') + '</div>'
      : '<div class="now-line muted">Сейчас пар нет</div>';

    const nextList = upcoming.length ? upcoming.map(c =>
      '<div class="row-item"><span class="time">' + esc(c.start.slice(11,16)) + '–' + esc(c.end.slice(11,16)) + '</span><span>' +
      esc(c.subject) + '</span><span class="muted">' + esc(c.date.slice(5)) + (c.room ? ' · ' + esc(c.room) : '') + '</span></div>').join('')
      : '<div class="muted">Расписание пустое</div>';

    const dueList = soon.length ? soon.map(a =>
      '<a class="row-item link" href="assignment.html?id=' + encodeURIComponent(a.id) + '"><span class="time">' + esc(fmtDT(a.due)) +
      '</span><span>' + esc(a.title) + '</span><span class="muted">' + esc(a.subject || '') + '</span></a>').join('')
      : '<div class="muted">Ближайших дедлайнов нет</div>';

    host.innerHTML =
      '<div class="home-grid">' +
        card('Сейчас', nowBlock + nextList) +
        card('Дедлайны', dueList) +
        card('Оценки', gradesBlock(grades)) +
        card('Прогресс', '<div class="big">' + pct + '%</div><div class="muted">' + done + ' из ' + items.length + ' заданий закрыто</div>' +
          '<div class="pr" style="margin-top:10px"><i style="width:' + pct + '%;background:var(--acc)"></i></div>' +
          (overdue.length ? '<div class="muted" style="margin-top:8px;color:var(--red)">Просрочено: ' + overdue.length + '</div>' : '')) +
        card('Быстрый доступ', '<div class="quick">' +
          '<a href="#" data-go="list">📚 Домашки</a>' +
          '<a href="#" data-go="sched">🏫 Расписание</a>' +
          '<a href="#" data-go="focus">⏱ Фокус</a>' +
          '<a href="http://127.0.0.1:8790/" target="_blank" rel="noopener">💶 Финансы</a>' +
          '<a href="/study.ics">📅 Календарь (.ics)</a>' +
          '<a href="http://127.0.0.1:8791/" target="_blank" rel="noopener">✈️ TG-бот</a>' +
          '<a href="http://127.0.0.1:5678/" target="_blank" rel="noopener">🔗 n8n</a>' +
        '</div>') +
      '</div>';

    host.querySelectorAll('[data-go]').forEach(a => a.addEventListener('click', (e) => {
      e.preventDefault(); STATE.active = a.dataset.go; render();
    }));
  }

  function renderList(data, host){
    host.innerHTML = '';
    host.appendChild(statBlock(data.assignments));
    const q = STATE.q;
    const active = data.assignments.filter(a => a.status !== 'done' && matches(a, q));
    const history = data.assignments.filter(a => a.status === 'done' && matches(a, q));

    // group active by deadline day
    const groups = {};
    const noDue = [];
    for (const a of active){
      if (!a.due) { noDue.push(a); continue; }
      const key = a.due.slice(0, 10);
      (groups[key] = groups[key] || []).push(a);
    }
    const keys = Object.keys(groups).sort();
    keys.forEach(k => {
      groups[k].sort((x, y) => String(x.due).localeCompare(String(y.due)));
      const label = new Date(k + 'T00:00:00').toLocaleDateString('ru-RU', { weekday: 'long', day: '2-digit', month: 'long' });
      const sec = el('<section class="group"><h2 class="group-head">' + esc(label) +
        ' <span class="group-count">' + groups[k].length + '</span></h2><div class="grid"></div></section>');
      const grid = sec.querySelector('.grid');
      groups[k].forEach(a => grid.appendChild(card(a)));
      host.appendChild(sec);
    });
    if (noDue.length){
      const sec = el('<section class="group"><h2 class="group-head">Без срока <span class="group-count">' + noDue.length + '</span></h2><div class="grid"></div></section>');
      noDue.forEach(a => sec.querySelector('.grid').appendChild(card(a)));
      host.appendChild(sec);
    }
    if (!active.length && !history.length){
      host.appendChild(el('<div class="empty">Ничего не нашлось' + (q ? ' по запросу «' + esc(q) + '»' : '') + '</div>'));
      return;
    }
    if (history.length){
      const det = el('<details class="group" style="margin-top:34px"><summary class="group-head" style="cursor:pointer;list-style:none">' +
        'Выполнено <span class="group-count">' + history.length + '</span></summary><div class="grid" style="margin-top:12px"></div></details>');
      history.forEach(a => det.querySelector('.grid').appendChild(card(a)));
      host.appendChild(det);
    }
  }


  // ---------- board (3 columns) ----------
  const BOARD_COLS = [
    ['not_started', 'Не начато'],
    ['in_progress', 'Выполняется'],
    ['done', 'Выполнено']
  ];

  function renderBoard(data, host){
    const q = STATE.q;
    const all = data.assignments.filter(a => matches(a, q));
    const byCol = { not_started: [], in_progress: [], done: [] };
    for (const a of all){
      const k = byCol[a.status] ? a.status : 'not_started';
      byCol[k].push(a);
    }
    const byDue = (x, y) => {
      const dx = x.due ? Date.parse(x.due) : Infinity;
      const dy = y.due ? Date.parse(y.due) : Infinity;
      return dx !== dy ? dx - dy : String(x.title).localeCompare(String(y.title));
    };
    Object.keys(byCol).forEach(k => byCol[k].sort(byDue));

    const active = all.filter(a => a.status !== 'done').length;
    const overdue = all.filter(a => a.status !== 'done' && a.due && Date.parse(a.due) < Date.now()).length;

    host.innerHTML = '';
    host.appendChild(el('<div class="kp">' +
      '<div><b>' + active + '</b><span>активных</span></div>' +
      '<div><b style="color:var(--red)">' + overdue + '</b><span>просрочено</span></div>' +
      '<div><b>' + byCol.done.length + '</b><span>выполнено</span></div>' +
      '<div><b>' + (all.length ? Math.round(byCol.done.length / all.length * 100) : 0) + '%</b><span>общий прогресс</span></div>' +
    '</div>'));

    const wrap = el('<div class="board"></div>');
    for (const [key, label] of BOARD_COLS){
      const items = byCol[key];
      const col = el('<section class="bcol bcol-' + key + '">' +
        '<h2 class="bcol-head">' + label + ' <span class="group-count">' + items.length + '</span></h2>' +
        '<div class="bcol-body"></div></section>');
      const body = col.querySelector('.bcol-body');
      if (!items.length) body.appendChild(el('<div class="empty small">пусто</div>'));
      items.forEach(a => body.appendChild(card(a)));
      wrap.appendChild(col);
    }
    host.appendChild(wrap);
    if (!all.length) host.appendChild(el('<div class="empty">Ничего не нашлось' + (q ? ' по запросу «' + esc(q) + '»' : '') + '</div>'));
  }

  function renderDueBoard(data, host){
    const q = STATE.q;
    const items = data.assignments.filter(a => a.status !== 'done' && matches(a, q));
    const groups = {};
    for (const a of items){
      const k = a.due ? a.due.slice(0, 10) : '';
      (groups[k] = groups[k] || []).push(a);
    }
    const keys = Object.keys(groups).sort((x, y) => (x === '' ? 1 : y === '' ? -1 : x.localeCompare(y)));
    host.innerHTML = '';
    if (!keys.length){ host.appendChild(el('<div class="empty">Активных дедлайнов нет 🎉</div>')); return; }
    for (const k of keys){
      const label = k
        ? new Date(k + 'T00:00:00').toLocaleDateString('ru-RU', { weekday: 'short', day: '2-digit', month: 'long' })
        : 'Без срока';
      const sec = el('<section class="group"><h2 class="group-head">' + esc(label) +
        ' <span class="group-count">' + groups[k].length + '</span></h2><div class="grid"></div></section>');
      const grid = sec.querySelector('.grid');
      groups[k].forEach(a => grid.appendChild(card(a)));
      host.appendChild(sec);
    }
  }

  function viewBar(){
    const opts = [['list', 'Список'], ['board', 'Колонки'], ['due', 'Дедлайны']];
    return '<div class="vbar">' + opts.map(([k, l]) =>
      '<button data-lv="' + k + '" class="' + (STATE.layout === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>';
  }

  function renderCal(data, host){
    host.innerHTML = '';
    const items = data.assignments.filter(a => a.due && matches(a, STATE.q));
    const map = {};
    items.forEach(a => { (map[a.due.slice(0, 10)] = map[a.due.slice(0, 10)] || []).push(a); });
    const now = new Date();
    let cur = new Date(now.getFullYear(), now.getMonth(), 1);
    const nav = el('<div class="nav"><button class="btn" id="calPrev">←</button>' +
      '<b id="calLabel" style="min-width:160px;text-align:center;text-transform:capitalize"></b>' +
      '<button class="btn" id="calNext">→</button></div>');
    host.appendChild(nav);
    const grid = el('<div class="cal"></div>');
    host.appendChild(grid);
    function paint(){
      grid.innerHTML = '';
      const y = cur.getFullYear(), m = cur.getMonth();
      nav.querySelector('#calLabel').textContent = cur.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
      ['пн','вт','ср','чт','пт','сб','вс'].forEach(d => grid.appendChild(el('<b style="font-size:.72rem;color:var(--mut);text-align:center;padding:4px 0">' + d + '</b>')));
      const first = new Date(y, m, 1);
      const offset = (first.getDay() + 6) % 7;
      const days = new Date(y, m + 1, 0).getDate();
      for (let i = 0; i < offset; i++) grid.appendChild(el('<div></div>'));
      for (let d = 1; d <= days; d++){
        const key = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        const isNow = key === new Date().toISOString().slice(0, 10);
        const col = el('<div class="col' + (isNow ? ' now' : '') + '"><b>' + d + '</b></div>');
        (map[key] || []).forEach(a => {
          const c = el('<div class="cchip ' + (subjectColor(a.subject) ? 'subj-' + subjectColor(a.subject).toLowerCase().replace(/[^a-z0-9]+/g,'-') : '') + '">' + esc(a.title) + '</div>');
          c.style.opacity = a.status === 'done' ? '.55' : '';
          c.addEventListener('click', () => { location.href = 'assignment.html?id=' + encodeURIComponent(a.id); });
          col.appendChild(c);
        });
        grid.appendChild(col);
      }
    }
    paint();
    nav.querySelector('#calPrev').addEventListener('click', () => { cur = new Date(cur.getFullYear(), cur.getMonth() - 1, 1); paint(); });
    nav.querySelector('#calNext').addEventListener('click', () => { cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1); paint(); });
  }

  function renderStats(data, host){
    host.innerHTML = '';
    const items = data.assignments;
    host.appendChild(statBlock(items));
    const bySubj = {};
    items.forEach(a => {
      const k = a.subject || 'Без предмета';
      const o = bySubj[k] = bySubj[k] || { total: 0, done: 0 };
      o.total++; if (a.status === 'done') o.done++;
    });
    const sec = el('<section class="group"><h2 class="group-head">По предметам</h2><div class="grid"></div></section>');
    const grid = sec.querySelector('.grid');
    Object.keys(bySubj).sort().forEach(k => {
      const o = bySubj[k];
      const pct = Math.round(o.done / o.total * 100);
      const cls = subjectColor(k) ? 'subj-' + subjectColor(k).toLowerCase().replace(/[^a-z0-9]+/g, '-') : '';
      grid.appendChild(el('<div class="card ' + cls + '" style="cursor:default">' +
        '<div class="card-top"><span class="badge">' + esc(k) + '</span></div>' +
        '<div class="card-due">' + o.done + ' из ' + o.total + ' · ' + pct + '%</div>' +
        '<div class="pr"><i style="width:' + pct + '%"></i></div></div>'));
    });
    host.appendChild(sec);
  }

  function renderPlaceholder(name){
    const v = document.getElementById('v');
    v.innerHTML = '';
    v.appendChild(el('<div class="empty">«' + esc(name) + '» скоро появится. Пока доступны список, календарь и прогресс.</div>'));
  }

  function _refresh() { return () => render().then(() => { const f = document.getElementById('clk'); if (f) f.textContent = f.textContent; }); }

  async function render() {
    const view = document.getElementById('v');
    try { const saved = localStorage.getItem('hh_layout'); if (saved) STATE.layout = saved; } catch (_) {}
    const tabs = document.querySelectorAll('[data-v]');
    tabs.forEach(b => b.classList.toggle('on', b.dataset.v === STATE.active));
    const TITLES = { home: ['Обзор', 'Пары, дедлайны и прогресс — всё, что нужно сегодня.'],
      list: ['Домашки', 'Все задания: активные, просроченные и архив.'],
      sched: ['Расписание', 'Пары на неделе и дедлайны рядом.'],
      cal: ['Календарь', 'Дедлайны по дням месяца.'], stats: ['Прогресс', 'Сколько сделано по каждому предмету.'],
      graph: ['Граф связей', 'Визуальная карта зависимостей заданий.'], focus: ['Фокус', 'Помодоро-таймер для сессии.'] };
    const t = TITLES[STATE.active] || TITLES.list;
    const qa = document.getElementById('qa'); if (qa) qa.style.display = STATE.active === 'list' ? '' : 'none';
    const hd = document.getElementById('hd'); if (hd) hd.textContent = t[0];
    const sub = document.getElementById('hdSub'); if (sub) sub.textContent = t[1];
    if (window.HHGraph && STATE.active !== 'graph') HHGraph.stop();
    try {
      const data = await getJSON('/api/assignments');
      const cnt = document.getElementById('cntAll'); if (cnt) cnt.textContent = data.assignments.length;
      if (STATE.active === 'graph' && window.HHGraph) HHGraph.render(data, view);
      else if (STATE.active === 'sched' && window.HHSchedule) HHSchedule.render(data, view, _refresh());
      else if (['cal', 'focus', 'stats'].includes(STATE.active) && window.HHExtra) HHExtra.render(STATE.active, data, view, _refresh());
      else if (STATE.active === 'home') { let sched = null, grades = null; try { sched = await getJSON('/api/schedule'); } catch (_) {} try { grades = await getJSON('/api/grades'); } catch (_) {} view.innerHTML=''; renderHome(data, view, sched, grades); }
      else if (STATE.active === 'stats') renderStats(data, view);
      else if (STATE.active === 'list' && STATE.layout === 'board') { view.innerHTML = ''; view.appendChild(el(viewBar())); const box = el('<div></div>'); view.appendChild(box); renderBoard(data, box); }
      else if (STATE.active === 'list' && STATE.layout === 'due') { view.innerHTML = ''; view.appendChild(el(viewBar())); const box = el('<div></div>'); view.appendChild(box); renderDueBoard(data, box); }
      else if (STATE.active === 'list') { view.innerHTML = ''; view.appendChild(el(viewBar())); const box = el('<div></div>'); view.appendChild(box); renderList(data, box); }
      else renderList(data, view);
    } catch (err) {
      view.innerHTML = '<div class="empty error">Не удалось загрузить данные: ' + esc(err.message) + '</div>';
    }
  }

  async function refresh(id) {
    await render();
  }

  // ---------- detail page ----------
  async function initDetail() {
    const id = new URLSearchParams(location.search).get('id');
    const host = document.getElementById('detail');
    if (!id) {
      host.innerHTML = '<div class="empty error">Не указан id задания</div>';
      return;
    }
    try {
      const a = await getJSON('/api/assignments/' + encodeURIComponent(id));
      const tm0 = document.getElementById('topMeta'); if (tm0) tm0.textContent = a.subject;
      document.title = a.title + ' · Homework Hub';
      const due = fmtDue(a.due);
      const fmtSize = (n) => {
        if (!n && n !== 0) return '';
        if (n < 1024) return n + ' Б';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' КБ';
        return (n / 1024 / 1024).toFixed(1) + ' МБ';
      };
      const files = (a.files || []).length
        ? '<ul class="files">' + a.files.map((f) =>
            '<li>' + (f.source === 'upload' ? '📤 ' : '📎 ') +
            '<a href="' + esc(f.url || '#') + '" target="_blank" rel="noopener" download>' + esc(f.name || f.url) + '</a>' +
            (f.size ? ' <span class="muted">(' + fmtSize(f.size) + ')</span>' : '') +
            ' <button class="file-del" data-name="' + esc(f.name || '') + '" title="Удалить файл">✕</button></li>'
          ).join('') + '</ul>'
        : '<p class="muted">Файлов нет</p>';
      const uploadBox =
        '<div class="upload-box">' +
          '<label class="btn btn-edit file-pick">＋ Добавить файлы<input type="file" id="fileInput" multiple hidden></label>' +
          '<span class="muted" id="uploadHint">можно перетащить сюда</span>' +
        '</div>';

      const repo = a.repo_url
        ? '<a class="btn btn-link" href="' + esc(a.repo_url) + '" target="_blank" rel="noopener">Открыть репозиторий ↗</a>'
        : (a.repo_path ? '<code>' + esc(a.repo_path) + '</code> <span class="muted">(ещё не загружено)</span>' : '<span class="muted">—</span>');

      const teams = a.teams_url
        ? '<a class="btn btn-link" href="' + esc(a.teams_url) + '" target="_blank" rel="noopener">Открыть в Teams ↗</a>'
        : '<span class="muted">—</span>';

      host.innerHTML = '';
      const isRunning = a.status === 'in_progress';
      const isDone = a.status === 'done';
      const actions =
        (!isRunning && !isDone ? '<button class="btn btn-start" id="actStart">Начать выполнять</button>' : '') +
        (isRunning || isDone ? '<button class="btn btn-term" id="actTerm">⯈ Терминал агента</button>' : '') +
        (!isDone ? '<button class="btn btn-done" id="actDone">Отметить выполненным</button>' : '') +
        '<button class="btn btn-edit" id="actEdit">✎ Редактировать</button>' +
        '<button class="btn btn-save edit-only" id="actSave" style="display:none">💾 Сохранить</button>' +
        '<button class="btn edit-only" id="actCancel" style="display:none">Отмена</button>' +
        '<button class="btn btn-del" id="actDel">Удалить</button>';
      host.appendChild(el(
        '<article class="detail">' +
          '<div class="card-top">' + subjectBadge(a.subject) + statusPill(a) + '</div>' +
          '<h1 class="detail-title view-only">' + esc(a.title) + '</h1>' +
          '<div class="edit-only" style="display:none"><input class="edit-title" data-edit="title" value="' + esc(a.title) + '"></div>' +
          '<dl class="fields">' +
            '<div class="view-only"><dt>Предмет</dt><dd>' + esc(a.subject || '—') + '</dd></div>' +
            '<div class="edit-only" style="display:none"><dt>Предмет</dt><dd><input data-edit="subject" list="subjList" value="' + esc(a.subject || '') + '" placeholder="Soft Engineering"></dd></div>' +
            '<div class="view-only"><dt>Курс</dt><dd>' + esc(a.course || '—') + '</dd></div>' +
            '<div class="edit-only" style="display:none"><dt>Курс</dt><dd><input data-edit="course" value="' + esc(a.course || '') + '" placeholder="2026 HR S5 ..."></dd></div>' +
            '<div class="view-only"><dt>Дедлайн</dt><dd class="' + due.cls + '">' + esc(due.text) + (due.rel ? ' <span class="rel">(' + esc(due.rel) + ')</span>' : '') + '</dd></div>' +
            '<div class="edit-only" style="display:none"><dt>Дедлайн</dt><dd><input data-edit="due" type="datetime-local" value="' + esc(localDT(a.due)) + '"></dd></div>' +
            '<div class="view-only"><dt>Баллы</dt><dd>' + (a.points != null ? esc(a.points) : '—') + '</dd></div>' +
            '<div class="edit-only" style="display:none"><dt>Баллы</dt><dd><input data-edit="points" type="number" min="0" step="1" value="' + (a.points != null ? esc(a.points) : '') + '"></dd></div>' +
            '<div class="view-only"><dt>Статус</dt><dd>' + esc(STATUS_LABEL[a.status] || a.status) + '</dd></div>' +
            '<div class="edit-only" style="display:none"><dt>Статус</dt><dd><select data-edit="status">' +
              ['not_started', 'in_progress', 'done'].map(function (k) {
                return '<option value="' + k + '"' + (a.status === k ? ' selected' : '') + '>' + esc(STATUS_LABEL[k]) + '</option>';
              }).join('') +
            '</select></dd></div>' +
            '<div><dt>ID</dt><dd><code>' + esc(a.id) + '</code></dd></div>' +
            '<div class="view-only"><dt>Обновлено</dt><dd>' + esc(a.updated_at || '—') + '</dd></div>' +
          '</dl>' +
          '<datalist id="subjList">' +
            ['Soft Engineering', 'Basics of IP Law', 'OS And Syst Software', 'Machine Learning', 'Multithread Java', 'Networks', 'Web Development', 'SQL And Data Processing', 'Basics of BA-PM']
              .map(function (x) { return '<option value="' + esc(x) + '"></option>'; }).join('') +
          '</datalist>' +
          '<h2 class="section-h">Описание</h2>' +
          '<div class="desc view-only">' + esc(a.description || 'Нет описания').replace(/\n/g, '<br>') + '</div>' +
          '<div class="edit-only" style="display:none"><textarea class="edit-desc" data-edit="description" rows="12" placeholder="Текст задания…">' + esc(a.description || '') + '</textarea></div>' +
          '<h2 class="section-h">Файлы</h2>' + files + uploadBox +
          '<div class="view-only"><h2 class="section-h">Репозиторий</h2><p>' + repo + '</p></div>' +
          '<div class="edit-only" style="display:none"><h2 class="section-h">Репозиторий (URL)</h2><p><input data-edit="repo_url" value="' + esc(a.repo_url || '') + '" placeholder="https://github.com/..."></p></div>' +
          '<div class="view-only"><h2 class="section-h">Teams</h2><p>' + teams + '</p></div>' +
          '<div class="edit-only" style="display:none"><h2 class="section-h">Ссылка на Teams</h2><p><input data-edit="teams_url" value="' + esc(a.teams_url || '') + '" placeholder="https://teams.microsoft.com/l/entity/..."></p></div>' +
          '<div class="actions">' + actions + '</div>' +
        '</article>'
      ));

      const reload = () => initDetail();

      // ---- inline editor (PUT /api/assignments/:id) ----
      const btnEdit = document.getElementById('actEdit');
      const btnSave = document.getElementById('actSave');
      const btnCancel = document.getElementById('actCancel');
      const viewEls = () => Array.from(host.querySelectorAll('.view-only'));
      const field = (n) => host.querySelector('[data-edit="' + n + '"]');
      const mode = (on) => {
        host.classList.toggle('editing', on);
        viewEls().forEach((n) => { n.style.display = on ? 'none' : ''; });
        host.querySelectorAll('.edit-only').forEach((n) => { n.style.display = on ? '' : 'none'; });
        if (btnEdit) btnEdit.style.display = on ? 'none' : '';
        if (btnSave) btnSave.style.display = on ? '' : 'none';
        if (btnCancel) btnCancel.style.display = on ? '' : 'none';
        if (on) { const t = field('title'); if (t) t.focus(); }
      };
      // ---- file upload / delete ----
      const fileInput = document.getElementById('fileInput');
      const box = host.querySelector('.upload-box');
      const uploadOne = async (file) => {
        const r = await fetch('/api/assignments/' + encodeURIComponent(id) + '/files?name=' + encodeURIComponent(file.name), {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file
        });
        if (!r.ok) {
          let msg = 'HTTP ' + r.status;
          try { const j = await r.json(); if (j.error) msg = j.error; } catch (_) {}
          throw new Error(file.name + ': ' + msg);
        }
        return r.json();
      };
      const uploadFiles = async (list) => {
        if (!list || !list.length) return;
        const hint = document.getElementById('uploadHint');
        let ok = 0, errs = [];
        for (let i = 0; i < list.length; i++) {
          if (hint) hint.textContent = 'Загрузка ' + (i + 1) + ' из ' + list.length + '…';
          try { await uploadOne(list[i]); ok++; } catch (e) { errs.push(e.message); }
        }
        if (errs.length) alert('Не загрузилось:\n' + errs.join('\n'));
        if (ok) initDetail();
        else if (hint) hint.textContent = 'можно перетащить сюда';
      };
      if (fileInput) {
        fileInput.addEventListener('change', () => uploadFiles(fileInput.files));
      }
      if (box) {
        box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('drag'); });
        box.addEventListener('dragleave', () => box.classList.remove('drag'));
        box.addEventListener('drop', (e) => {
          e.preventDefault(); box.classList.remove('drag');
          uploadFiles(e.dataTransfer.files);
        });
      }
      host.querySelectorAll('.file-del').forEach((b) => b.addEventListener('click', async () => {
        const name = b.dataset.name;
        if (!confirm('Удалить файл «' + name + '»?')) return;
        b.disabled = true;
        try {
          await fetch('/api/assignments/' + encodeURIComponent(id) + '/files?name=' + encodeURIComponent(name), { method: 'DELETE' });
        } catch (_) {}
        initDetail();
      }));

      if (btnEdit) btnEdit.addEventListener('click', () => mode(true));
      if (btnCancel) btnCancel.addEventListener('click', () => mode(false));
      if (btnSave) btnSave.addEventListener('click', async () => {
        const payload = {
          title: field('title').value.trim(),
          subject: field('subject').value.trim() || null,
          course: field('course').value.trim(),
          due: field('due').value ? new Date(field('due').value).toISOString() : null,
          points: field('points').value === '' ? null : Number(field('points').value),
          status: field('status').value,
          description: field('description').value,
          repo_url: field('repo_url').value.trim() || null,
          teams_url: field('teams_url').value.trim() || null
        };
        if (!payload.title) { alert('Название не может быть пустым'); return; }
        btnSave.disabled = true; btnSave.textContent = 'Сохранение…';
        try {
          await putJSON('/api/assignments/' + encodeURIComponent(id), payload);
          initDetail();
        } catch (err) {
          alert('Не сохранилось: ' + err.message);
          btnSave.disabled = false; btnSave.textContent = '💾 Сохранить';
        }
      });
      const st = document.getElementById('actStart');
      if (st) st.addEventListener('click', async () => {
        st.disabled = true; st.textContent = 'Запуск…';
        await postJSON('/api/assignments/' + encodeURIComponent(id) + '/start');
        location.href = 'agent.html?id=' + encodeURIComponent(id);
      });
      const tm = document.getElementById('actTerm');
      if (tm) tm.addEventListener('click', () => { location.href = 'agent.html?id=' + encodeURIComponent(id); });
      const dn = document.getElementById('actDone');
      if (dn) dn.addEventListener('click', async (e) => {
        e.target.disabled = true; e.target.textContent = 'Сохранение…';
        await postJSON('/api/assignments/' + encodeURIComponent(id) + '/done');
        setTimeout(reload, 400);
      });
      const dl = document.getElementById('actDel');
      if (dl) dl.addEventListener('click', async () => {
        dl.disabled = true; dl.textContent = 'Удаление…';
        try { await delJSON('/api/assignments/' + encodeURIComponent(id)); } catch (err) { console.error(err); }
        location.href = 'index.html';
      });
    } catch (err) {
      host.innerHTML = '<div class="empty error">Не найдено: ' + esc(err.message) + '</div>';
    }
  }

  // ---------- agent terminal page ----------
  async function initAgent() {
    const id = new URLSearchParams(location.search).get('id');
    const term = document.getElementById('terminal');
    const head = document.getElementById('agentHead');
    if (!id) { term.textContent = 'Не указан id задания'; return; }

    let a = null;
    try { a = await getJSON('/api/assignments/' + encodeURIComponent(id)); } catch (_) {}
    if (a) {
      document.title = 'Агент · ' + a.title;
      const tm = document.getElementById('topMeta');
      if (tm) tm.textContent = a.subject + ' · ' + (STATUS_LABEL[a.status] || a.status);
      if (head) head.innerHTML = '<div class="page-head"><b>' + esc(a.title) + '</b></div>' +
        '<div class="mut">' + esc(a.subject) + ' · статус: <b>' + esc(STATUS_LABEL[a.status] || a.status) + '</b>' +
        (a.repo_url ? ' · <a href="' + esc(a.repo_url) + '" target="_blank" rel="noopener">репозиторий ↗</a>' : '') + '</div>';
    }

    // Initial log tail.
    try {
      const r = await getJSON('/api/assignments/' + encodeURIComponent(id) + '/log?tail=800');
      if (r.log) term.textContent = r.log;
    } catch (_) {}
    term.scrollTop = term.scrollHeight;

    // Live stream via SSE.
    let es;
    try {
      es = new EventSource('/api/assignments/' + encodeURIComponent(id) + '/log?stream=1');
      es.onmessage = (ev) => {
        try {
          const d = JSON.parse(ev.data);
          if (d.chunk) {
            term.textContent += d.chunk;
            term.scrollTop = term.scrollHeight;
          }
        } catch (_) {}
      };
      es.onerror = () => { /* EventSource auto-reconnects */ };
    } catch (_) {}

    // Poll status; stop stream + refresh pill when finished.
    let pollCount = 0;
    let pollTimer = null;
    const pollOnce = async () => {
      try {
        const s = await getJSON('/api/assignments/' + encodeURIComponent(id) + '/status');
        const running = s.running;
        const failed = !running && s.job_status === 'failed';
        const badge = document.getElementById('agentState');
        if (badge) {
          badge.textContent = running ? '● агент работает' : (failed ? '✕ ошибка агента' : (s.status === 'done' ? '✓ выполнено' : '○ остановлен'));
          badge.className = 'agent-state ' + (running ? 'st-run' : (failed ? 'st-err' : (s.status === 'done' ? 'st-done' : 'st-idle')));
        }
        if (!running && pollCount++ > 2) {
          if (es) { try { es.close(); } catch (_) {} }
          if (pollTimer) clearInterval(pollTimer);
          if (a && s.status === 'done') setTimeout(() => location.reload(), 1500);
        }
      } catch (_) {}
    };
    // Paint the real state immediately; the first interval tick is 3s away and
    // until then the page would show a stale "остановлен" badge.
    pollOnce();
    pollTimer = setInterval(pollOnce, 3000);
  }

  // ---------- boot ----------
  function initIndex() {
    document.addEventListener('click', (e) => {
      const lv = e.target.closest('[data-lv]');
      if (lv){
        STATE.layout = lv.dataset.lv;
        try { localStorage.setItem('hh_layout', STATE.layout); } catch (_) {}
        render();
        return;
      }
      const b = e.target.closest('[data-v]');
      if (!b) return;
      STATE.active = b.dataset.v;
      render();
    });
    render();
  }

  window.HH = { initDetail, initAgent, initIndex };

  if (document.getElementById('terminal')) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAgent);
    else initAgent();
  } else if (document.getElementById('v')) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initIndex);
    else initIndex();
  }
})();
