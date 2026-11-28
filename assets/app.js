'use strict';

const $$ = (sel) => document.querySelectorAll(sel);

const bytes = (n) => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i > 2 ? 1 : 0)} ${units[i]}`;
};

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GLYPHS = '▖▗▘▙▚▛▜▝▞▟░▒▓█';

// Pixel scramble: the new text resolves left to right out of block glyphs.
function scramble(node, text) {
  clearInterval(node.scramble);
  if (reduced) { node.textContent = text; return; }
  let f = 0;
  node.scramble = setInterval(() => {
    const n = Math.floor(text.length * ++f / 10);
    node.textContent = text.slice(0, n) + [...text.slice(n)].map((ch) => (ch === ' ' ? ' ' : GLYPHS[Math.random() * GLYPHS.length | 0])).join('');
    if (f >= 10) { clearInterval(node.scramble); node.textContent = text; }
  }, 35);
}

const duration = (s) => {
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};

// Icons that fail to load are dropped rather than shown as broken images.
const dropBroken = (img) => { if (img.complete && img.naturalWidth === 0) img.remove(); };
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);

function startClock() {
  const time = document.getElementById('time');
  const date = document.getElementById('date');
  if (!time) return;
  const tick = () => {
    const now = new Date();
    time.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    date.textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  };
  tick();
  setInterval(tick, 1000);
}

function startSearch() {
  const form = document.getElementById('search');
  if (!form) return;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = form.q.value.trim();
    if (q) location.href = form.dataset.tpl.replace('{q}', encodeURIComponent(q));
  });
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (e.key === '/' && !typing) { e.preventDefault(); form.q.focus(); }
    if (e.key === 'Escape' && document.activeElement === form.q) form.q.blur();
  });
}

function setStat(key, text, ratio) {
  $$(`[data-r="${key}"]`).forEach((el) => { if (el.textContent !== text) scramble(el, text); });
  if (ratio === undefined) return;
  $$(`[data-bar="${key}"]`).forEach((el) => {
    el.style.width = `${Math.min(100, ratio * 100).toFixed(1)}%`;
    el.className = ratio > 0.9 ? 'crit' : ratio > 0.75 ? 'warn' : '';
  });
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Values come from third-party APIs: built with textContent, never innerHTML.
function renderStats(widgets) {
  $$('[data-widget]').forEach((box) => {
    const w = widgets[box.dataset.widget];
    if (!w) return;
    const prev = new Map([...box.querySelectorAll('.block')].map((b) => [b.lastChild.textContent, b.firstChild.textContent]));
    const nodes = w.fields.map(([label, value]) => {
      const block = el('span', 'block');
      const b = el('b', '', value);
      if (prev.has(label) && prev.get(label) !== value) scramble(b, value);
      block.append(b, el('span', '', label));
      return block;
    });
    if (w.error) nodes.unshift(el('span', 'stats-error', w.error));
    box.replaceChildren(...nodes);
  });
}

function render({ status, widgets, resources: r }) {
  renderStats(widgets);
  $$('[data-check]').forEach((el) => {
    const s = status[el.dataset.check];
    el.classList.toggle('up', !!s?.up);
    el.classList.toggle('down', !!s && !s.up);
    const ms = s?.up && s.ms != null ? `${s.ms} ms` : '';
    el.querySelector('.ms').textContent = ms;
    el.title = !s ? 'Checking…' : s.up ? (ms ? `Up, ${ms}` : 'Up') : 'Down';
  });
  if (r) {
    setStat('cpu', `${r.cpu.toFixed(0)}%`, r.cpu / 100);
    setStat('mem', `${bytes(r.mem_used)} / ${bytes(r.mem_total)}`, r.mem_used / r.mem_total);
    if (r.disk_total) setStat('disk', `${bytes(r.disk_used)} / ${bytes(r.disk_total)}`, r.disk_used / r.disk_total);
    setStat('uptime', duration(r.uptime));
  }
}

// Ctrl/Cmd+K: fuzzy jump to any service or bookmark on the page, or search the web.
function startPalette() {
  const dialog = document.getElementById('palette');
  const input = document.getElementById('palette-q');
  const list = document.getElementById('palette-list');
  const items = [...$$('main a.card')].map((a) => ({
    name: (a.querySelector('.name') ?? a).textContent.trim(),
    detail: a.closest('section')?.querySelector('h2')?.textContent.trim() ?? '',
    href: a.href,
    icon: a.querySelector('img')?.src,
  }));
  let results = [];
  let active = 0;

  // Higher is better; 0 means no match.
  const score = (text, q) => {
    const t = text.toLowerCase();
    if (t.startsWith(q)) return 4;
    if (t.split(/[\s\-_.]+/).some((w) => w.startsWith(q))) return 3;
    if (t.includes(q)) return 2;
    let i = 0;
    for (const c of t) if (c === q[i]) i++;
    return i === q.length ? 1 : 0;
  };

  function select(i) {
    active = i;
    [...list.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === i)));
    input.setAttribute('aria-activedescendant', results.length ? `palette-${i}` : '');
    list.children[i]?.scrollIntoView({ block: 'nearest' });
  }

  function open(r, newTab) {
    if (!r) return;
    dialog.close();
    if (newTab) window.open(r.href, '_blank', 'noopener');
    else location.href = r.href;
  }

  function update() {
    const raw = input.value.trim();
    const q = raw.toLowerCase();
    results = items
      .map((it) => ({ ...it, s: q ? Math.max(score(it.name, q), score(it.detail, q) / 2) : 1 }))
      .filter((it) => it.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 8);
    if (raw) {
      const href = dialog.dataset.tpl.replace('{q}', encodeURIComponent(raw));
      results.push({ name: `Search the web for “${raw}”`, detail: 'Web', href });
    }
    list.replaceChildren(...results.map((r, i) => {
      const li = el('li');
      li.id = `palette-${i}`;
      li.setAttribute('role', 'option');
      if (r.icon) {
        const img = el('img');
        img.src = r.icon;
        img.alt = '';
        li.append(img);
      }
      li.append(el('span', 'name', r.name), el('span', 'detail', r.detail));
      li.addEventListener('mousemove', () => { if (active !== i) select(i); });
      li.addEventListener('click', (e) => open(r, e.metaKey || e.ctrlKey));
      return li;
    }));
    select(0);
  }

  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => {
    const n = results.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) select((active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      open(results[active], e.metaKey || e.ctrlKey);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    if (dialog.open) return dialog.close();
    input.value = '';
    update();
    dialog.showModal();
  });
  // A click on the backdrop lands on the dialog itself; its content covers the rest.
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

async function refresh() {
  try {
    const res = await fetch('api/state', { cache: 'no-store' });
    if (res.ok) render(await res.json());
  } catch {
    // Server unreachable: keep the last known values on screen.
  }
}

// Background: a dot matrix that breathes, lights up around the cursor and ripples on click.
function startPixels() {
  if (reduced) return;
  const canvas = el('canvas');
  canvas.id = 'pixels';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  document.documentElement.classList.add('live');
  const ctx = canvas.getContext('2d');
  const G = 18;
  let w, h, accent, fg, mx = -1e4, my = -1e4;
  const ripples = [];
  const resize = () => {
    const d = devicePixelRatio || 1;
    w = innerWidth; h = innerHeight;
    canvas.width = w * d; canvas.height = h * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    const cs = getComputedStyle(document.documentElement);
    accent = cs.getPropertyValue('--accent').trim();
    fg = cs.getPropertyValue('--fg').trim();
  };
  resize();
  addEventListener('resize', resize);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', resize);
  addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { mx = my = -1e4; });
  addEventListener('pointerdown', (e) => ripples.push({ x: e.clientX, y: e.clientY, t: performance.now() }));
  // ponytail: full redraw at 30 fps (~4k fillRects at 1080p); cache a static layer if it shows in profiles.
  let last = 0;
  const frame = (t) => {
    requestAnimationFrame(frame);
    if (t - last < 33) return;
    last = t;
    while (ripples.length && t - ripples[0].t > 1400) ripples.shift();
    ctx.clearRect(0, 0, w, h);
    for (let y = G / 2; y < h; y += G) {
      for (let x = G / 2; x < w; x += G) {
        let glow = Math.max(0, 1 - Math.hypot(x - mx, y - my) / 170);
        for (const r of ripples) {
          const age = (t - r.t) / 1400;
          const ring = Math.abs(Math.hypot(x - r.x, y - r.y) - age * 900);
          if (ring < 28) glow = Math.max(glow, (1 - ring / 28) * (1 - age));
        }
        if (glow > 0.02) {
          const s = 1.5 + glow * 2;
          ctx.globalAlpha = glow * 0.9;
          ctx.fillStyle = accent;
          ctx.fillRect(x - s / 2, y - s / 2, s, s);
        } else {
          const wave = Math.sin(x * 0.012 + t * 0.0007) * Math.cos(y * 0.015 - t * 0.0005);
          ctx.globalAlpha = 0.06 + 0.1 * Math.max(0, wave);
          ctx.fillStyle = fg;
          ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
        }
      }
    }
  };
  requestAnimationFrame(frame);
}

// Cards: staggered entrance, and the cursor position for their hover glow.
$$('.card').forEach((c, i) => c.style.setProperty('--i', Math.min(i, 24)));
document.addEventListener('pointermove', (e) => {
  const card = e.target.closest?.('.card');
  if (!card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--mx', `${e.clientX - r.left}px`);
  card.style.setProperty('--my', `${e.clientY - r.top}px`);
}, { passive: true });
$$('.block b, h1').forEach((b) => scramble(b, b.textContent));

$$('img').forEach(dropBroken);
startPixels();
startClock();
startSearch();
startPalette();
refresh();
setInterval(refresh, 5000);
