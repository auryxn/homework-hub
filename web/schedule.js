/* Study Studio — weekly timetable view (classes from /api/schedule + assignment deadlines). */
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const P2 = (n) => String(n).padStart(2, '0');
  const key = (d) => d.getFullYear() + '-' + P2(d.getMonth() + 1) + '-' + P2(d.getDate());
  const parseDay = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  const monday = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const MONTHS_FULL = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const KIND = { lecture: 'лекция', practice: 'практика', lab: 'лаб', seminar: 'семинар' };

  let anchor = null;           // Monday of the shown week (week mode)
  let monthAnchor = null;      // 1st of the shown month (month mode)
  let mode = 'week';           // 'week' | 'month'
  let HOST = null, DATA = null, REFRESH = null, SCHED = null, WORK = [];
  const firstOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);

  function slug(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  const SHORT = {
    'Soft Engineering': 'Soft Eng', 'OS And Syst Software': 'OS',
    'Multithread Java': 'Multithread', 'Machine Learning': 'ML',
    'Basics of IP Law': 'IP Law', 'Web Dev .NET': 'Web .NET', 'Backend Node.js': 'Node.js'
  };
  function shorten(s) { return SHORT[s] || s; }

  async function render(data, host, refresh) {
    HOST = host; REFRESH = refresh || render;
    if (!anchor) anchor = monday(new Date());
    let sched = { classes: [] };
    try {
      sched = await (await fetch('/api/schedule')).json();
    } catch (_) { /* server without timetable → empty week */ }
    DATA = data || DATA || { assignments: [] };
    SCHED = sched.classes || [];
    try {
      const w = await (await fetch('/api/work')).json();
      WORK = w.shifts || [];
    } catch (_) { WORK = []; }
    paint(SCHED);
  }

  function paint(classes) {
    if (mode === 'month') return paintMonth(classes);
    return paintWeek(classes);
  }

  function switcher() {
    return '<div class="vmode">' +
      '<button data-mode="week" class="' + (mode === 'week' ? 'on' : '') + '">Неделя</button>' +
      '<button data-mode="month" class="' + (mode === 'month' ? 'on' : '') + '">Месяц</button>' +
    '</div>';
  }

  function paintWeek(classes) {
    const now = new Date();
    const days = [...Array(7)].map((_, i) => { const d = new Date(anchor); d.setDate(d.getDate() + i); return d; });
    const from = key(days[0]), to = key(days[6]);
    const inWeek = classes.filter((c) => c.date >= from && c.date <= to);
    const todayK = key(now);

    const total = inWeek.length;
    const next = inWeek.find((c) => new Date(c.end).getTime() >= now.getTime());
    const perSubject = {};
    inWeek.forEach((c) => { perSubject[c.subject] = (perSubject[c.subject] || 0) + 1; });

    const shiftWeek = (WORK || []).filter((x) => x.date >= from && x.date <= to);

    HOST.innerHTML =
      '<div class="wknav">' + switcher() +
        '<button class="btn" data-w="-1" aria-label="Прошлая неделя">←</button>' +
        '<button class="btn" data-w="0">Эта неделя</button>' +
        '<button class="btn" data-w="1" aria-label="Следующая неделя">→</button>' +
        '<span class="mut">' + days[0].getDate() + ' ' + MON[days[0].getMonth()] + ' — ' + days[6].getDate() + ' ' + MON[days[6].getMonth()] + '</span>' +
        '<button class="btn" data-add style="margin-left:auto">＋ Смена работы</button>' +
        '<span class="mut">пар: <b>' + total + '</b>' + (shiftWeek.length ? ' · смен: <b>' + shiftWeek.length + '</b>' : '') + '</span>' +
      '</div>' +
      (next && next.date === todayK
        ? '<div class="ban">Дальше: <b>' + esc(next.subject) + '</b> в ' + esc(String(next.start).slice(11, 16)) +
          (next.room ? ' · ' + esc(next.room) : '') + '</div>'
        : '') +
      '<div class="wk">' +
        days.map((d, i) => {
          const k = key(d), cls = inWeek.filter((c) => c.date === k);
          const shifts = shiftWeek.filter((x) => x.date === k);
          const isToday = k === todayK;
          return '<div class="wkd' + (isToday ? ' now' : '') + '">' +
            '<b>' + WD[i] + ' ' + d.getDate() + (d.getDate() === 1 || i === 0 ? ' ' + MON[d.getMonth()] : '') + '</b>' +
            (cls.length ? cls.map((c) =>
              '<div class="wchip" data-id="' + esc(c.id) + '" style="--c:var(--subj-' + slug(c.subject) + ',var(--acc))" title="' + esc(c.subject + (c.kind ? ' · ' + (KIND[c.kind] || c.kind) : '') + (c.room ? ' · ' + c.room : '')) + '">' +
                '<span class="mut">' + esc(String(c.start).slice(11, 16)) + '–' + esc(String(c.end).slice(11, 16)) + '</span> ' +
                esc(shorten(c.subject)) +
                (c.room ? ' <span class="mut">· ' + esc(c.room) + '</span>' : '') +
                (c.kind ? ' <span class="wkind">' + esc(KIND[c.kind] || c.kind) + '</span>' : '') +
              '</div>').join('') : '<span class="mut wempty">—</span>') +
            shifts.map((x) =>
              '<div class="wshift" data-sid="' + esc(x.id) + '" title="' + esc(['Смена', x.note].filter(Boolean).join(' · ')) + '">' +
                (x.start ? '<span class="mut">' + esc(x.start) + (x.end ? '–' + esc(x.end) : '') + '</span> ' : '') +
                esc(x.note || 'Работа') +
              '</div>').join('') +
          '</div>';
        }).join('') +
      '</div>' +
      (total
        ? '<div class="glegend" style="margin-top:14px">' + Object.keys(perSubject).sort().map((s) =>
            '<span><i style="background:var(--subj-' + slug(s) + ',var(--acc))"></i>' + esc(shorten(s)) + ' · ' + perSubject[s] + '</span>').join('') +
          '</div>'
        : '<div class="empty" style="margin-top:14px">На эту неделю занятий нет. Загрузи расписание: <code>scripts/import_schedule_xlsx.py</code></div>');

    HOST.onclick = (e) => {
      const sh = e.target.closest('.wshift');
      if (sh) { delShift(sh.dataset.sid); return; }
      onClickCommon(e);
    };
  }

  function paintMonth(classes) {
    const now = new Date();
    if (!monthAnchor) monthAnchor = firstOfMonth(now);
    const y = monthAnchor.getFullYear(), mo = monthAnchor.getMonth();
    const first = new Date(y, mo, 1);
    const gridStart = monday(first);
    const cells = [...Array(42)].map((_, i) => { const d = new Date(gridStart); d.setDate(d.getDate() + i); return d; });
    const last = cells[cells.length - 1];
    const from = key(gridStart), to = key(last);
    const inRange = classes.filter((c) => c.date >= from && c.date <= to);
    const shifts = (WORK || []).filter((x) => x.date >= from && x.date <= to);
    const todayK = key(now);

    const perSubject = {};
    inRange.filter((c) => String(c.date).slice(0, 7) === key(monthAnchor).slice(0, 7))
      .forEach((c) => { perSubject[c.subject] = (perSubject[c.subject] || 0) + 1; });
    const monthClasses = inRange.filter((c) => String(c.date).slice(0, 7) === key(monthAnchor).slice(0, 7));

    HOST.innerHTML =
      '<div class="wknav">' + switcher() +
        '<button class="btn" data-m="-1" aria-label="Прошлый месяц">←</button>' +
        '<button class="btn" data-m="0">Этот месяц</button>' +
        '<button class="btn" data-m="1" aria-label="Следующий месяц">→</button>' +
        '<span class="mut">' + MONTHS_FULL[mo] + ' ' + y + '</span>' +
        '<span class="mut" style="margin-left:auto">пар: <b>' + monthClasses.length + '</b>' +
          (shifts.length ? ' · смен: <b>' + shifts.length + '</b>' : '') + '</span>' +
      '</div>' +
      '<div class="mgrid">' +
        WD.map((w) => '<div class="mhead">' + w + '</div>').join('') +
        cells.map((d) => {
          const k = key(d), out = d.getMonth() !== mo;
          const dayCls = monthClasses.filter((c) => c.date === k);
          const sh = shifts.filter((x) => x.date === k);
          const items = [
            ...dayCls.map((c) =>
              '<div class="mcls" style="--c:var(--subj-' + slug(c.subject) + ',var(--acc))" title="' +
                esc(c.subject + (c.kind ? ' · ' + (KIND[c.kind] || c.kind) : '') + (c.room ? ' · ' + c.room : '')) +
                '"><b>' + esc(String(c.start).slice(11, 16)) + '</b> ' + esc(shorten(c.subject)) + '</div>'),
            ...sh.map((x) =>
              '<div class="mshift" data-sid="' + esc(x.id) + '" title="' + esc(['Смена', x.note].filter(Boolean).join(' · ')) + '">' +
                (x.start ? '<b>' + esc(x.start) + '</b> ' : '') + esc(x.note || 'Работа') + '</div>'),
          ];
          return '<div class="mcell' + (out ? ' out' : '') + (k === todayK ? ' now' : '') + '">' +
            '<span class="mnum">' + d.getDate() + '</span>' +
            '<div class="mitems">' + items.join('') + '</div></div>';
        }).join('') +
      '</div>' +
      (monthClasses.length
        ? '<div class="glegend" style="margin-top:14px">' + Object.keys(perSubject).sort().map((s) =>
            '<span><i style="background:var(--subj-' + slug(s) + ',var(--acc))"></i>' + esc(shorten(s)) + ' · ' + perSubject[s] + '</span>').join('') + '</div>'
        : '<div class="empty" style="margin-top:14px">В этом месяце занятий нет.</div>');

    HOST.onclick = onClickCommon;
  }


  // ---------- add a work shift ----------
  function openShiftDialog() {
    const existing = document.getElementById('wdlg');
    if (existing) existing.remove();
    const def = key(new Date(anchor || new Date()));
    const el = document.createElement('div');
    el.id = 'wdlg';
    el.className = 'wdlg-back';
    el.innerHTML =
      '<div class="wdlg" role="dialog" aria-label="Добавить смену">' +
        '<h3>Смена работы</h3>' +
        '<label>Дата<input type="date" id="wd-date" value="' + def + '"></label>' +
        '<div class="wrow">' +
          '<label>С<input type="time" id="wd-start" value="18:00"></label>' +
          '<label>По<input type="time" id="wd-end" value="22:00"></label>' +
        '</div>' +
        '<label>Заметка<input type="text" id="wd-note" placeholder="например: смена в баре"></label>' +
        '<div class="wdlg-actions">' +
          '<button class="btn" data-wclose>Отмена</button>' +
          '<button class="btn primary" data-wsave>Добавить</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(el);
    el.addEventListener('click', async (e) => {
      if (e.target === el || e.target.closest('[data-wclose]')) { el.remove(); return; }
      if (!e.target.closest('[data-wsave]')) return;
      const date = el.querySelector('#wd-date').value;
      if (!date) return;
      const payload = { shifts: [{
        date,
        start: el.querySelector('#wd-start').value || null,
        end: el.querySelector('#wd-end').value || null,
        kind: 'shift',
        note: el.querySelector('#wd-note').value.trim()
      }] };
      try {
        const res = await fetch('/api/work', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const j = await res.json();
        if (!j.ok) throw new Error(j.error || 'failed');
        const w = await (await fetch('/api/work')).json();
        WORK = w.shifts || [];
      } catch (err) {
        alert('Не получилось сохранить смену: ' + err.message);
        return;
      }
      el.remove();
      if (SCHED) paint(SCHED);
    });
    const first = el.querySelector('#wd-date');
    if (first) first.focus();
  }

  async function delShift(id) {
    if (!id) return;
    if (!confirm('Удалить смену?')) return;
    try { await fetch('/api/work/' + encodeURIComponent(id), { method: 'DELETE' }); } catch (_) {}
    WORK = WORK.filter((x) => x.id !== id);
    if (SCHED) paint(SCHED);
  }

  function onClickCommon(e) {
    if (e.target.closest('[data-add]')) { openShiftDialog(); return; }
    const sh = e.target.closest('.mshift');
    if (sh) { delShift(sh.dataset.sid); return; }
    const sw = e.target.closest('[data-mode]');
    if (sw) {
      mode = sw.dataset.mode;
      if (mode === 'month' && !monthAnchor) monthAnchor = firstOfMonth(new Date());
      if (SCHED) paint(SCHED);
      return;
    }
    const mb = e.target.closest('[data-m]');
    if (mb) {
      monthAnchor = mb.dataset.m === '0' ? firstOfMonth(new Date())
        : new Date(monthAnchor.getFullYear(), monthAnchor.getMonth() + Number(mb.dataset.m), 1);
      if (SCHED) paint(SCHED);
      return;
    }
    const b = e.target.closest('[data-w]');
    if (b) {
      anchor = b.dataset.w === '0' ? monday(new Date())
        : new Date(anchor.getTime() + 7 * 864e5 * Number(b.dataset.w));
      if (SCHED) paint(SCHED);
      else if (typeof REFRESH === 'function') REFRESH();
    }
  }

  // Allow other views to push shifts in without a full reload.
  window.HHSchedule = { render, setWork: (list) => { WORK = list || []; if (SCHED) paint(SCHED); } };
})();
