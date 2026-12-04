(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  // ---------- state (embedded in the page, republished by the owner) ----------
  const DEFAULT = { whatsapp: '', prices: { exterior: 50, interior: 50, integral: 75 }, firstArrival: '09:00', perDay: 4, travel: 5, materials: { exterior: [], interior: [], integral: [] }, booked: [] };
  let state = DEFAULT;
  try { state = Object.assign({}, DEFAULT, JSON.parse($('#lustre-state').textContent)); } catch (e) { /* keep defaults */ }
  const SKELETON_STYLE = (() => { const s = document.head && document.head.querySelector('style'); return s ? s.textContent : ''; })();

  const SERVICES = {
    exterior: { name: 'Exterior', minutes: 120 },
    interior: { name: 'Interior', minutes: 120 },
    integral: { name: 'Integral', minutes: 180 },
  };
  // Each booking takes 3 hours: 30 min to get there, 2 h of detailing, 30 min to get back.
  const SLOT_GAP = 180;
  const ALLOWED_MINUTES = ['00', '15', '30'];
  const DAY_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const DAY_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const HORIZON = 14;

  const pad = (n) => String(n).padStart(2, '0');
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const longDate = (s) => { const d = parseDate(s); return `${DAY_LONG[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`; };
  const euro = (n) => `${Math.round(Number(n) || 0)} €`;
  // Importes con céntimos cuando los tienen (4,75 €); los enteros siguen como 5 €
  const euroC = (n) => { const x = Math.round((Number(n) || 0) * 100) / 100; return Number.isInteger(x) ? `${x} €` : `${x.toFixed(2).replace('.', ',')} €`; };
  const addMinutes = (hhmm, mins) => { const [h, m] = hhmm.split(':').map(Number); const t = h * 60 + m + mins; return `${pad(Math.floor(t / 60) % 24)}:${pad(t % 60)}`; };

  function upcomingDays(n) {
    const out = []; const base = new Date(); base.setHours(0, 0, 0, 0);
    for (let i = 1; i <= n; i++) { const d = new Date(base); d.setDate(base.getDate() + i); out.push(isoDate(d)); }
    return out;
  }
  function normaliseArrival(t) {
    const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return '09:00';
    const h = Math.min(23, Number(m[1]));
    const mm = Number(m[2]);
    const snapped = mm >= 30 ? '30' : mm >= 15 ? '15' : '00';
    return `${pad(h)}:${snapped}`;
  }
  function arrivals() {
    // Horas fijas de llegada (9:00, 15:00 y 18:00) cuando están definidas
    if (Array.isArray(state.slots) && state.slots.length) return state.slots.slice();
    const first = normaliseArrival(state.firstArrival);
    const n = Math.max(1, Math.min(5, Number(state.perDay) || 1));
    const [h, m] = first.split(':').map(Number);
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = h * 60 + m + i * SLOT_GAP;
      if (t + 120 > 24 * 60) break; // the detailing has to end the same day
      out.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
    }
    return out.filter((x) => ALLOWED_MINUTES.includes(x.slice(3)));
  }
  // Bloques: el integral ocupa 4 horas contando desplazamiento; exterior e interior, 3.
  // Una reserva se guarda como "2026-12-04T15:00" o "2026-12-04T15:00|integral".
  const BLOCK = { integral: 240, exterior: 180, interior: 180 };
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  function bookingsOn(date) {
    return (state.booked || []).filter((b) => b.slice(0, 10) === date).map((b) => {
      const [dt, svc] = b.split('|'); const t = dt.slice(11, 16);
      return { start: toMin(t), end: toMin(t) + (BLOCK[svc] || 180) };
    });
  }
  function slotsFor(date, svc) {
    const service = svc || sel.service;
    const books = bookingsOn(date);
    return arrivals().map((t) => {
      const start = toMin(t), end = start + (BLOCK[service] || 180);
      // ocupada si se solapa con cualquier reserva de ese día
      const taken = books.some((b) => start < b.end && b.start < end);
      return { time: t, taken };
    });
  }
  const freeSlots = (date, svc) => slotsFor(date, svc).filter((s) => !s.taken);

  // ---------- booking card ----------
  const form = $('#reserva');
  const sel = { service: 'integral', date: '', time: '' };
  const daysEl = $('[data-days]');
  const timesEl = $('[data-times]');

  function price() { return state.prices[sel.service] || 0; }

  function renderPrices() {
    $('[data-price]').textContent = euro(price());
    $$('[data-svc-price]').forEach((el) => { el.textContent = euro(state.prices[el.dataset.svcPrice]); });
    $('[data-dock-service]').textContent = SERVICES[sel.service].name;
    $('[data-dock-price]').textContent = euro(price());
    $('[data-finish]').textContent = sel.time ? `Terminamos hacia las ${addMinutes(sel.time, SERVICES[sel.service].minutes)}` : '';
  }

  function renderDays() {
    daysEl.textContent = '';
    upcomingDays(HORIZON).forEach((date, i) => {
      const d = parseDate(date);
      const open = freeSlots(date).length > 0;
      const id = `day-${date}`;
      const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'day', id, value: date, disabled: !open, checked: sel.date === date });
      const label = document.createElement('label');
      label.htmlFor = id;
      label.setAttribute('aria-label', `${longDate(date)}${open ? '' : ', sin horas libres'}`);
      const small = document.createElement('small'); small.textContent = DAY_SHORT[d.getDay()];
      const b = document.createElement('b'); b.textContent = d.getDate();
      label.append(small, b);
      daysEl.append(input, label);
    });
    if (!sel.date) { const first = upcomingDays(HORIZON).find((dt) => freeSlots(dt).length); if (first) { sel.date = first; const r = $(`#day-${first}`); if (r) r.checked = true; } }
  }

  function renderTimes() {
    timesEl.textContent = '';
    if (!sel.date) { const p = document.createElement('p'); p.className = 'times__empty'; p.textContent = 'No quedan horas libres en las dos próximas semanas.'; timesEl.append(p); return; }
    const slots = slotsFor(sel.date);
    if (!slots.some((s) => !s.taken)) { sel.time = ''; }
    slots.forEach((s) => {
      const id = `time-${s.time.replace(':', '')}`;
      const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'time', id, value: s.time, disabled: s.taken, checked: sel.time === s.time });
      const label = document.createElement('label'); label.htmlFor = id; label.textContent = s.time;
      if (s.taken) label.setAttribute('aria-label', `${s.time}, reservada`);
      timesEl.append(input, label);
    });
  }

  function setService(svc) {
    if (!SERVICES[svc]) return;
    sel.service = svc;
    const r = $(`#svc-${svc}`); if (r) r.checked = true;
    if (sel.date && sel.time && !freeSlots(sel.date).some((s) => s.time === sel.time)) sel.time = '';
    renderDays(); renderTimes(); renderTimetable(); renderPrices();
  }
  function setSlot(date, time) {
    sel.date = date; sel.time = time;
    renderDays(); renderTimes(); renderPrices();
  }

  form.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'service') setService(t.value);
    if (t.name === 'day') { sel.date = t.value; sel.time = ''; renderTimes(); renderPrices(); }
    if (t.name === 'time') { sel.time = t.value; renderPrices(); }
  });

  // steps
  const steps = $$('.step', form);
  const stepMarks = $$('.card__steps li', form);
  const help = $('[data-help]', form);
  function go(n) {
    steps.forEach((s) => { s.hidden = s.dataset.step !== String(n); });
    stepMarks.forEach((li, i) => { if (i === n - 1) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
    const first = $(`.step[data-step="${n}"] input:not([type=radio]), .step[data-step="${n}"] button`, form);
    if (n === 3) buildSummary();
    if (first) first.focus({ preventScroll: true });
  }
  function validateStep(n) {
    if (n === 1) {
      if (!sel.date || !sel.time) { $('[data-finish]').textContent = 'Elige día y hora para continuar.'; return false; }
      return true;
    }
    if (n === 2) {
      const fields = ['car', 'address', 'postcode', 'name', 'phone'].map((id) => $(`#${id}`));
      let firstBad = null;
      fields.forEach((f) => {
        f.value = f.value.trim();
        let ok = f.checkValidity() && f.value.length > 1;
        if (f.id === 'phone') ok = ok && f.value.replace(/\D/g, '').length >= 9;
        f.toggleAttribute('aria-invalid', !ok);
        if (!ok && !firstBad) firstBad = f;
      });
      if (firstBad) {
        const msgs = { car: 'Escribe la marca y el modelo del coche.', address: 'Escribe la calle y el número donde está el coche.', postcode: 'El código postal de Madrid tiene cinco cifras y empieza por 28.', name: 'Escribe tu nombre.', phone: 'Escribe un teléfono de al menos nueve cifras.' };
        help.dataset.tone = 'error'; help.textContent = msgs[firstBad.id]; firstBad.setAttribute('aria-describedby', 'help-msg'); firstBad.focus();
        return false;
      }
      help.textContent = ''; delete help.dataset.tone;
      return true;
    }
    return true;
  }
  help.id = 'help-msg';
  $$('[data-next]', form).forEach((b) => b.addEventListener('click', () => {
    const to = Number(b.dataset.next);
    const from = Number(b.closest('.step').dataset.step);
    if (to > from && !validateStep(from)) return;
    go(to);
  }));

  // summary and message
  function message() {
    const v = (id) => $(`#${id}`).value.trim();
    return [
      'Hola, quiero reservar en Noir Detailing:',
      '',
      `Servicio: ${SERVICES[sel.service].name}, ${euro(price())}`,
      `Día: ${longDate(sel.date)}, llegada a las ${sel.time}`,
      `Coche: ${v('car')}`,
      `Dirección: ${v('address')}, ${v('postcode')}`,
      `Lugar: ${v('place')}`,
      `Nombre: ${v('name')}`,
      `Teléfono: ${v('phone')}`,
      '',
      '*POR FAVOR, ESPERE A QUE SU RESERVA SEA CONFIRMADA*',
    ].join('\n');
  }
  const sendBtn = $('[data-send]', form);
  const sendHelp = $('[data-send-help]', form);
  function buildSummary() {
    const dl = $('[data-summary]', form); dl.textContent = '';
    const v = (id) => $(`#${id}`).value.trim();
    [['Servicio', SERVICES[sel.service].name], ['Precio', euro(price())], ['Cuándo', `${longDate(sel.date)}, ${sel.time}`], ['Coche', v('car')], ['Dónde', `${v('address')}, ${v('postcode')}`], ['Lugar', v('place')], ['A nombre de', `${v('name')}, ${v('phone')}`]]
      .forEach(([k, val]) => { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = val; dl.append(dt, dd); });
    const num = String(state.whatsapp || '').replace(/\D/g, '');
    if (num.length >= 9) {
      sendBtn.href = `https://wa.me/${num}?text=${encodeURIComponent(message())}`;
      sendBtn.removeAttribute('aria-disabled');
      sendHelp.textContent = 'Se abre WhatsApp con el mensaje escrito. La hora queda confirmada cuando te respondamos.';
    } else {
      sendBtn.href = '#reserva';
      sendBtn.setAttribute('aria-disabled', 'true');
      sendHelp.textContent = 'Nada se ha enviado: la reserva todavía no está conectada a un WhatsApp. Puedes copiar el mensaje.';
    }
  }
  sendBtn.addEventListener('click', (e) => { if (sendBtn.getAttribute('aria-disabled') === 'true') e.preventDefault(); });
  $('[data-copy]', form).addEventListener('click', () => {
    const text = message();
    const fallback = () => {
      const ta = document.createElement('textarea'); ta.value = text; ta.className = 'line'; ta.rows = 8; ta.readOnly = true; ta.setAttribute('aria-label', 'Mensaje de reserva');
      const old = $('textarea', form); if (old) old.remove();
      $('[data-copy]', form).after(ta); ta.focus(); ta.select();
      sendHelp.textContent = 'Selecciona el texto y cópialo.';
    };
    try {
      navigator.clipboard.writeText(text).then(() => { sendHelp.textContent = 'Mensaje copiado.'; }, fallback);
    } catch (err) { fallback(); }
  });

  // ---------- services as strips ----------
  const tabs = $$('.strip');
  function selectTab(tab, focus) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
      $(`#${t.getAttribute('aria-controls')}`).hidden = !on;
    });
    if (focus) tab.focus();
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => selectTab(t));
    t.addEventListener('keydown', (e) => {
      const k = e.key; let j = null;
      if (k === 'ArrowRight' || k === 'ArrowDown') j = (i + 1) % tabs.length;
      if (k === 'ArrowLeft' || k === 'ArrowUp') j = (i - 1 + tabs.length) % tabs.length;
      if (k === 'Home') j = 0; if (k === 'End') j = tabs.length - 1;
      if (j !== null) { e.preventDefault(); selectTab(tabs[j], true); }
    });
  });

  function focusBooking() {
    go(1);
    form.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    const target = $('input[name="time"]:checked', form) || $('input[name="day"]:checked', form) || $('input[name="service"]:checked', form);
    if (target) target.focus({ preventScroll: true });
  }
  $$('[data-pick]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); setService(a.dataset.pick); focusBooking(); }));
  $$('[data-focus-booking]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); focusBooking(); }));
  // Servicios, Horario e inicio: deslizar igual que Reservar
  $$('a[href="#servicios"], a[href="#horario"], a.wordmark[href="#main"]').forEach((a) => a.addEventListener('click', (e) => {
    const el = document.querySelector(a.getAttribute('href'));
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    history.replaceState(null, '', a.getAttribute('href'));
  }));

  // ---------- timetable ----------
  function renderTimetable() {
    const body = $('[data-timetable]'); body.textContent = '';
    upcomingDays(7).forEach((date) => {
      const tr = document.createElement('tr');
      const th = document.createElement('td'); th.textContent = longDate(date).replace(/ de \S+$/, '');
      const td = document.createElement('td');
      const free = freeSlots(date);
      if (!free.length) { tr.className = 'is-closed'; td.textContent = 'Completo'; }
      else {
        const list = document.createElement('div'); list.className = 'slot-list';
        free.forEach((s) => {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'slot'; b.textContent = s.time;
          b.setAttribute('aria-label', `Reservar el ${longDate(date)} a las ${s.time}`);
          b.addEventListener('click', () => { setSlot(date, s.time); focusBooking(); });
          list.append(b);
        });
        td.append(list);
      }
      tr.append(th, td); body.append(tr);
    });
  }

  // ---------- price breakdown ----------
  const costTabs = $$('[data-cost]');
  let costSvc = 'integral';
  function breakdown(svc) {
    const items = (state.materials && state.materials[svc]) || [];
    // Mientras no haya importe por producto, se mantiene el total de producto guardado
    const priced = items.some(([, v]) => v !== null && v !== undefined && v !== '');
    const travel = Number(state.travel) || 0;
    const total = Number(state.prices[svc]) || 0;
    const hours = SERVICES[svc].minutes / 60;
    const rate = Number(state.laborRate) || 10;
    const labor = hours * rate;
    // Mano de obra fija (horas × 10 €/h); mientras no haya importe por producto, producto es lo que queda del precio
    const product = priced ? items.reduce((s, [, v]) => s + (Number(v) || 0), 0) : Math.max(0, total - travel - labor);
    return { items, product, travel, labor, hours, rate, total };
  }
  // Móvil: si algún nombre no cabe en una línea, la letra de la tabla baja un poco hasta que quepa (sin puntos suspensivos)
  function fitLedger() {
    const table = $('.ledger'); if (!table) return;
    table.style.fontSize = '';
    if (!matchMedia('(max-width: 40rem)').matches) return;
    const cells = () => $$('[data-cost-rows] td:first-child');
    let size = parseFloat(getComputedStyle(cells()[0] || table).fontSize) || 13;
    let guard = 0;
    while (cells().some((td) => td.scrollWidth > td.clientWidth + 0.5) && size > 9 && guard++ < 40) {
      size -= 0.25; $$('[data-cost-rows] td').forEach((td) => { td.style.fontSize = size + 'px'; });
    }
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitLedger());
  window.addEventListener('resize', () => { $$('[data-cost-rows] td').forEach((td) => { td.style.fontSize = ''; }); fitLedger(); });
  function renderCosts() {
    const rows = $('[data-cost-rows]'); if (!rows) return;
    const b = breakdown(costSvc);
    rows.textContent = '';
    const add = (label, value, cls) => {
      const tr = document.createElement('tr'); if (cls) tr.className = cls;
      const a = document.createElement('td'); a.textContent = label;
      const v = document.createElement('td'); v.className = 'num'; v.textContent = (value === null || value === undefined || value === '') ? '—' : euroC(value);
      tr.append(a, v); rows.append(tr);
    };
    b.items.forEach(([label, value]) => add(label, value));
    add('Desplazamiento', b.travel);
    add('Mano de obra', b.labor);
    fitLedger();
    $('[data-cost-total]').textContent = euro(b.total);
    $('[data-cost-sum="product"]').textContent = euro(b.product);
    $('[data-cost-sum="travel"]').textContent = euro(b.travel);
    $('[data-cost-sum="labor"]').textContent = euro(b.labor);
  }
  function selectCost(tab, focus) {
    costTabs.forEach((t) => { const on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; });
    costSvc = tab.dataset.cost;
    $('#cost-panel').setAttribute('aria-labelledby', tab.id);
    renderCosts();
    if (focus) tab.focus();
  }
  costTabs.forEach((t, i) => {
    t.addEventListener('click', () => selectCost(t));
    t.addEventListener('keydown', (e) => {
      let j = null;
      if (e.key === 'ArrowRight') j = (i + 1) % costTabs.length;
      if (e.key === 'ArrowLeft') j = (i - 1 + costTabs.length) % costTabs.length;
      if (e.key === 'Home') j = 0; if (e.key === 'End') j = costTabs.length - 1;
      if (j !== null) { e.preventDefault(); selectCost(costTabs[j], true); }
    });
  });

  // ---------- sticky dock ----------
  const dock = $('[data-dock]');
  if (dock && 'IntersectionObserver' in window) {
    dock.hidden = false; dock.classList.add('is-away');
    const seen = new Map();
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => seen.set(e.target, e.isIntersecting));
      const anyVisible = Array.from(seen.values()).some(Boolean);
      dock.classList.toggle('is-away', anyVisible);
    });
    [$('.hero'), $('.foot')].forEach((el) => el && io.observe(el));
  }

  // ---------- the air (WebGL field, still when asked or off screen) ----------
  (function air() {
    const canvas = $('.air__field'); const toggle = $('[data-air-toggle]');
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { premultipliedAlpha: false, antialias: false });
    if (!gl) return;
    const css = getComputedStyle(document.documentElement);
    const toRGB = (v) => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = v; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0] / 255, d[1] / 255, d[2] / 255]; };
    const paper = toRGB(css.getPropertyValue('--color-paper').trim());
    const veil = toRGB(css.getPropertyValue('--card-lit').trim());
    const amber = toRGB(css.getPropertyValue('--color-paper-3').trim());
    const vs = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
    const fs = `precision mediump float;uniform vec2 r;uniform float t;uniform vec2 m;uniform vec3 c0;uniform vec3 c1;uniform vec3 c2;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p*=2.02;a*=.5;}return v;}
void main(){vec2 uv=gl_FragCoord.xy/r;vec2 p=uv*vec2(r.x/r.y,1.)*2.2;p.y-=t*.035;
vec2 q=vec2(fbm(p+t*.02),fbm(p+vec2(5.2,1.3)));vec2 w=vec2(fbm(p+3.*q+vec2(1.7,9.2)),fbm(p+3.*q+vec2(8.3,2.8)));
float d=distance(uv,m);float part=smoothstep(.0,.25,d);float f=fbm(p+4.*w)*mix(.55,1.,part);
vec3 col=mix(c0,c1,smoothstep(.35,.75,f));col=mix(col,c2,smoothstep(.55,.95,q.x)*.55);gl_FragColor=vec4(col,1.);}`;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (k) => gl.getUniformLocation(prog, k);
    gl.uniform3fv(U('c0'), paper); gl.uniform3fv(U('c1'), veil); gl.uniform3fv(U('c2'), amber);
    const mouse = [-1, -1]; let tm = 0, last = performance.now(), raf = 0;
    const st = { seen: true, held: matchMedia('(prefers-reduced-motion: reduce)').matches, hidden: false };
    function size() { const b = canvas.getBoundingClientRect(); canvas.width = Math.max(1, Math.round(b.width / 2)); canvas.height = Math.max(1, Math.round(b.height / 2)); gl.viewport(0, 0, canvas.width, canvas.height); gl.uniform2f(U('r'), canvas.width, canvas.height); }
    function draw() { gl.uniform1f(U('t'), tm); gl.uniform2f(U('m'), mouse[0], mouse[1]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    function frame(now) { tm += Math.min(64, now - last) / 1000; last = now; draw(); raf = requestAnimationFrame(frame); }
    function sync() {
      const run = st.seen && !st.held && !st.hidden;
      cancelAnimationFrame(raf);
      if (run) { last = performance.now(); raf = requestAnimationFrame(frame); } else draw();
      if (toggle) toggle.textContent = st.held ? 'Mover el fondo' : 'Detener el fondo';
    }
    size(); draw();
    if (toggle && !matchMedia('(prefers-reduced-motion: reduce)').matches) { toggle.hidden = false; toggle.addEventListener('click', () => { st.held = !st.held; sync(); }); }
    addEventListener('resize', () => { size(); draw(); }, { passive: true });
    canvas.parentElement.addEventListener('pointermove', (e) => { const b = canvas.getBoundingClientRect(); mouse[0] = (e.clientX - b.left) / b.width; mouse[1] = 1 - (e.clientY - b.top) / b.height; }, { passive: true });
    document.addEventListener('visibilitychange', () => { st.hidden = document.hidden; sync(); });
    new IntersectionObserver(([e]) => { st.seen = e.isIntersecting; sync(); }).observe(canvas);
  })();

  // ---------- owner panel (only for people who can publish the page) ----------
  const panel = $('[data-panel]');
  const openBtn = $('[data-owner-open]');
  const bookedWrap = $('[data-booked-list]');
  const panelHelp = $('[data-panel-help]');
  const firstSel = $('[data-first-select]');
  const perDaySel = $('#p-perday');
  const preview = $('[data-arrivals-preview]');
  const PRICE_KEYS = ['exterior', 'interior', 'integral'];
  function previewArrivals() {
    const keep = { firstArrival: state.firstArrival, perDay: state.perDay };
    state.firstArrival = firstSel.value; state.perDay = Number(perDaySel.value);
    const list = arrivals();
    Object.assign(state, keep);
    preview.textContent = `Llegadas todos los días: ${list.join(', ')}.`;
  }
  if (firstSel) {
    for (let h = 6; h <= 14; h++) ALLOWED_MINUTES.forEach((m) => { const o = document.createElement('option'); o.value = o.textContent = `${pad(h)}:${m}`; firstSel.append(o); });
    firstSel.addEventListener('change', previewArrivals); perDaySel.addEventListener('change', previewArrivals);
  }
  // gallery: drafted in the panel, saved with the rest of the page
  let galleryDraft = [];
  const galleryList = $('[data-gallery-list]');
  const galleryHelp = $('[data-gallery-help]');
  function renderGalleryAdmin() {
    galleryList.textContent = '';
    galleryDraft.forEach((g, i) => {
      const row = document.createElement('div'); row.className = 'gallery-admin__row';
      const img = Object.assign(document.createElement('img'), { src: g.img, alt: '', width: 64, height: 48 });
      const txt = document.createElement('span'); txt.textContent = `${g.car || 'Sin modelo'}${g.name ? ', ' + g.name : ''}`;
      const del = Object.assign(document.createElement('button'), { type: 'button', className: 'link link--btn', textContent: 'Quitar' });
      del.setAttribute('aria-label', `Quitar la foto de ${g.car || 'este coche'}`);
      del.addEventListener('click', () => { galleryDraft.splice(i, 1); renderGalleryAdmin(); galleryHelp.textContent = 'Quitada. Guarda y publica para aplicarlo.'; });
      const info = document.createElement('div'); info.className = 'gallery-admin__info'; info.append(txt);
      const z = coverZoom(g);
      const mk = (label, min, max, step, val, key) => {
        const l = document.createElement('label'); l.className = 'gallery-admin__range';
        const s = document.createElement('span'); s.textContent = label;
        const r = Object.assign(document.createElement('input'), { type: 'range', min, max, step, value: val });
        r.addEventListener('input', () => { g[key] = +r.value; galleryDraft[i][key] = +r.value; const zz = coverZoom(g); img.style.transform = `scale(${zz.zoom})`; img.style.transformOrigin = `50% ${zz.fy}%`; galleryHelp.textContent = 'Portada ajustada. Guarda y publica para aplicarlo.'; });
        l.append(s, r); return l;
      };
      if (!g.sample) info.append(mk('Acercar portada', 1, 2.6, 0.05, z.zoom, 'zoom'), mk('Subir o bajar', 0, 100, 1, z.fy, 'fy'));
      img.style.transform = `scale(${z.zoom})`; img.style.transformOrigin = `50% ${z.fy}%`;
      const thumb = document.createElement('div'); thumb.className = 'gallery-admin__thumb'; thumb.append(img);
      row.append(thumb, info, del); galleryList.append(row);
    });
  }
  async function shrinkImage(file) {
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
      const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise((res) => c.toBlob((b) => res(b || file), 'image/jpeg', 0.88));
    } catch (e) { return file; }
  }
  const galleryAdd = $('[data-gallery-add]');
  if (galleryAdd) galleryAdd.addEventListener('click', async () => {
    const files = Array.from($('#g-photo').files || []);
    const comment = $('#g-comment').value.trim();
    if (!files.length) { galleryHelp.textContent = 'Elige una o varias fotos del coche. La primera será la portada.'; return; }
    if (!comment) { galleryHelp.textContent = 'Escribe el comentario del cliente.'; $('#g-comment').focus(); return; }
    const assets = await window.claude?.use?.('assets');
    if (!assets) { galleryHelp.textContent = 'Esta cuenta no puede subir fotos a la página.'; return; }
    galleryAdd.disabled = true; galleryAdd.setAttribute('aria-busy', 'true');
    try {
      const urls = [], ids = [];
      for (let k = 0; k < files.length; k++) {
        galleryHelp.textContent = `Subiendo foto ${k + 1} de ${files.length}...`;
        const up = await assets.upload(await shrinkImage(files[k]));
        urls.push(up.url); ids.push(up.id);
      }
      galleryDraft.push({ img: urls[0], photos: urls, ids, car: $('#g-car').value.trim(), name: $('#g-name').value.trim(), comment });
      ['#g-photo', '#g-car', '#g-name', '#g-comment'].forEach((s) => { $(s).value = ''; });
      renderGalleryAdmin();
      galleryHelp.textContent = 'Añadida. Guarda y publica para que la vean tus clientes.';
    } catch (err) { galleryHelp.textContent = 'No se pudo subir la foto. Prueba con otra o en un minuto.'; }
    finally { galleryAdd.disabled = false; galleryAdd.removeAttribute('aria-busy'); }
  });

  function fillPanel() {
    galleryDraft = (state.gallery || []).map((g) => Object.assign({}, g));
    renderGalleryAdmin(); galleryHelp.textContent = '';
    $('#p-whatsapp').value = state.whatsapp || '';
    PRICE_KEYS.forEach((k) => { $(`#p-${k}`).value = state.prices[k]; });
    firstSel.value = normaliseArrival(state.firstArrival);
    perDaySel.value = String(state.perDay || 4);
    previewArrivals();
    bookedWrap.textContent = '';
    upcomingDays(HORIZON).forEach((date) => slotsFor(date).forEach((s) => {
      const label = document.createElement('label');
      const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: s.taken, value: `${date}T${s.time}` });
      const span = document.createElement('span'); span.textContent = `${longDate(date).replace(/ de \S+$/, '')}, ${s.time}`;
      label.append(cb, span); bookedWrap.append(label);
    }));
  }
  function readPanel() {
    const next = JSON.parse(JSON.stringify(state));
    next.whatsapp = $('#p-whatsapp').value.replace(/\D/g, '');
    PRICE_KEYS.forEach((k) => { const v = Number($(`#p-${k}`).value); if (Number.isFinite(v) && v >= 0) next.prices[k] = Math.round(v); });
    next.firstArrival = normaliseArrival(firstSel.value);
    next.perDay = Math.max(1, Math.min(5, Number(perDaySel.value) || 4));
    delete next.week;
    const today = isoDate(new Date());
    const keep = state.booked.filter((b) => b.slice(0, 10) > today && !$$('input[type=checkbox]', bookedWrap).some((cb) => cb.value === b));
    next.booked = keep.concat($$('input[type=checkbox]:checked', bookedWrap).map((cb) => cb.value));
    next.gallery = galleryDraft.map((g) => ({ img: g.img, photos: g.photos, id: g.id, ids: g.ids, car: g.car, name: g.name, comment: g.comment, zoom: Number.isFinite(+g.zoom) ? +g.zoom : undefined, fy: Number.isFinite(+g.fy) ? +g.fy : undefined, sample: g.sample || undefined, credit: g.credit || undefined }));
    return next;
  }
  async function publish(next) {
    const art = await window.claude?.use?.('artifact');
    if (!art) throw new Error('unavailable');
    const res = await fetch('shell.txt', { cache: 'no-store' });
    if (!res.ok) throw new Error('shell');
    const shell = await res.text();
    const json = JSON.stringify(next).replace(/</g, '\\u003c');
    const page = shell.replace('__LUSTRE_STATE__', () => json);
    const head = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>' + SKELETON_STYLE + '</style></head><body>';
    await art.publish(head + page + '</body></html>');
  }
  if (panel && openBtn && window.claude && typeof window.claude.use === 'function') {
    window.claude.use('user').then(async (user) => {
      const can = user ? await user.canEdit() : false;
      if (!can) return;
      openBtn.hidden = false;
      isEditor = true; renderGallery();
      openBtn.addEventListener('click', () => { fillPanel(); panelHelp.textContent = ''; panel.showModal(); });
      $('[data-panel-save]').addEventListener('click', async (e) => {
        const btn = e.currentTarget; btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
        panelHelp.textContent = 'Publicando...';
        try { await publish(readPanel()); panelHelp.textContent = 'Publicado. La página se recarga con los cambios.'; }
        catch (err) {
          const code = err && err.code;
          panelHelp.textContent = code === 'conflict' ? 'Otra persona publicó a la vez. La página se recarga; vuelve a guardar.' : (code === 'not_writer' || code === 'not_granted') ? 'Esta cuenta no puede publicar la página.' : 'No se pudo publicar. Prueba otra vez en un minuto.';
        } finally { btn.removeAttribute('aria-busy'); btn.disabled = false; }
      });
    }).catch(() => {});
  }

  // ---------- gallery of finished cars ----------
  var isEditor = false;
  // the client's own photos are usually taken from further away than the sample shots, so their cover is brought closer by default
  function coverZoom(g) {
    const zoom = Number.isFinite(+g.zoom) && +g.zoom > 0 ? +g.zoom : (g.sample ? 1 : 1.6);
    const fy = Number.isFinite(+g.fy) ? Math.min(100, Math.max(0, +g.fy)) : (g.sample ? 50 : 62);
    return { zoom, fy };
  }
  // Nombre y coche en una sola línea: si no cabe, la letra baja un poco hasta que quepa entero
  function fitWho() {
    $$('.shot__who').forEach((w) => {
      w.style.fontSize = '';
      let size = parseFloat(getComputedStyle(w).fontSize) || 12; let guard = 0;
      while (w.scrollWidth > w.clientWidth + 0.5 && size > 8 && guard++ < 60) { size -= 0.25; w.style.fontSize = size + 'px'; }
    });
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitWho());
  window.addEventListener('resize', fitWho);
  function renderGallery() {
    const sec = $('[data-gallery]'); const grid = $('[data-gallery-grid]');
    if (!sec || !grid) return;
    const items = (state.gallery || []).filter((g) => g && g.img);
    grid.textContent = '';
    if (!items.length && !isEditor) { sec.hidden = true; return; }
    sec.hidden = false;
    galleryItems = items;
    const nav = $('.gallery__nav'); if (nav) nav.hidden = items.length < 4;
    items.forEach((g, idx) => {
      const fig = document.createElement('figure'); fig.className = 'shot';
      const img = Object.assign(document.createElement('img'), { src: g.img, alt: g.car ? `${g.car} después del detallado` : 'Coche después del detallado', loading: 'lazy', width: 1200, height: 1500 });
      const cap = document.createElement('figcaption'); cap.className = 'shot__cap';
      const q = document.createElement('blockquote'); q.className = 'shot__quote'; q.textContent = g.comment || '';
      const who = document.createElement('p'); who.className = 'shot__who';
      who.textContent = [g.name, g.car].filter(Boolean).join(', ');
      const z = coverZoom(g); img.style.transform = `scale(${z.zoom})`; img.style.transformOrigin = `50% ${z.fy}%`;
      cap.append(q, who); fig.append(img, cap);
      if (g.sample) { const tag = document.createElement('span'); tag.className = 'shot__tag'; tag.textContent = 'Ejemplo'; fig.append(tag); }
      const open = document.createElement('button'); open.type = 'button'; open.className = 'shot__open';
      open.setAttribute('aria-label', `Ver a pantalla completa: ${g.car || 'foto del coche'}`);
      open.addEventListener('click', () => openLightbox(idx, fig));
      fig.append(open);
      grid.append(fig);
    });
    requestAnimationFrame(fitWho);
    const credits = $('[data-credits]');
    if (credits) {
      const list = items.filter((g) => g.credit).map((g) => g.credit);
      credits.hidden = !list.length;
      credits.textContent = list.length ? `Fotos de ejemplo: ${list.join('; ')}. Wikimedia Commons.` : '';
    }
    if (isEditor) {
      for (let i = items.length; i < 3; i++) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'shot shot--empty';
        b.textContent = 'Añadir foto y comentario';
        b.addEventListener('click', () => { fillPanel(); panelHelp.textContent = ''; panel.showModal(); const fs = $('#panel-gallery'); if (fs) fs.scrollIntoView({ block: 'start' }); $('#g-photo').focus({ preventScroll: true }); });
        grid.append(b);
      }
    }
  }

  // ---------- hero glint: loops while the car is on screen ----------
  (function glint() {
    const car = $('.car');
    if (!car) return;
    // measure the ray's path so its dash is set in real units
    car.querySelectorAll('.car__glint').forEach((p) => { try { p.style.setProperty('--len', p.getTotalLength().toFixed(1) + 'px'); } catch (e) { /* keep the CSS fallback */ } });
    if (!('IntersectionObserver' in window)) return;
    new IntersectionObserver(([e]) => { car.classList.toggle('is-paused', !e.isIntersecting); }).observe(car);
  })();

  // ---------- rail buttons and full-screen view ----------
  var galleryItems = [];
  $$('[data-rail]').forEach((b) => b.addEventListener('click', () => {
    const grid = $('[data-gallery-grid]'); const card = grid && grid.querySelector('.shot');
    if (!grid || !card) return;
    const step = (card.getBoundingClientRect().width + 24) * Math.max(1, Math.floor(grid.clientWidth / (card.getBoundingClientRect().width + 24)));
    grid.scrollBy({ left: Number(b.dataset.rail) * step, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }));
  // each car opens its own album: the cover first, then the rest of its photos
  const lb = $('[data-lightbox]'); const lbImg = $('[data-lightbox-img]'); const lbCount = $('[data-lightbox-count]');
  let lbIndex = 0, lbCar = 0;
  const albumOf = (g) => (Array.isArray(g.photos) && g.photos.length ? g.photos : [g.img]).filter(Boolean);
  function showLightbox(i) {
    const g = galleryItems[lbCar]; if (!g) return;
    const album = albumOf(g);
    lbIndex = (i + album.length) % album.length;
    lbImg.src = album[lbIndex];
    lbImg.alt = `${g.car || 'Coche'}, foto ${lbIndex + 1} de ${album.length}`;
    if (lbCount) lbCount.textContent = album.length > 1 ? `${g.car ? g.car + ', ' : ''}foto ${lbIndex + 1} de ${album.length}` : (g.car || '');
    $$('[data-lightbox-step]', lb).forEach((b) => { b.hidden = album.length < 2; });
  }
  // Con una foto abierta, el fondo de la web no se mueve (en el móvil solo se desliza a los lados para pasar fotos)
  let lockedY = null;
  function lockScroll() {
    if (lockedY !== null) return;
    lockedY = window.scrollY;
    const b = document.body.style;
    b.position = 'fixed'; b.top = `-${lockedY}px`; b.left = '0'; b.right = '0'; b.width = '100%'; b.overflow = 'hidden';
  }
  function unlockScroll() {
    if (lockedY === null) return;
    const b = document.body.style;
    b.position = ''; b.top = ''; b.left = ''; b.right = ''; b.width = ''; b.overflow = '';
    window.scrollTo({ top: lockedY, left: 0, behavior: 'instant' });
    lockedY = null;
  }
  // Móvil: al mantener el dedo sobre una foto de la galería, la portada se agranda como al pasar el ratón en el ordenador
  if (matchMedia('(hover: none)').matches) {
    const pressed = (e) => e.target.closest && e.target.closest('.shot');
    const release = () => $$('.shot.is-pressed').forEach((el) => el.classList.remove('is-pressed'));
    document.addEventListener('touchstart', (e) => { const el = pressed(e); if (el) el.classList.add('is-pressed'); }, { passive: true });
    ['touchend', 'touchcancel'].forEach((t) => document.addEventListener(t, release, { passive: true }));
    document.addEventListener('scroll', release, { passive: true, capture: true });
  }
  // Abrir y cerrar con animación: la portada crece hasta la foto grande, el texto del cliente se desvanece
  // y los botones aparecen poco a poco (y al cerrar, al revés)
  const LB_MS = 520;
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lbFig = null, lbBusy = false;
  function contentRect(img) {
    const r = img.getBoundingClientRect(); const cs = getComputedStyle(img);
    const pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight), pt = parseFloat(cs.paddingTop), pb = parseFloat(cs.paddingBottom);
    return { left: r.left + pl, top: r.top + pt, width: r.width - pl - pr, height: r.height - pt - pb };
  }
  function makeGhost(src, rect, fy) {
    const gh = document.createElement('div'); gh.className = 'lb-ghost';
    Object.assign(gh.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px', backgroundImage: `url("${src}")`, backgroundPosition: `50% ${fy}%` });
    lb.append(gh); return gh;
  }
  function moveGhost(gh, rect) {
    gh.getBoundingClientRect();
    Object.assign(gh.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' });
  }
  async function openLightbox(car, fig) {
    if (!lb || lbBusy) return;
    lbCar = car;
    showLightbox(0);
    const anim = fig && !reduceMotion();
    lbFig = fig || null;
    if (!anim) { if (!lb.open) { lb.showModal(); lockScroll(); } return; }
    lbBusy = true;
    const from = fig.getBoundingClientRect();
    const g = galleryItems[car] || {}; const fy = coverZoom(g).fy;
    fig.classList.add('is-away');
    lb.classList.add('is-entering');
    lb.showModal(); lockScroll();
    try { await lbImg.decode(); } catch (e) { /* sigue igual */ }
    const gh = makeGhost(lbImg.src, from, fy);
    const to = contentRect(lbImg);
    requestAnimationFrame(() => { lb.classList.add('is-shown'); moveGhost(gh, to); gh.style.backgroundPosition = '50% 50%'; gh.style.borderRadius = '0px'; });
    setTimeout(() => { lb.classList.remove('is-entering', 'is-shown'); gh.remove(); lbBusy = false; }, LB_MS + 40);
  }
  function closeLightbox() {
    if (!lb || !lb.open || lbBusy) return;
    const fig = lbFig;
    if (!fig || reduceMotion() || !fig.isConnected) { if (fig) fig.classList.remove('is-away'); lb.close(); return; }
    lbBusy = true;
    const from = contentRect(lbImg); const to = fig.getBoundingClientRect();
    const g = galleryItems[lbCar] || {}; const fy = coverZoom(g).fy;
    const gh = makeGhost(lbImg.src, from, 50);
    gh.style.borderRadius = '0px';
    lb.classList.add('is-entering', 'is-shown');
    requestAnimationFrame(() => { lb.classList.remove('is-shown'); fig.classList.remove('is-away'); moveGhost(gh, to); gh.style.backgroundPosition = `50% ${fy}%`; gh.style.borderRadius = '14px'; });
    setTimeout(() => { lb.close(); lb.classList.remove('is-entering'); gh.remove(); lbBusy = false; }, LB_MS + 40);
  }
  if (lb) {
    $('[data-lightbox-close]').addEventListener('click', closeLightbox);
    $$('[data-lightbox-step]', lb).forEach((b) => b.addEventListener('click', () => showLightbox(lbIndex + Number(b.dataset.lightboxStep))));
    // swipe left or right with a finger to move through the car's photos
    let sx = 0, sy = 0, swiping = false, swiped = false;
    lb.addEventListener('touchstart', (e) => { if (e.touches.length !== 1) { swiping = false; return; } sx = e.touches[0].clientX; sy = e.touches[0].clientY; swiping = true; swiped = false; }, { passive: true });
    lb.addEventListener('touchend', (e) => {
      if (!swiping) return; swiping = false;
      const t = e.changedTouches[0]; const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) { swiped = true; showLightbox(lbIndex + (dx < 0 ? 1 : -1)); }
    }, { passive: true });
    lb.addEventListener('click', (e) => { if (swiped) { swiped = false; return; } if (e.target === lb || e.target === lbImg) closeLightbox(); });
    lb.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') showLightbox(lbIndex + 1); if (e.key === 'ArrowLeft') showLightbox(lbIndex - 1); });
    lb.addEventListener('cancel', (e) => { e.preventDefault(); closeLightbox(); });
    lb.addEventListener('close', () => { unlockScroll(); if (lbFig) lbFig.classList.remove('is-away'); });
  }

  // ---------- boot ----------
  renderDays(); renderTimes(); renderPrices(); renderTimetable(); renderCosts(); renderGallery();
})();
