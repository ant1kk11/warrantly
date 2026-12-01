{
/* =====================================================================
   Warrantly — приложение. Порядок: утилиты → язык и деньги → хранилище →
   аккаунт и синхронизация → экраны → формы → события → запуск.
   ===================================================================== */
const CFG = window.WARRANTLY_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEMO = /[?&]demo\b/.test(location.search);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const parse = s => { const [y,m,d] = (s||'').split('-').map(Number); return new Date(y, (m||1)-1, d||1); };
const today = () => { const d = new Date(); d.setHours(0,0,0,0); return d; };
const addMonths = (d, m) => { const r = new Date(d); const day = r.getDate(); r.setDate(1); r.setMonth(r.getMonth()+m); r.setDate(Math.min(day, new Date(r.getFullYear(), r.getMonth()+1, 0).getDate())); return r; };
const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate()+n); return r; };
const diff = (a, b) => Math.round((b - a) / 864e5);

/* ---------- локальные настройки ---------- */
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};
const GKEY = DEMO ? 'wd.global' : 'w.global';
const G = Object.assign({ lang: (navigator.language || 'ru').toLowerCase().startsWith('ru') ? 'ru' : 'en', theme: null, started: false }, ls.get(GKEY, {}));
const saveG = () => ls.set(GKEY, G);
// тема раньше хранилась в настройках гостя
{ const old = ls.get('w.settings', {}); if (!G.theme) G.theme = old.theme || 'auto'; }

/* ---------- язык ---------- */
let L = I18N[G.lang] || I18N.ru;
const t = (k, v) => { let s = L[k] ?? I18N.ru[k] ?? k; if (v && typeof s === 'string') s = s.replace(/\{(\w+)\}/g, (_, n) => v[n] ?? ''); return s; };
const tp = (k, n) => { const f = L['p_'+k] || I18N.ru['p_'+k]; const r = new Intl.PluralRules(L._locale).select(Math.abs(n)); if (G.lang === 'ru') return f[r === 'one' ? 0 : r === 'few' ? 1 : 2]; return f[r === 'one' ? 0 : 1]; };
const fmtDate = d => new Intl.DateTimeFormat(L._locale, { day:'numeric', month:'long', year:'numeric' }).format(d).replace(/\s?г\.?$/, '');
const fmtShort = d => new Intl.DateTimeFormat(L._locale, { day:'numeric', month:'short' }).format(d).replace('.', '');
const monthName = (d, opt = 'long') => { const s = new Intl.DateTimeFormat(L._locale, { month: opt }).format(d).replace('.', ''); return s[0].toUpperCase() + s.slice(1); };
const term = m => m % 12 === 0 ? `${m/12} ${tp('years', m/12)}` : `${m} ${tp('months', m)}`;
const fmtTime = ms => new Intl.DateTimeFormat(L._locale, { hour:'2-digit', minute:'2-digit' }).format(new Date(ms));

/* ---------- деньги и курсы ---------- */
const CURRENCIES = ['RUB','USD','EUR','KZT','BYN','UZS','KGS','AMD','GEL','AZN','TRY','CNY','AED','GBP','JPY','THB','UAH','INR'];
const money = (n, cur = 'RUB', locale = L._locale) => {
  n = +n || 0;
  try { return new Intl.NumberFormat(locale, { style:'currency', currency: cur, minimumFractionDigits: 0, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n).replace(/ /g, ' '); }
  catch { return new Intl.NumberFormat(locale).format(n) + ' ' + cur; }
};
const curSymbol = c => { try { return new Intl.NumberFormat(L._locale, { style:'currency', currency:c, currencyDisplay:'narrowSymbol' }).formatToParts(0).find(p => p.type === 'currency').value; } catch { return c; } };
const Rates = {
  data: ls.get('w.rates', null), // {date, map:{USD: руб за 1}}
  async load() {
    const fresh = this.data && Date.now() - this.data.at < 6 * 3600e3;
    if (fresh || DEMO) return;
    try {
      const r = await fetch('https://www.cbr-xml-daily.ru/daily_json.js', { cache: 'no-store' });
      const j = await r.json(); const map = { RUB: 1 };
      for (const [k, v] of Object.entries(j.Valute || {})) map[k] = v.Value / v.Nominal;
      this.data = { at: Date.now(), date: (j.Date || '').slice(0, 10), map }; ls.set('w.rates', this.data);
      if (['stats','safe','profile'].includes(route)) render();
    } catch {}
  },
  conv(n, from, to) { from = from || 'RUB'; if (from === to) return +n || 0; const m = this.data && this.data.map; if (!m || !m[from] || !m[to]) return null; return (+n || 0) * m[from] / m[to]; }
};

/* ---------- хранилище: IndexedDB с запасным вариантом в памяти ---------- */
const STORE = 'items';
let db = null, dbName = null;
function openDB(name) {
  if (db) { try { db.close(); } catch {} db = null; }
  dbName = name;
  return new Promise(res => { try { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }); r.onsuccess = () => { db = r.result; res(); }; r.onerror = () => res(); } catch { res(); } });
}
function tx(mode, fn, name) {
  return new Promise(res => { if (!db) return res(null); try { const tr = db.transaction(STORE, mode); const r = fn(tr.objectStore(STORE)); tr.oncomplete = () => res(r && r.result); tr.onerror = () => res(null); } catch { res(null); } });
}
const store = {
  all: () => tx('readonly', s => s.getAll()),
  put: it => tx('readwrite', s => s.put(it)),
  del: id => tx('readwrite', s => s.delete(id)),
  clear: () => tx('readwrite', s => s.clear())
};
async function readOther(name) { // прочитать чеки другого хранилища (гостевого) без переключения
  return new Promise(res => { try { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }); r.onsuccess = () => { const d = r.result; try { const q = d.transaction(STORE, 'readonly').objectStore(STORE).getAll(); q.onsuccess = () => { res(q.result || []); d.close(); }; q.onerror = () => { res([]); d.close(); }; } catch { res([]); d.close(); } }; r.onerror = () => res([]); } catch { res([]); } });
}

/* ---------- профиль пользователя (гость или аккаунт) ---------- */
let user = null;              // {id, email, name, created}
let S = null;                 // настройки текущего профиля
const scopeKey = () => DEMO ? 'wd.settings' : user ? `w.u.${user.id}.settings` : 'w.settings';
const defaults = () => ({ remind: 14, mainCurrency: G.lang === 'ru' ? 'RUB' : 'USD', profile: { fio:'', addr:'', phone:'' }, sort:'left', notified:{}, tickets:[], profileAt: 0, combine: false, recentCur: [], recentWar: [] });
function loadScope() { S = Object.assign(defaults(), ls.get(scopeKey(), {})); delete S.theme; }
const saveS = () => { ls.set(scopeKey(), S); };
function touchProfile() { S.profileAt = Date.now(); saveS(); if (user) Sync.schedule(); }

let items = [];
async function persist(it) { it.updatedAt = Date.now(); await store.put(it); Sync.mark(it.id, 'put'); }
async function remove(id) { await store.del(id); Sync.mark(id, 'del'); }

/* ---------- синхронизация ---------- */
const Sync = {
  busy: false, timer: null, state: 'idle', msg: '',
  key() { return `w.u.${user.id}.sync`; },
  get() { return Object.assign({ last: null, pending: {}, at: 0 }, ls.get(this.key(), {})); },
  put(v) { ls.set(this.key(), v); },
  mark(id, op) { if (!user) return; const s = this.get(); s.pending[id] = op; this.put(s); this.schedule(); },
  schedule(ms = 1500) { if (!user) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.run(), ms); },
  setState(st, msg = '') { this.state = st; this.msg = msg; const el = $('#syncLine'); if (el) el.innerHTML = syncLine(); const dot = $('#railSync'); if (dot) dot.dataset.st = st; },
  async run() {
    if (!user || this.busy) return;
    if (!navigator.onLine) { this.setState('offline'); return; }
    this.busy = true; this.setState('syncing');
    let changed = false;
    try {
      const s = this.get();
      // 1. отправить изменения порциями, чтобы фото не упирались в лимит запроса
      const ids = Object.keys(s.pending);
      let batch = [], size = 0;
      const flush = async () => { if (!batch.length) return; await Cloud.push(batch); const cur = this.get(); for (const r of batch) if (cur.pending[r.id] === (r.deleted ? 'del' : 'put')) delete cur.pending[r.id]; this.put(cur); batch = []; size = 0; };
      for (const id of ids) {
        const op = s.pending[id];
        let row;
        if (op === 'del') row = { user_id: user.id, id, data: { id, updatedAt: Date.now() }, deleted: true };
        else { const it = items.find(x => x.id === id); if (!it) { const cur = this.get(); delete cur.pending[id]; this.put(cur); continue; } row = { user_id: user.id, id, data: it, deleted: false }; }
        const sz = JSON.stringify(row).length;
        if (size + sz > 1.5e6) await flush();
        batch.push(row); size += sz;
      }
      await flush();
      // 2. получить изменения с других устройств
      const s2 = this.get();
      const rows = await Cloud.pull(s2.last);
      for (const r of rows || []) {
        const local = items.find(x => x.id === r.id);
        const remoteAt = (r.data && r.data.updatedAt) || Date.parse(r.updated_at);
        if (s2.pending[r.id]) continue; // локальная правка свежее и ещё не отправлена
        if (r.deleted) { if (local && (local.updatedAt || 0) <= remoteAt) { items = items.filter(x => x.id !== r.id); await store.del(r.id); changed = true; } }
        else if (!local || (local.updatedAt || 0) < remoteAt) { const it = { ...r.data, id: r.id, updatedAt: remoteAt }; const i = items.findIndex(x => x.id === r.id); if (i >= 0) items[i] = it; else items.push(it); await store.put(it); changed = true; }
        s2.last = r.updated_at;
      }
      s2.at = Date.now(); this.put(s2);
      // 3. профиль
      try {
        const p = await Cloud.getProfile();
        const remote = p && p.data || null;
        if (remote && (remote.profileAt || 0) > (S.profileAt || 0)) {
          S.profile = Object.assign(S.profile, remote.profile || {}); if (remote.mainCurrency) S.mainCurrency = remote.mainCurrency; if (remote.remind) S.remind = remote.remind; if (remote.name) user.name = remote.name; S.profileAt = remote.profileAt; saveS(); changed = true;
        } else if (!remote || (S.profileAt || 0) > (remote.profileAt || 0)) {
          await Cloud.setProfile(user.id, { profile: S.profile, mainCurrency: S.mainCurrency, remind: S.remind, name: user.name, profileAt: S.profileAt || Date.now() });
        }
      } catch {}
      this.setState('ok');
    } catch (e) {
      const m = String(e && (e.message || e)).slice(0, 120);
      this.setState(/fetch|network|offline/i.test(m) ? 'offline' : 'error', m);
    }
    this.busy = false;
    if (changed) { items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)); if (!sheet.classList.contains('on')) render(); scheduleNative(); }
    if (Object.keys(this.get().pending).length) this.schedule(20000);
  }
};
function syncLine() {
  if (!user) return '';
  const s = Sync.get(); const n = Object.keys(s.pending).length;
  if (Sync.state === 'syncing') return `<span class="sdot busy"></span>${t('syncing')}`;
  if (Sync.state === 'offline') return `<span class="sdot off"></span>${t('syncOffline')}`;
  if (Sync.state === 'error') return `<span class="sdot err"></span>${esc(t('syncErr', { msg: Sync.msg }))}`;
  if (n) return `<span class="sdot off"></span>${t('syncPending', { n })}`;
  return `<span class="sdot ok"></span>${t('syncOk')}${s.at ? ', ' + t('syncAt', { time: fmtTime(s.at) }).toLowerCase() : ''}`;
}

/* ---------- расчёт сроков ---------- */
const CAT_KEYS = ['tech','elec','phone','home','tool','wear','other'];
function compute(it) {
  const p = parse(it.purchaseDate), tt = today();
  const reps = it.repairs || [];
  const ext = reps.reduce((s, r) => s + Math.max(0, diff(parse(r.from), r.to ? parse(r.to) : tt)), 0);
  const activeRepair = reps.find(r => !r.to) || null;
  const repairDays = activeRepair ? diff(parse(activeRepair.from), tt) : 0;
  const wEnd = addDays(addMonths(p, +it.warrantyMonths || 0), it.warrantyMonths ? ext : 0);
  const rEnd = addDays(p, +it.returnDays || 0);
  const total = Math.max(1, diff(p, wEnd));
  const left = diff(tt, wEnd);
  const rLeft = it.returnDays ? diff(tt, rEnd) : -1;
  const status = !it.warrantyMonths ? (rLeft >= 0 ? 'ret' : 'gone') : left < 0 ? 'gone' : left <= S.remind ? 'soon' : 'ok';
  return { ...it, currency: it.currency || 'RUB', category: CAT_KEYS.includes(it.category) ? it.category : 'other', p, wEnd, rEnd, left, rLeft, status, ext, activeRepair, repairDays, frac: Math.min(1, Math.max(0, 1 - left / total)) };
}
const catName = k => (L.cats || I18N.ru.cats)[k] || (L.cats || I18N.ru.cats).other;

function demo() {
  const tt = today(), d = n => iso(addDays(tt, -n));
  const ru = G.lang === 'ru';
  return [
    { name: ru ? 'Холодильник Bosch KGN39VL25R' : 'Bosch KGN39VL25R fridge', store: ru ? 'М.Видео' : 'Currys', category:'tech', price: ru ? 62990 : 749, currency: ru ? 'RUB' : 'GBP', purchaseDate: d(400), warrantyMonths: 24, returnDays: 0, serial:'FD 9812 004417', notes: ru ? 'Доставка и подъём оплачены отдельно' : 'Delivery paid separately' },
    { name: ru ? 'Ноутбук Lenovo IdeaPad 5 Pro' : 'Lenovo IdeaPad 5 Pro laptop', store:'DNS', category:'elec', price: 84990, currency:'RUB', purchaseDate: d(352), warrantyMonths: 12, returnDays: 0, serial:'PF3KQ7Z1', notes:'' },
    { name: ru ? 'Кроссовки ASICS Gel-Kayano 30' : 'ASICS Gel-Kayano 30 trainers', store: ru ? 'Спортмастер' : 'Sportmaster', category:'wear', price: 15999, currency:'RUB', purchaseDate: d(5), warrantyMonths: 0, returnDays: 14, serial:'', notes: ru ? 'Размер 42, если жмут — вернуть' : 'Size 42 — return if tight' },
    { name: ru ? 'Перфоратор Makita HR2470' : 'Makita HR2470 rotary hammer', store: ru ? 'Леруа Мерлен' : 'Leroy Merlin', category:'tool', price: 12490, currency:'RUB', purchaseDate: d(120), warrantyMonths: 36, returnDays: 14, serial:'HR2470-4410923', notes:'' },
    { name: ru ? 'Наушники Sony WH-1000XM5' : 'Sony WH-1000XM5 headphones', store:'Amazon', category:'phone', price: 349, currency:'USD', purchaseDate: d(460), warrantyMonths: 12, returnDays: 0, serial:'5512839', notes:'', repairs: [{ id:'r0', from: d(200), to: d(176), place: ru ? 'Сервисный центр Sony' : 'Sony service centre', note: ru ? 'Не заряжались' : 'Not charging' }] },
    { name: ru ? 'Кресло Бюрократ CH-899' : 'Byurokrat CH-899 chair', store:'Wildberries', category:'home', price: 13450, currency:'RUB', purchaseDate: d(170), warrantyMonths: 6, returnDays: 7, serial:'', notes:'' }
  ].map((x, i) => ({ repairs: [], docs: [], photos: [], ...x, id: 'demo' + i, createdAt: Date.now() - i * 1000, updatedAt: Date.now() }));
}

/* =====================================================================
   Экраны
   ===================================================================== */
let route = 'home', filter = 'all', query = '', lastId = null, prevRoute = null, listScroll = 0;
const view = $('#view');
function readHash() { const h = location.hash.slice(1); route = /^[a-z0-9-]+$/i.test(h) ? h : 'home'; }
function go(r, dir) { if (location.hash.slice(1) !== r) history.pushState(null, '', '#' + r); route = r; transition(dir); }
function transition(dir) {
  const doc = document.documentElement;
  if (!document.startViewTransition || reduced) { render(); return; }
  doc.classList.toggle('vt-back', dir === 'back');
  const tr = document.startViewTransition(() => render());
  tr.finished.finally(() => doc.classList.remove('vt-back'));
}
addEventListener('popstate', () => { readHash(); transition(route.startsWith('item-') ? 'fwd' : 'back'); });

