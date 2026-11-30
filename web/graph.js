/* Homework Hub — 3D graph of assignments (no dependencies). Each dot = assignment, linked to its subject. */
(function () {
  'use strict';
  const PAL = { 'soft-engineering': '#0b6e99', 'machine-learning': '#0f7b6c', 'os-and-syst-software': '#d9730d', 'basics-of-ip-law': '#ad1a72', 'multithread-java': '#6940a5' };
  const FB = ['#e03e3e', '#c29343', '#64473a', '#448361', '#9065b0', '#337ea9'];
  const ST = { not_started: 'Не начато', in_progress: 'Выполняется', done: 'Выполнено' };
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const color = (s) => { const k = slug(s); if (PAL[k]) return PAL[k]; let h = 0; for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return FB[h % FB.length]; };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const G = { n: [], l: [], ax: .35, ay: 0, z: 1, on: false, tok: 0, hover: null, drag: null, keep: {} };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function build(items) {
    const mk = (id, o) => Object.assign(G.keep[id] || { x: (Math.random() - .5) * 240, y: (Math.random() - .5) * 240, z: (Math.random() - .5) * 240, vx: 0, vy: 0, vz: 0 }, { id }, o);
    G.n = []; G.l = [];
    const subs = [...new Set(items.map((a) => a.subject || 'Без предмета'))];
    subs.forEach((s) => G.n.push(mk('S:' + s, { s: 1, r: 16, c: color(s), label: s, a: null })));
    items.forEach((a) => {
      const sb = a.subject || 'Без предмета', p = parseFloat(a.points) || 0;
      G.n.push(mk(a.id, { s: 0, r: 5 + Math.min(5, p / 3), c: color(sb), label: a.title, a }));
      G.l.push(['S:' + sb, a.id]);
    });
    G.idx = Object.fromEntries(G.n.map((n) => [n.id, n]));
    G.keep = G.idx;
  }

  function step() {
    const n = G.n;
    for (let i = 0; i < n.length; i++) {
      const a = n[i];
      for (let j = i + 1; j < n.length; j++) {
        const b = n[j];
        let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        const d2 = dx * dx + dy * dy + dz * dz + .1, d = Math.sqrt(d2), k = (a.s && b.s ? 12000 : 1800) / d2 / d;
        dx *= k; dy *= k; dz *= k;
        a.vx += dx; a.vy += dy; a.vz += dz; b.vx -= dx; b.vy -= dy; b.vz -= dz;
      }
      a.vx -= a.x * .003; a.vy -= a.y * .003; a.vz -= a.z * .003;
    }
    G.l.forEach(([p, q]) => {
      const a = G.idx[p], b = G.idx[q];
      let dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const d = Math.hypot(dx, dy, dz) || 1, f = (d - 80) * .02 / d;
      dx *= f; dy *= f; dz *= f;
      a.vx += dx * .3; a.vy += dy * .3; a.vz += dz * .3; b.vx -= dx; b.vy -= dy; b.vz -= dz;
    });
    n.forEach((a) => { a.vx *= .85; a.vy *= .85; a.vz *= .85; a.x += a.vx; a.y += a.vy; a.z += a.vz; });
  }

  function draw() {
    const c = G.cv, x = G.cx, W = c.clientWidth, H = c.clientHeight, r = devicePixelRatio || 1;
    if (c.width !== Math.round(W * r)) { c.width = Math.round(W * r); c.height = Math.round(H * r); }
    x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, W, H);
    const ca = Math.cos(G.ay), sa = Math.sin(G.ay), cb = Math.cos(G.ax), sb = Math.sin(G.ax);
    G.n.forEach((n) => {
      const X = n.x * ca + n.z * sa; let Z = -n.x * sa + n.z * ca;
      const Y = n.y * cb - Z * sb; Z = n.y * sb + Z * cb;
      const f = 500 / (500 + Z) * G.z; n.px = W / 2 + X * f; n.py = H / 2 + Y * f; n.pf = f; n.pz = Z;
    });
    const cs = getComputedStyle(document.documentElement), mu = cs.getPropertyValue('--muted'), fg = cs.getPropertyValue('--text');
    x.lineWidth = 1;
    G.l.forEach(([p, q]) => { const a = G.idx[p], b = G.idx[q]; x.globalAlpha = Math.max(.12, Math.min(.55, .45 * (a.pf + b.pf))); x.strokeStyle = mu; x.beginPath(); x.moveTo(a.px, a.py); x.lineTo(b.px, b.py); x.stroke(); });
    [...G.n].sort((a, b) => b.pz - a.pz).forEach((n) => {
      const rr = n.r * n.pf, a = n.a;
      x.globalAlpha = a && a.status === 'done' ? .35 : Math.max(.55, Math.min(1, n.pf));
      x.beginPath(); x.arc(n.px, n.py, rr, 0, 7); x.fillStyle = n.c; x.fill();
      if (a && a.overdue) { x.lineWidth = 2.5; x.strokeStyle = '#e03e3e'; x.stroke(); }
      else if (a && a.status === 'in_progress') { x.lineWidth = 2.5; x.strokeStyle = '#2383e2'; x.beginPath(); x.arc(n.px, n.py, rr + 3, 0, 7); x.stroke(); }
      if (n === G.hover) { x.lineWidth = 2; x.strokeStyle = fg; x.beginPath(); x.arc(n.px, n.py, rr + 1, 0, 7); x.stroke(); }
      if (n.s) { x.globalAlpha = 1; x.fillStyle = fg; x.font = '600 13px sans-serif'; x.textAlign = 'center'; x.fillText(n.label, n.px, n.py - rr - 7); }
    });
    x.globalAlpha = 1;
  }

  function pick(e) {
    const b = G.cv.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top; let best = null;
    G.n.forEach((n) => { if (Math.hypot(n.px - mx, n.py - my) <= n.r * n.pf + 6 && (!best || n.pz < best.pz)) best = n; });
    return best;
  }

  function stop() { G.on = false; G.tok++; }

  function render(data, host) {
    stop();
    const items = data.assignments || [];
    if (!items.length) { host.innerHTML = '<div class="empty">Заданий пока нет</div>'; return; }
    host.innerHTML = '<div class="gw"><canvas id="cv" aria-label="3D-граф заданий"></canvas><div class="gtip" id="gtip"></div><div class="hint">Тяните — вращать · колесо — масштаб · клик по кружку — открыть задание</div></div>' +
      '<div class="glegend"><span>Большие кружки — предметы, маленькие — задания (размер ~ баллы)</span><span><i style="background:#e03e3e"></i>просрочено</span><span><i style="background:#2383e2"></i>выполняется</span><span>бледные — выполнено</span></div>';
    build(items);
    const c = G.cv = host.querySelector('#cv'), tip = host.querySelector('#gtip'); G.cx = c.getContext('2d');
    const wrap = c.parentElement;
    c.onpointerdown = (e) => { G.drag = { moved: 0, x: e.clientX, y: e.clientY }; c.setPointerCapture(e.pointerId); tip.style.display = 'none'; };
    c.onpointermove = (e) => {
      if (G.drag) {
        const dx = e.clientX - G.drag.x, dy = e.clientY - G.drag.y;
        G.drag.moved += Math.abs(dx) + Math.abs(dy); G.drag.x = e.clientX; G.drag.y = e.clientY;
        G.ay += dx * .008; G.ax = Math.max(-1.5, Math.min(1.5, G.ax + dy * .008));
      } else {
        const n = G.hover = pick(e); c.style.cursor = n ? 'pointer' : 'grab';
        if (n) {
          const b = wrap.getBoundingClientRect(), a = n.a;
          tip.innerHTML = a ? '<b>' + esc(a.title) + '</b><br><span class="muted">' + esc(a.overdue ? 'Просрочено' : ST[a.status] || a.status) + (a.due ? ' · до ' + esc(new Date(a.due).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })) : '') + (a.points != null ? ' · ' + esc(a.points) + ' б.' : '') + '</span>' : '<b>' + esc(n.label) + '</b>';
          tip.style.display = 'block'; tip.style.left = Math.min(e.clientX - b.left + 14, b.width - 290) + 'px'; tip.style.top = (e.clientY - b.top + 14) + 'px';
        } else tip.style.display = 'none';
      }
    };
    c.onpointerup = (e) => { if (G.drag && G.drag.moved < 5) { const n = pick(e); if (n && n.a) location.href = 'assignment.html?id=' + encodeURIComponent(n.a.id); } G.drag = null; };
    c.onpointerleave = () => { G.hover = null; tip.style.display = 'none'; };
    c.onwheel = (e) => { e.preventDefault(); G.z = Math.max(.4, Math.min(3, G.z * (e.deltaY < 0 ? 1.1 : .9))); };
    for (let i = 0; i < 150; i++) step();
    G.on = true; const my = ++G.tok;
    (function loop() { if (!G.on || my !== G.tok) return; step(); if (!G.drag && !still) G.ay += .003; draw(); requestAnimationFrame(loop); })();
  }

  window.HHGraph = { render, stop, color };
})();
