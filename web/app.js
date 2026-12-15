/* 股海萬事通 v1.3 — 核心：資料、搜尋、自動完成、路由、指標、評分、圖表 */
const G = window.G = { pages: {}, charts: [], cache: {}, st: {} };

/* ---------- 小工具 ---------- */
G.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
G.ls = {
  get(k, d) { try { const v = localStorage.getItem('guhai.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('guhai.' + k, JSON.stringify(v)); } catch (e) { /* 無痕模式等 */ } }
};
G.fmt = (x, d = 2) => (x == null || isNaN(x)) ? '—' : Number(x).toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
G.int = x => (x == null || isNaN(x)) ? '—' : Math.round(x).toLocaleString('zh-TW');
G.px = x => x == null ? '—' : G.fmt(x, Math.abs(x) < 10 ? 3 : 2).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1').replace(/^(\d+)$/, '$1');
G.cls = x => x > 0 ? 'up' : x < 0 ? 'dn' : '';
G.sg = (x, d = 2, unit = '') => x == null || isNaN(x) ? '—' : `<span class="num ${G.cls(x)}">${x > 0 ? '+' : ''}${G.fmt(x, d)}${unit}</span>`;
G.pct = (x, d = 2) => G.sg(x, d, '%');
G.sgi = x => x == null ? '—' : `<span class="num ${G.cls(x)}">${x > 0 ? '+' : ''}${G.int(x)}</span>`;
G.date = d => d ? `${String(d).slice(0, 4)}/${String(d).slice(4, 6)}/${String(d).slice(6, 8)}` : '—';
G.ym = d => d ? `${String(d).slice(0, 4)}/${String(d).slice(4, 6)}` : '—';
G.sum = a => a.reduce((s, v) => s + (v || 0), 0);
G.clamp = (x, a, b) => Math.max(a, Math.min(b, x));
G.mktLabel = (m, e) => e ? 'ETF' : m === 'L' ? '上市' : '上櫃';
G.badge = (m, e) => `<span class="badge ${e ? 'E' : m}">${G.mktLabel(m, e)}</span>`;

/* ---------- 資料 ---------- */
G.load = async rel => {
  if (G.cache[rel]) return G.cache[rel];
  const p = fetch('data/' + rel + '?v=' + encodeURIComponent(G.ver || Date.now())).then(r => {
    if (!r.ok) throw new Error(rel + ' ' + r.status);
    return r.json();
  });
  G.cache[rel] = p;
  p.catch(() => { delete G.cache[rel]; });
  return p;
};
G.stock = async code => {
  const s = await G.load('s/' + code + '.json');
  return [s, G.row[code]];
};
G.nameOf = c => G.nm[c] ? G.nm[c].n : c;
G.isETF = c => !!(G.nm[c] && G.nm[c].e);

/* ---------- 自選（ETF 與個股共用同一份） ---------- */
G.watch = {
  list: () => G.ls.get('watch', []),
  has: c => G.ls.get('watch', []).includes(c),
  toggle(c) {
    let w = G.ls.get('watch', []);
    w = w.includes(c) ? w.filter(x => x !== c) : w.concat(c);
    G.ls.set('watch', w);
    document.querySelectorAll(`.star[data-code="${c}"]`).forEach(b => { b.classList.toggle('on', w.includes(c)); b.textContent = w.includes(c) ? '★' : '☆'; b.title = w.includes(c) ? '移出自選' : '加入自選'; });
    G.renderNav();
    return w.includes(c);
  }
};
G.star = c => `<button class="star ${G.watch.has(c) ? 'on' : ''}" data-code="${c}" title="${G.watch.has(c) ? '移出自選' : '加入自選'}" aria-label="自選">${G.watch.has(c) ? '★' : '☆'}</button>`;
document.addEventListener('click', e => {
  const b = e.target.closest('.star');
  if (b) { e.preventDefault(); e.stopPropagation(); G.watch.toggle(b.dataset.code); }
});

/* ---------- 名稱搜尋 ---------- */
G.search = q => {
  q = q.trim().toUpperCase();
  if (!q) return [];
  const out = [];
  for (const x of G.names) {
    const code = x.c, name = x.n.toUpperCase();
    let r = -1;
    if (code === q) r = 0;
    else if (name === q) r = 1;
    else if (code.startsWith(q)) r = 2;
    else if (name.startsWith(q)) r = 3;
    else if (name.endsWith(q)) r = 4;
    else if (name.includes(q)) r = 5;
    if (r >= 0) out.push([r, name.length, code, x]);
  }
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1));
  return out.map(o => o[3]);
};
/* Enter 的判定：完整代號／完整名稱／唯一符合 才直接採用；多筆不猜 */
G.resolve = q => {
  const res = G.search(q), Q = q.trim().toUpperCase();
  if (!res.length) return { none: true };
  const exact = res.filter(x => x.c === Q || x.n.toUpperCase() === Q);
  if (exact.length === 1) return { code: exact[0].c };
  if (res.length === 1) return { code: res[0].c };
  return { multi: res.length, res };
};
G.attachAC = (input, onPick) => {
  if (input._ac) return;
  input._ac = true;
  const wrap = input.closest('.ac') || input.parentElement;
  wrap.classList.add('ac');
  const list = document.createElement('div');
  list.className = 'ac-list'; list.hidden = true; list.setAttribute('role', 'listbox');
  wrap.appendChild(list);
  let res = [], hl = -1;
  const close = () => { list.hidden = true; hl = -1; };
  const pick = code => { close(); input.value = ''; input.blur(); onPick(code); };
  const draw = msg => {
    const q = input.value.trim();
    if (!q) return close();
    let html = msg || '';
    html += res.slice(0, 12).map((x, i) => `<div class="ac-item ${i === hl ? 'hl' : ''}" role="option" data-code="${x.c}">
      <span class="c num">${x.c}</span><span class="nm">${G.esc(x.n)}</span>${G.badge(x.m, x.e)}</div>`).join('');
    if (!res.length && !msg) html = `<div class="ac-msg err">找不到「${G.esc(q)}」，請確認代號或名稱</div>`;
    else if (res.length > 12) html += `<div class="ac-msg">共 ${res.length} 筆，請再多輸入幾個字縮小範圍</div>`;
    list.innerHTML = html; list.hidden = false;
    const cur = list.querySelector('.hl'); if (cur) cur.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('input', () => { res = G.search(input.value); hl = -1; draw(); });
  input.addEventListener('focus', () => { if (input.value.trim()) { res = G.search(input.value); draw(); } });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!res.length) return;
      e.preventDefault();
      const n = Math.min(res.length, 12);
      hl = e.key === 'ArrowDown' ? (hl + 1) % n : (hl - 1 + n) % n;
      draw();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      input._go();
    } else if (e.key === 'Escape') close();
  });
  input._go = () => {
    const q = input.value.trim();
    if (!q) return;
    res = G.search(q);
    if (hl >= 0 && res[hl]) return pick(res[hl].c);
    const r = G.resolve(q);
    if (r.code) return pick(r.code);
    if (r.multi) draw(`<div class="ac-msg">有 ${r.multi} 個相近結果，請點選或用 ↑↓ 選擇（不替你猜）</div>`);
    else draw();
  };
  list.addEventListener('mousedown', e => { const it = e.target.closest('.ac-item'); if (it) { e.preventDefault(); pick(it.dataset.code); } });
  input.addEventListener('blur', () => setTimeout(close, 180));
};