const NAV = [
  ['home', 'i-home', 'navHome'], ['safe', 'i-safe', 'navSafe', 'navSafeShort'], ['timeline', 'i-time', 'navTimeline'], ['stats', 'i-stats', 'navStats', 'navStatsShort'],
  ['profile', 'i-user', 'navCabinet'], ['support', 'i-chat', 'navSupport'], ['help', 'i-book', 'navHelp'], ['settings', 'i-set', 'navSettings']
];
const initials = n => (n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
function renderChrome() {
  document.documentElement.lang = G.lang;
  const soon = items.map(compute).filter(x => x.status === 'soon').length;
  const navBtn = ([k, ic, lab], i) => `${i === 4 ? '<div class="rail-sep"></div>' : ''}<button class="nav" data-go="${k}"><svg><use href="#${ic}"/></svg>${t(lab)}${k === 'safe' && soon ? `<span class="badge">${soon}</span>` : ''}</button>`;
  $('#rail').innerHTML = `<a class="brand" href="#home"><svg><use href="#logo"/></svg>warrantly</a>
    ${NAV.map(navBtn).join('')}
    <button class="btn primary add" data-act="new"><svg><use href="#i-plus"/></svg>${t('addReceipt')}</button>
    <button class="acct" data-go="profile"><span class="ava${user ? '' : ' guest'}">${user ? esc(initials(user.name)) : '<svg><use href="#i-user"/></svg>'}</span><span><b>${user ? esc(user.name) : t('profileGuest')}</b><small>${user ? esc(user.email) : (Cloud.enabled ? t('welcomeLogin') : t('welcomeGuestNote'))}</small></span>${user ? '<i id="railSync" data-st="' + Sync.state + '"></i>' : ''}</button>
    <div class="rail-foot">${t('railHint')}</div>`;
  $('#rail').setAttribute('aria-label', t('sections'));
  $('#tabbar').innerHTML = `<button data-go="home"><svg><use href="#i-home"/></svg>${t('navHome')}</button>
    <button data-go="safe"><svg><use href="#i-safe"/></svg>${t('navSafeShort')}${soon ? '<i class="dot"></i>' : ''}</button>
    <button class="fab" data-act="new" aria-label="${t('addReceiptAria')}"><svg><use href="#i-plus"/></svg></button>
    <button data-go="stats"><svg><use href="#i-stats"/></svg>${t('navStatsShort')}</button>
    <button data-go="profile"><svg><use href="#i-user"/></svg>${t('navCabinetShort')}</button>`;
  $('#topbar').innerHTML = topbar();
  const sect = route.startsWith('item-') ? 'safe' : route;
  const mobileMore = ['settings', 'help', 'support'].includes(sect) ? 'profile' : sect === 'timeline' ? 'home' : sect;
  document.querySelectorAll('#rail [data-go]').forEach(b => b.toggleAttribute('aria-current', b.dataset.go === sect && b.classList.contains('nav')));
  document.querySelectorAll('#rail [aria-current]').forEach(b => b.setAttribute('aria-current', 'page'));
  document.querySelectorAll('#tabbar [data-go]').forEach(b => { if (b.dataset.go === mobileMore) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
}

const THEMES = ['auto', 'light', 'dark'];
const themeIcon = m => m === 'light' ? 'i-sun' : m === 'dark' ? 'i-moon' : 'i-auto';
function topbar() {
  const mode = t({ auto: 'themeAutoS', light: 'themeLightS', dark: 'themeDarkS' }[G.theme || 'auto']);
  const acct = user
    ? `<div class="tb-acct"><button class="tb-user" data-act="acct-menu" aria-haspopup="true" aria-expanded="false" aria-label="${t('accountMenu')}"><span class="ava sm">${esc(initials(user.name))}</span><span class="tb-name">${esc(user.name)}</span></button>
       <div class="tb-menu" id="acctMenu" hidden><div class="tb-mh"><b>${esc(user.name)}</b><small>${esc(user.email)}</small></div><button data-go="profile"><svg><use href="#i-user"/></svg>${t('menuCabinet')}</button><button data-go="settings"><svg><use href="#i-set"/></svg>${t('navSettings')}</button><button data-act="logout" class="danger"><svg><use href="#i-out"/></svg>${t('menuLogout')}</button></div></div>`
    : Cloud.enabled ? `<button class="btn primary tb-login" data-act="auth-login"><svg><use href="#i-in"/></svg>${t('loginBtn')}</button>` : '';
  return `<a class="tb-brand" href="#home"><svg><use href="#logo"/></svg>warrantly</a>
    <div class="tb-right"><div class="tb-lang" role="group" aria-label="${t('langTitle')}"><button data-lang="ru" aria-pressed="${G.lang === 'ru'}">RU</button><button data-lang="en" aria-pressed="${G.lang === 'en'}">EN</button></div>
    <button class="icon-btn tb-theme" data-act="theme-cycle" aria-label="${esc(t('themeToggle', { mode }))}" title="${esc(t('themeToggle', { mode }))}"><svg><use href="#${themeIcon(G.theme)}"/></svg></button>${acct}</div>`;
}

function render() {
  if (prevRoute !== route && prevRoute === 'safe') listScroll = scrollY;
  renderChrome();
  const all = items.map(compute);
  let html;
  if (route.startsWith('item-')) {
    const it = all.find(x => x.id === route.slice(5));
    if (it) { view.innerHTML = detail(it); fixScroll(); requestAnimationFrame(() => { const fg = view.querySelector('circle.fg'); if (fg) fg.style.strokeDashoffset = fg.dataset.to; }); return; }
    route = 'safe';
  }
  const V = { home: homeView, safe, timeline, stats: statsView, profile: profileView, settings: settingsView, help: helpView, support: supportView };
  html = (V[route] || homeView)(all);
  view.innerHTML = html;
  if (route === 'support') afterSupport();
  fixScroll();
}
function fixScroll() { if (prevRoute !== route) scrollTo(0, route === 'safe' && prevRoute && prevRoute.startsWith('item-') ? listScroll : 0); prevRoute = route; }
const brandM = '';
const days = n => tp('days', n);

/* ---------- главная страница ---------- */
function greet() { const h = new Date().getHours(); return t(h < 5 ? 'greetNight' : h < 12 ? 'greetMorning' : h < 18 ? 'greetDay' : h < 23 ? 'greetEvening' : 'greetNight'); }
function homeView(all) {
  const name = user ? ', ' + esc(user.name) : '';
  const qa = `<div class="qa">
      <button data-act="new" class="qa-main"><svg><use href="#i-cam"/></svg><span>${t('qaAdd')}</span></button>
      <button data-go="timeline"><svg><use href="#i-time"/></svg><span>${t('qaDeadlines')}</span></button>
      <button data-go="stats"><svg><use href="#i-stats"/></svg><span>${t('qaStats')}</span></button>
      <button data-go="support"><svg><use href="#i-chat"/></svg><span>${t('qaSupport')}</span></button>
    </div>`;
  const guestBar = !user && Cloud.enabled && !DEMO ? `<div class="gbar"><svg><use href="#i-user"/></svg><span>${t('guestBanner')}</span><span class="row-c"><button class="btn primary" data-act="auth-signup">${t('welcomeSignup')}</button><button class="btn" data-act="auth-login">${t('welcomeLogin')}</button></span></div>` : '';
  const upd = updateInfo ? `<div class="gbar upd"><svg><use href="#i-bell"/></svg><span>${t('updateAvail')}</span><a class="btn primary" href="${esc(updateInfo.url)}" target="_blank" rel="noopener">${t('updateGet')}</a></div>` : '';
  if (!all.length) {
    return `${upd}<section class="hs empty-hs"><div><span class="hs-hi">${greet()}${name}!</span><h1>${t('welcomeTitle')}</h1><p>${t('homeEmptyLead')}</p><button class="btn w-primary" data-act="new"><svg><use href="#i-plus"/></svg>${t('emptyAdd')}</button></div></section>
      ${guestBar}
      <h2 class="h-sec">${t('howTitle')}</h2>
      <ol class="how enter"><li><button data-act="new"><svg><use href="#i-cam"/></svg><b>${t('how1t')}</b><span>${t('how1')}</span><em>${t('qaAdd')}</em></button></li><li><button data-act="new"><svg><use href="#i-time"/></svg><b>${t('how2t')}</b><span>${t('how2')}</span><em>${t('qaAdd')}</em></button></li><li><button data-go="settings"><svg><use href="#i-bell"/></svg><b>${t('how3t')}</b><span>${t('how3')}</span><em>${t('remindTitle')}</em></button></li></ol>
      <h2 class="h-sec">${t('homeQuick')}</h2>${qa}`;
  }
  const active = all.filter(x => x.status !== 'gone'), soonN = all.filter(x => x.status === 'soon').length, goneN = all.length - active.length;
  const tot = totalIn(active, S.mainCurrency), multi = active.some(x => x.currency !== S.mainCurrency);
  const tt = today(), evs = [];
  all.forEach(x => { if (x.warrantyMonths && x.wEnd >= tt) evs.push({ x, d: x.wEnd, k: 'w' }); if (x.returnDays && x.rEnd >= tt) evs.push({ x, d: x.rEnd, k: 'r' }); });
  evs.sort((a, b) => a.d - b.d);
  const next = evs.slice(0, 4).map(e => { const l = diff(tt, e.d); return `<button class="hrow2" data-open="${esc(e.x.id)}"><span class="hd"><b class="num">${e.d.getDate()}</b><small>${esc(monthName(e.d, 'short'))}${e.d.getFullYear() !== tt.getFullYear() ? '<br>' + e.d.getFullYear() : ''}</small></span><span class="hn"><b>${esc(e.x.name)}</b><small>${e.k === 'r' ? t('tlRet') : t('tlWar')}</small></span><span class="pill ${l <= S.remind ? 's' : e.k === 'r' ? 'r' : 'w'}">${t('pillIn', { n: l })}</span></button>`; }).join('');
  const recent = all.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 4).map(x => `<button class="hrow2" data-open="${esc(x.id)}"><span class="hc"><svg><use href="#c-${x.category}"/></svg></span><span class="hn"><b>${esc(x.name)}</b><small>${esc(x.store || t('storeUnknown'))}, ${esc(fmtDate(x.p))}</small></span><span class="num hp">${esc(money(x.price, x.currency))}</span></button>`).join('');
  return `${upd}<section class="hs"><div><span class="hs-hi">${greet()}${name}!</span>${(() => { const pr = sumParts(active, S.mainCurrency); return `<div class="hs-sum num">${esc(pr[0])}</div>${pr.length > 1 ? `<div class="hs-more">${pr.slice(1).map(x => `<span class="num">+ ${esc(x)}</span>`).join('')}</div>` : ''}`; })()}<p>${t('homeProtected')}</p>
      <div class="hs-st"><button data-go="safe"><b class="num">${active.length}</b>${t('homeActive')}</button><button data-go="safe" data-f="soon"><b class="num">${soonN}</b>${t('homeSoon')}</button><button data-go="safe" data-f="gone"><b class="num">${goneN}</b>${t('homeGone')}</button></div></div>
      </section>
    ${guestBar}
    ${qa}
    <div class="home-grid enter">
      <section class="card"><div class="hhead"><h2 class="sec-title">${t('homeNext')}</h2><button class="link-btn" data-go="timeline">${t('homeAllDeadlines')}</button></div>${next || `<p class="small-lead">${t('homeNoNext')}</p>`}</section>
      <section class="card"><div class="hhead"><h2 class="sec-title">${t('homeRecent')}</h2><button class="link-btn" data-go="safe">${t('homeAllReceipts')}</button></div>${recent}</section>
    </div>`;
}

/* ---------- мои чеки ---------- */
let catFilter = 'all';
function gcard(x) {
  const pic = x.cover || (x.photos && x.photos[0]);
  const l = x.status === 'ret' ? x.rLeft : x.left;
  const pill = x.status === 'gone' ? `<span class="pill g">${t('fGone')}</span>` : x.status === 'ret' ? `<span class="pill r">${t('badgeRet', { n: x.rLeft })}</span>` : `<span class="pill ${x.status === 'soon' ? 's' : 'w'}">${l} ${days(l)}</span>`;
  return `<button class="gcard ${x.status}" data-open="${esc(x.id)}"${x.id === lastId ? ` style="view-transition-name:t-${esc(x.id)}"` : ''}><span class="g-img">${pic ? `<img src="${pic}" alt="">` : `<svg><use href="#c-${x.category}"/></svg>`}</span><span class="g-b"><b>${esc(x.name)}</b><small>${esc(x.store || t('storeUnknown'))}</small><span class="g-f"><span class="num">${esc(money(x.price, x.currency))}</span>${pill}</span></span></button>`;
}
function ticket(x) {
  const big = x.status === 'ret' ? x.rLeft : x.status === 'gone' ? '—' : x.left;
  const unit = x.status === 'ret' ? t('stubRet', { days: days(x.rLeft) }) : x.status === 'gone' ? t('stubGone') : t('stubLeft', { days: days(x.left) });
  const cls = x.status === 'soon' ? 'soon' : x.status === 'gone' ? 'gone' : '';
  const vt = x.id === lastId ? ` style="view-transition-name:t-${esc(x.id)}"` : '';
  const badge = x.activeRepair ? `<span class="ret repair">${t('badgeRepair', { n: x.repairDays })}</span>` : x.rLeft >= 0 && x.status !== 'ret' ? `<span class="ret">${t('badgeRet', { n: x.rLeft })}</span>` : '';
  const pic = x.cover || (x.photos && x.photos[0]);
  const thumb = !badge && pic ? `<img class="thumb${x.cover ? ' cover' : ''}" src="${pic}" alt="">` : '';
  return `<button class="ticket ${cls}" data-open="${esc(x.id)}"${vt} aria-label="${esc(x.name)}, ${typeof big === 'number' ? big + ' ' : ''}${esc(unit)}">
    <div class="t-body">
      <div class="t-cat"><svg><use href="#c-${x.category}"/></svg>${esc(catName(x.category))}</div>
      <div class="t-name">${esc(x.name)}</div>
      <div class="t-meta">${esc(x.store || t('storeUnknown'))}, ${esc(fmtDate(x.p))}</div>
      <div class="t-price num">${esc(money(x.price, x.currency))}</div>
      ${x.warrantyMonths ? `<div class="t-bar"><i style="width:${(x.frac*100).toFixed(1)}%"></i></div>` : ''}
      ${badge}${thumb}
    </div>
    <div class="t-stub"><span class="num">${big}</span><small>${esc(unit)}</small></div>
  </button>`;
}
// сумма в основной валюте; если курса нет — остальные валюты дописываются отдельно
// части итоговой суммы: [основная, ...остальные валюты]
function sumParts(list, cur) {
  const txt = sumText(list, cur);
  return txt.split(' + ');
}
function splitText(list, cur) {
  const by = {}; list.forEach(x => { const c = x.currency || 'RUB'; by[c] = (by[c] || 0) + (+x.price || 0); });
  const keys = Object.keys(by).sort((a, b) => (b === cur) - (a === cur) || by[b] - by[a]);
  return keys.length ? keys.map(c => money(Math.round(by[c] * 100) / 100, c)).join(' + ') : money(0, cur);
}
function sumText(list, cur) {
  if (!S.combine) return splitText(list, cur);
  const tot = totalIn(list, cur);
  const multi = list.some(x => x.currency !== cur);
  if (!tot.missed) return (multi ? t('approx') + '\u00a0' : '') + money(Math.round(tot.sum), cur);
  const rest = {}; list.forEach(x => { if (Rates.conv(x.price, x.currency, cur) == null) rest[x.currency] = (rest[x.currency] || 0) + (+x.price || 0); });
  return [tot.sum || !Object.keys(rest).length ? money(Math.round(tot.sum), cur) : null, ...Object.entries(rest).map(([c, v]) => money(v, c))].filter(Boolean).join(' + ');
}
function totalIn(list, cur) { let sum = 0, missed = 0; for (const x of list) { const v = Rates.conv(x.price, x.currency, cur); if (v == null) missed++; else sum += v; } return { sum, missed }; }
function safe(all) {
  const active = all.filter(x => x.status !== 'gone');
  const tot = totalIn(active, S.mainCurrency);
  const multi = active.some(x => x.currency !== S.mainCurrency);
  const soonList = all.filter(x => x.status === 'soon').sort((a, b) => a.left - b.left);
  const rets = all.filter(x => x.rLeft >= 0 && x.rLeft <= 3);
  const q = query.trim().toLowerCase();
  const inF = x => filter === 'all' || (filter === 'ok' && (x.status === 'ok' || x.status === 'ret')) || x.status === filter;
  let list = all.filter(inF).filter(x => catFilter === 'all' || x.category === catFilter).filter(x => !q || [x.name, x.store, x.serial, x.notes, catName(x.category)].join(' ').toLowerCase().includes(q));
  const s = S.sort;
  const val = x => Rates.conv(x.price, x.currency, S.mainCurrency) ?? x.price;
  list.sort((a, b) => s === 'new' ? b.p - a.p : s === 'price' ? val(b) - val(a) : (a.status === 'gone') - (b.status === 'gone') || (a.status === 'ret' ? a.rLeft : a.left) - (b.status === 'ret' ? b.rLeft : b.left));
  const count = k => all.filter(x => k === 'all' || (k === 'ok' && (x.status === 'ok' || x.status === 'ret')) || x.status === k).length;
  const seg = [['all','fAll'],['ok','fOk'],['soon','fSoon'],['gone','fGone']].map(([k, l]) => `<button aria-pressed="${filter === k}" data-filter="${k}">${t(l)} <span class="num cnt">${count(k)}</span></button>`).join('');
  let alert = '';
  if (soonList.length) { const f = soonList[0]; alert = `<button class="alert" data-open="${esc(f.id)}"><svg><use href="#i-bell"/></svg><span>${t('alertSoon', { n: f.left, days: days(f.left), name: esc(f.name) })}${soonList.length > 1 ? t('alertSoonMore', { n: soonList.length - 1, receipts: tp('receipts', soonList.length - 1) }) : ''}.</span></button>`; }
  else if (rets.length) { const f = rets[0]; alert = `<button class="alert" data-open="${esc(f.id)}"><svg><use href="#i-bell"/></svg><span>${t('alertRet', { n: f.rLeft, days: days(f.rLeft), name: esc(f.name) })}</span></button>`; }
  const body = !items.length
    ? `<div class="empty"><svg viewBox="0 0 120 120"><use href="#logo"/></svg><h2>${t('emptyTitle')}</h2><p>${t('emptyText')}</p><div class="row-c"><button class="btn primary" data-act="new"><svg><use href="#i-plus"/></svg>${t('emptyAdd')}</button>${DEMO ? `<button class="btn" data-act="demo">${t('emptyDemo')}</button>` : ''}</div></div>`
    : !list.length ? `<div class="empty"><h2>${t('notFoundTitle')}</h2><p>${t('notFoundText')}</p><button class="btn" data-act="reset-filter">${t('showAll')}</button></div>`
    : S.view === 'grid' ? `<div class="grid enter">${list.map(gcard).join('')}</div>` : `<div class="list enter">${list.map(ticket).join('')}</div>`;
  const cats = [...new Set(all.map(x => x.category))];
  return `${brandM}<div class="head"><div><h1>${t('navSafe')}</h1><p>${items.length ? t('safeLead', { n: all.length, purchases: tp('purchases', all.length), a: active.length }) : t('safeLeadEmpty')}</p></div>
    ${items.length ? `<div class="total"><span class="num">${esc(sumText(active, S.mainCurrency))}</span><span>${t('underProtection')}</span></div>` : ''}</div>
    ${alert}
    ${items.length ? `<div class="tools"><label class="search"><span class="sr">${t('search')}</span><svg><use href="#i-search"/></svg><input id="q" type="search" placeholder="${t('searchPh')}" value="${esc(query)}" autocomplete="off"></label>
    <div class="seg" role="group" aria-label="${t('filter')}">${seg}</div>
    <label><span class="sr">${t('sort')}</span><select class="sort" id="sort"><option value="left"${s === 'left' ? ' selected' : ''}>${t('sortLeft')}</option><option value="new"${s === 'new' ? ' selected' : ''}>${t('sortNew')}</option><option value="price"${s === 'price' ? ' selected' : ''}>${t('sortPrice')}</option></select></label>
    <label><span class="sr">${t('category')}</span><select class="sort" id="catF"><option value="all">${t('allCats')}</option>${cats.map(k => `<option value="${k}"${catFilter === k ? ' selected' : ''}>${esc(catName(k))}</option>`).join('')}</select></label>
    <div class="seg vseg" role="group"><button aria-pressed="${S.view !== 'grid'}" data-view="list" aria-label="${t('viewList')}" title="${t('viewList')}"><svg><use href="#i-rows"/></svg></button><button aria-pressed="${S.view === 'grid'}" data-view="grid" aria-label="${t('viewGrid')}" title="${t('viewGrid')}"><svg><use href="#i-grid"/></svg></button></div></div>` : ''}
    ${body}`;
}

/* ---------- сроки: календарь ---------- */
let calMonth = null, calSel = null;
function deadlineEvents(all) {
  const evs = [];
  all.forEach(x => {
    if (x.warrantyMonths) evs.push({ x, d: x.wEnd, k: 'w' });
    if (x.returnDays) evs.push({ x, d: x.rEnd, k: 'r' });
    if (x.activeRepair) evs.push({ x, d: addDays(parse(x.activeRepair.from), 45), k: 'rep' });
  });
  return evs.sort((a, b) => a.d - b.d);
}
function evRow(e) {
  const tt = today(), l = diff(tt, e.d);
  const pill = l < 0 ? `<span class="pill g">${t('pillPast')}</span>` : e.k === 'rep' ? `<span class="pill rep">${t('calLegendRep')}</span>` : e.k === 'r' ? `<span class="pill r">${t('pillRet')}</span>` : l <= S.remind ? `<span class="pill s">${t('pillIn', { n: l })}</span>` : `<span class="pill w">${t('pillWar')}</span>`;
  return `<button class="ev" data-open="${esc(e.x.id)}"><div class="day">${e.d.getDate()}<small>${esc(monthName(e.d, 'short'))}${e.d.getFullYear() !== tt.getFullYear() ? ' ' + e.d.getFullYear() : ''}</small></div><div><b>${esc(e.x.name)}</b><span>${e.k === 'r' ? t('tlRet') : e.k === 'rep' ? t('repDue') : t('tlWar')}${e.x.store ? ', ' + esc(e.x.store) : ''}</span></div>${pill}</button>`;
}
function timeline(all) {
  const tt = today();
  if (!calMonth) calMonth = new Date(tt.getFullYear(), tt.getMonth(), 1);
  if (!calSel) calSel = iso(tt);
  const evs = deadlineEvents(all);
  const byDay = {}; evs.forEach(e => { const k = iso(e.d); (byDay[k] = byDay[k] || []).push(e); });
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  const start = addDays(calMonth, -((calMonth.getDay() + 6) % 7));
  const weeks = Math.ceil((((calMonth.getDay() + 6) % 7) + new Date(y, m + 1, 0).getDate()) / 7);
  const wd = [...Array(7)].map((_, i) => new Intl.DateTimeFormat(L._locale, { weekday: 'short' }).format(new Date(2024, 0, 1 + i)).replace('.', ''));
  let cells = '';
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(start, i), k = iso(d), list = byDay[k] || [];
    const dots = list.slice(0, 3).map(e => { const l = diff(tt, e.d); return `<i class="${e.k === 'rep' ? 'rep' : e.k === 'r' ? 'r' : l >= 0 && l <= S.remind ? 's' : 'w'}${l < 0 ? ' past' : ''}"></i>`; }).join('');
    cells += `<button class="cd${d.getMonth() !== m ? ' other' : ''}${k === iso(tt) ? ' today' : ''}${k === calSel ? ' sel' : ''}${list.length ? ' has' : ''}" data-day="${k}" aria-label="${esc(fmtDate(d))}${list.length ? ', ' + list.length : ''}" aria-pressed="${k === calSel}"><span>${d.getDate()}</span>${dots ? `<em>${dots}</em>` : ''}</button>`;
  }
  const selD = parse(calSel), selList = byDay[calSel] || [];
  const upcoming = evs.filter(e => e.d >= tt).slice(0, 6);
  return `<div class="head"><div><h1>${t('tlTitle')}</h1><p>${t('tlLead')}</p></div></div>
  <div class="cal-wrap enter">
    <section class="card cal">
      <div class="cal-h"><h2>${monthName(calMonth)} ${y}</h2><div class="cal-nav"><button class="btn sm" data-act="cal-today">${t('calToday')}</button><button class="icon-btn" data-act="cal-prev" aria-label="${t('calPrev')}"><svg><use href="#i-back"/></svg></button><button class="icon-btn flip" data-act="cal-next" aria-label="${t('calNext')}"><svg><use href="#i-back"/></svg></button></div></div>
      <div class="cal-g cal-wd">${wd.map(w => `<span>${esc(w)}</span>`).join('')}</div>
      <div class="cal-g">${cells}</div>
      <div class="cal-leg"><span><i class="w"></i>${t('calLegendW')}</span><span><i class="r"></i>${t('calLegendR')}</span><span><i class="s"></i>${t('calLegendS')}</span><span><i class="rep"></i>${t('calLegendRep')}</span></div>
    </section>
    <aside class="cal-side">
      <section class="card"><h2 class="sec-title">${esc(fmtDate(selD))}</h2>${selList.length ? selList.map(evRow).join('') : `<p class="small-lead" style="margin:8px 0 0">${t('calNone')}</p>`}</section>
      <section class="card"><h2 class="sec-title">${t('calUpcoming')}</h2>${upcoming.length ? upcoming.map(evRow).join('') : `<p class="small-lead" style="margin:8px 0 0">${t('homeNoNext')}</p>`}</section>
    </aside>
  </div>`;
}

/* ---------- статистика ---------- */
function statsView(all) {
  const cur = S.mainCurrency;
  const head = `${brandM}<div class="head"><div><h1>${t('statsTitle')}</h1><p>${t('statsLead', { cur: esc(cur + ' ' + curSymbol(cur)) })}</p></div></div>`;
  if (!all.length) return head + `<div class="empty"><h2>${t('statsTitle')}</h2><p>${t('statsEmpty')}</p><button class="btn primary" data-act="new">${t('addReceipt')}</button></div>`;
  const val = x => Rates.conv(x.price, x.currency, cur);
  const total = totalIn(all, cur), prot = totalIn(all.filter(x => x.status !== 'gone'), cur);
  const soon = all.filter(x => x.status === 'soon').length;
  // по месяцам — последние 12
  const tt = today(); const months = [];
  for (let i = 11; i >= 0; i--) { const d = new Date(tt.getFullYear(), tt.getMonth() - i, 1); months.push({ d, sum: 0, n: 0 }); }
  all.forEach(x => { const m = months.find(m => m.d.getFullYear() === x.p.getFullYear() && m.d.getMonth() === x.p.getMonth()); const v = val(x); if (m && v != null) { m.sum += v; m.n++; } });
  const maxM = Math.max(1, ...months.map(m => m.sum));
  const bars = months.map(m => `<div class="mcol" title="${esc(monthName(m.d) + ' ' + m.d.getFullYear() + ': ' + money(Math.round(m.sum), cur))}"><span class="mv num">${m.sum ? esc(compact(m.sum, cur)) : ''}</span><i style="height:${(m.sum / maxM * 100).toFixed(1)}%"></i><span class="ml">${esc(monthName(m.d, 'short').slice(0, 3))}</span></div>`).join('');
  // по категориям
  const byCat = {}; all.forEach(x => { const v = val(x); if (v == null) return; byCat[x.category] = byCat[x.category] || { sum: 0, n: 0 }; byCat[x.category].sum += v; byCat[x.category].n++; });
  const cats = Object.entries(byCat).sort((a, b) => b[1].sum - a[1].sum); const maxC = Math.max(1, ...cats.map(c => c[1].sum));
  const catRows = cats.map(([k, c]) => `<div class="hrow"><span class="hl"><svg><use href="#c-${k}"/></svg>${esc(catName(k))}</span><span class="hb"><i style="width:${(c.sum / maxC * 100).toFixed(1)}%"></i></span><span class="hv num">${esc(money(Math.round(c.sum), cur))}</span></div>`).join('');
  // магазины
  const bySt = {}; all.forEach(x => { const k = (x.store || '').trim() || t('storeUnknown'); const v = val(x); bySt[k] = bySt[k] || { sum: 0, n: 0 }; bySt[k].n++; if (v != null) bySt[k].sum += v; });
  const stores = Object.entries(bySt).sort((a, b) => b[1].n - a[1].n || b[1].sum - a[1].sum).slice(0, 6);
  const storeRows = stores.map(([k, s]) => `<li><span>${esc(k)}</span><span class="num">${s.n}</span><span class="num">${esc(money(Math.round(s.sum), cur))}</span></li>`).join('');
  const reps = all.flatMap(x => x.repairs || []); const repDays = all.reduce((s, x) => s + (x.warrantyMonths ? x.ext : 0), 0);
  const ratesNote = Rates.data && Rates.data.date && all.some(x => x.currency !== cur) ? t('statsRatesNote', { date: fmtDate(parse(Rates.data.date)) }) : '';
  const missed = total.missed ? t('statsNoRates') : '';
  return head + `<div class="kpis enter">
      <div class="kpi main"><span>${t('statsTotal')}</span><b class="num">${esc(sumText(all, cur))}</b><small>${t('statsPurchases', { n: all.length, purchases: tp('purchases', all.length) })}</small></div>
      <div class="kpi"><span>${t('statsProtected')}</span><b class="num">${esc(sumText(all.filter(x => x.status !== 'gone'), cur))}</b></div>
      <div class="kpi"><span>${t('statsSoon')}</span><b class="num">${soon}</b></div>
      <div class="kpi"><span>${t('statsRepairs')}</span><b class="num">${reps.length}</b><small>${reps.length ? t('statsRepairsText', { n: reps.length, repairs: tp('repairs', reps.length), d: repDays, days: days(repDays) }) : t('statsNoRepairs')}</small></div>
    </div>
    <div class="card chart"><h2 class="sec-title">${t('statsByMonth')}</h2><div class="mbars">${bars}</div></div>
    <div class="two-col">
      <div class="card"><h2 class="sec-title">${t('statsByCat')}</h2><div class="hrows">${catRows}</div></div>
      <div class="card"><h2 class="sec-title">${t('statsStores')}</h2><ul class="stores">${storeRows}</ul></div>
    </div>
    ${ratesNote || missed ? `<p class="note">${esc([ratesNote, missed].filter(Boolean).join(' '))}</p>` : ''}`;
}
function compact(n, cur) { try { return new Intl.NumberFormat(L._locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n); } catch { return Math.round(n); } }

/* ---------- карточка чека ---------- */
function detail(x) {
  lastId = x.id;
  const cls = x.status === 'soon' ? 'soon' : x.status === 'gone' ? 'gone' : '';
  const C = 2 * Math.PI * 70;
  const remain = x.warrantyMonths ? Math.max(0, 1 - x.frac) : 0;
  const big = x.status === 'gone' ? '0' : x.status === 'ret' ? x.rLeft : x.left;
  const lab = x.status === 'ret' ? t('gaugeRet') : x.status === 'gone' ? t('gaugeGone') : t('gaugeLeft', { days: days(x.left) });
  const to = C * (1 - (x.status === 'ret' ? Math.max(0, x.rLeft / (x.returnDays || 1)) : remain));
  return `<button class="back" data-back><svg><use href="#i-back"/></svg>${t('back')}</button>
  <div class="dgrid enter">
    <div class="card d-hero ${cls}" style="view-transition-name:t-${esc(x.id)}">
      <div>${x.cover ? `<button class="d-cover" data-act="cover-view"><img src="${x.cover}" alt=""></button>` : ''}<div class="t-cat"><svg><use href="#c-${x.category}"/></svg>${esc(catName(x.category))}</div>
      <h1>${esc(x.name)}</h1><div class="num price-big">${esc(money(x.price, x.currency))}</div></div>
      <div class="gauge" role="img" aria-label="${big} ${esc(lab)}"><svg viewBox="0 0 160 160"><circle cx="80" cy="80" r="70" fill="none" stroke="var(--paper2)" stroke-width="12"/><circle class="fg" cx="80" cy="80" r="70" fill="none" stroke="var(--c)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-to="${to}"/></svg>
      <div class="c"><span class="num">${big}</span><small>${esc(lab)}</small></div></div>
      <div class="deadlines">
        <div class="dl${!x.warrantyMonths || x.left < 0 ? ' off' : ''}"><span>${t('warranty')} ${x.warrantyMonths ? term(+x.warrantyMonths) : t('warrantyNone')}</span><b>${x.warrantyMonths ? t('until', { date: fmtDate(x.wEnd) }) : '—'}</b>${x.ext && x.warrantyMonths ? `<small>${t('extRepair', { n: x.ext, days: days(x.ext) })}</small>` : ''}</div>
        <div class="dl${!x.returnDays || x.rLeft < 0 ? ' off' : ''}"><span>${t('retNoReason')}</span><b>${x.returnDays ? t('until', { date: fmtDate(x.rEnd) }) : t('retNone')}</b></div>
      </div>
    </div>
    ${checkCard(x)}
    ${repairsCard(x)}
    <div class="card ph"><h3 class="sec-title">${t('docsTitle')}</h3><div class="photos">
      ${(x.photos || []).map((p, i) => `<button data-photo="${i}" aria-label="${t('docOpen')} ${i + 1}"><img src="${p}" alt=""></button>`).join('')}
      ${(x.docs || []).map(d => `<button class="doc" data-doc="${esc(d.id)}"><svg><use href="#i-doc"/></svg><b>${esc((L.docKinds || I18N.ru.docKinds)[d.kind] || d.kind)}</b><small>${esc(d.name)}</small></button>`).join('')}
      <button class="addp" data-act="add-photo">${t('addPhoto')}</button><button class="addp" data-act="add-doc">${t('addDoc')}</button></div></div>
    <div class="card rw"><dl class="rows">
      <dt>${t('store')}</dt><dd>${esc(x.store || '—')}</dd>
      <dt>${t('purchaseDate')}</dt><dd>${esc(fmtDate(x.p))}</dd>
      <dt>${t('serial')}</dt><dd>${esc(x.serial || '—')}</dd>
      <dt>${t('notes')}</dt><dd>${esc(x.notes || '—')}</dd>
    </dl></div>
    <div class="card side"><h3>${t('brokeTitle')}</h3>
      <div class="law">${x.status === 'gone' ? `<p>${t('brokeGone')}</p>` : `<p>${t('brokeOk')}</p><p>${t('broke45')}</p>`}</div>
      ${x.returnDays ? `<div class="retc${x.rLeft < 0 ? ' off' : ''}"><h4>${t('retCondTitle')}</h4><ul>${(L.retCond || I18N.ru.retCond).map(c => `<li>${esc(c)}</li>`).join('')}</ul>${x.category === 'wear' ? `<p class="warn">${t('retCondWear')}</p>` : ''}</div>` : ''}
      <p class="disc">${t('disclaimer')} ${t('notLegal')}</p>
      <div class="actions"><button class="btn primary wide" data-act="claim"><svg><use href="#i-doc"/></svg>${t('makeClaim')}</button>
      <button class="btn wide" data-act="service"><svg><use href="#i-pin"/></svg>${t('whereRepair')}</button>
      <button class="btn" data-act="ics"><svg><use href="#i-cal"/></svg>${t('toCalendar')}</button>
      <button class="btn" data-act="edit"><svg><use href="#i-edit"/></svg>${t('edit')}</button>
      <button class="btn" data-act="print"><svg><use href="#i-doc"/></svg>${t('printPdf')}</button>
      <button class="btn" data-act="share"><svg><use href="#i-copy"/></svg>${navigator.share ? t('share') : t('copy')}</button>
      <button class="btn danger wide" data-act="delete"><svg><use href="#i-trash"/></svg>${t('deleteReceipt')}</button></div>
    </div>
  </div>`;
}
function checkCard(x) {
  if (!x.warrantyMonths || x.status === 'gone') return '';
  const list = (CHECKLISTS[G.lang] || CHECKLISTS.ru)[x.category] || CHECKLISTS.ru.other;
  const done = x.checks || [];
  const near = x.status === 'soon' || x.left <= Math.max(S.remind, 14);
  const body = `<p class="small-lead">${near ? t('checkLead') : t('checkLeadEarly')}</p>
    <ul class="checks">${list.map((c, i) => `<li><label><input type="checkbox" data-check="${i}"${done.includes(i) ? ' checked' : ''}><span>${esc(c)}</span></label></li>`).join('')}</ul>
    <div class="check-foot"><span>${t('checkDone', { n: done.filter(i => i < list.length).length, m: list.length })}</span><span class="row-c"><button class="btn" data-act="check-ok">${t('checkAllGood')}</button><button class="btn primary" data-act="claim">${t('checkProblem')}</button></span></div>`;
  return near ? `<div class="card ck soon-ck"><h3 class="sec-title">${t('checkTitle')}</h3>${body}</div>`
    : `<details class="card ck"><summary><h3 class="sec-title">${t('checkTitle')}</h3></summary>${body}</details>`;
}
function repairsCard(x) {
  const a = x.activeRepair, done = (x.repairs || []).filter(r => r.to);
  let now = '';
  if (a) {
    const d = x.repairDays, late = d > 45;
    now = `<div class="rp-now${late ? ' late' : ''}"><p>${t('repairGiven', { date: fmtDate(parse(a.from)) })}${a.place ? esc(t('repairAt', { place: a.place })) : ''}${a.note ? '. ' + esc(a.note) : ''}</p>
    <span class="num">${d}</span> ${t('repairOf')}<div class="rp-bar"><i style="width:${Math.min(100, d / 45 * 100).toFixed(1)}%"></i></div>
    <p>${late ? t('repairLate') : t('repairDue', { date: fmtDate(addDays(parse(a.from), 45)) })}</p>
    <button class="btn primary" data-act="repair-end">${t('repairEnd')}</button></div>`;
  }
  return `<div class="card rp"><div class="rp-head"><h3 class="sec-title">${t('repairsTitle')}</h3>${a ? '' : `<button class="btn" data-act="repair-start">${t('repairStart')}</button>`}</div>${now}
  ${done.length ? `<ul class="rp-list">${done.map(r => `<li><div>${esc(fmtDate(parse(r.from)))} — ${esc(fmtDate(parse(r.to)))}<br><span>${esc([r.place, r.note].filter(Boolean).join(', ') || t('repairNoNotes'))}</span></div><b>+${diff(parse(r.from), parse(r.to))}</b></li>`).join('')}</ul>` : a ? '' : `<p class="rp-empty">${t('repairEmpty')}</p>`}</div>`;
}

/* ---------- личный кабинет ---------- */
function curCard() {
  return `<div class="card"><h2>${t('curCardTitle')}</h2><p>${t('curText')}</p>
    <div class="f" style="margin-top:0;max-width:320px"><label for="mainCur">${t('curTitle')}</label><select id="mainCur">${CURRENCIES.map(c => `<option value="${c}"${S.mainCurrency === c ? ' selected' : ''}>${esc(curSymbol(c))} ${c}</option>`).join('')}</select></div>
    <div class="f"><label>${t('combineTitle')}</label><div class="seg mini-seg" role="group"><button type="button" data-act="combine" data-v="0" aria-pressed="${!S.combine}">${t('combineSplit')}</button><button type="button" data-act="combine" data-v="1" aria-pressed="${!!S.combine}">${t('combineOne')}</button></div><span class="hint">${t('combineText')}</span></div></div>`;
}
function profileView(all) {
  const active = all.filter(x => x.status !== 'gone');
  const prot = totalIn(active, S.mainCurrency);
  const soon = all.filter(x => x.status === 'soon').length;
  const p = S.profile;
  const minis = `<div class="minis"><div><b class="num">${all.length}</b><span>${t('profileReceipts')}</span></div><div><b class="num">${esc(sumText(active, S.mainCurrency))}</b><span>${t('profileProtected')}</span></div><div><b class="num">${soon}</b><span>${t('profileSoon')}</span></div></div>`;
  const links = `<div class="card links"><h2>${t('moreTitle')}</h2>
      <button data-go="stats"><svg><use href="#i-stats"/></svg>${t('openStats')}</button>
      <button data-go="timeline"><svg><use href="#i-time"/></svg>${t('navTimeline')}</button>
      <button data-go="support"><svg><use href="#i-chat"/></svg>${t('openSupport')}</button>
      <button data-go="help"><svg><use href="#i-book"/></svg>${t('openHelp')}</button>
      <button data-go="settings"><svg><use href="#i-set"/></svg>${t('openSettings')}</button></div>`;
  const pform = `<form class="card" id="pform"><h2>${t('personalTitle')}</h2><p>${user ? t('personalText') : t('personalTextGuest')}</p>
      <div class="two">${user ? `<div class="f" style="margin-top:0"><label for="pn">${t('displayName')}</label><input id="pn" name="name" value="${esc(user.name)}" autocomplete="nickname"></div>` : ''}
      <div class="f"${user ? ' style="margin-top:0"' : ''}><label for="pp">${t('phone')}</label><input id="pp" name="phone" value="${esc(p.phone)}" type="tel" inputmode="tel" autocomplete="tel" placeholder="+7 900 000-00-00"></div></div>
      <div class="f"><label for="pf">${t('fio')}</label><input id="pf" name="fio" value="${esc(p.fio)}" autocomplete="name"></div>
      <div class="f"><label for="pa">${t('address')}</label><input id="pa" name="addr" value="${esc(p.addr)}" autocomplete="street-address"></div>
      <div class="btns" style="margin-top:16px"><button class="btn primary" data-act="save-profile">${t('saveChanges')}</button></div></form>`;
  if (!user) {
    return `<div class="head"><div><h1>${t('profileTitle')}</h1><p>${t('cabLead')}</p></div></div>
    <div class="set enter">
      <div class="card pcard guest"><span class="ava big guest"><svg><use href="#i-user"/></svg></span><div><h2>${Cloud.enabled ? t('cabGuestTitle') : t('profileGuest')}</h2><p>${Cloud.enabled ? t('cabGuestText') : t('authNoCloud')}</p>
       ${Cloud.enabled ? `<div class="row-c" style="justify-content:flex-start;margin-top:14px"><button class="btn primary" data-act="auth-signup">${t('welcomeSignup')}</button><button class="btn" data-act="auth-login">${t('welcomeLogin')}</button></div>` : ''}</div></div>
      ${pform}${curCard()}${links}
    </div>`;
  }
  return `<div class="head"><div><h1>${t('profileTitle')}</h1><p>${t('cabLead')}</p></div></div>
  <div class="set enter">
    <div class="card pcard"><span class="ava big">${esc(initials(user.name))}</span><div class="pc-main"><h2>${esc(user.name)}</h2><p>${esc(user.email)}</p>${user.created ? `<p class="small">${t('profileSince', { date: fmtDate(new Date(user.created)) })}</p>` : ''}</div><button class="btn" data-act="logout"><svg><use href="#i-out"/></svg>${t('menuLogout')}</button></div>
    ${minis}
    ${pform}
    ${curCard()}
    <div class="card"><h2>${t('loginSecurity')}</h2>
      <dl class="secrows">
        <dt>${t('emailLabel')}</dt><dd>${esc(user.email)}</dd><dd><button class="btn" data-act="change-email">${t('changeEmail')}</button></dd>
        <dt>${t('passLabel')}</dt><dd>••••••••</dd><dd><button class="btn" data-act="change-pass">${t('changePass')}</button></dd>
        <dt>${t('appLock')}</dt><dd>${S.pinHash ? t('appLockOn') : t('appLockOff')}</dd><dd><button class="btn" data-act="${S.pinHash ? 'pin-off' : 'pin-set'}">${S.pinHash ? t('pinOff') : t('setup')}</button></dd>
      </dl>
      <div class="btns" style="margin-top:16px"><button class="btn" data-act="logout"><svg><use href="#i-out"/></svg>${t('logout')}</button><button class="btn danger" data-act="delete-account">${t('deleteAccount')}</button></div></div>
    <div class="card"><h2>${t('syncTitle')}</h2><p class="sync" id="syncLine">${syncLine()}</p><div class="btns"><button class="btn" data-act="sync">${t('syncNow')}</button></div></div>
    ${links}
  </div>`;
}

/* ---------- настройки ---------- */
let installEvt = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (route === 'settings') render(); });
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone || !!window.Capacitor || /Electron/.test(navigator.userAgent);
function installCard() {
  if (standalone() || DEMO) return '';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  return `<div class="card"><h2>${t('installTitle')}</h2><p>${ios ? t('installIos') : t('installText')}</p>
  <div class="btns">${installEvt ? `<button class="btn primary" data-act="install">${t('install')}</button>` : ''}<a class="btn" href="${esc(CFG.site || '')}#download" target="_blank" rel="noopener">${t('installOther')}</a></div></div>`;
}
function settingsView() {
  const r = S.remind;
  const perm = ('Notification' in window) ? Notification.permission : 'unsupported';
  return `${brandM}<div class="head"><div><h1>${t('setTitle')}</h1><p>${t('setLead')}</p></div></div>
  <div class="set enter">
    <div class="card"><h2>${t('remindTitle')}</h2><p>${t('remindText')}</p>
      <div class="chips" role="group">${[3, 7, 14, 30].map(d => `<button aria-pressed="${r === d}" data-remind="${d}">${t('remindN', { n: d, days: days(d) })}</button>`).join('')}</div>
      <div class="btns" style="margin-top:16px"><button class="btn" data-act="notify"><svg><use href="#i-bell"/></svg>${perm === 'granted' ? t('notifOn') : t('notifEnable')}</button></div></div>
    <div class="card"><h2>${t('langTitle')}</h2><p>${t('langText')}</p>
      <div class="chips" role="group"><button aria-pressed="${G.lang === 'ru'}" data-lang="ru">Русский</button><button aria-pressed="${G.lang === 'en'}" data-lang="en">English</button></div></div>
    <div class="card"><h2>${t('pinTitle')}</h2><p>${t('pinText')}</p>
      <div class="btns">${S.pinHash ? `<button class="btn" data-act="pin-set">${t('pinChange')}</button><button class="btn danger" data-act="pin-off">${t('pinOff')}</button>` : `<button class="btn" data-act="pin-set">${t('pinSet')}</button>`}</div></div>
    ${installCard()}
    <div class="card"><h2>${t('themeTitle')}</h2><p>${t('themeText')}</p>
      <div class="chips" role="group">${[['auto', 'themeAuto'], ['light', 'themeLight'], ['dark', 'themeDark']].map(([k, l]) => `<button aria-pressed="${G.theme === k}" data-theme-set="${k}">${t(l)}</button>`).join('')}</div></div>
    <div class="card"><h2>${t('backupTitle')}</h2><p>${t('backupText')}</p>
      <div class="btns"><button class="btn" data-act="export">${t('backupSave')}</button><button class="btn" data-act="import">${t('backupLoad')}</button>${DEMO ? `<button class="btn" data-act="demo">${t('addDemo')}</button>` : ''}<button class="btn danger" data-act="wipe">${t('wipe')}</button></div></div>
    <p class="note">${t('versionBuild', { v: esc(CFG.version || ''), b: esc(CFG.build || 'dev') })}. ${t('supTgNote', { tg: esc(CFG.supportTelegram || '') })}</p>
  </div>`;
}

