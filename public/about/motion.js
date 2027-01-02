// Движение на сайте: появления, сцены по прокрутке и живые демки. Без скрипта всё видно сразу.
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v) => Math.min(1, Math.max(0, v));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
document.documentElement.classList.add('js');

const seen = (el, run, threshold = 0.25) => {
  if (!el) return;
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); run(); } }, { threshold });
  io.observe(el);
};
$$('[data-reveal]').forEach((el) => seen(el, () => el.classList.add('in'), 0.15));

// слова большой фразы загораются по мере прокрутки
const phrase = $('[data-words]');
const words = phrase ? phrase.textContent.trim().split(/\s+/).map((w) => Object.assign(document.createElement('span'), { textContent: w })) : [];
if (phrase) phrase.replaceChildren(...words.flatMap((w) => [w, ' ']));

const tracked = $$('[data-pin], [data-scroll]');
let queued = false;
const frame = () => {
  queued = false;
  const vh = innerHeight;
  document.documentElement.style.setProperty('--read', clamp(scrollY / (document.documentElement.scrollHeight - vh || 1)));
  for (const el of tracked) {
    const r = el.getBoundingClientRect();
    const pin = el.hasAttribute('data-pin');
    const p = clamp(pin ? -r.top / (r.height - vh || 1) : el.classList.contains('hero') ? scrollY / (vh * 0.6) : (vh - r.top) / (vh + r.height));
    el.style.setProperty('--p', still ? 1 : p.toFixed(4));
    if (el.dataset.steps) el.dataset.step = Math.min(el.dataset.steps - 1, Math.floor(p * el.dataset.steps));
    if (el.contains(phrase)) words.forEach((w, i) => w.classList.toggle('lit', still || i < p * 1.25 * words.length));
  }
};
const ask = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };
addEventListener('scroll', ask, { passive: true });
addEventListener('resize', ask);
frame();

// одна база в трёх видах: карточки переезжают
const stage = $('.stage');
if (stage) {
  const items = $$('.item', stage); const titles = items.map((el) => el.textContent); const tabs = $$('.tabs button'); const deco = $('.deco', stage);
  let view = 0; let auto = true; let visible = false;
  const layout = () => {
    const W = stage.clientWidth; const H = stage.clientHeight; const gap = 8; const narrow = W < 560;
    const put = (el, x, y, w, h) => Object.assign(el.style, { transform: `translate(${x}px,${y}px)`, width: `${w}px`, height: `${h}px` });
    const filled = [0, 0, 0];
    items.forEach((el, i) => {
      const c = +el.dataset.c; const d = +el.dataset.d - 1;
      if (view === 0) { const w = (W - gap * 4) / 3; put(el, gap + c * (w + gap), 44 + filled[c]++ * (74 + gap), w, 74); }
      else if (view === 1) put(el, gap, 44 + i * 46, W - gap * 2, 40);
      else { const w = (W - gap * 8) / 7; const h = (H - 44 - gap * 5) / 4; put(el, gap + (d % 7) * (w + gap), 44 + Math.floor(d / 7) * (h + gap), w, h); }
    });
    // в узком календаре помещается только значок
    items.forEach((el, i) => { el.textContent = view === 2 && narrow ? titles[i].split(' ')[0] : titles[i]; });
    stage.dataset.view = view;
    const labels = [['В планах', 'В работе', 'Готово'], ['Название'], narrow ? ['П', 'В', 'С', 'Ч', 'П', 'С', 'В'] : ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']][view];
    deco.replaceChildren(...labels.map((t) => Object.assign(document.createElement('span'), { textContent: t })));
    tabs.forEach((t, i) => t.setAttribute('aria-pressed', i === view));
    $('.tabs i').style.transform = `translateX(${view * 100}%)`;
  };
  tabs.forEach((t, i) => t.addEventListener('click', () => { auto = false; view = i; layout(); }));
  new ResizeObserver(layout).observe(stage);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(stage);
  if (!still) setInterval(() => { if (auto && visible) { view = (view + 1) % 3; layout(); } }, 2600);
}

// граф: простая физика, точки можно таскать
const canvas = $('.graph');
if (canvas) {
  const names = ['Сейчас', 'Мозг', 'Проекты', 'Сети', 'Линукс', 'Nginx', 'Идеи', 'Дневник', 'Пластинки', 'Сервер', 'Docker', 'Фото', 'Книги', 'Поездки'];
  const edges = [[0, 1], [0, 2], [0, 7], [1, 3], [1, 4], [1, 6], [3, 5], [4, 9], [5, 9], [2, 9], [2, 10], [9, 10], [7, 8], [7, 6], [8, 6], [2, 11], [1, 12], [7, 13], [13, 11]];
  const nodes = names.map((name, i) => ({ name, x: Math.cos(i * 2.4) * (40 + i * 9), y: Math.sin(i * 2.4) * (30 + i * 7), vx: 0, vy: 0, r: 3 + edges.filter((e) => e.includes(i)).length * 1.1 }));
  const ctx = canvas.getContext('2d');
  let w = 0; let h = 0; let held = null; let running = false; let t = 0;
  const size = () => { const d = Math.min(2, devicePixelRatio || 1); w = canvas.clientWidth; h = canvas.clientHeight; canvas.width = w * d; canvas.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0); draw(); };
  const step = () => {
    t += 0.01;
    for (const a of nodes) {
      for (const b of nodes) if (a !== b) { const dx = a.x - b.x; const dy = a.y - b.y; const q = Math.max(400, dx * dx + dy * dy); a.vx += (dx / q) * 14; a.vy += (dy / q) * 14; }
      a.vx -= a.x * 0.0016; a.vy -= a.y * 0.0028;
    }
    for (const [i, j] of edges) { const a = nodes[i]; const b = nodes[j]; const dx = b.x - a.x; const dy = b.y - a.y; const d = Math.hypot(dx, dy) || 1; const f = (d - 90) * 0.004; a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f; }
    nodes.forEach((n, i) => { if (n === held) return; n.vx *= 0.85; n.vy *= 0.85; n.x += n.vx + Math.sin(t + i) * 0.06; n.y += n.vy + Math.cos(t + i * 2) * 0.06; });
  };
  const scale = () => Math.min(1.35, Math.max(0.5, Math.min(w / 640, h / 440)));
  function draw() {
    const k = scale();
    ctx.clearRect(0, 0, w, h);
    ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(k, k);
    ctx.strokeStyle = '#ffffff30'; ctx.lineWidth = 1;
    for (const [i, j] of edges) { ctx.beginPath(); ctx.moveTo(nodes[i].x, nodes[i].y); ctx.lineTo(nodes[j].x, nodes[j].y); ctx.stroke(); }
    ctx.font = `${Math.max(13, 11 / k)}px Literata, Georgia, serif`; ctx.textAlign = 'center';
    for (const n of nodes) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 7); ctx.fill(); ctx.fillStyle = '#ffffffa0'; ctx.fillText(n.name, n.x, n.y + n.r + 16); }
    ctx.restore();
  }
  const loop = () => { if (!running) return; step(); draw(); requestAnimationFrame(loop); };
  const at = (e) => { const r = canvas.getBoundingClientRect(); const k = scale(); return { x: (e.clientX - r.left - w / 2) / k, y: (e.clientY - r.top - h / 2) / k }; };
  canvas.addEventListener('pointerdown', (e) => { const p = at(e); held = nodes.find((n) => Math.hypot(n.x - p.x, n.y - p.y) < n.r + 18) || null; if (held) canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (held) Object.assign(held, at(e), { vx: 0, vy: 0 }); });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => { held = null; });
  for (let i = 0; i < 300; i++) step();
  new ResizeObserver(size).observe(canvas);
  new IntersectionObserver(([e]) => { const was = running; running = e.isIntersecting && !still; if (running && !was) loop(); }).observe(canvas);
}