/* ---------- 路由 ---------- */
G.NAV = [
  ['ov', '總覽', '◧'], ['k', 'K線工作台', '◫'], ['mom', '主力動能'], ['inst', '法人動向'], ['cmp', '雙股對比'], ['bt', '回測'],
  ['alert', '持倉警示'], ['watch', '自選選股', '★'], ['report', '任務報告'], ['chain', '產業星鏈'], ['indcmp', '產業比較'],
  ['fund', '基本面'], ['val', '財報估值'], ['chip', '籌碼風險'], ['ai', 'AI研判'], ['news', '相關新聞'], ['about', '資料與模型說明']
];
G.NOCODE = new Set(['watch', 'alert', 'indcmp', 'about', 'risk', 'pf', 'dca']);
G.href = (page, code) => '#/' + page + (G.NOCODE.has(page) ? '' : '/' + (code || G.st.code));
G.go = h => { if (location.hash === h) G.route(); else location.hash = h; };
/* 輸入代號後的去向：ETF → ETF 詳情；個股 → 目前所在的分析頁（或總覽） */
G.pick = code => {
  if (G.isETF(code)) return G.go('#/etf/d/' + code);
  const cur = G.st.page && !G.NOCODE.has(G.st.page) && !String(G.st.page).startsWith('etf') ? G.st.page : 'ov';
  G.go('#/' + cur + '/' + code);
};
G.setCode = c => { if (G.nm[c]) { G.st.code = c; G.ls.set('code', c); } };
G.TOPNAV = [['risk', '大盤風險', '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v9.5"/><circle cx="12" cy="17" r="3.5"/></svg>'], ['pf', '投資組合', '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5V12l6 6"/></svg>'], ['dca', '定期定額', '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 20v-5M12 20V10M19 20V4"/></svg>']];
G.renderNav = () => {
  const page = G.st.page || 'ov', inEtf = page.startsWith('etf'), sub = inEtf ? (G.st.sub || '') : null;
  const n = G.meta.counts.etf, w = G.watch.list().length, nc = G.ls.get('cmpetf', []).length;
  const link = ([k, t]) => `<a href="${G.href(k)}" class="${!inEtf && page === k ? 'on' : ''}">${t}${k === 'watch' && w ? `<span class="cnt">${w}</span>` : ''}</a>`;
  document.getElementById('nav').innerHTML =
    `<a href="#/etf" class="etf-entry ${sub === '' ? 'on' : ''}"><span>ETF介紹</span><span class="cnt num">${n} 檔</span></a>
     <a href="#/etf/cmp" class="etf-sub ${sub === 'cmp' ? 'on' : ''}"><span>ETF比較</span>${nc ? `<span class="cnt num">${nc}</span>` : ''}</a>
     <a href="#/etf/cal" class="etf-sub ${sub === 'cal' ? 'on' : ''}"><span>配息行事曆</span></a>
     ${G.TOPNAV.map(([k, t]) => `<a href="#/${k}" class="etf-sub ${page === k ? 'on' : ''}"><span>${t}</span></a>`).join('')}
     <div class="sec">個股 AI 分析</div>` + G.NAV.map(link).join('');
  const m = [['etf', 'ETF', '▦', '#/etf', ''], ['etf', '比較', '⇄', '#/etf/cmp', 'cmp'], ['etf', '配息', '▤', '#/etf/cal', 'cal'],
    ...G.TOPNAV.map(([k, t, ic]) => [k, t.slice(-2), ic, '#/' + k]), ['ov', '總覽', '◧'], ['watch', '自選', '★']];
  document.getElementById('mnav').innerHTML = m.map(([k, t, ic, h, sb]) =>
    `<a href="${h || G.href(k)}" class="${k === 'etf' ? 'etf-entry ' : ''}${(k === 'etf' ? sub === sb : !inEtf && page === k) ? 'on' : ''}"><span class="ic">${ic}</span>${t}</a>`).join('');
  document.getElementById('side-foot').innerHTML = `資料日 ${G.date(G.meta.date)}（盤後）<br>來源：證交所、櫃買中心、集保、投信投顧公會<br><a href="#/about">資料與模型說明</a>`;
};
G.renderTop = () => {
  const c = G.st.code, r = G.row[c], el = document.getElementById('top-cur');
  if (!r) { el.innerHTML = ''; return; }
  el.innerHTML = `<span class="num mut">${c}</span><span class="nm">${G.esc(r.name)}</span>
    <span class="num"><b>${G.px(r.c)}</b></span>${G.pct(r.chgp)}${G.star(c)}`;
};
G.route = async () => {
  const parts = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/').filter(Boolean);
  if (location.hash === '#more') { history.replaceState(null, '', G.st.lastHash || '#/ov'); return G.openSheet(); }
  let page = parts[0] || 'ov';
  const main = document.getElementById('main');
  G.charts = [];
  document.getElementById('side').classList.remove('open');
  G.closeSheet();
  const box = document.createElement('div');   // 每次換頁用新容器，頁面內掛的事件隨容器一起消失
  const show = () => { main.replaceChildren(box); };
  try {
    if (page === 'etf') {
      G.st.page = 'etf';
      G.st.sub = parts[1] === 'cmp' ? 'cmp' : parts[1] === 'cal' ? 'cal' : '';
      G.renderNav();
      await G.etfRoute(box, parts.slice(1));
      show();
    } else {
      if (!G.pages[page]) page = 'ov';
      const code = (parts[1] || '').toUpperCase();
      if (code && G.nm[code]) G.setCode(code);
      else if (code && !G.NOCODE.has(page)) {
        box.innerHTML = `<div class="empty"><b>找不到「${G.esc(code)}」</b>請確認代號，或在上方輸入名稱搜尋。</div>`;
        G.st.page = page; G.renderNav(); show(); return;
      }
      G.st.page = page;
      G.renderNav(); G.renderTop();
      show();
      box.innerHTML = '<div class="loading">載入中…</div>';
      await G.pages[page](box, G.st.code, parts.slice(2));
    }
    G.st.lastHash = location.hash;
    box.querySelectorAll('input.codein').forEach(i => { if (i.dataset.pick) G.attachAC(i, c => G.acHandlers[i.dataset.pick](c, i)); });
    G.charts.forEach(c => c.draw());
    window.scrollTo(0, G.st.keepScroll || 0); G.st.keepScroll = 0;
  } catch (e) {
    console.error(e);
    box.innerHTML = `<div class="empty"><b>這一頁的資料讀取失敗</b>${G.esc(e.message)}。可能是今日資料尚在更新，請稍後重新整理。</div>`;
    show();
  }
};
G.acHandlers = {};
G.openSheet = () => {
  const el = document.getElementById('sheet'), page = G.st.page || 'ov';
  el.innerHTML = `<div class="in"><h2 style="margin-bottom:10px">個股 AI 分析功能</h2><div class="grid g3" style="grid-template-columns:repeat(3,1fr);gap:8px">
    ${G.NAV.map(([k, t]) => `<a href="${G.href(k)}" class="${page === k ? 'on' : ''}">${t}</a>`).join('')}</div></div>`;
  el.hidden = false;
};
G.closeSheet = () => { document.getElementById('sheet').hidden = true; };