/* ---------- инструкции ---------- */
let helpQ = '', helpOpen = null;
function helpView() {
  const arts = HELP[G.lang] || HELP.ru;
  const q = helpQ.trim().toLowerCase();
  const list = arts.filter(a => !q || (a.title + ' ' + a.steps.join(' ') + ' ' + a.kw.join(' ')).toLowerCase().includes(q));
  return `${brandM}<div class="head"><div><h1>${t('helpTitle')}</h1><p>${t('helpLead')}</p></div></div>
  <label class="search help-s"><span class="sr">${t('helpSearch')}</span><svg><use href="#i-search"/></svg><input id="hq" type="search" placeholder="${t('helpSearch')}" value="${esc(helpQ)}" autocomplete="off"></label>
  <div class="helps enter">${list.map(a => `<details class="card hart" id="h-${a.id}"${helpOpen === a.id ? ' open' : ''}><summary><h2>${esc(a.title)}</h2></summary><ol>${a.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>${a.tip ? `<p class="tip">${esc(a.tip)}</p>` : ''}</details>`).join('') || `<div class="empty"><p>${t('helpNone')}</p></div>`}</div>
  <div class="help-foot"><button class="btn primary" data-go="support"><svg><use href="#i-chat"/></svg>${t('helpAsk')}</button></div>`;
}

/* ---------- поддержка: ассистент ---------- */
const Chat = { msgs: [], flow: null, ticket: null, started: false };
function botSay(text, chips, extra) { Chat.msgs.push({ from: 'bot', text, chips: chips || null, extra: extra || null }); }
function meSay(text) { Chat.msgs.push({ from: 'me', text }); }
function startChat() {
  if (Chat.started) return; Chat.started = true; Chat.msgs = []; Chat.flow = null;
  botSay(t('supHello', { name: user ? ', ' + user.name : '' }), (L.supTopics || I18N.ru.supTopics).map((l, i) => ({ l, v: 'topic:' + i })));
}
function supportView() {
  startChat();
  const tk = S.tickets || [];
  const bubbles = Chat.msgs.map((m, i) => `<div class="msg ${m.from}">${m.from === 'bot' ? '<span class="bava"><svg><use href="#logo"/></svg></span>' : ''}<div class="bub">${m.html || esc(m.text).replace(/\n/g, '<br>')}${m.extra || ''}${m.chips && i === Chat.msgs.length - 1 ? `<div class="qchips">${m.chips.map(c => `<button data-chip="${esc(c.v)}">${esc(c.l)}</button>`).join('')}</div>` : ''}</div></div>`).join('');
  return `${brandM}<div class="head"><div><h1>${t('supTitle')}</h1><p>${t('supLead')}</p></div>${Chat.msgs.length > 1 ? `<button class="btn" data-act="chat-reset">${t('supClear')}</button>` : ''}</div>
  <div class="chat"><div class="chat-log" id="chatLog" aria-live="polite">${bubbles}<div class="msg bot typing" id="typing" hidden><span class="bava"><svg><use href="#logo"/></svg></span><div class="bub"><i></i><i></i><i></i></div></div></div>
  <form class="chat-in" id="chatForm"><label class="sr" for="chatText">${t('supPh')}</label><textarea id="chatText" rows="1" placeholder="${t('supPh')}"></textarea><button class="btn primary" aria-label="${t('supSend')}"><svg><use href="#i-send"/></svg></button></form></div>
  ${tk.length ? `<div class="card tickets"><h2 class="sec-title">${t('supHistory')}</h2><ul>${tk.slice().reverse().map(k => `<li><b>${t('supTicketNo', { n: k.n })}</b><span>${esc(k.topic)}, ${esc(fmtDate(new Date(k.at)))}</span><em>${t('supSentTg')}</em></li>`).join('')}</ul></div>` : ''}`;
}
function afterSupport() { const log = $('#chatLog'); if (log) log.scrollTop = log.scrollHeight; }
function chatRefresh() { if (route !== 'support') return; const y = scrollY; view.innerHTML = supportView(); scrollTo(0, y); afterSupport(); const f = $('#chatText'); if (f && matchMedia('(min-width:861px)').matches) f.focus(); }
function typing(fn) { const el = $('#typing'); if (el) { el.hidden = false; afterSupport(); } setTimeout(() => { fn(); chatRefresh(); }, reduced ? 0 : 650); }
function findArticles(text) {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(w => w.length > 1);
  const arts = HELP[G.lang] || HELP.ru;
  return arts.map(a => { let s = 0; for (const k of a.kw) { if (k.includes(' ')) { if (text.toLowerCase().includes(k)) s += 2; } else if (words.some(w => w.startsWith(k) || (k.length > 4 && k.startsWith(w) && w.length > 3))) s += 1; } return { a, s }; }).filter(x => x.s > 0).sort((x, y) => y.s - x.s);
}
function articleHtml(a) { return `<b>${esc(a.title)}</b><ol>${a.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>${a.tip ? `<p class="tip">${esc(a.tip)}</p>` : ''}`; }
function answerArticle(a) { Chat.msgs.push({ from: 'bot', html: articleHtml(a), chips: [{ l: t('supYes'), v: 'yes' }, { l: t('supNo'), v: 'human' }] }); }
const HUMAN = /челов|оператор|живой|поддержк|сотрудник|связат|human|person|operator|agent|real/i;
function userInput(text) {
  text = text.trim(); if (!text) return;
  meSay(text); chatRefresh();
  typing(() => {
    if (Chat.flow === 'desc') { Chat.ticket.desc = text; Chat.flow = 'contact'; askContact(); return; }
    if (Chat.flow === 'contact') { Chat.ticket.contact = text; finishTicket(); return; }
    if (Chat.flow === 'topic') { Chat.ticket.topic = text; Chat.flow = 'desc'; botSay(t('supAskDesc')); return; }
    if (HUMAN.test(text) && text.length < 60) { startTicket(); return; }
    const found = findArticles(text);
    if (found.length && found[0].s >= 1) { answerArticle(found[0].a); Chat.lastQ = text; }
    else { Chat.lastQ = text; botSay(t('supDunno'), [...(HELP[G.lang] || HELP.ru).slice(0, 3).map(a => ({ l: a.title, v: 'art:' + a.id })), { l: (L.supTopics || I18N.ru.supTopics)[5], v: 'human' }]); }
  });
}
function startTicket() { Chat.ticket = { desc: Chat.lastQ || '' }; Chat.flow = 'topic'; botSay(t('supAskTopic'), (L.supTopicsT || I18N.ru.supTopicsT).map(l => ({ l, v: 'tt:' + l }))); }
function askContact() { const ch = [{ l: t('supContactSkip'), v: 'contact:tg' }]; if (user) ch.unshift({ l: user.email, v: 'contact:' + user.email }); botSay(t('supAskContact'), ch); }
function device() { const ua = navigator.userAgent; const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other'; const app = window.Capacitor ? 'Android app' : /Electron/.test(ua) ? 'Desktop app' : standalone() ? 'Installed web app' : 'Browser'; return `${os}, ${app}`; }
function finishTicket() {
  const k = Chat.ticket; k.n = Math.floor(10000 + Math.random() * 89999); k.at = Date.now();
  const lines = [`${t('supTicketNo', { n: k.n })}`, `${t('supTicketTopic')}: ${k.topic}`, `${t('supTicketDesc')}: ${k.desc || '—'}`, `${t('supTicketContact')}: ${k.contact || '—'}`, `${t('supTicketApp')}: Warrantly ${CFG.version || ''}, ${G.lang.toUpperCase()}, ${user ? (G.lang === 'ru' ? 'с аккаунтом' : 'account') : (G.lang === 'ru' ? 'без аккаунта' : 'guest')}, ${items.length} ${tp('receipts', items.length)}`, `${t('supTicketDevice')}: ${device()}`];
  k.text = lines.join('\n');
  Chat.flow = null; Chat.ticketReady = k;
  S.tickets = [...(S.tickets || []), { n: k.n, topic: k.topic, at: k.at }].slice(-20); saveS();
  Chat.msgs.push({ from: 'bot', text: t('supSummary'), extra: `<pre class="tk">${esc(k.text)}</pre><div class="qchips"><button class="tg" data-act="send-tg"><svg><use href="#i-send"/></svg>${t('supToTg')}</button><button data-act="chat-reset">${t('supNew')}</button></div>` });
}
function sendTelegram() {
  const k = Chat.ticketReady; if (!k) return;
  const url = `https://t.me/${encodeURIComponent(CFG.supportTelegram || '')}?text=${encodeURIComponent(k.text)}`;
  copy(k.text, t('supTgOpened'));
  const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove();
}
function onChip(v) {
  const chipLabel = (() => { const last = Chat.msgs[Chat.msgs.length - 1]; const c = last && last.chips && last.chips.find(c => c.v === v); return c ? c.l : v; })();
  if (v === 'yes') { meSay(chipLabel); typing(() => botSay(t('supGlad'))); return chatRefresh(); }
  if (v === 'human') { meSay(chipLabel); typing(() => startTicket()); return chatRefresh(); }
  if (v.startsWith('topic:')) {
    const i = +v.slice(6); meSay(chipLabel); chatRefresh();
    if (i === 5) return typing(() => startTicket());
    const id = ['add', 'remind', 'account', 'claim', 'repair'][i]; const a = (HELP[G.lang] || HELP.ru).find(a => a.id === id);
    Chat.lastQ = chipLabel; return typing(() => answerArticle(a));
  }
  if (v.startsWith('art:')) { const a = (HELP[G.lang] || HELP.ru).find(a => a.id === v.slice(4)); meSay(chipLabel); chatRefresh(); return typing(() => answerArticle(a)); }
  if (v.startsWith('tt:')) { meSay(chipLabel); Chat.ticket.topic = v.slice(3); Chat.flow = 'desc'; chatRefresh(); return typing(() => { if (Chat.ticket.desc) { botSay(t('supAskDesc') + (G.lang === 'ru' ? '\n\nМожно дополнить вопрос: «' : '\n\nYou can add to your question: “') + Chat.ticket.desc + (G.lang === 'ru' ? '»' : '”')); } else botSay(t('supAskDesc')); }); }
  if (v.startsWith('contact:')) { const c = v.slice(8); meSay(chipLabel); Chat.ticket.contact = c === 'tg' ? 'Telegram' : c; chatRefresh(); return typing(() => finishTicket()); }
}

/* =====================================================================
   Шторка, формы, диалоги
   ===================================================================== */
const sheet = $('#sheet'), scrim = $('#scrim');
let draft = null;
function openSheet(html) { sheet.innerHTML = html; scrim.classList.add('on'); sheet.classList.add('on'); setTimeout(() => { const f = sheet.querySelector('[autofocus]'); f && matchMedia('(min-width:861px)').matches && f.focus(); }, 350); }
function closeSheet() { sheet.classList.remove('on'); if (!$('#dialog').classList.contains('on')) scrim.classList.remove('on'); draft = null; }
const xBtn = () => `<button class="icon-btn" data-act="close" aria-label="${t('close')}"><svg><use href="#i-x"/></svg></button>`;

function formHTML() {
  const d = draft;
  return `<header><h2 id="sheet-title">${d.id ? t('editReceipt') : t('newReceipt')}</h2>${xBtn()}</header>
  <form class="body" id="form" novalidate>
    <div class="drop" id="drop"><svg><use href="#i-cam"/></svg><div>${t('dropText')}</div>
    ${d.photos.length ? '' : `<div class="tips"><b>${t('photoTipsTitle')}</b><ul>${(L.photoTips || I18N.ru.photoTips).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`}
    <button type="button" class="btn" data-act="pick">${d.photos.length ? t('addSheet') : t('pickPhoto')}</button>
    ${d.photoWarn ? `<div class="pwarn" role="alert"><span>${t(d.photoWarn)}</span><button type="button" class="btn sm" data-act="retake">${t('photoRetake')}</button></div>` : ''}
    ${d.qr ? `<div class="qrnote">${t('qrDone')}</div>` : `<div class="hint">${t('qrHint')}</div>`}<div class="prev">${d.photos.map((p, i) => `<div><img src="${p}" alt=""><button type="button" data-rmphoto="${i}" aria-label="${t('removePhoto')}">×</button></div>`).join('')}</div></div>
    <div class="f"><label for="fn">${t('whatBought')}</label><input id="fn" name="name" value="${esc(d.name)}" placeholder="${t('whatBoughtPh')}" required autofocus autocomplete="off"></div>
    <div class="f"><label>${t('coverLabel')}</label><div class="cover-row">${d.cover ? `<img src="${d.cover}" alt=""><button type="button" class="btn sm" data-act="cover-rm">${t('coverRemove')}</button>` : `<button type="button" class="btn sm" data-act="cover-pick"><svg><use href="#i-cam"/></svg>${t('coverAdd')}</button>`}</div><span class="hint">${t('coverHint')}</span></div>
    <div class="f"><label for="fs">${t('store')}</label><input id="fs" name="store" value="${esc(d.store)}" list="stores" autocomplete="off"></div>
    <div class="price-row"><div class="f"><label for="fp">${t('priceLabel')}</label><input id="fp" name="price" value="${esc(d.price)}" inputmode="decimal"></div>
    <div class="f"><label for="fc">${t('currency')}</label><select id="fc" name="currency" class="cur-sel">${CURRENCIES.map(c => `<option value="${c}"${d.currency === c ? ' selected' : ''}>${esc(curSymbol(c))} ${c}</option>`).join('')}</select></div></div>
    ${(S.recentCur || []).length ? `<div class="recent" role="group" aria-label="${t('recentLabel')}"><span>${t('recentLabel')}:</span>${S.recentCur.slice(0, 4).map(c => `<button type="button" data-cur="${c}" aria-pressed="${d.currency === c}">${esc(curSymbol(c))} ${c}</button>`).join('')}</div>` : ''}
    <datalist id="stores">${[...new Set(items.map(i => i.store).filter(Boolean))].map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <div class="f"><label for="fd">${t('purchaseDate')}</label><input id="fd" type="date" name="purchaseDate" value="${esc(d.purchaseDate)}" max="${iso(today())}"></div>
    <div class="f"><label>${t('category')}</label><div class="chips sm" role="group">${CAT_KEYS.map(k => `<button type="button" aria-pressed="${d.category === k}" data-cat="${k}"><svg><use href="#c-${k}"/></svg>${esc(catName(k))}</button>`).join('')}</div></div>
    <div class="f"><label for="fw">${t('warrantyLabel')}</label>
      <div class="war-row"><select id="fw" data-wsel${d.warrantyMonths === '' && !d.customWar ? ' class="unset"' : ''}>${d.warrantyMonths === '' && !d.customWar ? `<option value="" selected disabled>${t('warSelect')}</option>` : ''}${WAR_OPTS.map(m => `<option value="${m}"${!d.customWar && d.warrantyMonths !== '' && +d.warrantyMonths === m ? ' selected' : ''}>${m ? term(m) : t('wNone')}</option>`).join('')}<option value="custom"${d.customWar ? ' selected' : ''}>${t('wCustom')}</option></select>
      ${d.customWar ? `<input aria-label="${t('customMonths')}" name="warrantyMonths" value="${esc(d.warrantyMonths)}" inputmode="numeric" class="mini-in" placeholder="${t('monthsPh')}" autofocus>` : `<input type="hidden" name="warrantyMonths" value="${esc(d.warrantyMonths)}">`}</div>
      ${(S.recentWar || []).length ? `<div class="recent"><span>${t('recentLabel')}:</span>${S.recentWar.slice(0, 4).map(m => `<button type="button" data-war="${m}" aria-pressed="${+d.warrantyMonths === m}">${m ? term(m) : t('wNone')}</button>`).join('')}</div>` : ''}
      <span class="hint">${t('warrantyHint')}</span></div>
    <div class="f"><label>${t('returnLabel')}</label><div class="seg mini-seg" role="group">${[[0, 'retNo'], [7, 'days7'], [14, 'days14'], [30, 'days30']].map(([n, l]) => `<button type="button" aria-pressed="${+d.returnDays === n}" data-ret="${n}">${t(l)}</button>`).join('')}</div>
      <span class="hint">${t('returnHint')}</span></div>
    <div class="f"><label for="fsn">${t('serial')}</label><input id="fsn" name="serial" value="${esc(d.serial)}" autocomplete="off"></div>
    <div class="f"><label for="fno">${t('notes')}</label><textarea id="fno" name="notes">${esc(d.notes)}</textarea></div>
  </form>
  <footer><button class="btn ghost" data-act="close">${t('cancel')}</button><button class="btn primary" data-act="save">${d.id ? t('save') : t('saveReceipt')}</button></footer>`;
}
const WAR_OPTS = [0, 3, 6, 12, 18, 24, 36, 60];
const newDraft = () => ({ id: null, name: '', store: '', price: '', currency: S.mainCurrency, purchaseDate: iso(today()), category: 'tech', warrantyMonths: '', returnDays: 0, serial: '', notes: '', photos: [] });
function syncDraft() { const f = $('#form'); if (!f || !draft) return; ['name', 'store', 'price', 'currency', 'purchaseDate', 'serial', 'notes', 'warrantyMonths'].forEach(k => { if (f.elements[k]) draft[k] = f.elements[k].value; }); }
function rerenderForm() { const sc = sheet.querySelector('.body')?.scrollTop || 0; sheet.innerHTML = formHTML(); sheet.querySelector('.body').scrollTop = sc; bindDrop(); }
function bindDrop() { const d = $('#drop'); if (!d) return; ['dragenter', 'dragover'].forEach(e => d.addEventListener(e, ev => { ev.preventDefault(); d.classList.add('over'); })); ['dragleave', 'drop'].forEach(e => d.addEventListener(e, ev => { ev.preventDefault(); d.classList.remove('over'); })); d.addEventListener('drop', ev => addFiles(ev.dataTransfer.files)); }
function openNew() { draft = newDraft(); openSheet(formHTML()); bindDrop(); }

function shrink(file) {
  return new Promise(res => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, 1400 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', .8)); };
    img.onerror = () => res(null); img.src = url;
  });
}
const readURL = f => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(null); r.readAsDataURL(f); });