// разговор с помощником проигрывается по шагам
const chat = $('.chat');
if (chat) {
  const me = $('.me', chat); const bot = $('.bot', chat); const asked = me.textContent; const answer = bot.textContent;
  let run = 0;
  const type = async (el, text, ms, id) => { for (let i = 1; i <= text.length && id === run; i++) { el.textContent = text.slice(0, i); await wait(ms); } };
  const play = async () => {
    const id = ++run; const at = (n) => { if (id === run) chat.dataset.at = n; };
    me.textContent = ''; bot.textContent = ''; at(1);
    await type(me, asked, 45, id); await wait(250); at(2); await wait(900); at(3);
    await type(bot, answer, 22, id); await wait(300); at(4); await wait(1100); at(5); await wait(500); at(6);
  };
  if (!still) { chat.dataset.at = 0; seen(chat, play, 0.4); }
  $('.replay').addEventListener('click', play);
}

// выключатель сети: правки копятся и догоняют
const toggle = $('.switch');
if (toggle) {
  const list = $('.device ul'); const state = $('.state');
  const ideas = ['Купить плёнку', 'Позвонить маме', 'Название для проекта', 'Что посмотреть вечером'];
  let n = 0; let timer = 0; let waiting = 0;
  toggle.addEventListener('click', () => {
    const on = toggle.getAttribute('aria-checked') !== 'true';
    toggle.setAttribute('aria-checked', on);
    clearInterval(timer);
    const add = () => {
      list.append(Object.assign(document.createElement('li'), { textContent: ideas[n++ % ideas.length], className: 'waiting' }));
      while (list.children.length > 5) list.firstElementChild.remove();
      state.textContent = `Без сети · ждут отправки: ${++waiting}`;
    };
    if (!on) { add(); timer = setInterval(() => { if (waiting < 3) add(); }, 1200); return; }
    waiting = 0; state.textContent = 'Синхронизировано';
    $$('li', list).forEach((li) => li.classList.remove('waiting'));
  });
}

// меню на телефоне закрывается после выбора
const menu = $('.menu');
if (menu) menu.addEventListener('click', (e) => { if (e.target.closest('a')) menu.open = false; });

// последняя строчка печатается сама
const typed = $('.typed');
if (typed && !still) {
  const text = typed.textContent;
  typed.setAttribute('aria-label', text);
  const done = document.createElement('span'); const rest = document.createElement('span'); rest.className = 'rest'; rest.textContent = text;
  typed.replaceChildren(done, Object.assign(document.createElement('i'), { className: 'caret' }), rest);
  seen(typed, async () => { for (let i = 1; i <= text.length; i++) { done.textContent = text.slice(0, i); rest.textContent = text.slice(i); await wait(85); } }, 0.8);
}