/* ---------- 技術指標（與建置程式同一套定義） ---------- */
G.ind = {
  sma(a, n) { const o = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; },
  ema(a, n) { const o = [], k = 2 / (n + 1); let e = null; for (const v of a) { e = e == null ? v : e + k * (v - e); o.push(e); } return o; },
  kd(h, l, c, n = 9) {
    const K = [], D = []; let k = 50, d = 50;
    for (let i = 0; i < c.length; i++) {
      if (i < n - 1) { K.push(null); D.push(null); continue; }
      let hh = -Infinity, ll = Infinity;
      for (let j = i - n + 1; j <= i; j++) { hh = Math.max(hh, h[j]); ll = Math.min(ll, l[j]); }
      const rsv = hh === ll ? 50 : (c[i] - ll) / (hh - ll) * 100;
      k = k * 2 / 3 + rsv / 3; d = d * 2 / 3 + k / 3; K.push(k); D.push(d);
    }
    return { K, D };
  },
  macd(c) { const e12 = G.ind.ema(c, 12), e26 = G.ind.ema(c, 26), dif = c.map((_, i) => e12[i] - e26[i]), sig = G.ind.ema(dif, 9); return { dif, sig, hist: dif.map((v, i) => v - sig[i]) }; },
  rsi(c, n = 14) {
    const o = new Array(c.length).fill(null); if (c.length <= n) return o;
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; g += Math.max(d, 0); l += Math.max(-d, 0); }
    g /= n; l /= n; o[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
    return o;
  }
};

/* ---------- 透明規則評分模型 ----------
   每條規則：g 群組、max 滿分、f(r) 回傳得分（null = 資料不足，不列入該群組滿分）、why(r) 說明用到的數值 */