let jsqrP = null;
function loadJsQR() { if (window.jsQR) return Promise.resolve(window.jsQR); if (!jsqrP) jsqrP = new Promise(res => { const tryS = (src, next) => { const sc = document.createElement('script'); sc.src = src; sc.onload = () => window.jsQR ? res(window.jsQR) : next(); sc.onerror = next; document.head.append(sc); }; tryS('vendor/jsQR.js', () => tryS('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js', () => res(null))); }); return jsqrP; }
async function scanQR(file) {
  try {
    const bmp = await createImageBitmap(file);
    if ('BarcodeDetector' in window) { try { const r = await new BarcodeDetector({ formats: ['qr_code'] }).detect(bmp); if (r[0]) return r[0].rawValue; } catch {} }
    const jsQR = await loadJsQR(); if (!jsQR) return null;
    for (const max of [1400, 900, 2000]) { const k = Math.min(1, max / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height); const r = jsQR(d.data, c.width, c.height, { inversionAttempts: 'attemptBoth' }); if (r && r.data) return r.data; }
  } catch {}
  return null;
}
// QR российского кассового чека: t=20261114T1530&s=40630.00&fn=...&i=...&fp=...&n=1
function parseReceiptQR(str) {
  if (!str || !/(^|[?&])t=\d{8}T\d{4}/.test(str)) return null;
  const q = new URLSearchParams(str.includes('?') ? str.split('?')[1] : str);
  const tt = q.get('t') || '', sum = parseFloat(q.get('s'));
  const date = `${tt.slice(0, 4)}-${tt.slice(4, 6)}-${tt.slice(6, 8)}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { date, sum: isFinite(sum) ? sum : null, fn: q.get('fn'), fd: q.get('i') };
}
let fileTarget = 'draft';
// Быстрая проверка снимка: слишком тёмный или размытый (дисперсия лапласиана по уменьшенной копии)
function photoQuality(url) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, 480 / Math.max(img.width, img.height)), w = Math.max(8, Math.round(img.width * k)), h = Math.max(8, Math.round(img.height * k));
        const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
        const d = g.getImageData(0, 0, w, h).data, gray = new Float32Array(w * h); let sum = 0;
        for (let i = 0; i < w * h; i++) { const v = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; gray[i] = v; sum += v; }
        const mean = sum / (w * h); let m = 0, m2 = 0, n = 0;
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; const lap = gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i]; m += lap; m2 += lap * lap; n++; }
        const varLap = n ? m2 / n - (m / n) ** 2 : 999;
        res(mean < 55 ? 'photoDark' : varLap < 35 ? 'photoBlurry' : null);
      } catch { res(null); }
    };
    img.onerror = () => res(null); img.src = url;
  });
}
async function addFiles(files) {
  const arr = [...files];
  if (fileTarget === 'doc') return addDocFile(arr[0]);
  const imgs = arr.filter(f => f.type.startsWith('image/'));
  const pdfs = arr.filter(f => f.type === 'application/pdf');
  if (!imgs.length && !pdfs.length) { toast(t('onlyImages')); return; }
  if (pdfs.length && route.startsWith('item-') && !draft) { for (const p of pdfs) await addDocFile(p); if (!imgs.length) return; }
  const out = (await Promise.all(imgs.map(shrink))).filter(Boolean);
  if (fileTarget === 'item' && route.startsWith('item-') && !draft) { const it = current(); it.photos = [...(it.photos || []), ...out]; await persist(it); render(); toast(t('photoAdded')); return; }
  if (fileTarget === 'cover') { if (!draft) return; syncDraft(); draft.cover = out[0]; rerenderForm(); return; }
  if (!draft) openNew();
  syncDraft(); draft.photos.push(...out);
  draft.photoWarn = null; for (const u of out) { const q = await photoQuality(u); if (q) { draft.photoWarn = q; break; } }
  rerenderForm();
  for (const f of imgs) { const qr = parseReceiptQR(await scanQR(f)); if (qr && draft) { syncDraft(); draft.purchaseDate = qr.date; if (qr.sum != null && !parseFloat(draft.price)) { draft.price = String(qr.sum); draft.currency = 'RUB'; } if (qr.fd && !draft.notes.includes('ФД')) draft.notes = (draft.notes ? draft.notes + '\n' : '') + `ФН ${qr.fn || '—'}, ФД ${qr.fd}`; draft.qr = true; rerenderForm(); toast(t('qrFilled')); break; } }
}
async function save() {
  syncDraft(); const d = draft; const n = $('#fn');
  if (!d.name.trim()) { n.setAttribute('aria-invalid', 'true'); n.focus(); toast(t('needName')); return; }
  if (String(d.warrantyMonths).trim() === '') { const w = $('#fw'); if (w) { w.setAttribute('aria-invalid', 'true'); w.focus(); w.scrollIntoView({ block: 'center' }); } toast(t('needWarranty')); return; }
  const old = d.id ? items.find(x => x.id === d.id) : null;
  const it = { ...(old || {}), ...d, name: d.name.trim(), store: d.store.trim(), price: parseFloat(String(d.price).replace(/\s/g, '').replace(',', '.')) || 0, warrantyMonths: Math.max(0, parseInt(d.warrantyMonths) || 0), returnDays: +d.returnDays || 0, id: d.id || uid(), createdAt: d.createdAt || Date.now() };
  delete it.qr; delete it.customWar; delete it.photoWarn; it.repairs = it.repairs || []; it.docs = it.docs || [];
  S.recentCur = [it.currency, ...(S.recentCur || []).filter(c => c !== it.currency)].slice(0, 4);
  S.recentWar = [it.warrantyMonths, ...(S.recentWar || []).filter(m => m !== it.warrantyMonths)].slice(0, 4); saveS();
  const i = items.findIndex(x => x.id === it.id); if (i >= 0) items[i] = it; else items.unshift(it);
  await persist(it); closeSheet(); lastId = it.id; stampFx(); scheduleNative();
  if (i >= 0) render(); else go('item-' + it.id);
  if (i < 0 && !S.firstShown) { S.firstShown = true; saveS(); setTimeout(() => infoDlg(t('firstTitle'), t('firstText', { n: S.remind, days: days(S.remind) })), reduced ? 100 : 1100); }
}
function stampFx() { if (reduced) { toast(t('receiptSaved')); return; } const el = document.createElement('div'); el.className = 'stampfx'; el.innerHTML = `<svg viewBox="0 0 200 200"><defs><path id="ringx" d="M100 100m-70 0a70 70 0 1 1 140 0a70 70 0 1 1-140 0"/></defs><g fill="none" stroke="currentColor"><circle cx="100" cy="100" r="92" stroke-width="7"/><circle cx="100" cy="100" r="52" stroke-width="3"/></g><text font-family="Unbounded,Arial Black,sans-serif" font-weight="700" font-size="16" letter-spacing="3" fill="currentColor"><textPath href="#ringx">${G.lang === 'ru' ? 'WARRANTLY ✦ ЧЕК СОХРАНЁН ✦ СРОКИ ПОД КОНТРОЛЕМ ✦' : 'WARRANTLY ✦ RECEIPT SAVED ✦ DEADLINES TRACKED ✦'}</textPath></text><path d="M78 101l15 15 30-32" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>`; document.body.append(el); setTimeout(() => el.remove(), 950); }

/* ---------- документы ---------- */
let docDraft = null;
async function addDocFile(f) {
  if (!f) return;
  if (f.size > 8 * 1024 * 1024) { toast(t('fileTooBig')); return; }
  if (!(f.type === 'application/pdf' || f.type.startsWith('image/'))) { toast(t('onlyImages')); return; }
  const data = f.type.startsWith('image/') ? await shrink(f) : await readURL(f);
  docDraft = { id: uid(), name: f.name, type: f.type.startsWith('image/') ? 'image/jpeg' : f.type, kind: /гарант|warrant|talon/i.test(f.name) ? 'warranty' : /инстр|manual|guide/i.test(f.name) ? 'manual' : /акт|act|repair/i.test(f.name) ? 'act' : 'other', data };
  openSheet(docHTML());
}
function docHTML() {
  const k = docDraft.kind, kinds = L.docKinds || I18N.ru.docKinds;
  return `<header><h2 id="sheet-title">${t('addDoc').replace('+ ', '')}</h2>${xBtn()}</header>
  <div class="body"><div class="f" style="margin-top:0"><label for="dn">${t('docKind')}</label><div class="chips" role="group">${Object.entries(kinds).map(([kk, l]) => `<button type="button" aria-pressed="${k === kk}" data-dkind="${kk}">${esc(l)}</button>`).join('')}</div></div>
  <div class="f"><label for="dn">${t('notes')}</label><input id="dn" value="${esc(docDraft.name)}"></div></div>
  <footer><button class="btn ghost" data-act="close">${t('cancel')}</button><button class="btn primary" data-act="doc-save">${t('save')}</button></footer>`;
}
function dataURLtoBlob(u) { const [h, b] = u.split(','); const mime = (h.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream'; const bin = atob(b); const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i); return new Blob([arr], { type: mime }); }
let lbUrl = null, lbTarget = null;
function openViewer(kind, idx) {
  const it = current(); const lb = $('#lightbox'); lbTarget = { kind, idx };
  if (lbUrl) { URL.revokeObjectURL(lbUrl); lbUrl = null; }
  let inner = '';
  if (kind === 'photo') inner = `<img src="${it.photos[idx]}" alt="">`;
  else { const d = (it.docs || []).find(d => d.id === idx); if (!d) return; if (d.type.startsWith('image/')) inner = `<img src="${d.data}" alt="">`; else { lbUrl = URL.createObjectURL(dataURLtoBlob(d.data)); inner = window.Capacitor ? `<div class="pdfno">${t('pdfNoView')}</div>` : `<iframe src="${lbUrl}" title="${esc(d.name)}"></iframe>`; } }
  lb.querySelector('.lb-body').innerHTML = inner;
  lb.querySelector('.lb-dl').hidden = kind === 'photo';
  lb.classList.add('on');
}

/* ---------- претензия ---------- */
const DEMANDS = {
  ru: { repair: 'безвозмездно устранить недостаток товара (ст. 18, 20 Закона). Срок устранения недостатка не может превышать 45 дней', replace: 'заменить товар на товар этой же марки (модели, артикула) (ст. 18, 21 Закона) в течение 7 дней, а при необходимости дополнительной проверки качества — в течение 20 дней', refund: 'отказаться от исполнения договора купли-продажи и вернуть уплаченную за товар сумму (ст. 18, 22 Закона) в течение 10 дней', discount: 'соразмерно уменьшить покупную цену товара (ст. 18, 22 Закона) в течение 10 дней', late: 'в связи с нарушением установленного срока устранения недостатка (ст. 20 Закона) вернуть уплаченную за товар сумму (ст. 18, 22 Закона), а также выплатить неустойку в размере 1% цены товара за каждый день просрочки (ст. 23 Закона)' },
  en: { repair: 'repair the defect free of charge (Articles 18 and 20 of the Law). The repair period may not exceed 45 days', replace: 'replace the item with an item of the same brand (model, article) (Articles 18 and 21 of the Law) within 7 days, or within 20 days if an additional quality check is needed', refund: 'terminate the sale contract and refund the price paid (Articles 18 and 22 of the Law) within 10 days', discount: 'reduce the purchase price proportionately (Articles 18 and 22 of the Law) within 10 days', late: 'due to the violation of the repair deadline (Article 20 of the Law), refund the price paid (Articles 18 and 22 of the Law) and pay a penalty of 1% of the price for each day of delay (Article 23 of the Law)' }
};
const DLABEL = { repair: 'dRepair', replace: 'dReplace', refund: 'dRefund', discount: 'dDiscount', late: 'dLate' };
function claimText(x, demand, defect, lang) {
  const p = S.profile, ru = lang === 'ru', loc = ru ? 'ru-RU' : 'en-GB', blank = '_______________';
  const fd = d => new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long', year: 'numeric' }).format(d).replace(/\s?г\.?$/, '');
  const price = ru && x.currency === 'RUB' ? new Intl.NumberFormat('ru-RU').format(x.price) + ' руб.' : money(x.price, x.currency, loc);
  const tm = m => ru ? (m % 12 === 0 ? `${m/12} ${['год','года','лет'][(() => { const n = m/12 % 100, a = n % 10; return n > 10 && n < 20 ? 2 : a > 1 && a < 5 ? 1 : a === 1 ? 0 : 2; })()]}` : `${m} мес.`) : (m % 12 === 0 ? `${m/12} year${m/12 > 1 ? 's' : ''}` : `${m} month${m > 1 ? 's' : ''}`);
  if (ru) return `Руководителю ${x.store || 'магазина'}
от ${p.fio || blank}
адрес: ${p.addr || blank}
тел.: ${p.phone || blank}

ПРЕТЕНЗИЯ

${fd(x.p)} я приобрёл(а) в вашем магазине товар «${x.name}»${x.serial ? `, серийный номер ${x.serial}` : ''}, стоимостью ${price}, что подтверждается кассовым чеком.${x.warrantyMonths ? ` Гарантийный срок на товар составляет ${tm(+x.warrantyMonths)} и истекает ${fd(x.wEnd)}.` : ''}

В процессе эксплуатации в товаре обнаружен недостаток: ${defect || blank}.

На основании ст. 18 Закона РФ «О защите прав потребителей» прошу ${DEMANDS.ru[demand]}.

В случае отказа удовлетворить требование в добровольном порядке я буду вынужден(а) обратиться в суд с требованием о взыскании неустойки, компенсации морального вреда и штрафа в размере 50% от присуждённой суммы (ст. 13, 15, 23 Закона).

Ответ прошу направить по указанному адресу или сообщить по телефону.

Приложение: копия кассового чека.

${fd(today())}            ____________ / ${p.fio || blank}`;
  return `To the Manager of ${x.store || 'the store'}
From: ${p.fio || blank}
Address: ${p.addr || blank}
Phone: ${p.phone || blank}

CLAIM

On ${fd(x.p)} I bought “${x.name}”${x.serial ? `, serial number ${x.serial}` : ''}, at your store for ${price}, as confirmed by the receipt.${x.warrantyMonths ? ` The warranty period is ${tm(+x.warrantyMonths)} and ends on ${fd(x.wEnd)}.` : ''}

During use, the following defect was found: ${defect || blank}.

Under Article 18 of the Russian Federation Law “On Protection of Consumer Rights”, I request that you ${DEMANDS.en[demand]}.

If the claim is not satisfied voluntarily, I will have to go to court to recover a penalty, compensation for moral damage and a fine of 50% of the amount awarded (Articles 13, 15 and 23 of the Law).

Please send your reply to the address above or call me.

Attachment: copy of the receipt.

${fd(today())}            ____________ / ${p.fio || blank}`;
}
let claimState = null;
function claimHTML() {
  const { x, demand, defect, lang } = claimState;
  const showLate = x.repairDays > 45 || (x.repairs || []).some(r => r.to && diff(parse(r.from), parse(r.to)) > 45);
  return `<header><h2 id="sheet-title">${t('claimTitle')}</h2>${xBtn()}</header>
  <div class="body"><div class="f" style="margin-top:0"><label>${t('claimDemand')}</label><div class="chips" role="group">${Object.keys(DLABEL).filter(k => k !== 'late' || showLate).map(k => `<button type="button" aria-pressed="${demand === k}" data-demand="${k}">${t(DLABEL[k])}</button>`).join('')}</div></div>
  <div class="f"><label for="defect">${t('claimWhat')}</label><textarea id="defect" placeholder="${t('claimWhatPh')}">${esc(defect)}</textarea></div>
  <div class="f"><label>${t('claimLang')}</label><div class="chips" role="group"><button type="button" aria-pressed="${lang === 'ru'}" data-clang="ru">Русский</button><button type="button" aria-pressed="${lang === 'en'}" data-clang="en">English</button></div></div>
  ${!S.profile.fio ? `<p class="hint" style="margin:12px 0 0">${t('claimProfileHint')}</p>` : ''}
  <div class="letter" id="letter">${esc(claimText(x, demand, defect, lang))}</div></div>
  <footer><button class="btn" data-act="dl-claim">${t('claimDownload')}</button><button class="btn primary" data-act="copy-claim"><svg><use href="#i-copy"/></svg>${t('copy')}</button></footer>`;
}
function openClaim(x) { claimState = { x, demand: x.repairDays > 45 ? 'late' : 'repair', defect: x.activeRepair?.note || '', lang: 'ru' }; openSheet(claimHTML()); }
function refreshClaim() { const { x, demand, defect, lang } = claimState; $('#letter').textContent = claimText(x, demand, defect, lang); sheet.querySelectorAll('[data-demand]').forEach(b => b.setAttribute('aria-pressed', b.dataset.demand === demand)); sheet.querySelectorAll('[data-clang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.clang === lang)); }

/* ---------- ремонт и сервис ---------- */
function repairHTML() {
  return `<header><h2 id="sheet-title">${t('repairSheet')}</h2>${xBtn()}</header>
  <form class="body" id="rform" novalidate>
  <div class="f" style="margin-top:0"><label for="rd">${t('repairDate')}</label><input id="rd" type="date" name="from" value="${iso(today())}" max="${iso(today())}"></div>
  <div class="f"><label for="rpl">${t('repairPlace')}</label><input id="rpl" name="place" placeholder="${t('repairPlacePh')}" autocomplete="off"></div>
  <div class="f"><label for="rno">${t('repairWhat')}</label><textarea id="rno" name="note" placeholder="${t('repairWhatPh')}"></textarea><span class="hint">${t('repairHint')}</span></div>
  </form><footer><button class="btn ghost" data-act="close">${t('cancel')}</button><button class="btn primary" data-act="repair-save">${t('save')}</button></footer>`;
}
const guessBrand = name => { const m = (name || '').match(/\b[A-Z][A-Za-z0-9&\-]{1,}\b/) || (name || '').match(/\b[A-Za-z][A-Za-z0-9&\-]{2,}\b/); return m ? m[0] : ''; };
function serviceLinks(brand, store) {
  const ru = G.lang === 'ru';
  const q1 = (ru ? 'сервисный центр ' : 'service centre ') + brand, q2 = (ru ? 'официальный сервисный центр ' : 'official service centre ') + brand;
  return `<a class="srv" href="https://yandex.ru/maps/?text=${encodeURIComponent(q1)}" target="_blank" rel="noopener"><svg><use href="#i-pin"/></svg><span><b>${t('srvMaps')}</b><small>${esc(q1)}</small></span></a>
  <a class="srv" href="https://2gis.ru/search/${encodeURIComponent(q1)}" target="_blank" rel="noopener"><svg><use href="#i-pin"/></svg><span><b>${G.lang === 'ru' ? '2ГИС' : '2GIS'}</b><small>${esc(q1)}</small></span></a>
  <a class="srv" href="https://www.google.com/search?q=${encodeURIComponent(q2)}" target="_blank" rel="noopener"><svg><use href="#i-search"/></svg><span><b>${t('srvGoogle')}</b><small>${esc(q2)}</small></span></a>
  ${store ? `<a class="srv" href="https://yandex.ru/search/?text=${encodeURIComponent(store + (ru ? ' горячая линия' : ' customer service'))}" target="_blank" rel="noopener"><svg><use href="#i-chat"/></svg><span><b>${esc(t('srvSeller', { store }))}</b></span></a>` : ''}`;
}
function serviceHTML(x) {
  const b = guessBrand(x.name);
  return `<header><h2 id="sheet-title">${esc(t('whereRepairTitle', { brand: b || x.name }))}</h2>${xBtn()}</header>
  <div class="body"><p class="small-lead">${t('whereRepairText')}</p>
  <div class="f"><label for="brand">${t('srvBrand')}</label><input id="brand" value="${esc(b)}" autocomplete="off"><span class="hint">${t('srvBrandHint')}</span></div>
  <div class="srvs" id="srvs">${serviceLinks(b || x.name, x.store)}</div></div>`;
}

/* ---------- аккаунт: формы ---------- */
let authMode = 'login', authBusy = false, authCtx = {};
// Режимы: login / signup — по коду из письма; loginpw / signuppw — с паролем; code — ввод кода; reset, newpass, email
function authHTML(msg) {
  const m = authMode, rs = m === 'reset', np = m === 'newpass', em = m === 'email', code = m === 'code';
  const su = m === 'signup' || m === 'signuppw', pw = m === 'loginpw' || m === 'signuppw';
  if (em) return `<header><h2 id="sheet-title">${t('emailChangeTitle')}</h2>${xBtn()}</header>
  <form class="body" id="aform" novalidate><p class="small-lead">${t('emailChangeText')}</p>
    <div class="f"><label for="ae">${t('newEmail')}</label><input id="ae" name="email" type="email" inputmode="email" autocomplete="email" required autofocus></div>
    <p class="aerr" id="aerr" role="alert">${msg ? esc(msg) : ''}</p></form>
  <footer><button class="btn primary" data-act="auth-submit">${t('emailChangeSend')}</button></footer>`;
  if (code) return `<header><h2 id="sheet-title">${authCtx.create ? t('authSignup') : t('authLogin')}</h2>${xBtn()}</header>
  <form class="body" id="aform" novalidate>
    <p class="aerr ok" style="margin-top:0">${esc(t('authCodeSent', { email: authCtx.email }))}</p>
    <div class="f"><label for="ac">${t('authCodeLabel')}</label><input id="ac" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" pattern="[0-9]*" class="code-in" required autofocus></div>
    <p class="aerr" id="aerr" role="alert">${msg ? esc(msg) : ''}</p>
    <div class="alinks"><button type="button" class="link-btn" data-act="auth-resend">${t('authResend')}</button><button type="button" class="link-btn" data-act="auth-back">${t('authChangeEmail')}</button></div>
  </form>
  <footer><button class="btn primary" data-act="auth-submit"${authBusy ? ' disabled' : ''}>${t('authCodeVerify')}</button></footer>`;
  const title = rs ? t('authResetTitle') : np ? t('authNewPassTitle') : su ? t('authSignup') : t('authLogin');
  const btnText = rs ? t('authResetSend') : np ? t('authNewPassSave') : m === 'login' ? t('authCodeSend') : m === 'signup' ? t('authSignupCode') : su ? t('authSubmitSignup') : t('authSubmitLogin');
  return `<header><h2 id="sheet-title">${title}</h2>${xBtn()}</header>
  <form class="body" id="aform" novalidate>
    ${!rs && !np ? `<div class="seg auth-seg" role="tablist"><button type="button" role="tab" aria-pressed="${!su}" data-amode="login">${t('authLogin')}</button><button type="button" role="tab" aria-pressed="${su}" data-amode="signup">${t('authSignup')}</button></div>` : ''}
    ${authInfo && !rs && !np ? `<div class="gate"><svg><use href="#i-user"/></svg><p>${esc(authInfo)}</p></div>` : ''}
    ${rs ? `<p class="small-lead">${t('authResetText')}</p>` : !np && !pw ? `<p class="small-lead">${t('authCodeText')}</p>` : ''}
    ${su ? `<div class="f"><label for="an">${t('authName')}</label><input id="an" name="name" autocomplete="name" required value="${esc(authCtx.name || '')}"></div>` : ''}
    ${np ? '' : `<div class="f"><label for="ae">${t('authEmail')}</label><input id="ae" name="email" type="email" inputmode="email" autocomplete="email" required autofocus value="${esc(authCtx.email || '')}"></div>`}
    ${pw || np ? `<div class="f"><label for="ap">${np ? t('authNewPassTitle') : t('authPassword')}</label><div class="pw"><input id="ap" name="password" type="password" autocomplete="${su || np ? 'new-password' : 'current-password'}" required minlength="8"${np ? ' autofocus' : ''}><button type="button" class="icon-btn" data-act="pw-toggle" aria-label="${t('authShow')}"><svg><use href="#i-eye"/></svg></button></div>${su || np ? `<span class="hint">${t('authPasswordHint')}</span>` : ''}</div>` : ''}
    ${np ? `<div class="f"><label for="ap2">${t('passRepeat')}</label><input id="ap2" name="password2" type="password" autocomplete="new-password" required minlength="8"></div>` : ''}
    <p class="aerr" id="aerr" role="alert">${msg ? esc(msg) : ''}</p>
    ${m === 'loginpw' && !CFG.emailCodes ? `<div class="alinks"><button type="button" class="btn sm" data-act="auth-reset">${t('authForgot')}</button></div>` : ''}
    ${!rs && !np && CFG.emailCodes ? `<div class="alinks">${m === 'login' ? `<button type="button" class="link-btn" data-amode="loginpw">${t('authWithPass')}</button>` : m === 'loginpw' ? `<button type="button" class="btn sm" data-act="auth-reset">${t('authForgot')}</button><button type="button" class="link-btn" data-amode="login">${t('authWithCode')}</button>` : m === 'signup' ? `<button type="button" class="link-btn" data-amode="signuppw">${t('authSignupPass')}</button>` : `<button type="button" class="link-btn" data-amode="signup">${t('authSignupCode')}</button>`}</div>` : ''}
  </form>
  <footer><button class="btn primary" data-act="auth-submit"${authBusy ? ' disabled' : ''}>${btnText}</button></footer>`;
}
let authInfo = null;
const amode = m => CFG.emailCodes ? m : ({ login: 'loginpw', signup: 'signuppw' }[m] || m);
function openAuth(mode, msg, info) { authMode = amode(mode); authInfo = info || null; authCtx = {}; openSheet(authHTML(msg)); }
function authError(e) {
  const m = String(e && (e.message || e.error_description || e) || '');
  if (/signups not allowed|user not found/i.test(m)) return t('authNoUser');
  if (/token.*(expired|invalid)|otp.*(expired|invalid)|invalid.*otp/i.test(m)) return t('authCodeWrong');
  if (/invalid login|invalid credentials/i.test(m)) return t('authErrInvalid');
  if (/already registered|already exists/i.test(m)) return t('authErrExists');
  if (/at least|password should|weak/i.test(m)) return t('authErrShort');
  if (/email.*invalid|invalid.*email|unable to validate email/i.test(m)) return t('authErrEmail');
  if (/not confirmed/i.test(m)) return t('authErrConfirm');
  if (/rate|too many|security purposes/i.test(m)) return t('authErrRate');
  if (/fetch|network|offline/i.test(m)) return t('authErrNetwork');
  return t('authErrGeneric', { msg: m.slice(0, 140) });
}
async function authSubmit() {
  if (authBusy) return;
  const f = $('#aform'); const g = n => (f.elements[n] ? f.elements[n].value.trim() : '');
  const m = authMode;
  const email = m === 'code' ? authCtx.email : g('email'), pass = f.elements.password ? f.elements.password.value : '', name = g('name');
  const err = x => { $('#aerr').classList.remove('ok'); $('#aerr').textContent = x; };
  if (m !== 'newpass' && !/^\S+@\S+\.\S+$/.test(email)) return err(t('authErrEmail'));
  if (m === 'newpass' && pass !== (f.elements.password2 ? f.elements.password2.value : pass)) return err(t('passMismatch'));
  if (m === 'email' && user && email.toLowerCase() === (user.email || '').toLowerCase()) return err(t('emailSame'));
  if ((m === 'signuppw' || m === 'newpass') && pass.length < 8) return err(t('authErrShort'));
  if ((m === 'signup' || m === 'signuppw') && !name) { f.elements.name.focus(); return err(t('authName')); }
  const codeVal = g('code').replace(/\D/g, '');
  if (m === 'code' && codeVal.length < 6) return err(t('authCodeWrong'));
  authBusy = true; const btn = sheet.querySelector('[data-act=auth-submit]'); if (btn) { btn.disabled = true; btn.classList.add('loading'); }
  try {
    if (m === 'login' || m === 'signup') { await Cloud.sendCode(email, m === 'signup' ? name : null, m === 'signup'); authCtx = { email, name, create: m === 'signup' }; authMode = 'code'; sheet.innerHTML = authHTML(); }
    else if (m === 'code') { const d = await Cloud.verifyCode(email, codeVal); closeSheet(); await enterUser(d.user || (d.session && d.session.user)); }
    else if (m === 'loginpw') { const d = await Cloud.signIn(email, pass); closeSheet(); await enterUser(d.user); }
    else if (m === 'signuppw') { const d = await Cloud.signUp(email, pass, name); if (d.session) { closeSheet(); await enterUser(d.user); } else { authMode = 'loginpw'; authCtx = { email }; sheet.innerHTML = authHTML(); $('#aerr').classList.add('ok'); $('#aerr').textContent = t('authCheckEmail', { email }); } }
    else if (m === 'reset') { await Cloud.reset(email); $('#aerr').classList.add('ok'); $('#aerr').textContent = t('authResetSent', { email }); }
    else if (m === 'newpass') { await Cloud.setPassword(pass); closeSheet(); toast(t('authPassChanged')); }
    else if (m === 'email') { await Cloud.setEmail(email); $('#aerr').classList.add('ok'); $('#aerr').textContent = t('emailChangeSent', { email }); }
  } catch (e) { err(authError(e)); }
  authBusy = false; const b2 = sheet.querySelector('[data-act=auth-submit]'); if (b2) { b2.disabled = false; b2.classList.remove('loading'); }
}

/* ---------- вход и выход ---------- */
async function loadItems() {
  const got = await store.all();
  items = (got || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
async function enterGuest(seed) {
  user = null; loadScope();
  await openDB(DEMO ? 'warrantly-demo' : 'warrantly');
  await loadItems();
  if (DEMO) { if (!items.length && seed && !ls.get('wd.seeded', false)) { items = demo(); ls.set('wd.seeded', true); for (const it of items) await store.put(it); } }
  else { // примеры из прошлых версий — убрать: у гостя только его собственные чеки
    const fake = items.filter(x => String(x.id).startsWith('demo'));
    if (fake.length) { for (const f of fake) await store.del(f.id); items = items.filter(x => !String(x.id).startsWith('demo')); }
  }
  hideWelcome(); render(); afterEnter();
}
async function enterUser(u) {
  if (!u) return;
  if (user && user.id === u.id) return;
  user = { id: u.id, email: u.email, name: (u.user_metadata && u.user_metadata.name) || (u.email || '').split('@')[0], created: u.created_at };
  loadScope();
  await openDB('warrantly-u-' + u.id);
  await loadItems();
  G.started = true; saveG();
  hideWelcome(); render(); toast(t('authWelcome', { name: user.name }));
  await Sync.run();
  afterEnter();
  // предложить перенести гостевые чеки
  const flag = `w.u.${u.id}.migrateAsked`;
  if (!ls.get(flag, false)) {
    const guest = (await readOther('warrantly')).filter(g => !String(g.id).startsWith('demo'));
    ls.set(flag, true);
    if (guest.length) ask(t('migrateTitle'), t('migrateText', { n: `${guest.length} ${tp('receipts', guest.length)}` }), t('migrateYes'), async () => {
      let n = 0; for (const g of guest) { if (items.some(x => x.id === g.id)) continue; items.push(g); await persist(g); n++; }
      items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)); render(); toast(t('migrated', { n }));
    }, t('migrateNo'), true);
  }
}
async function leaveUser(silent) {
  const was = user; user = null; Sync.setState('idle');
  if (was) { try { await Cloud.signOut(); } catch {} }
  items = []; if (db) { try { db.close(); } catch {} db = null; }
  closeSheet(); showWelcome(false);
  if (!silent) toast(t('authLoggedOut'));
}
function afterEnter() {
  checkReminders(true); scheduleNative();
  if (S.pinHash && !DEMO) showLock('unlock');
}

/* ---------- стартовый экран ---------- */
const welcome = $('#welcome');
function welcomeHTML(splash) {
  return `<div class="w-top"><span class="w-logo"><svg><use href="#logo"/></svg>warrantly</span>
    <div class="w-lang" role="group" aria-label="${t('langTitle')}"><button data-lang="ru" aria-pressed="${G.lang === 'ru'}">RU</button><button data-lang="en" aria-pressed="${G.lang === 'en'}">EN</button></div></div>
  <div class="w-main"><div class="w-text"><h1>${t('welcomeTitle')}</h1><p>${t('welcomeLead')}</p>
    <div class="w-btns"${splash ? ' hidden' : ''}>${Cloud.enabled ? `<button class="btn w-primary" data-act="auth-signup">${t('welcomeSignup')}</button><button class="btn w-ghost" data-act="auth-login">${t('welcomeLogin')}</button><button class="w-link" data-act="guest">${t('welcomeGuest')}</button><small>${t('welcomeGuestNote')}</small>` : `<button class="btn w-primary" data-act="guest">${t('welcomeNoCloud')}</button>`}</div></div>
  <div class="w-roll" aria-hidden="true"><div class="receipt"><div class="rt">${t('rcStore')}</div><div class="rc">${t('rcNo')}, ${esc(fmtShort(today()))}</div>
    <div class="ln"><span>${t('rcItem1')}</span><span>38 990</span></div><div class="ln"><span>${t('rcItem2')}</span><span>990</span></div><div class="sum"><span>${t('rcTotal')}</span><span>39 980</span></div><div class="war">${t('rcWar')}</div></div>
    <svg class="seal" viewBox="0 0 200 200"><use href="#seal"/></svg></div></div>`;
}
function showWelcome(splash) { welcome.innerHTML = welcomeHTML(splash); welcome.classList.remove('out'); welcome.hidden = false; document.body.classList.add('welcoming'); }
function hideWelcome() { if (welcome.hidden) return; welcome.classList.add('out'); document.body.classList.remove('welcoming'); setTimeout(() => { welcome.hidden = true; welcome.classList.remove('out'); }, reduced ? 0 : 450); }

/* =====================================================================
   Календарь, файлы, уведомления, код-пароль, печать
   ===================================================================== */
function ics(list) {
  const st = d => iso(d).replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Warrantly//' + G.lang.toUpperCase(), 'CALSCALE:GREGORIAN'];
  const escI = s => s.replace(/[,;\\]/g, '\\$&');
  list.forEach(x => { const ev = (d, title) => { if (d < today()) return; lines.push('BEGIN:VEVENT', 'UID:' + x.id + '-' + st(d) + '@warrantly', 'DTSTAMP:' + st(today()) + 'T000000Z', 'DTSTART;VALUE=DATE:' + st(d), 'DTEND;VALUE=DATE:' + st(addDays(d, 1)), 'SUMMARY:' + escI(title), 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + escI(title), 'TRIGGER:-P' + S.remind + 'D', 'END:VALARM', 'END:VEVENT'); };
    if (x.warrantyMonths) ev(x.wEnd, t('calWar', { name: x.name })); if (x.returnDays) ev(x.rEnd, t('calRet', { name: x.name })); });
  lines.push('END:VCALENDAR'); return lines.join('\r\n');
}
let dlCap = null; try { window.claude && window.claude.use && window.claude.use('downloads').then(d => dlCap = d).catch(() => {}); } catch {}
async function download(name, data, type) {
  if (dlCap) { try { await dlCap.save({ filename: name, data }); toast(t('fileSaved', { name })); } catch { if (typeof data === 'string') copy(data, t('dlFallback')); } return; }
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800); toast(t('fileSaved', { name })); }
  catch { if (typeof data === 'string') copy(data, t('dlFallback')); }
}
async function copy(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg || t('copied')); } catch { toast(t('copyFail')); } }

async function checkReminders(quiet) {
  if (DEMO) return;
  const all = items.map(compute); const hits = [];
  all.forEach(x => {
    if (x.status === 'soon') { const k = x.id + ':w:' + S.remind; if (!S.notified[k]) { S.notified[k] = 1; hits.push(t('nSoonToast', { name: x.name, n: x.left, days: days(x.left) })); } }
    if (x.rLeft >= 0 && x.rLeft <= 2) { const k = x.id + ':r'; if (!S.notified[k]) { S.notified[k] = 1; hits.push(t('nRetToast', { name: x.name, n: x.rLeft })); } }
  });
  if (!hits.length) return; saveS();
  try { if (Notification.permission === 'granted') { hits.forEach(h => new Notification('Warrantly', { body: h, icon: 'icons/icon-192.png' })); return; } } catch {}
  if (!quiet) toast(hits[0]);
}
const LN = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
async function scheduleNative(ask) {
  const ln = LN(); if (!ln || DEMO) return false;
  try {
    let perm = await ln.checkPermissions();
    if (perm.display !== 'granted') { if (!ask) return false; perm = await ln.requestPermissions(); if (perm.display !== 'granted') return false; }
    const pend = await ln.getPending(); if (pend.notifications.length) await ln.cancel({ notifications: pend.notifications.map(n => ({ id: n.id })) });
    const list = [], now = new Date(); let id = 1;
    const add = (d, title, body) => { const at = new Date(d); at.setHours(10, 0, 0, 0); if (at > now && list.length < 60) list.push({ id: id++, title, body, schedule: { at, allowWhileIdle: true } }); };
    items.map(compute).forEach(x => {
      if (x.warrantyMonths) { add(addDays(x.wEnd, -S.remind), t('nSoonTitle'), t('nSoonBody', { name: x.name, n: S.remind, days: days(S.remind) })); add(addDays(x.wEnd, -1), t('nTomorrow'), `«${x.name}»`); }
      if (x.returnDays) add(addDays(x.rEnd, -1), t('nRetTitle'), t('nRetBody', { name: x.name }));
      if (x.activeRepair) add(addDays(parse(x.activeRepair.from), 45), t('nRepTitle'), t('nRepBody', { name: x.name }));
    });
    if (list.length) await ln.schedule({ notifications: list });
    return true;
  } catch { return false; }
}

const lock = $('#lock'); let pinMode = null, pinBuf = '', pinFirst = '', hiddenAt = 0;
function drawPad() { lock.querySelector('.pad').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map(k => k === '' ? '<button class="blank" tabindex="-1" aria-hidden="true"></button>' : `<button data-pin="${k}" class="${k === '⌫' ? 'bk' : ''}" aria-label="${k === '⌫' ? t('pinErase') : k}">${k}</button>`).join(''); }
async function hash(v) { try { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('warrantly:' + v)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); } catch { let h = 7; for (const c of 'warrantly:' + v) h = (h * 31 + c.charCodeAt(0)) >>> 0; return 'x' + h; } }
function showLock(mode) {
  pinMode = mode; pinBuf = ''; pinFirst = ''; drawPad();
  const m = { unlock: [t('pinEnter'), ''], set1: [t('pinCreate'), t('pinCreateHint')], set2: [t('pinRepeat'), ''] }[mode];
  $('#lockTitle').textContent = m[0]; $('#lockSub').textContent = m[1];
  $('#pinForgot').textContent = t('pinForgot'); $('#pinCancel').textContent = t('cancel');
  $('#pinForgot').hidden = mode !== 'unlock'; $('#pinCancel').hidden = mode === 'unlock'; drawDots(); lock.classList.add('on');
}
function drawDots() { $('#dots').querySelectorAll('i').forEach((d, i) => d.classList.toggle('f', i < pinBuf.length)); }
function pinErr(msg) { const d = $('#dots'); d.classList.remove('err'); void d.offsetWidth; d.classList.add('err'); if (msg) $('#lockSub').textContent = msg; pinBuf = ''; setTimeout(drawDots, 250); try { navigator.vibrate && navigator.vibrate(80); } catch {} }
async function pinKey(k) {
  if (k === '⌫') { pinBuf = pinBuf.slice(0, -1); drawDots(); return; }
  if (pinBuf.length >= 4) return; pinBuf += k; drawDots(); if (pinBuf.length < 4) return;
  const v = pinBuf;
  if (pinMode === 'unlock') { if (await hash(v) === S.pinHash) { lock.classList.remove('on'); pinMode = null; } else pinErr(t('pinWrong')); }
  else if (pinMode === 'set1') { pinFirst = v; pinMode = 'set2'; pinBuf = ''; $('#lockTitle').textContent = t('pinRepeat'); $('#lockSub').textContent = ''; setTimeout(drawDots, 150); }
  else if (pinMode === 'set2') { if (v === pinFirst) { S.pinHash = await hash(v); saveS(); lock.classList.remove('on'); pinMode = null; render(); toast(t('pinSetOk')); } else { pinMode = 'set1'; $('#lockTitle').textContent = t('pinCreate'); pinErr(t('pinMismatch')); } }
}
lock.addEventListener('click', e => { const b = e.target.closest('[data-pin]'); if (b) pinKey(b.dataset.pin); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else { if (S && S.pinHash && !pinMode && !DEMO && Date.now() - hiddenAt > 60000) showLock('unlock'); if (user) Sync.schedule(300); }
});

function printPack(x) {
  const rows = [[t('whatBought'), x.name], [t('store'), x.store || '—'], [t('purchaseDate'), fmtDate(x.p)], [t('price'), money(x.price, x.currency)], [t('serial'), x.serial || '—'], [t('warranty'), x.warrantyMonths ? `${term(+x.warrantyMonths)}, ${t('until', { date: fmtDate(x.wEnd) })}` : '—'], [t('printRepairs'), (x.repairs || []).map(r => `${fmtDate(parse(r.from))} — ${r.to ? fmtDate(parse(r.to)) : t('printNow')}${r.place ? ', ' + r.place : ''}`).join('; ') || '—'], [t('notes'), x.notes || '—']];
  const claim = claimText(x, x.repairDays > 45 ? 'late' : 'repair', x.activeRepair?.note || '', G.lang);
  const imgs = [...(x.photos || []), ...(x.docs || []).filter(d => d.type.startsWith('image/')).map(d => d.data)];
  $('#print').innerHTML = `<h1>${esc(x.name)}</h1><div>${esc(t('printHead', { date: fmtDate(today()) }))}</div><table>${rows.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</table><pre>${esc(claim)}</pre>${imgs.map(p => `<img src="${p}" alt="">`).join('')}`;
  setTimeout(() => { try { window.print(); } catch { toast(t('printNo')); } }, 60);
}

/* ---------- мелочи ---------- */
let toastT, undoFn = null;
function toast(msg, action, fn) { const el = $('#toast'); el.querySelector('span').textContent = msg; const b = el.querySelector('button'); b.hidden = !action; b.textContent = action || ''; undoFn = fn || null; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), action ? 5000 : 2800); }
function ask(title, text, okLabel, fn, cancelLabel, primary) {
  const d = $('#dialog');
  d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button class="btn" data-dlg="0">${esc(cancelLabel || t('cancel'))}</button><button class="btn primary${primary ? '' : ' red'}" data-dlg="1">${esc(okLabel)}</button></div>`;
  d.classList.add('on'); scrim.classList.add('on'); d._fn = fn; d.querySelector('[data-dlg="0"]').focus();
}
function infoDlg(title, text) {
  const d = $('#dialog');
  d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button class="btn primary" data-dlg="0">${esc(t('okGot'))}</button></div>`;
  d.classList.add('on'); scrim.classList.add('on'); d._fn = null; d.querySelector('button').focus();
}
function closeDlg() { $('#dialog').classList.remove('on'); if (!sheet.classList.contains('on')) scrim.classList.remove('on'); }
function setTheme(next, x, y) {
  const root = document.documentElement;
  const apply = () => { G.theme = next; saveG(); applyTheme(); renderChrome(); if (route === 'settings') render(); };
  if (!document.startViewTransition || reduced) { root.classList.add('theming'); apply(); setTimeout(() => root.classList.remove('theming'), 600); return; }
  root.classList.add('vt-theme');
  const tr = document.startViewTransition(apply);
  tr.ready.then(() => { const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)); root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${rad}px at ${x}px ${y}px)`] }, { duration: 650, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' }); }).catch(() => {});
  tr.finished.finally(() => root.classList.remove('vt-theme'));
}
function applyTheme() { const r = document.documentElement; if (G.theme === 'auto' || !G.theme) r.removeAttribute('data-theme'); else r.dataset.theme = G.theme; }
function setLang(l) { if (!I18N[l]) return; G.lang = l; saveG(); L = I18N[l]; Chat.started = false; document.title = 'Warrantly'; if (!welcome.hidden) welcome.innerHTML = welcomeHTML(welcome.querySelector('.w-btns')?.hidden); if (sheet.classList.contains('on') && authMode && sheet.querySelector('#aform')) sheet.innerHTML = authHTML(); if (S) render(); if (pinMode) showLock(pinMode); }
const current = () => items.find(i => i.id === route.slice(5));
function needAuth(key) { if (user || DEMO || !Cloud.enabled) return false; openAuth('signup', null, t(key || 'gateGeneric')); return true; }
function closeMenu() { const m = $('#acctMenu'); if (m && !m.hidden) { m.hidden = true; const b = document.querySelector('[data-act=acct-menu]'); b && b.setAttribute('aria-expanded', 'false'); } }
document.addEventListener('pointerdown', e => { if (!e.target.closest('.tb-acct')) closeMenu(); });