G.GROUPS = [['tech', '技術面', 30], ['chip', '籌碼面', 25], ['fund', '基本面', 25], ['val', '估值面', 10], ['risk', '風險面', 10]];
const nn = v => v != null && !isNaN(v);
G.RULES = [
  { g: 'tech', max: 6, name: '收盤站上 20 日均線', rule: '站上得 6 分', f: r => nn(r.ma20) ? (r.c >= r.ma20 ? 6 : 0) : null, why: r => `收盤 ${G.px(r.c)}／20MA ${G.px(r.ma20)}` },
  { g: 'tech', max: 6, name: '收盤站上 60 日均線', rule: '站上得 6 分', f: r => nn(r.ma60) ? (r.c >= r.ma60 ? 6 : 0) : null, why: r => `收盤 ${G.px(r.c)}／60MA ${G.px(r.ma60)}` },
  { g: 'tech', max: 4, name: '20 日均線高於 60 日均線', rule: '成立得 4 分', f: r => nn(r.ma20) && nn(r.ma60) ? (r.ma20 > r.ma60 ? 4 : 0) : null, why: r => `20MA ${G.px(r.ma20)}／60MA ${G.px(r.ma60)}` },
  { g: 'tech', max: 4, name: '近 20 日含息報酬為正', rule: '> 0 得 4 分', f: r => nn(r.r20) ? (r.r20 > 0 ? 4 : 0) : null, why: r => `近 20 日含息報酬 ${G.fmt(r.r20)}%` },
  { g: 'tech', max: 4, name: 'RSI(14) 位置', rule: '50–70 得 4 分；40–50 或 70–80 得 2 分；其餘 0 分', f: r => nn(r.rsi) ? (r.rsi >= 50 && r.rsi <= 70 ? 4 : (r.rsi >= 40 && r.rsi <= 80 ? 2 : 0)) : null, why: r => `RSI ${G.fmt(r.rsi, 1)}` },
  { g: 'tech', max: 3, name: 'MACD 柱狀體為正', rule: '> 0 得 3 分', f: r => nn(r.macdh) ? (r.macdh > 0 ? 3 : 0) : null, why: r => `柱狀體 ${G.fmt(r.macdh, 3)}` },
  { g: 'tech', max: 3, name: 'KD：K 值高於 D 值', rule: 'K > D 得 3 分', f: r => nn(r.k) && nn(r.d) ? (r.k > r.d ? 3 : 0) : null, why: r => `K ${G.fmt(r.k, 1)}／D ${G.fmt(r.d, 1)}` },
  { g: 'chip', max: 8, name: '三大法人近 5 日買賣超占成交量', rule: '≥ +5% 得 8；0～+5% 得 5；−5%～0 得 2；< −5% 得 0', f: r => nn(r.i5p) ? (r.i5p >= 5 ? 8 : r.i5p >= 0 ? 5 : r.i5p >= -5 ? 2 : 0) : null, why: r => `近 5 日合計 ${G.int(r.i5)} 張，占量 ${G.fmt(r.i5p, 1)}%` },
  { g: 'chip', max: 5, name: '三大法人近 20 日合計買超', rule: '> 0 得 5 分', f: r => nn(r.i20) ? (r.i20 > 0 ? 5 : 0) : null, why: r => `近 20 日合計 ${G.int(r.i20)} 張` },
  { g: 'chip', max: 4, name: '投信近 5 日買超', rule: '> 0 得 4 分', f: r => nn(r.t5) ? (r.t5 > 0 ? 4 : 0) : null, why: r => `投信近 5 日 ${G.int(r.t5)} 張` },
  { g: 'chip', max: 4, name: '融資餘額近 5 日變化', rule: '不增加得 4；增加 5% 以內得 2；超過 5% 得 0', f: r => nn(r.mg5) ? (r.mg5 <= 0 ? 4 : r.mg5 <= 5 ? 2 : 0) : null, why: r => `融資餘額變化 ${G.fmt(r.mg5, 1)}%` },
  { g: 'chip', max: 4, name: '千張大戶持股比週變化', rule: '增加得 4；持平得 2；減少得 0', f: r => nn(r.bigchg) ? (r.bigchg > 0 ? 4 : r.bigchg === 0 ? 2 : 0) : null, why: r => `千張大戶 ${G.fmt(r.big)}%，週變化 ${G.fmt(r.bigchg)} 個百分點` },
  { g: 'fund', max: 8, name: '最新月營收年增率', rule: '> 20% 得 8；> 0 得 5；其餘 0', f: r => r.etf ? null : nn(r.revyoy) ? (r.revyoy > 20 ? 8 : r.revyoy > 0 ? 5 : 0) : null, why: r => `月營收 YoY ${G.fmt(r.revyoy)}%` },
  { g: 'fund', max: 4, name: '累計營收年增率為正', rule: '> 0 得 4 分', f: r => r.etf ? null : nn(r.revcyoy) ? (r.revcyoy > 0 ? 4 : 0) : null, why: r => `累計營收 YoY ${G.fmt(r.revcyoy)}%` },
  { g: 'fund', max: 5, name: '最新累計 EPS 為正', rule: '> 0 得 5 分', f: r => r.etf ? null : nn(r.eps) ? (r.eps > 0 ? 5 : 0) : null, why: r => `累計 EPS ${G.fmt(r.eps)} 元` },
  { g: 'fund', max: 3, name: '營業利益率', rule: '> 10% 得 3；> 0 得 2；其餘 0', f: r => r.etf ? null : nn(r.opm) ? (r.opm > 10 ? 3 : r.opm > 0 ? 2 : 0) : null, why: r => `營業利益率 ${G.fmt(r.opm, 1)}%` },
  { g: 'fund', max: 5, name: '年化 ROE', rule: '> 15% 得 5；> 8% 得 3；> 0 得 1；其餘 0', f: r => r.etf ? null : nn(r.roe) ? (r.roe > 15 ? 5 : r.roe > 8 ? 3 : r.roe > 0 ? 1 : 0) : null, why: r => `年化 ROE ${G.fmt(r.roe, 1)}%（累計淨利÷權益，依季數年化）` },
  { g: 'val', max: 5, name: '本益比', rule: '0–15 倍得 5；15–25 倍得 3；> 25 倍得 1；虧損（無本益比）得 0', f: r => r.etf ? null : nn(r.pe) && r.pe > 0 ? (r.pe <= 15 ? 5 : r.pe <= 25 ? 3 : 1) : (nn(r.eps) || nn(r.pb) ? 0 : null), why: r => nn(r.pe) && r.pe > 0 ? `本益比 ${G.fmt(r.pe)} 倍` : '官方未列本益比（通常為虧損）' },
  { g: 'val', max: 3, name: '殖利率', rule: '≥ 4% 得 3；≥ 2% 得 2；> 0 得 1', f: r => r.etf ? null : nn(r.yld) ? (r.yld >= 4 ? 3 : r.yld >= 2 ? 2 : r.yld > 0 ? 1 : 0) : null, why: r => `殖利率 ${G.fmt(r.yld)}%` },
  { g: 'val', max: 2, name: '股價淨值比', rule: '≤ 2 倍得 2；≤ 4 倍得 1', f: r => r.etf ? null : nn(r.pb) ? (r.pb <= 2 ? 2 : r.pb <= 4 ? 1 : 0) : null, why: r => `股價淨值比 ${G.fmt(r.pb)} 倍` },
  { g: 'risk', max: 3, name: '20 日年化波動度', rule: '< 40% 得 3；< 60% 得 2；其餘 0', f: r => nn(r.vola) ? (r.vola < 40 ? 3 : r.vola < 60 ? 2 : 0) : null, why: r => `年化波動 ${G.fmt(r.vola, 1)}%` },
  { g: 'risk', max: 2, name: '距 52 週高點回落幅度', rule: '回落未達 30% 得 2 分', f: r => nn(r.hi52) && r.hi52 ? ((r.c / r.hi52 - 1) * 100 > -30 ? 2 : 0) : null, why: r => `距高點 ${G.fmt((r.c / r.hi52 - 1) * 100, 1)}%（期間內含息還原高點 ${G.px(r.hi52)}）` },
  { g: 'risk', max: 3, name: '流動性（當日成交值）', rule: '≥ 1,000 萬元得 3 分', f: r => nn(r.val) ? (r.val >= 0.1 ? 3 : 0) : null, why: r => `成交值 ${G.fmt(r.val, 2)} 億元` },
  { g: 'risk', max: 2, name: '負債比（金融保險業不適用）', rule: '< 70% 得 2 分', f: r => r.etf || r.ind === '金融保險' || r.ind === '金融保險業' ? null : nn(r.debt) ? (r.debt < 70 ? 2 : 0) : null, why: r => `負債比 ${G.fmt(r.debt, 1)}%` }
];
G.score = r => {
  const groups = {}; let wsum = 0, tot = 0;
  for (const [g, label, w] of G.GROUPS) {
    const items = G.RULES.filter(x => x.g === g).map(x => { const p = x.f(r); return { name: x.name, rule: x.rule, max: x.max, pts: p, why: p == null ? '資料不足，不計分' : x.why(r) }; });
    const avail = items.filter(i => i.pts != null), mx = G.sum(avail.map(i => i.max)), got = G.sum(avail.map(i => i.pts));
    const ratio = mx ? got / mx : null;
    groups[g] = { label, w, items, ratio, score: ratio == null ? null : ratio * w };
    if (ratio != null) { wsum += w; tot += ratio * w; }
  }
  return { total: wsum ? Math.round(tot / wsum * 100) : null, groups, wsum };
};
G.lvl = ratio => ratio == null ? '資料不足' : ratio >= 0.7 ? '偏強' : ratio >= 0.4 ? '中性' : '偏弱';
G.scoreBars = sc => G.GROUPS.map(([g, label, w]) => {
  const x = sc.groups[g];
  return `<div class="bar"><span>${label}</span><span class="track"><span class="fill" style="display:block;width:${x.ratio == null ? 0 : Math.round(x.ratio * 100)}%"></span></span>
    <span class="num" style="text-align:right">${x.score == null ? '—' : G.fmt(x.score, 1)}/${w}</span></div>`;
}).join('');