/* ---------- проверка новой версии (установленные приложения) ---------- */
let updateInfo = null;
async function checkUpdate() {
  if (DEMO || !CFG.build || !(window.Capacitor || /Electron/.test(navigator.userAgent))) return;
  try {
    const r = await fetch((CFG.site || '') + 'app/version.json', { cache: 'no-store' }); const v = await r.json();
    if (+v.build > +CFG.build) { updateInfo = { url: window.Capacitor ? 'https://github.com/ant1kk11/warrantly/releases/latest/download/Warrantly.apk' : (CFG.site || '') + '#download' }; if (route === 'home') render(); toast(t('updateAvail')); }
  } catch {}
}

/* =====================================================================
   События
   ===================================================================== */
document.addEventListener('click', async e => {
  const tEl = e.target.closest('button,a'); if (!tEl) return;
  const ds = tEl.dataset;
  if (ds.lang) { setLang(ds.lang); return; }
  if (ds.go) { if (sheet.classList.contains('on')) closeSheet(); closeMenu(); if (ds.f) filter = ds.f; else if (ds.go === 'safe') filter = 'all'; go(ds.go); return; }
  if (ds.open) { lastId = ds.open; tEl.style.viewTransitionName = 't-' + ds.open; go('item-' + ds.open, 'fwd'); return; }
  if (tEl.hasAttribute('data-back')) { go('safe', 'back'); return; }
  if (ds.filter) { filter = ds.filter; render(); return; }
  if (ds.view) { S.view = ds.view; saveS(); render(); return; }
  if (ds.cat) { syncDraft(); draft.category = ds.cat; rerenderForm(); return; }
  if (ds.cur) { syncDraft(); draft.currency = ds.cur; rerenderForm(); return; }
  if (ds.war != null) { syncDraft(); draft.warrantyMonths = +ds.war; draft.customWar = !WAR_OPTS.includes(+ds.war); rerenderForm(); return; }
  if (ds.ret != null) { syncDraft(); draft.returnDays = +ds.ret; rerenderForm(); return; }
  if (ds.rmphoto != null) { syncDraft(); draft.photos.splice(+ds.rmphoto, 1); rerenderForm(); return; }
  if (ds.photo != null) { openViewer('photo', +ds.photo); return; }
  if (ds.doc) { openViewer('doc', ds.doc); return; }
  if (ds.dkind) { docDraft.kind = ds.dkind; docDraft.name = $('#dn').value; sheet.innerHTML = docHTML(); return; }
  if (ds.demand) { claimState.demand = ds.demand; refreshClaim(); return; }
  if (ds.clang) { claimState.lang = ds.clang; refreshClaim(); return; }
  if (ds.remind) { S.remind = +ds.remind; touchProfile(); render(); checkReminders(); scheduleNative(); return; }
  if (ds.themeSet) { const r = tEl.getBoundingClientRect(); setTheme(ds.themeSet, r.left + r.width / 2, r.top + r.height / 2); return; }
  if (ds.amode) { authCtx = { email: $('#ae')?.value || authCtx.email || '', name: $('#an')?.value || authCtx.name || '' }; authMode = amode(ds.amode); sheet.innerHTML = authHTML(); return; }
  if (ds.chip) { onChip(ds.chip); return; }
  if (ds.day) { calSel = ds.day; const d = parse(ds.day); if (d.getMonth() !== calMonth.getMonth()) calMonth = new Date(d.getFullYear(), d.getMonth(), 1); render(); return; }
  if (ds.dlg != null) { const d = $('#dialog'); closeDlg(); if (ds.dlg === '1' && d._fn) d._fn(); return; }
  if (tEl === $('#toast button')) { undoFn && undoFn(); $('#toast').classList.remove('on'); return; }
  const a = ds.act; if (!a) return;
  const x = route.startsWith('item-') && current() ? compute(current()) : null;
  switch (a) {
    case 'new': if (needAuth('gateAdd')) break; openNew(); break;
    case 'close': closeSheet(); break;
    case 'pick': fileTarget = 'draft'; $('#file').click(); break;
    case 'retake': syncDraft(); draft.photos.pop(); draft.photoWarn = null; rerenderForm(); fileTarget = 'draft'; $('#file').click(); break;
    case 'cover-pick': syncDraft(); fileTarget = 'cover'; $('#coverFile').click(); break;
    case 'cover-rm': syncDraft(); draft.cover = null; rerenderForm(); break;
    case 'cover-view': { const lb = $('#lightbox'); lbTarget = { kind: 'cover' }; lb.querySelector('.lb-body').innerHTML = `<img src="${current().cover}" alt="">`; lb.querySelector('.lb-dl').hidden = true; lb.classList.add('on'); break; }
    case 'add-photo': fileTarget = 'item'; $('#file').click(); break;
    case 'add-doc': fileTarget = 'doc'; $('#docFile').click(); break;
    case 'doc-save': { const it = current(); docDraft.name = $('#dn').value.trim() || docDraft.name; it.docs = [...(it.docs || []), docDraft]; await persist(it); docDraft = null; closeSheet(); render(); toast(t('docAdded')); break; }
    case 'lb-download': { const it = current(); if (lbTarget.kind === 'doc') { const d = it.docs.find(d => d.id === lbTarget.idx); download(d.name || 'document.pdf', dataURLtoBlob(d.data), d.type); } break; }
    case 'lb-delete': { const it = current(); const tg = lbTarget; ask(t('docDelete') + '?', '', t('del'), async () => { if (tg.kind === 'cover') it.cover = null; else if (tg.kind === 'photo') it.photos.splice(tg.idx, 1); else it.docs = it.docs.filter(d => d.id !== tg.idx); await persist(it); $('#lightbox').classList.remove('on'); render(); toast(t('docDeleted')); }); break; }
    case 'save': save(); break;
    case 'edit': { const it = current(); draft = { ...it, currency: it.currency || 'RUB', customWar: !WAR_OPTS.includes(+it.warrantyMonths), photos: [...(it.photos || [])] }; openSheet(formHTML()); bindDrop(); break; }
    case 'delete': { const it = current(); ask(t('delTitle'), t('delText', { name: it.name }), t('del'), async () => {
      const card = view.querySelector('.d-hero'); card && !reduced && card.classList.add('tearing');
      setTimeout(async () => { items = items.filter(i => i.id !== it.id); await remove(it.id); lastId = null; go('safe', 'back'); scheduleNative(); toast(t('deleted'), t('restore'), async () => { items.unshift(it); await persist(it); render(); }); }, reduced ? 0 : 480); }); break; }
    case 'claim': openClaim(x); break;
    case 'copy-claim': copy($('#letter').textContent, t('claimCopied')); break;
    case 'dl-claim': download((G.lang === 'ru' ? 'Претензия — ' : 'Claim — ') + claimState.x.name.slice(0, 40) + '.txt', $('#letter').textContent, 'text/plain;charset=utf-8'); break;
    case 'ics': download('warrantly-' + x.id + '.ics', ics([x]), 'text/calendar'); break;
    case 'ics-all': download('warrantly.ics', ics(items.map(compute)), 'text/calendar'); break;
    case 'service': openSheet(serviceHTML(x)); break;
    case 'repair-start': openSheet(repairHTML()); break;
    case 'repair-save': { const f = $('#rform'); const it = current(); it.repairs = [...(it.repairs || []), { id: uid(), from: f.elements.from.value || iso(today()), to: null, place: f.elements.place.value.trim(), note: f.elements.note.value.trim() }]; await persist(it); closeSheet(); render(); scheduleNative(); toast(t('repairSaved')); break; }
    case 'repair-end': { const it = current(); const r = it.repairs.find(r => !r.to); r.to = iso(today()); await persist(it); render(); scheduleNative(); toast(t('repairExtended', { n: Math.max(0, diff(parse(r.from), today())) }), t('undo'), async () => { r.to = null; await persist(it); render(); }); break; }
    case 'check-ok': { const it = current(); const list = (CHECKLISTS[G.lang] || CHECKLISTS.ru)[x.category] || []; it.checks = list.map((_, i) => i); it.checkedAt = Date.now(); await persist(it); render(); toast(t('checkAllGoodToast')); break; }
    case 'print': printPack(x); break;
    case 'share': { const text = t('infoText', { name: x.name, store: x.store || '—', date: fmtDate(x.p), price: money(x.price, x.currency), serial: x.serial || '—', war: x.warrantyMonths ? t('until', { date: fmtDate(x.wEnd) }) : t('infoNo') });
      if (navigator.share) { try { let files = []; if (x.photos && x.photos[0] && navigator.canShare) { const f = new File([dataURLtoBlob(x.photos[0])], 'receipt.jpg', { type: 'image/jpeg' }); if (navigator.canShare({ files: [f] })) files = [f]; } await navigator.share(files.length ? { title: x.name, text, files } : { title: x.name, text }); } catch (err) { if (err && err.name !== 'AbortError') copy(text, t('infoCopied')); } } else copy(text, t('infoCopied')); break; }
    case 'demo': { const d = demo().filter(n => !items.some(i => i.id === n.id)); items = [...d, ...items]; for (const it of d) await persist(it); go('safe'); toast(d.length ? t('demoAdded') : t('demoExists')); break; }
    case 'reset-filter': filter = 'all'; query = ''; catFilter = 'all'; render(); break;
    case 'close-lightbox': $('#lightbox').classList.remove('on'); break;
    case 'notify': { if (needAuth()) break; if (LN()) { toast(await scheduleNative(true) ? t('notifPhoneOk') : t('notifPhoneNo')); break; } try { const p = await Notification.requestPermission(); if (p === 'granted') { new Notification('Warrantly', { body: t('notifReady') }); render(); } else toast(t('notifDenied')); } catch { toast(t('notifUnsupported')); } break; }
    case 'export': download('warrantly-' + iso(today()) + '.json', JSON.stringify({ app: 'warrantly', v: 2, items }, null, 1), 'application/json'); break;
    case 'import': if (needAuth()) break; $('#importFile').click(); break;
    case 'wipe': ask(t('wipeTitle'), t('wipeText'), t('wipeOk'), async () => { for (const it of items) await remove(it.id); await store.clear(); items = []; S.notified = {}; saveS(); go('safe'); toast(t('wiped')); }); break;
    case 'pin-set': if (needAuth()) break; showLock('set1'); break;
    case 'pin-cancel': lock.classList.remove('on'); pinMode = null; break;
    case 'pin-off': ask(t('pinOffTitle'), t('pinOffText'), t('pinOffOk'), () => { delete S.pinHash; saveS(); render(); toast(t('pinOffDone')); }); break;
    case 'pin-forgot': if (user) ask(t('pinResetTitle'), t('pinResetCloud'), t('pinResetLogout'), async () => { delete S.pinHash; saveS(); lock.classList.remove('on'); pinMode = null; await leaveUser(); });
      else ask(t('pinResetTitle'), t('pinResetText'), t('pinResetOk'), async () => { await store.clear(); items = []; delete S.pinHash; saveS(); lock.classList.remove('on'); pinMode = null; go('safe'); toast(t('pinResetDone')); }); break;
    case 'install': if (installEvt) { installEvt.prompt(); installEvt = null; render(); } break;
    case 'guest': G.started = true; saveG(); await enterGuest(true); break;
    case 'auth-login': openAuth('login'); break;
    case 'auth-signup': openAuth('signup'); break;
    case 'auth-reset': { authCtx = { email: $('#ae')?.value || '' }; authMode = 'reset'; sheet.innerHTML = authHTML(); break; }
    case 'auth-back': authMode = authCtx.create ? 'signup' : 'login'; sheet.innerHTML = authHTML(); break;
    case 'auth-resend': { try { await Cloud.sendCode(authCtx.email, authCtx.name, authCtx.create); $('#aerr').classList.add('ok'); $('#aerr').textContent = t('authCodeSent', { email: authCtx.email }); } catch (err) { $('#aerr').classList.remove('ok'); $('#aerr').textContent = authError(err); } break; }
    case 'auth-submit': authSubmit(); break;
    case 'pw-toggle': { const i = $('#ap'); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; tEl.setAttribute('aria-label', show ? t('authHide') : t('authShow')); break; }
    case 'change-pass': openAuth('newpass'); break;
    case 'change-email': openAuth('email'); break;
    case 'save-profile': { e.preventDefault(); const f = $('#pform'); const v = n => f.elements[n] ? f.elements[n].value.trim() : ''; S.profile.phone = v('phone'); S.profile.fio = v('fio'); S.profile.addr = v('addr'); if (user && v('name') && v('name') !== user.name) { user.name = v('name'); Cloud.setName(user.name).catch(() => {}); } touchProfile(); render(); toast(t('savedOk')); break; }
    case 'theme-cycle': { const r = tEl.getBoundingClientRect(); setTheme(THEMES[(THEMES.indexOf(G.theme || 'auto') + 1) % 3], r.left + r.width / 2, r.top + r.height / 2); break; }
    case 'acct-menu': { const m = $('#acctMenu'); const open = m.hidden; m.hidden = !open; tEl.setAttribute('aria-expanded', open); break; }
    case 'logout': closeMenu(); ask(t('logoutTitle'), t('logoutText'), t('logoutOk'), () => leaveUser()); break;
    case 'delete-account': ask(t('deleteAccTitle'), t('deleteAccText'), t('deleteAccOk'), async () => { try { await Cloud.deleteAccount(); const id = user.id; await store.clear(); ls.del(`w.u.${id}.settings`); ls.del(`w.u.${id}.sync`); try { indexedDB.deleteDatabase('warrantly-u-' + id); } catch {} await leaveUser(true); toast(t('accDeleted')); } catch (err) { toast(authError(err)); } }); break;
    case 'sync': Sync.run(); break;
    case 'cal-prev': calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); render(); break;
    case 'cal-next': calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); render(); break;
    case 'cal-today': { const d = today(); calMonth = new Date(d.getFullYear(), d.getMonth(), 1); calSel = iso(d); render(); break; }
    case 'combine': S.combine = ds.v === '1'; touchProfile(); render(); break;
    case 'chat-reset': Chat.started = false; Chat.ticketReady = null; chatRefresh(); break;
    case 'send-tg': sendTelegram(); break;
  }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'q') { query = el.value; const pos = el.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); }
  if (el.id === 'hq') { helpQ = el.value; const pos = el.selectionStart; render(); const q = $('#hq'); q.focus(); q.setSelectionRange(pos, pos); }
  if (el.id === 'defect') { claimState.defect = el.value; refreshClaim(); }
  if (el.id === 'brand') { const x = compute(current()); $('#srvs').innerHTML = serviceLinks(el.value.trim() || x.name, x.store); }
  if (el.name === 'warrantyMonths') { syncDraft(); }
  if (el.id === 'fn') el.removeAttribute('aria-invalid');
  if (el.id === 'chatText') { el.style.height = 'auto'; el.style.height = Math.min(140, el.scrollHeight) + 'px'; }
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.id === 'sort') { S.sort = el.value; saveS(); render(); }
  if (el.id === 'catF') { catFilter = el.value; render(); }
  if (el.hasAttribute('data-wsel')) { el.removeAttribute('aria-invalid'); syncDraft(); if (el.value === 'custom') { draft.customWar = true; } else { draft.customWar = false; draft.warrantyMonths = +el.value; } rerenderForm(); }
  if (el.id === 'fc' && draft) { syncDraft(); }
  if (el.id === 'mainCur') { S.mainCurrency = el.value; touchProfile(); render(); }
  if (el.dataset.check != null) { const it = current(); const i = +el.dataset.check; const set = new Set(it.checks || []); el.checked ? set.add(i) : set.delete(i); it.checks = [...set].sort((a, b) => a - b); await persist(it); const x = compute(it); const list = (CHECKLISTS[G.lang] || CHECKLISTS.ru)[x.category] || []; const foot = el.closest('.ck').querySelector('.check-foot span'); if (foot) foot.textContent = t('checkDone', { n: it.checks.filter(i => i < list.length).length, m: list.length }); }
});
document.addEventListener('submit', e => {
  if (e.target.id === 'chatForm') { e.preventDefault(); const f = $('#chatText'); const v = f.value; f.value = ''; userInput(v); }
  if (e.target.id === 'aform') { e.preventDefault(); authSubmit(); }
  if (e.target.id === 'pform') { e.preventDefault(); document.querySelector('[data-act=save-profile]').click(); }
});
document.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('hart')) { if (e.target.open) helpOpen = e.target.id.slice(2); else if (helpOpen === e.target.id.slice(2)) helpOpen = null; } }, true);
$('#file').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
$('#coverFile').addEventListener('change', e => { fileTarget = 'cover'; addFiles(e.target.files); e.target.value = ''; });
$('#docFile').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
$('#importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const data = JSON.parse(await f.text()); const arr = Array.isArray(data) ? data : data.items; if (!Array.isArray(arr)) throw 0; let n = 0;
    for (const it of arr) { if (!it || !it.id || !it.name) continue; const clean = { ...it, photos: (it.photos || []).filter(p => typeof p === 'string' && p.startsWith('data:image/')), docs: (it.docs || []).filter(d => d && typeof d.data === 'string' && /^data:(image\/|application\/pdf)/.test(d.data)) }; const i = items.findIndex(x => x.id === clean.id); if (i >= 0) items[i] = clean; else items.push(clean); await persist(clean); n++; }
    go('safe'); toast(t('imported', { n })); } catch { toast(t('notBackup')); }
});
scrim.addEventListener('click', () => { if ($('#dialog').classList.contains('on')) closeDlg(); else closeSheet(); });
$('#lightbox').addEventListener('click', e => { if (e.target.id === 'lightbox') $('#lightbox').classList.remove('on'); });
document.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length && f.some(x => x.type.startsWith('image/'))) { e.preventDefault(); if (!draft && needAuth('gateAdd')) return; fileTarget = route.startsWith('item-') && !draft ? 'item' : 'draft'; addFiles(f); } });
document.addEventListener('keydown', e => {
  if (pinMode) { if (/^\d$/.test(e.key)) pinKey(e.key); else if (e.key === 'Backspace') pinKey('⌫'); else if (e.key === 'Escape' && pinMode !== 'unlock') { lock.classList.remove('on'); pinMode = null; } return; }
  if (e.key === 'Escape') { closeMenu(); if ($('#lightbox').classList.contains('on')) $('#lightbox').classList.remove('on'); else if ($('#dialog').classList.contains('on')) closeDlg(); else if (sheet.classList.contains('on')) closeSheet(); else if (route.startsWith('item-')) go('safe', 'back'); return; }
  if (e.target.id === 'chatText' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#chatForm').requestSubmit(); return; }
  if (sheet.classList.contains('on') && (e.ctrlKey || e.metaKey) && e.key === 'Enter' && draft) { save(); return; }
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || e.ctrlKey || e.metaKey || e.altKey || !welcome.hidden || !S) return;
  if (e.key === 'n' || e.key === 'т') { e.preventDefault(); if (!needAuth('gateAdd')) openNew(); }
  if (e.key === '/') { e.preventDefault(); if (route !== 'safe') go('safe'); setTimeout(() => $('#q')?.focus(), route === 'safe' ? 0 : 400); }
});
{ let y0 = null;
  sheet.addEventListener('touchstart', e => { const b = sheet.querySelector('.body'); if (e.touches[0].clientY - sheet.getBoundingClientRect().top < 70 || (b && b.scrollTop === 0)) y0 = e.touches[0].clientY; }, { passive: true });
  sheet.addEventListener('touchmove', e => { if (y0 == null) return; const dy = e.touches[0].clientY - y0; if (dy > 0 && matchMedia('(max-width:860px)').matches) { sheet.style.transition = 'none'; sheet.style.transform = `translateY(${dy}px)`; } }, { passive: true });
  sheet.addEventListener('touchend', e => { if (y0 == null) return; const dy = e.changedTouches[0].clientY - y0; sheet.style.transition = ''; sheet.style.transform = ''; y0 = null; if (dy > 120) closeSheet(); }); }
addEventListener('online', () => { if (user) Sync.schedule(200); });

/* =====================================================================
   Запуск
   ===================================================================== */
(async () => {
  applyTheme(); readHash();
  if (/access_token|type=recovery|error_description/.test(location.hash)) route = 'home';
  if (DEMO) { G.started = true; await enterGuest(true); Rates.load(); return; }
  showWelcome(G.started); // обложка — всегда первый экран
  const t0 = Date.now();
  let session = null;
  if (Cloud.enabled) {
    Cloud.onAuth(async (ev, s) => {
      if (ev === 'PASSWORD_RECOVERY') { if (s && s.user) await enterUser(s.user); openAuth('newpass'); }
      else if (ev === 'SIGNED_IN' && s && s.user && (!user || user.id !== s.user.id)) await enterUser(s.user);
      else if (ev === 'SIGNED_OUT' && user) await leaveUser(true);
    });
    session = await Cloud.session();
  }
  if (/access_token|type=recovery/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search + '#home');
  const wait = Math.max(0, (reduced ? 0 : 1300) - (Date.now() - t0));
  if (session && session.user) { setTimeout(() => enterUser(session.user), wait); }
  else if (G.started) { setTimeout(() => enterGuest(false), wait); }
  else { welcome.querySelector('.w-btns').hidden = false; }
  Rates.load(); checkUpdate();
  setInterval(() => { if (S) checkReminders(); }, 6 * 3600e3);
  setInterval(() => { if (user) Sync.run(); }, 120000);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) { try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch {} }
})();
}