/* ---------- 圖表（canvas） ---------- */
G.C = { up: '#D12D3F', dn: '#16855A', ink: '#17233B', mut: '#8B97AB', grid: '#E6EAF1', acc: '#2B59D9', l2: '#C98A00', l3: '#7A4FD0', l4: '#0E8FA3' };
G.setup = (cv, h) => {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || cv.parentElement.clientWidth || 300;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px';
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.font = '11px ' + getComputedStyle(document.body).fontFamily; ctx.textBaseline = 'middle';
  return { ctx, w, h };
};
G.reg = (cv, draw) => { const ch = { cv, draw }; G.charts.push(ch); draw(); return ch; };
let rsT; window.addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(() => G.charts.forEach(c => { if (c.cv.isConnected) c.draw(); }), 120); });
const nice = (lo, hi, n = 4) => { if (lo === hi) { lo -= 1; hi += 1; } const st = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(st))), f = st / mag, s = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag; const a = []; for (let v = Math.ceil(lo / s) * s; v <= hi + 1e-9; v += s) a.push(v); return a; };
const axfmt = v => Math.abs(v) >= 10000 ? (v / 10000).toFixed(Math.abs(v) >= 100000 ? 0 : 1) + '萬' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
G.hover = (cv, n, x0, bw, cb) => {
  if (cv._hv) { cv._hv.n = n; cv._hv.x0 = x0; cv._hv.bw = bw; cv._hv.cb = cb; return; }
  const hv = cv._hv = { n, x0, bw, cb };
  const at = e => { const r = cv.getBoundingClientRect(); const i = Math.floor((e.clientX - r.left - hv.x0) / hv.bw); hv.cb(i >= 0 && i < hv.n ? i : null); };
  cv.addEventListener('pointermove', at); cv.addEventListener('pointerdown', at);
  cv.addEventListener('pointerleave', () => hv.cb(null));
};
/* 通用折線／柱狀：panels = [{h, series:[{type:'line'|'bar'|'area', data, color, name, sign}], zero, fmt}]，共用 x 軸 labels */
G.plot = (cv, labels, panels, opt = {}) => {
  let cross = null;
  const draw = () => {
    const H = G.sum(panels.map(p => p.h)) + 18, { ctx, w } = G.setup(cv, H), R = 46, L = 4, n = labels.length, pw = w - L - R, bw = pw / Math.max(n, 1);
    ctx.clearRect(0, 0, w, H);
    let y0 = 0;
    for (const p of panels) {
      let lo = Infinity, hi = -Infinity;
      for (const s of p.series) for (const v of s.data) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (!isFinite(lo)) { lo = 0; hi = 1; }
      if (p.zero || p.series.some(s => s.type === 'bar')) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      const pad = (hi - lo) * 0.08 || 1; lo -= p.series.some(s => s.type === 'bar') && lo === 0 ? 0 : pad; hi += pad;
      const top = y0 + 8, bot = y0 + p.h - 4, Y = v => bot - (v - lo) / (hi - lo) * (bot - top);
      ctx.strokeStyle = G.C.grid; ctx.fillStyle = G.C.mut; ctx.lineWidth = 1; ctx.textAlign = 'left';
      for (const v of nice(lo, hi, p.h > 120 ? 4 : 2)) { ctx.beginPath(); ctx.moveTo(L, Y(v) + .5); ctx.lineTo(L + pw, Y(v) + .5); ctx.stroke(); ctx.fillText((p.fmt || axfmt)(v), L + pw + 4, Y(v)); }
      if (lo < 0 && hi > 0) { ctx.strokeStyle = '#B9C2D3'; ctx.beginPath(); ctx.moveTo(L, Y(0) + .5); ctx.lineTo(L + pw, Y(0) + .5); ctx.stroke(); }
      const bars = p.series.filter(s => s.type === 'bar');
      bars.forEach((s, bi) => {
        const each = Math.max(1, (bw * 0.76) / bars.length);
        s.data.forEach((v, i) => { if (v == null) return; ctx.fillStyle = s.sign ? (v >= 0 ? G.C.up : G.C.dn) : s.color; const x = L + i * bw + bw * 0.12 + bi * each; ctx.fillRect(x, Math.min(Y(0), Y(v)), Math.max(1, each - (bars.length > 1 ? 0.5 : 0)), Math.max(1, Math.abs(Y(v) - Y(0)))); });
      });
      for (const s of p.series.filter(s => s.type !== 'bar')) {
        ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 1.6; ctx.beginPath(); let st = false;
        s.data.forEach((v, i) => { if (v == null) { st = false; return; } const x = L + i * bw + bw / 2; if (!st) { ctx.moveTo(x, Y(v)); st = true; } else ctx.lineTo(x, Y(v)); });
        ctx.stroke();
      }
      if (p.title) { ctx.fillStyle = G.C.mut; ctx.textAlign = 'left'; ctx.fillText(p.title, L + 4, y0 + 8); }
      y0 += p.h;
    }
    ctx.fillStyle = G.C.mut; ctx.textAlign = 'center';
    const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 86))));
    for (let i = n - 1; i >= 0; i -= step) ctx.fillText(labels[i], G.clamp(L + i * bw + bw / 2, L + 24, L + pw - 24), y0 + 9);
    if (cross != null) { const x = L + cross * bw + bw / 2; ctx.strokeStyle = '#5C6A82'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, y0); ctx.stroke(); ctx.setLineDash([]); }
    G.hover(cv, n, L, bw, i => { if (i === cross) return; cross = i; draw(); if (opt.onHover) opt.onHover(i == null ? n - 1 : i); });
  };
  const ch = G.reg(cv, draw);
  if (opt.onHover) opt.onHover(labels.length - 1);
  return ch;
};
/* K 線：s = 個股序列；o = {n 顯示根數, ma:[5,20,60], vol, kd, macd, rsi, onHover, mini} */
G.kchart = (cv, s, o) => {
  const C = s.c, N = C.length;
  const ma = {}; for (const p of [5, 10, 20, 60, 120]) ma[p] = G.ind.sma(C, p);
  const kd = G.ind.kd(s.h, s.l, C), macd = G.ind.macd(C), rsi = G.ind.rsi(C);
  const MAC = { 5: G.C.l2, 10: G.C.l4, 20: G.C.acc, 60: G.C.l3, 120: '#8B97AB' };
  let cross = null;
  const draw = () => {
    const n = Math.min(o.n || 120, N), a = N - n;
    const ph = o.mini ? 150 : (cv.clientWidth < 520 ? 230 : 320), vh = o.vol ? 70 : 0, ih = 96;
    const subs = ['kd', 'macd', 'rsi'].filter(k => o[k]);
    const H = ph + vh + subs.length * ih + (o.mini ? 4 : 20), { ctx, w } = G.setup(cv, H), R = o.mini ? 4 : 50, L = 4, pw = w - L - R, bw = pw / n;
    ctx.clearRect(0, 0, w, H);
    const X = i => L + (i - a) * bw + bw / 2;
    let lo = Infinity, hi = -Infinity;
    for (let i = a; i < N; i++) { lo = Math.min(lo, s.l[i]); hi = Math.max(hi, s.h[i]); }
    for (const p of o.ma || []) for (let i = a; i < N; i++) if (ma[p][i] != null) { lo = Math.min(lo, ma[p][i]); hi = Math.max(hi, ma[p][i]); }
    const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
    const Y = v => 8 + (hi - v) / (hi - lo) * (ph - 14);
    ctx.lineWidth = 1; ctx.textAlign = 'left';
    if (!o.mini) for (const v of nice(lo, hi, 5)) { ctx.strokeStyle = G.C.grid; ctx.beginPath(); ctx.moveTo(L, Y(v) + .5); ctx.lineTo(L + pw, Y(v) + .5); ctx.stroke(); ctx.fillStyle = G.C.mut; ctx.fillText(axfmt(v), L + pw + 4, Y(v)); }
    const cw = Math.max(1, Math.min(bw * 0.7, 14));
    for (let i = a; i < N; i++) {
      const up = C[i] >= s.o[i]; ctx.strokeStyle = ctx.fillStyle = up ? G.C.up : G.C.dn; const x = X(i);
      ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, Y(s.h[i])); ctx.lineTo(Math.round(x) + .5, Y(s.l[i])); ctx.stroke();
      const y1 = Y(Math.max(C[i], s.o[i])), y2 = Y(Math.min(C[i], s.o[i]));
      ctx.fillRect(x - cw / 2, y1, cw, Math.max(1, y2 - y1));
    }
    for (const p of o.ma || []) { ctx.strokeStyle = MAC[p]; ctx.lineWidth = 1.3; ctx.beginPath(); let st = false; for (let i = a; i < N; i++) { const v = ma[p][i]; if (v == null) continue; if (!st) { ctx.moveTo(X(i), Y(v)); st = true; } else ctx.lineTo(X(i), Y(v)); } ctx.stroke(); }
    let y0 = ph;
    const sub = (h, series, title, fixed) => {
      let l2 = Infinity, h2 = -Infinity;
      if (fixed) { l2 = fixed[0]; h2 = fixed[1]; } else { for (const sr of series) for (let i = a; i < N; i++) if (sr.d[i] != null) { l2 = Math.min(l2, sr.d[i]); h2 = Math.max(h2, sr.d[i]); } if (series.some(x => x.bar)) { l2 = Math.min(l2, 0); h2 = Math.max(h2, 0); } const pd = (h2 - l2) * 0.08 || 1; h2 += pd; if (l2 < 0) l2 -= pd; }
      const top = y0 + 14, bot = y0 + h - 4, Y2 = v => bot - (v - l2) / (h2 - l2) * (bot - top);
      ctx.strokeStyle = G.C.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L, y0 + .5); ctx.lineTo(L + pw, y0 + .5); ctx.stroke();
      ctx.fillStyle = G.C.mut; ctx.textAlign = 'left'; ctx.fillText(title, L + 4, y0 + 8);
      for (const v of (fixed ? fixed.slice(2) : nice(l2, h2, 2))) { ctx.strokeStyle = G.C.grid; ctx.beginPath(); ctx.moveTo(L, Y2(v) + .5); ctx.lineTo(L + pw, Y2(v) + .5); ctx.stroke(); ctx.fillStyle = G.C.mut; ctx.fillText(axfmt(v), L + pw + 4, Y2(v)); }
      for (const sr of series) {
        if (sr.bar) { for (let i = a; i < N; i++) { const v = sr.d[i]; if (v == null) continue; ctx.fillStyle = sr.col ? sr.col(i) : (v >= 0 ? G.C.up : G.C.dn); ctx.fillRect(X(i) - cw / 2, Math.min(Y2(0), Y2(v)), cw, Math.max(1, Math.abs(Y2(v) - Y2(0)))); } }
        else { ctx.strokeStyle = sr.c; ctx.lineWidth = 1.3; ctx.beginPath(); let st = false; for (let i = a; i < N; i++) { const v = sr.d[i]; if (v == null) continue; if (!st) { ctx.moveTo(X(i), Y2(v)); st = true; } else ctx.lineTo(X(i), Y2(v)); } ctx.stroke(); }
      }
      y0 += h;
    };
    if (o.vol) sub(vh, [{ bar: true, d: s.v, col: i => C[i] >= s.o[i] ? G.C.up : G.C.dn }], '成交量（張）');
    for (const k of subs) {
      if (k === 'kd') sub(ih, [{ d: kd.K, c: G.C.acc }, { d: kd.D, c: G.C.l2 }], 'KD(9,3,3)', [0, 100, 20, 50, 80]);
      if (k === 'macd') sub(ih, [{ bar: true, d: macd.hist }, { d: macd.dif, c: G.C.acc }, { d: macd.sig, c: G.C.l2 }], 'MACD(12,26,9)');
      if (k === 'rsi') sub(ih, [{ d: rsi, c: G.C.l3 }], 'RSI(14)', [0, 100, 30, 50, 70]);
    }
    if (!o.mini) {
      ctx.fillStyle = G.C.mut; ctx.textAlign = 'center';
      const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 90))));
      for (let i = N - 1; i >= a; i -= step) ctx.fillText(G.date(s.d[i]).slice(2), G.clamp(X(i), L + 26, L + pw - 26), y0 + 10);
      if (cross != null) { const x = X(a + cross); ctx.strokeStyle = '#5C6A82'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, y0); ctx.stroke(); ctx.setLineDash([]); }
      G.hover(cv, n, L, bw, i => { if (i === cross) return; cross = i; draw(); if (o.onHover) o.onHover(i == null ? N - 1 : a + i, { ma, kd, macd, rsi }); });
    }
  };
  const ch = G.reg(cv, draw);
  if (o.onHover) o.onHover(N - 1, { ma, kd, macd, rsi });
  ch.ind = { ma, kd, macd, rsi };
  return ch;
};

/* 堆疊柱狀（月現金流） */
G.stackBars = (cv, labels, layers, colors) => G.reg(cv, () => {
  const { ctx, w } = G.setup(cv, 240), L = 6, R = 52, pw = w - L - R, bw = pw / labels.length, tot = labels.map((_, i) => G.sum(layers.map(l => l[i]))), mx = Math.max(1, ...tot) * 1.12, Y = v => 214 - v / mx * 196;
  ctx.clearRect(0, 0, w, 240); ctx.textAlign = 'left';
  for (const g of [0, mx / 1.12 / 2, mx / 1.12]) { ctx.strokeStyle = '#E6EAF1'; ctx.beginPath(); ctx.moveTo(L, Y(g) + .5); ctx.lineTo(L + pw, Y(g) + .5); ctx.stroke(); ctx.fillStyle = '#8B97AB'; ctx.fillText(Math.round(g).toLocaleString(), L + pw + 4, Y(g)); }
  labels.forEach((lb, i) => { let acc = 0; layers.forEach((l, k) => { if (!l[i]) return; ctx.fillStyle = colors[k % colors.length]; ctx.fillRect(L + i * bw + bw * 0.18, Y(acc + l[i]), bw * 0.64, Y(acc) - Y(acc + l[i])); acc += l[i]; }); ctx.fillStyle = '#5C6A82'; ctx.textAlign = 'center'; ctx.fillText(lb, L + i * bw + bw / 2, 228); if (tot[i] && bw >= 42) { ctx.fillStyle = '#17233B'; ctx.fillText(Math.round(tot[i]).toLocaleString(), L + i * bw + bw / 2, Y(tot[i]) - 8); } });
});

/* 長序列（含息還原收盤，最長約 10 年）：共用日曆 days.json ＋ 各檔 l/<code>.json */
G.long = async code => {
  const [days, l] = await Promise.all([G.load('days.json'), G.load('l/' + code + '.json')]);
  const d = [], c = [], idx = new Map();
  l.c.forEach((v, i) => { if (v != null) { idx.set(l.i0 + i, d.length); d.push(days[l.i0 + i]); c.push(v); } });
  const ev = l.ev.filter(e => idx.has(e[0])).map(e => ({ i: idx.get(e[0]), f: e[1], cash: e[2] }));
  return { d, c, ev };
};

/* ---------- 共用頁面片段 ---------- */
G.head = (r, title, extra = '') => `<div class="page-h"><div>
    <div class="sub">${title}</div>
    <h1>${G.esc(r.name)} <span class="num mut" style="font-weight:600">${r.code}</span> ${G.badge(r.m, r.etf)} <span class="badge">${G.esc(r.ind)}</span> ${G.star(r.code)}</h1>
    <div class="quote"><span class="px num ${G.cls(r.chg)}">${G.px(r.c)}</span>${G.sg(r.chg, 2)} ${G.pct(r.chgp)}
      <span class="small mut">${G.date(G.meta.date)} 收盤（盤後資料）</span></div></div>
  <div class="tools">${r.etf ? `<a class="btn" href="#/etf/d/${r.code}">查看 ETF 詳情</a>` : ''}${extra}</div></div>`;
G.src = t => `<div class="note">${t}</div>`;
/* 含息還原（配息再投入）口徑的共用說明與缺漏警示 */
G.TR = () => `報酬與走勢為<b>含息</b>還原口徑（配息再投入）：依證交所／櫃買「除權除息計算結果表」與證交所「ETF 分割(反分割)恢復買賣參考價」回推，沒有官方列的日子用當日官方漲跌基準推算；資料日 ${G.date(G.meta.date)}。`;
G.nd = '<span class="faint">資料不足</span>';
G.pctR = (x, d = 1) => x == null ? G.nd : G.pct(x, d);
G.adjWarn = a => {
  if (!a) return '';
  const msg = [];
  if (a.gaps && a.gaps.length) msg.push(`${a.gaps.map(g => `${G.date(g[0])}（${g[1] > 0 ? '+' : ''}${g[1]}%）`).join('、')} 有無法從官方資料確認的價格跳動（可能是減資、變更面額等），含息報酬在這之前的區間可能失真`);
  const rg = G.meta.range;
  if (!rg.ex_from || rg.ex_from > rg.from) msg.push(`官方除權息表目前只涵蓋 ${rg.ex_from ? G.date(rg.ex_from) + ' 起' : '部分區間'}，更早的配息可能尚未還原`);
  if (G.meta.range.holes) msg.push(`歷史回補中，尚有 ${G.meta.range.holes} 處缺日，跨缺日的事件未能還原`);
  return msg.length ? `<div class="note warn">含息還原可能不完整：${msg.join('；')}。本站不會用未還原價格冒充含息報酬，受影響的期間請保守看待。</div>` : '';
};
G.histNote = a => a ? `本檔含息序列共 ${a.n} 個交易日（${G.date(a.from)} 起）；長於這段的期間顯示「資料不足」。` : '';
G.DISCLAIM = '本站不提供買賣建議、不預測漲跌；評分為透明規則模型的機械計算結果，僅供參考。';

/* ---------- 啟動 ---------- */
G.boot = async () => {
  const main = document.getElementById('main');
  try {
    G.meta = await fetch('data/meta.json?t=' + Date.now()).then(r => { if (!r.ok) throw new Error('meta ' + r.status); return r.json(); });
    G.ver = G.meta.built;
    const [names, market] = await Promise.all([G.load('names.json'), G.load('market.json')]);
    G.names = names.map(x => ({ c: x[0], n: x[1], m: x[2], e: x[3] }));
    G.nm = {}; G.names.forEach(x => { G.nm[x.c] = x; });
    G.row = {}; G.rows = market.rows.map(a => { const o = {}; market.keys.forEach((k, i) => { o[k] = a[i]; }); G.row[o.code] = o; return o; });
  } catch (e) {
    main.innerHTML = `<div class="empty"><b>資料尚未就緒</b>首次建置或每日更新進行中，請稍後重新整理。（${G.esc(e.message)}）</div>`;
    return;
  }
  const saved = G.ls.get('code', '2330');
  G.st.code = G.nm[saved] && !G.nm[saved].e ? saved : (G.nm['2330'] ? '2330' : G.rows.find(r => !r.etf).code);
  const q = document.getElementById('q');
  G.attachAC(q, G.pick);
  document.getElementById('q-go').addEventListener('click', () => q._go());
  document.getElementById('menu-btn').addEventListener('click', () => document.getElementById('side').classList.toggle('open'));
  document.getElementById('sheet').addEventListener('click', e => { if (e.target.id === 'sheet' || e.target.closest('a')) G.closeSheet(); });
  document.getElementById('main').addEventListener('click', () => document.getElementById('side').classList.remove('open'));
  document.getElementById('foot').innerHTML = `資料日期 ${G.date(G.meta.date)}（盤後）・建置於 ${G.meta.built}・來源：臺灣證券交易所、證券櫃檯買賣中心、集保結算所、投信投顧公會公開資料。${G.DISCLAIM}`;
  window.addEventListener('hashchange', G.route);
  G.route();
};
