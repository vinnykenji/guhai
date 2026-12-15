/* 股海萬事通 v1.3 — 個股 AI 分析各頁 */
(() => {
const { esc, fmt, int, px, pct, sg, sgi, date, sum, clamp } = G;
const P = G.pages;
const card = (title, body, link, cls = '') => `<section class="card ${cls}"><h2><span>${title}</span>${link ? `<a href="${link}">查看詳情</a>` : ''}</h2>${body}</section>`;
const kv = rows => `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd class="num">${v}</dd>`).join('')}</dl>`;
const stat = (l, v) => `<div class="stat"><span class="l">${l}</span><span class="v num">${v}</span></div>`;
const last = (a, n) => a.slice(Math.max(0, a.length - n));
const instSum = (s, n) => ({ f: sum(last(s.f, n)), t: sum(last(s.t, n)), d: sum(last(s.dl, n)) });
const hasInst = s => s.f.some(v => v != null);
const ETF_NOTE = r => r.etf ? `<div class="note">這是 ETF：沒有營收與財報，評分只計技術、籌碼、風險三面並換算成百分制。成分股、配息、折溢價請看 <a href="#/etf/d/${r.code}">ETF 詳情</a>。</div>` : '';

/* 主力動能指標：−100～+100，五個分項加權平均（缺資料的分項不計） */
G.momentum = r => {
  const parts = [
    ['法人買賣超占量', 35, r.i5p == null ? null : clamp(r.i5p * 10, -100, 100), `近 5 日三大法人合計占成交量 ${fmt(r.i5p, 1)}%`],
    ['價量配合', 20, r.volr == null || r.chgp == null ? null : clamp((r.volr - 1) * 100, -100, 100) * (r.chgp >= 0 ? 1 : -1), `量比 ${fmt(r.volr)} 倍（今日量÷20 日均量），當日漲跌 ${fmt(r.chgp)}%`],
    ['短線價格動能', 20, r.r5 == null ? null : clamp(r.r5 * 10, -100, 100), `近 5 日報酬 ${fmt(r.r5)}%`],
    ['千張大戶增減', 15, r.bigchg == null ? null : clamp(r.bigchg * 100, -100, 100), `千張大戶持股比週變化 ${fmt(r.bigchg)} 個百分點`],
    ['融資增減（反向）', 10, r.mg5 == null ? null : clamp(-r.mg5 * 10, -100, 100), `融資餘額近 5 日 ${fmt(r.mg5, 1)}%（融資減少視為正向）`]
  ];
  const av = parts.filter(p => p[2] != null), w = sum(av.map(p => p[1]));
  return { v: w ? Math.round(sum(av.map(p => p[1] * p[2])) / w) : null, parts };
};
const gauge = v => v == null ? '<div class="mut small">資料不足</div>' : `<div class="gauge"><i style="left:${(v + 100) / 2}%"></i></div><div class="small mut" style="display:flex;justify-content:space-between"><span>賣壓 −100</span><span>0</span><span>買盤 +100</span></div>`;

/* AI 研判：把評分規則的命中情形寫成文字（描述現況，不預測、不建議） */
G.narr = (r, sc) => {
  const out = [];
  const g = k => sc.groups[k];
  const hit = (k, good) => g(k).items.filter(i => i.pts != null && (good ? i.pts >= i.max * 0.6 : i.pts <= i.max * 0.25)).map(i => i.name);
  out.push(`綜合評分 ${sc.total ?? '—'} 分（滿分 100）。技術面${G.lvl(g('tech').ratio)}、籌碼面${G.lvl(g('chip').ratio)}${r.etf ? '' : `、基本面${G.lvl(g('fund').ratio)}、估值面${G.lvl(g('val').ratio)}`}、風險面${G.lvl(g('risk').ratio)}。`);
  const t = [];
  if (r.ma20 != null) t.push(`收盤 ${px(r.c)} ${r.c >= r.ma20 ? '在' : '低於'} 20 日均線 ${px(r.ma20)}${r.ma60 != null ? `，${r.c >= r.ma60 ? '在' : '低於'} 60 日均線 ${px(r.ma60)}` : ''}`);
  if (r.rsi != null) t.push(`RSI ${fmt(r.rsi, 1)}${r.rsi > 80 ? '（高於 80，屬統計上的過熱區）' : r.rsi < 20 ? '（低於 20，屬統計上的超賣區）' : ''}`);
  if (r.k != null) t.push(`KD 為 ${fmt(r.k, 1)}／${fmt(r.d, 1)}，K ${r.k > r.d ? '高於' : '低於'} D`);
  if (t.length) out.push('技術面：' + t.join('；') + '。');
  const c = [];
  if (r.i5 != null) c.push(`三大法人近 5 日合計${r.i5 >= 0 ? '買超' : '賣超'} ${int(Math.abs(r.i5))} 張（外資 ${int(r.f5)}、投信 ${int(r.t5)}、自營 ${int(r.d5)}），占同期成交量 ${fmt(r.i5p, 1)}%`);
  if (r.mg5 != null) c.push(`融資餘額近 5 日${r.mg5 > 0 ? '增加' : '減少'} ${fmt(Math.abs(r.mg5), 1)}%`);
  if (r.big != null) c.push(`千張大戶持股 ${fmt(r.big)}%${r.bigchg != null ? `（週變化 ${r.bigchg > 0 ? '+' : ''}${fmt(r.bigchg)} 個百分點）` : ''}`);
  if (c.length) out.push('籌碼面：' + c.join('；') + '。');
  if (!r.etf) {
    const f = [];
    if (r.revyoy != null) f.push(`最新月營收年${r.revyoy >= 0 ? '增' : '減'} ${fmt(Math.abs(r.revyoy))}%`);
    if (r.eps != null) f.push(`最新累計 EPS ${fmt(r.eps)} 元`);
    if (r.roe != null) f.push(`年化 ROE ${fmt(r.roe, 1)}%`);
    if (r.pe != null && r.pe > 0) f.push(`本益比 ${fmt(r.pe)} 倍`); else if (r.pb != null) f.push('官方未列本益比（通常代表近四季虧損）');
    if (r.yld != null) f.push(`殖利率 ${fmt(r.yld)}%`);
    if (f.length) out.push('基本面與估值：' + f.join('；') + '。');
  }
  const good = ['tech', 'chip', 'fund', 'val', 'risk'].flatMap(k => hit(k, true)).slice(0, 5), bad = ['tech', 'chip', 'fund', 'val', 'risk'].flatMap(k => hit(k, false)).slice(0, 5);
  if (good.length) out.push('得分較高的規則：' + good.join('、') + '。');
  if (bad.length) out.push('未得分或得分偏低的規則：' + bad.join('、') + '。');
  out.push('以上是把公開數據套進固定規則後的現況描述，不是買賣建議，也不代表未來走勢。');
  return out;
};
G.scoreAll = () => { if (!G._sc) { G._sc = {}; for (const r of G.rows) G._sc[r.code] = G.score(r).total; } return G._sc; };

/* ============ 1. 總覽（一屏 9 面板） ============ */
P.ov = async (el, code) => {
  const [s, r] = await G.stock(code), sc = G.score(r), mo = G.momentum(r), i5 = instSum(s, 5), i20 = instSum(s, 20), n = s.c.length;
  const rangePos = r.hi52 > r.lo52 ? (r.c - r.lo52) / (r.hi52 - r.lo52) * 100 : 50;
  const news = s.news.slice(0, 3).map(x => `<div class="small" style="padding:3px 0;border-bottom:1px solid var(--soft)"><span class="mut num">${date(x[0]).slice(5)}</span> ${esc(x[2]).slice(0, 46)}</div>`).join('') || '<div class="small mut">近期無重大訊息</div>';
  const banner = await G.riskBanner();
  el.innerHTML = banner + G.head(r, '個股 AI 分析總覽') + ETF_NOTE(r) + `<div class="grid g3" style="margin-top:12px">
    ${card('行情', `<div class="stats">${stat('開盤', px(s.o[n - 1]))}${stat('最高', px(s.h[n - 1]))}${stat('最低', px(s.l[n - 1]))}${stat('成交量', int(r.vol) + ' 張')}${stat('成交值', fmt(r.val, 1) + ' 億')}${stat('市值', r.cap ? int(r.cap) + ' 億' : '—')}</div>
      <div class="small mut" style="margin-top:10px">近 250 日區間位置（含息還原價）</div><div class="gauge" style="background:var(--soft)"><i style="left:${clamp(rangePos, 0, 100)}%"></i></div>
      <div class="small mut" style="display:flex;justify-content:space-between"><span class="num">低 ${px(r.lo52)}</span><span class="num">高 ${px(r.hi52)}</span></div>`)}
    ${card('K 線（近 60 日）', `<canvas id="ov-k"></canvas>`, G.href('k'))}
    ${card('綜合評分', `<div class="score-ring"><div><div class="score-num num">${sc.total ?? '—'}</div><div class="small mut">滿分 100</div></div><div class="bars">${G.scoreBars(sc)}</div></div>`, G.href('ai'))}
    ${card('技術指標', kv([['5／20／60 日含息報酬', `${pct(r.r5, 1)}／${pct(r.r20, 1)}／${pct(r.r60, 1)}`], ['20MA／60MA', `${px(r.ma20)}／${px(r.ma60)}`], ['RSI(14)', fmt(r.rsi, 1)], ['KD', `${fmt(r.k, 1)}／${fmt(r.d, 1)}`], ['MACD 柱', sg(r.macdh, 3)], ['量比', fmt(r.volr) + ' 倍']]), G.href('k'))}
    ${card('主力動能', `<div class="score-num num ${G.cls(mo.v)}" style="font-size:30px">${mo.v == null ? '—' : (mo.v > 0 ? '+' : '') + mo.v}</div>${gauge(mo.v)}`, G.href('mom'))}
    ${card('法人動向（張）', hasInst(s) ? `<table class="t"><tr><th></th><th class="n">近 5 日</th><th class="n">近 20 日</th></tr>
      <tr><td>外資</td><td class="n">${sgi(i5.f)}</td><td class="n">${sgi(i20.f)}</td></tr><tr><td>投信</td><td class="n">${sgi(i5.t)}</td><td class="n">${sgi(i20.t)}</td></tr>
      <tr><td>自營商</td><td class="n">${sgi(i5.d)}</td><td class="n">${sgi(i20.d)}</td></tr></table>` : '<div class="mut small">無法人資料</div>', G.href('inst'))}
    ${card('基本面', r.etf ? '<div class="mut small">ETF 無營收與財報資料</div>' : kv([['月營收 YoY', pct(r.revyoy, 1)], ['累計營收 YoY', pct(r.revcyoy, 1)], ['累計 EPS', fmt(r.eps) + ' 元'], ['營業利益率', r.opm == null ? '—' : fmt(r.opm, 1) + '%'], ['年化 ROE', r.roe == null ? '—' : fmt(r.roe, 1) + '%']]), G.href('fund'))}
    ${card('估值與籌碼風險', kv([['本益比', r.pe ? fmt(r.pe) + ' 倍' : '—'], ['股價淨值比', r.pb ? fmt(r.pb) + ' 倍' : '—'], ['殖利率', r.yld == null ? '—' : fmt(r.yld) + '%'], ['融資 5 日變化', pct(r.mg5, 1)], ['千張大戶', r.big == null ? '—' : fmt(r.big) + '%'], ['年化波動', r.vola == null ? '—' : fmt(r.vola, 1) + '%']]), G.href('chip'))}
    ${card('AI 研判與訊息', `<div class="small" style="margin-bottom:8px">${esc(G.narr(r, sc)[0])}</div>${news}`, G.href('ai'))}
  </div>${G.adjWarn(s.adj)}${G.src(`行情為 ${date(G.meta.date)} 盤後資料。${G.TR()}${G.DISCLAIM}`)}`;
  G.kchart(document.getElementById('ov-k'), s, { n: 60, ma: [20], mini: true });
};

/* ============ 2. K 線工作台 ============ */
P.k = async (el, code) => {
  const [s, r] = await G.stock(code);
  const st = G.ls.get('kopt', { n: 120, ma: [5, 20, 60], vol: true, kd: true, macd: true, rsi: false });
  el.innerHTML = G.head(r, 'K 線工作台') + `<section class="card">
    <div class="tools" style="margin-bottom:8px;justify-content:space-between">
      <div class="seg" id="k-n">${[[60, '3 月'], [120, '半年'], [250, '1 年'], [9999, '全部']].map(([n, t]) => `<button data-n="${n}" class="${st.n === n ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div id="k-opt">${[5, 10, 20, 60, 120].map(p => `<label class="chk"><input type="checkbox" data-ma="${p}" ${st.ma.includes(p) ? 'checked' : ''}>MA${p}</label>`).join('')}
        ${[['vol', '成交量'], ['kd', 'KD'], ['macd', 'MACD'], ['rsi', 'RSI']].map(([k, t]) => `<label class="chk"><input type="checkbox" data-k="${k}" ${st[k] ? 'checked' : ''}>${t}</label>`).join('')}</div>
    </div>
    <div class="chart-info" id="k-info"></div><canvas id="k-cv"></canvas><div class="chart-info" id="k-info2" style="margin-top:4px"></div></section>
    ${s.events.length ? card('含息還原事件（K 線區間內）', `<div class="tblwrap"><table class="t"><tr><th>日期</th><th>事件</th><th class="n">還原係數</th></tr>${s.events.slice().reverse().slice(0, 12).map(e => `<tr><td class="num">${date(e[0])}</td><td>${esc(e[2])}</td><td class="n">${fmt(e[1], 4)}</td></tr>`).join('')}</table></div>`) : ''}
    ${G.adjWarn(s.adj)}${G.src(`K 線共 ${s.d.length} 個交易日（${date(s.d[0])} 起），價格為<b>含息還原價</b>。${G.TR()}指標參數：KD(9,3,3)、MACD(12,26,9)、RSI(14)。`)}`;
  const cv = document.getElementById('k-cv');
  const info = (i, ind) => {
    document.getElementById('k-info').innerHTML = `<b class="num">${date(s.d[i])}</b><span>開 <b class="num">${px(s.o[i])}</b></span><span>高 <b class="num">${px(s.h[i])}</b></span><span>低 <b class="num">${px(s.l[i])}</b></span><span>收 <b class="num ${i ? G.cls(s.c[i] - s.c[i - 1]) : ''}">${px(s.c[i])}</b></span><span>量 <b class="num">${int(s.v[i])}</b> 張</span>` + st.ma.map(p => `<span>MA${p} <b class="num">${px(ind.ma[p][i])}</b></span>`).join('');
    document.getElementById('k-info2').innerHTML = `<span>K <b class="num">${fmt(ind.kd.K[i], 1)}</b> D <b class="num">${fmt(ind.kd.D[i], 1)}</b></span><span>DIF <b class="num">${fmt(ind.macd.dif[i], 2)}</b> MACD <b class="num">${fmt(ind.macd.sig[i], 2)}</b> 柱 <b class="num">${fmt(ind.macd.hist[i], 2)}</b></span><span>RSI <b class="num">${fmt(ind.rsi[i], 1)}</b></span>`;
  };
  const opt = () => Object.assign({}, st, { onHover: info });
  G.kchart(cv, s, opt());
  const again = () => { G.ls.set('kopt', st); G.st.keepScroll = window.scrollY; G.route(); };
  el.querySelector('#k-n').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.n = +b.dataset.n; again(); });
  el.querySelector('#k-opt').addEventListener('change', e => { const t = e.target; if (t.dataset.ma) { const p = +t.dataset.ma; st.ma = t.checked ? st.ma.concat(p).sort((x, y) => x - y) : st.ma.filter(x => x !== p); } else st[t.dataset.k] = t.checked; again(); });
};

/* ============ 3. 主力動能 ============ */
P.mom = async (el, code) => {
  const [s, r] = await G.stock(code), mo = G.momentum(r), n = Math.min(120, s.c.length), a = s.c.length - n;
  let cum = 0; const cumi = [], net = [];
  for (let i = a; i < s.c.length; i++) { const v = (s.f[i] || 0) + (s.t[i] || 0) + (s.dl[i] || 0); net.push(s.f[i] == null ? null : v); cum += v; cumi.push(s.f[i] == null ? null : cum); }
  el.innerHTML = G.head(r, '主力動能') + `<div class="grid g3">
    ${card('主力動能指標', `<div class="score-num num ${G.cls(mo.v)}">${mo.v == null ? '—' : (mo.v > 0 ? '+' : '') + mo.v}</div>${gauge(mo.v)}`)}
    ${card('分項（加權平均）', mo.parts.map(p => `<div class="rule"><span>${p[0]} <span class="mut small">權重 ${p[1]}%</span></span><span class="pts num ${G.cls(p[2])}">${p[2] == null ? '—' : (p[2] > 0 ? '+' : '') + Math.round(p[2])}</span><span class="why">${p[2] == null ? '資料不足，不計入' : p[3]}</span></div>`).join(''), null, 'span2')}
    ${card('三大法人累計買賣超與股價（近 ' + n + ' 日）', `<div class="chart-info" id="m-info"></div><canvas id="m-cv"></canvas>`, null, 'span3')}
  </div>${G.src('「主力動能」是本站自訂的合成指標：法人買賣超占量、價量配合、短線動能、千張大戶增減、融資增減五項各自換算成 −100～+100 再加權平均。它不含券商分點資料（非免費公開資料），不能視為特定主力的進出紀錄。')}`;
  const lab = s.d.slice(a).map(d => date(d).slice(5));
  G.plot(document.getElementById('m-cv'), lab, [
    { h: 190, title: '收盤（還原）', series: [{ type: 'line', data: s.c.slice(a), color: G.C.ink }] },
    { h: 130, title: '法人累計買賣超（張）', series: [{ type: 'line', data: cumi, color: G.C.acc }] },
    { h: 100, title: '每日法人買賣超（張）', series: [{ type: 'bar', data: net, sign: true }] }
  ], { onHover: i => { document.getElementById('m-info').innerHTML = `<b class="num">${date(s.d[a + i])}</b><span>收 <b class="num">${px(s.c[a + i])}</b></span><span>當日 <b>${sgi(net[i])}</b> 張</span><span>累計 <b>${sgi(cumi[i])}</b> 張</span>`; } });
};

/* ============ 4. 法人動向 ============ */
P.inst = async (el, code) => {
  const [s, r] = await G.stock(code);
  if (!hasInst(s)) { el.innerHTML = G.head(r, '法人動向') + '<div class="empty"><b>這檔沒有三大法人買賣資料</b>可能是資料尚在回補，或該證券不在官方法人統計內。</div>'; return; }
  const N = G.ls.get('instn', 60), n = Math.min(N, s.c.length), a = s.c.length - n;
  const streak = arr => { let k = 0; const sgn = Math.sign(arr[arr.length - 1] || 0); if (!sgn) return '無連續買賣'; for (let i = arr.length - 1; i >= 0 && Math.sign(arr[i] || 0) === sgn; i--) k++; return `連 ${k} 日${sgn > 0 ? '買超' : '賣超'}`; };
  const rows = [['外資', s.f], ['投信', s.t], ['自營商', s.dl]];
  el.innerHTML = G.head(r, '法人動向', `<div class="seg" id="i-n">${[20, 60, 120].map(x => `<button data-n="${x}" class="${N === x ? 'on' : ''}">${x} 日</button>`).join('')}</div>`) + `
    <div class="grid g3">${rows.map(([t, d]) => card(t, `<div class="stats">${stat('近 5 日', sgi(sum(last(d, 5))))}${stat('近 20 日', sgi(sum(last(d, 20))))}${stat('近 60 日', sgi(sum(last(d, 60))))}</div><div class="small mut" style="margin-top:6px">${streak(d.filter(v => v != null))}（單位：張）</div>`)).join('')}
    ${card('每日買賣超（張）', `<div class="chart-info" id="i-info"></div><canvas id="i-cv"></canvas>`, null, 'span3')}
    ${card('明細（近 20 日）', `<div class="tblwrap"><table class="t"><tr><th>日期</th><th class="n">收盤</th><th class="n">外資</th><th class="n">投信</th><th class="n">自營商</th><th class="n">合計</th><th class="n">占成交量</th></tr>
      ${s.d.map((d, i) => i).slice(-20).reverse().map(i => { const tot = (s.f[i] || 0) + (s.t[i] || 0) + (s.dl[i] || 0); return `<tr><td class="num">${date(s.d[i])}</td><td class="n">${px(s.c[i])}</td><td class="n">${sgi(s.f[i])}</td><td class="n">${sgi(s.t[i])}</td><td class="n">${sgi(s.dl[i])}</td><td class="n">${s.f[i] == null ? '—' : sgi(tot)}</td><td class="n">${s.v[i] && s.f[i] != null ? pct(tot / s.v[i] * 100, 1) : '—'}</td></tr>`; }).join('')}</table></div>`, null, 'span3')}
    </div>${G.src('來源：證交所「三大法人買賣超日報」、櫃買中心「三大法人買賣明細資訊」。外資含外資自營商；自營商含自行買賣與避險。' + (G.meta.range.inst_from ? `法人資料自 ${date(G.meta.range.inst_from)} 起。` : ''))}`;
  G.plot(document.getElementById('i-cv'), s.d.slice(a).map(d => date(d).slice(5)), [
    { h: 150, title: '收盤（還原）', series: [{ type: 'line', data: s.c.slice(a), color: G.C.ink }] },
    { h: 110, title: '外資', series: [{ type: 'bar', data: s.f.slice(a), sign: true }] },
    { h: 90, title: '投信', series: [{ type: 'bar', data: s.t.slice(a), sign: true }] },
    { h: 90, title: '自營商', series: [{ type: 'bar', data: s.dl.slice(a), sign: true }] }
  ], { onHover: i => { const j = a + i; document.getElementById('i-info').innerHTML = `<b class="num">${date(s.d[j])}</b><span>外資 <b>${sgi(s.f[j])}</b></span><span>投信 <b>${sgi(s.t[j])}</b></span><span>自營 <b>${sgi(s.dl[j])}</b></span>`; } });
  el.querySelector('#i-n').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { G.ls.set('instn', +b.dataset.n); G.route(); } });
};

/* ============ 5. 雙股對比 ============ */
P.cmp = async (el, code, rest) => {
  const other = (rest[0] || G.ls.get('cmp2', '')).toUpperCase();
  const [s, r] = await G.stock(code);
  G.acHandlers.cmp = c => { G.ls.set('cmp2', c); G.go(`#/cmp/${code}/${c}`); };
  const pickBox = `<div class="ac" style="max-width:340px;flex:1"><input class="codein" data-pick="cmp" placeholder="輸入要對比的股號或名稱" aria-label="對比標的"></div>`;
  if (!other || !G.nm[other] || other === code) {
    el.innerHTML = G.head(r, '雙股對比') + card('選擇對比標的', `<div class="tools">${pickBox}</div><div class="small mut" style="margin-top:8px">個股、ETF 都可以；同產業相關度高的：${(s.peers || []).slice(0, 6).map(p => `<a href="#/cmp/${code}/${p[0]}">${esc(G.nameOf(p[0]))}</a>`).join('、') || '—'}</div>`);
    return;
  }
  const [s2, r2] = await G.stock(other), sc1 = G.score(r), sc2 = G.score(r2);
  const m2 = new Map(s2.d.map((d, i) => [d, s2.c[i]]));
  const dts = s.d.filter(d => m2.has(d)).slice(-250), i0 = s.d.indexOf(dts[0]);
  const a1 = dts.map(d => s.c[s.d.indexOf(d, i0)]), a2 = dts.map(d => m2.get(d));
  const n1 = a1.map(v => v / a1[0] * 100), n2 = a2.map(v => v / a2[0] * 100);
  const row = (t, f, better) => { const v1 = f(r, sc1), v2 = f(r2, sc2); return `<tr><td>${t}</td><td class="n">${v1}</td><td class="n">${v2}</td></tr>`; };
  const cell = (v, d = 2, u = '') => v == null ? '—' : fmt(v, d) + u;
  el.innerHTML = G.head(r, '雙股對比') + `<div class="tools" style="margin-bottom:12px">${pickBox}<a class="btn" href="#/cmp/${other}/${code}">交換左右</a></div>
    <div class="grid g2">
    ${card(`含息績效走勢（起點 = 100，共同交易日 ${dts.length} 日）`, `<div class="chart-info" id="c-info"></div><canvas id="c-cv"></canvas><div class="legend" style="margin-top:6px"><span><i style="background:${G.C.acc}"></i>${esc(r.name)}</span><span><i style="background:${G.C.l2}"></i>${esc(r2.name)}</span></div>`, null, 'span2')}
    ${card('指標對照', `<div class="tblwrap"><table class="t"><tr><th></th><th class="n">${esc(r.name)} ${r.code}</th><th class="n"><a href="${G.href('ov', other)}">${esc(r2.name)} ${r2.code}</a></th></tr>
      ${row('綜合評分', (x, sc) => sc.total ?? '—')}${G.GROUPS.map(([g, t, w]) => row(t + `（${w}）`, (x, sc) => sc.groups[g].score == null ? '—' : fmt(sc.groups[g].score, 1))).join('')}
      ${row('收盤', x => px(x.c))}${row('當日漲跌', x => pct(x.chgp))}${row('近 1 月（含息）', x => G.pctR(x.r20, 2))}${row('近 3 月（含息）', x => G.pctR(x.r60, 2))}${row('近 1 年（含息）', x => G.pctR(x.r250, 2))}${row('近 3 年（含息）', x => G.pctR(x.r750, 2))}${row('近 5 年（含息）', x => G.pctR(x.r1250, 2))}
      ${row('市值（億）', x => x.cap ? int(x.cap) : '—')}${row('本益比', x => cell(x.pe))}${row('股價淨值比', x => cell(x.pb))}${row('殖利率', x => cell(x.yld, 2, '%'))}
      ${row('月營收 YoY', x => pct(x.revyoy, 1))}${row('累計 EPS', x => cell(x.eps))}${row('年化 ROE', x => cell(x.roe, 1, '%'))}
      ${row('法人 5 日（張）', x => sgi(x.i5))}${row('融資 5 日', x => pct(x.mg5, 1))}${row('千張大戶', x => cell(x.big, 2, '%'))}${row('年化波動', x => cell(x.vola, 1, '%'))}
      </table></div>`, null, 'span2')}</div>${G.adjWarn(s.adj)}${G.adjWarn(s2.adj)}${G.src('走勢以兩檔共同交易日的含息還原收盤價重設為 100 比較（圖最長一年）。' + G.TR() + '「資料不足」＝該期間超過這檔已累積的歷史。評分規則見「AI研判」頁。' + G.DISCLAIM)}`;
  G.plot(document.getElementById('c-cv'), dts.map(d => date(d).slice(2)), [{ h: 260, series: [{ type: 'line', data: n1, color: G.C.acc }, { type: 'line', data: n2, color: G.C.l2 }] }],
    { onHover: i => { document.getElementById('c-info').innerHTML = `<b class="num">${date(dts[i])}</b><span>${esc(r.name)} <b class="num">${fmt(n1[i], 1)}</b></span><span>${esc(r2.name)} <b class="num">${fmt(n2[i], 1)}</b></span>`; } });
};

/* ============ 6. 回測 ============ */
G.STRATS = {
  ma: { name: '均線交叉', desc: '短均線高於長均線時持有，否則空手', params: [['a', '短均線', 5], ['b', '長均線', 20]], sig: (s, p) => { const A = G.ind.sma(s.c, p.a), B = G.ind.sma(s.c, p.b); return s.c.map((_, i) => A[i] != null && B[i] != null ? (A[i] > B[i] ? 1 : 0) : null); } },
  kd: { name: 'KD 交叉', desc: 'K 值高於 D 值時持有，否則空手（KD 9,3,3）', params: [], sig: s => { const k = G.ind.kd(s.h, s.l, s.c); return s.c.map((_, i) => k.K[i] == null ? null : (k.K[i] > k.D[i] ? 1 : 0)); } },
  macd: { name: 'MACD 柱狀體', desc: 'MACD 柱狀體為正時持有，否則空手', params: [], sig: s => { const m = G.ind.macd(s.c); return s.c.map((_, i) => i < 34 ? null : (m.hist[i] > 0 ? 1 : 0)); } },
  rsi: { name: 'RSI 區間', desc: 'RSI 低於下限時買進，高於上限時賣出', params: [['a', '下限', 30], ['b', '上限', 70]], sig: (s, p) => { const R = G.ind.rsi(s.c); let pos = 0; return R.map(v => { if (v == null) return null; if (v < p.a) pos = 1; else if (v > p.b) pos = 0; return pos; }); } },
  bh: { name: '買進持有', desc: '期初買進、期末賣出（對照組）', params: [], sig: s => s.c.map(() => 1) }
};
G.backtest = (s, sig, n, etf) => {
  const N = s.c.length, a = Math.max(1, N - n), fee = 0.001425, tax = etf ? 0.001 : 0.003;
  let cash = 100, sh = 0, pos = 0, entry = null, peak = 100, mdd = 0, inDays = 0; const eq = [], trades = [];
  for (let i = a; i < N; i++) {
    const want = sig[i - 1];
    if (want === 1 && !pos) { sh = cash * (1 - fee) / s.o[i]; cash = 0; pos = 1; entry = { d: s.d[i], p: s.o[i] }; }
    else if (want === 0 && pos) { cash = sh * s.o[i] * (1 - fee - tax); trades.push({ ...entry, d2: s.d[i], p2: s.o[i], r: (s.o[i] * (1 - fee - tax) / (entry.p / (1 - fee)) - 1) * 100 }); sh = 0; pos = 0; }
    const v = pos ? sh * s.c[i] : cash; eq.push(v); if (pos) inDays++;
    peak = Math.max(peak, v); mdd = Math.min(mdd, (v / peak - 1) * 100);
  }
  if (pos) trades.push({ ...entry, d2: null, p2: s.c[N - 1], r: (s.c[N - 1] * (1 - fee - tax) / (entry.p / (1 - fee)) - 1) * 100, open: true });
  const fin = pos ? sh * s.c[N - 1] * (1 - fee - tax) : cash, wins = trades.filter(t => t.r > 0).length;
  const bh = s.c.slice(a).map(v => v / s.o[a] * 100);
  return { eq, bh, dates: s.d.slice(a), ret: fin - 100, bhRet: (s.c[N - 1] * (1 - fee - tax) / (s.o[a] / (1 - fee)) - 1) * 100, mdd, trades, win: trades.length ? wins / trades.length * 100 : null, expo: inDays / (N - a) * 100 };
};
P.bt = async (el, code) => {
  const [s, r] = await G.stock(code);
  const st = G.ls.get('bt', { k: 'ma', n: 250, p: {} });
  const S = G.STRATS[st.k] || G.STRATS.ma, p = {}; S.params.forEach(([k, , d]) => { p[k] = +(st.p[st.k + k] ?? d); });
  const n = Math.min(st.n, s.c.length - 1), res = G.backtest(s, S.sig(s, p), n, r.etf);
  el.innerHTML = G.head(r, '回測') + `<section class="card"><div class="tools">
      <select class="sel" id="bt-k">${Object.entries(G.STRATS).map(([k, v]) => `<option value="${k}" ${k === st.k ? 'selected' : ''}>${v.name}</option>`).join('')}</select>
      ${S.params.map(([k, t]) => `<label class="chk">${t}<input class="txt" style="width:74px" type="number" min="1" max="250" data-p="${k}" value="${p[k]}"></label>`).join('')}
      <div class="seg" id="bt-n">${[[120, '半年'], [250, '1 年'], [500, '2 年'], [9999, '全部']].map(([x, t]) => `<button data-n="${x}" class="${st.n === x ? 'on' : ''}">${t}</button>`).join('')}</div>
    </div><div class="small mut" style="margin-top:8px">${S.desc}。訊號以當日收盤判定、次一交易日開盤價成交；計入手續費 0.1425%（買賣各一次）與證交稅 ${r.etf ? '0.1%' : '0.3%'}。</div></section>
    <div class="grid g4" style="margin-top:14px">${card('策略報酬（含息）', `<div class="score-num num ${G.cls(res.ret)}" style="font-size:28px">${fmt(res.ret, 1)}%</div>`)}${card('買進持有（含息）', `<div class="score-num num ${G.cls(res.bhRet)}" style="font-size:28px">${fmt(res.bhRet, 1)}%</div>`)}${card('最大回落', `<div class="score-num num dn" style="font-size:28px">${fmt(res.mdd, 1)}%</div>`)}${card('交易／勝率／持有', `<div class="num" style="font-size:18px;font-weight:700">${res.trades.length} 次／${res.win == null ? '—' : fmt(res.win, 0) + '%'}／${fmt(res.expo, 0)}%</div>`)}</div>
    <div class="stack" style="margin-top:14px">${card(`資產曲線（起始 100，${date(res.dates[0])}～${date(res.dates[res.dates.length - 1])}）`, `<div class="chart-info" id="bt-info"></div><canvas id="bt-cv"></canvas><div class="legend" style="margin-top:6px"><span><i style="background:${G.C.acc}"></i>策略</span><span><i style="background:${G.C.mut}"></i>買進持有</span></div>`)}
    ${card('交易明細', res.trades.length ? `<div class="tblwrap"><table class="t"><tr><th>進場</th><th class="n">價</th><th>出場</th><th class="n">價</th><th class="n">報酬（含成本）</th></tr>${res.trades.slice().reverse().map(t => `<tr><td class="num">${date(t.d)}</td><td class="n">${px(t.p)}</td><td class="num">${t.open ? '持有中（以最新收盤估）' : date(t.d2)}</td><td class="n">${px(t.p2)}</td><td class="n">${pct(t.r)}</td></tr>`).join('')}</table></div>` : '<div class="mut small">期間內沒有進場訊號</div>')}</div>
    ${G.adjWarn(s.adj)}${G.src(`回測用<b>含息還原價</b>（策略與買進持有都含配息再投入），最長 ${s.d.length} 個交易日（${date(s.d[0])} 起）。${G.TR()}未計滑價、零股與漲跌停無法成交等情況。歷史回測不代表未來績效，也不構成任何買賣建議。`)}`;
  G.plot(document.getElementById('bt-cv'), res.dates.map(d => date(d).slice(2)), [{ h: 240, series: [{ type: 'line', data: res.bh, color: G.C.mut }, { type: 'line', data: res.eq, color: G.C.acc, width: 2 }] }],
    { onHover: i => { document.getElementById('bt-info').innerHTML = `<b class="num">${date(res.dates[i])}</b><span>策略 <b class="num">${fmt(res.eq[i], 1)}</b></span><span>買進持有 <b class="num">${fmt(res.bh[i], 1)}</b></span>`; } });
  const save = () => { G.ls.set('bt', st); G.route(); };
  el.querySelector('#bt-k').addEventListener('change', e => { st.k = e.target.value; save(); });
  el.querySelector('#bt-n').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { st.n = +b.dataset.n; save(); } });
  el.querySelectorAll('[data-p]').forEach(i => i.addEventListener('change', () => { st.p[st.k + i.dataset.p] = +i.value || 1; save(); }));
};

/* ============ 7. 持倉警示 ============ */
G.alertsFor = (pos, r, etfRow) => {
  const a = [], pl = (r.c / pos.cost - 1) * 100;
  if (pl <= -10) a.push(['warn', `帳面虧損 ${fmt(pl, 1)}%，超過 −10% 門檻`]);
  if (r.ma20 != null && r.c < r.ma20) a.push(['info', `收盤 ${px(r.c)} 低於 20 日均線 ${px(r.ma20)}`]);
  if (r.ma60 != null && r.c < r.ma60) a.push(['warn', `收盤低於 60 日均線 ${px(r.ma60)}`]);
  if (r.r5 != null && r.r5 <= -10) a.push(['warn', `近 5 日下跌 ${fmt(r.r5, 1)}%`]);
  if (r.i5p != null && r.i5p <= -5) a.push(['warn', `三大法人近 5 日賣超占成交量 ${fmt(r.i5p, 1)}%`]);
  if (r.mg5 != null && r.mg5 > 5) a.push(['info', `融資餘額近 5 日增加 ${fmt(r.mg5, 1)}%`]);
  if (r.rsi != null && r.rsi > 80) a.push(['info', `RSI ${fmt(r.rsi, 1)}，高於 80`]);
  if (r.rsi != null && r.rsi < 20) a.push(['info', `RSI ${fmt(r.rsi, 1)}，低於 20`]);
  if (etfRow && etfRow.prem != null && Math.abs(etfRow.prem) > 1) a.push(['warn', `ETF ${etfRow.prem > 0 ? '溢價' : '折價'} ${fmt(Math.abs(etfRow.prem))}%，超過 1%`]);
  const sc = G.score(r).total; if (sc != null && sc < 40) a.push(['info', `綜合評分 ${sc} 分，低於 40`]);
  return a;
};
P.alert = async el => {
  const pos = G.ls.get('pos', []);
  let etfMap = {};
  if (pos.some(p => G.isETF(p.code))) { const e = await G.load('etf.json'); e.rows.forEach(x => { etfMap[x.code] = x; }); }
  G.acHandlers.pos = (c, i) => { i.value = c + ' ' + G.nameOf(c); i.dataset.code = c; };
  let tc = 0, tv = 0;
  const body = pos.map((p, idx) => {
    const r = G.row[p.code]; if (!r) return `<tr><td>${p.code}</td><td colspan="6" class="mut">已下市或查無資料</td><td><button class="btn sm" data-del="${idx}">移除</button></td></tr>`;
    const al = G.alertsFor(p, r, etfMap[p.code]), cost = p.cost * p.qty * 1000, val = r.c * p.qty * 1000; tc += cost; tv += val;
    return `<tr><td><a href="${G.isETF(p.code) ? '#/etf/d/' + p.code : G.href('ov', p.code)}"><b class="num">${p.code}</b> ${esc(r.name)}</a></td><td class="n">${fmt(p.qty, p.qty % 1 ? 3 : 0)}</td><td class="n">${px(p.cost)}</td><td class="n">${px(r.c)}</td><td class="n">${pct((r.c / p.cost - 1) * 100)}</td><td class="n">${sgi(val - cost)}</td>
      <td style="white-space:normal;min-width:220px">${al.length ? al.map(x => `<div><span class="badge ${x[0] === 'warn' ? 'warn' : ''}">${x[0] === 'warn' ? '警示' : '留意'}</span> ${x[1]}</div>`).join('') : '<span class="mut">未觸發任何規則</span>'}</td><td><button class="btn sm" data-del="${idx}">移除</button></td></tr>`;
  }).join('');
  el.innerHTML = `<div class="page-h"><div><div class="sub">個股 AI 分析</div><h1>持倉警示</h1></div></div>
    <section class="card"><h2>新增持倉</h2><div class="tools"><div class="ac" style="flex:1;min-width:180px;max-width:300px"><input class="codein" id="p-code" data-pick="pos" placeholder="股號或名稱（個股、ETF 皆可）"></div>
      <input class="txt" id="p-cost" type="number" step="0.01" min="0" placeholder="成本價" style="width:110px"><input class="txt" id="p-qty" type="number" step="0.001" min="0" placeholder="張數" style="width:100px"><button class="btn primary" id="p-add">加入</button></div><div class="small up" id="p-err" style="margin-top:6px"></div></section>
    <section class="card" style="margin-top:14px"><h2><span>我的持倉</span><span class="small mut">${pos.length ? `總成本 ${int(tc)} 元・市值 ${int(tv)} 元・損益 ${tv - tc >= 0 ? '+' : ''}${int(tv - tc)} 元` : ''}</span></h2>
      ${pos.length ? `<div class="tblwrap"><table class="t"><tr><th>標的</th><th class="n">張數</th><th class="n">成本</th><th class="n">收盤</th><th class="n">報酬</th><th class="n">損益（元）</th><th>觸發的規則</th><th></th></tr>${body}</table></div>` : '<div class="empty"><b>還沒有持倉</b>在上方輸入標的、成本價與張數，就會依固定規則檢查。</div>'}</section>
    ${G.src('警示規則（固定門檻）：帳面虧損 ≤ −10%；收盤低於 20／60 日均線；近 5 日跌幅 ≤ −10%；法人近 5 日賣超占量 ≤ −5%；融資近 5 日增加 > 5%；RSI > 80 或 < 20；ETF 折溢價絕對值 > 1%；綜合評分 < 40。持倉只存在這台裝置的瀏覽器，不會上傳。規則命中只是提醒去看數據，不是賣出建議。')}`;
  el.querySelector('#p-add').addEventListener('click', () => {
    const ci = el.querySelector('#p-code'); let code = ci.dataset.code;
    if (!code) { const rr = G.resolve(ci.value); code = rr.code; }
    const cost = +el.querySelector('#p-cost').value, qty = +el.querySelector('#p-qty').value, err = el.querySelector('#p-err');
    if (!code || !G.row[code]) { err.textContent = '請從清單選一檔標的（找不到或有多個相近結果時不會替你猜）。'; return; }
    if (!(cost > 0) || !(qty > 0)) { err.textContent = '成本價與張數要大於 0。'; return; }
    pos.push({ code, cost, qty }); G.ls.set('pos', pos); G.route();
  });
  el.addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (b) { pos.splice(+b.dataset.del, 1); G.ls.set('pos', pos); G.route(); } });
};

/* ============ 8. 自選選股 ============ */
P.watch = async el => {
  const sc = G.scoreAll(), w = G.watch.list();
  const f = G.ls.get('scr', { scope: 'all', mk: '', ind: '', score: 60, pe: '', yld: '', r20: '', rev: '', val: 0.5, inst: false, ma20: false, ma60: false, etf: 'stock' });
  const inds = [...new Set(G.rows.filter(r => !r.etf).map(r => r.ind))].sort();
  const pass = r => (f.scope !== 'watch' || w.includes(r.code)) && (!f.mk || r.m === f.mk) && (f.etf === 'all' || (f.etf === 'etf') === !!r.etf) && (!f.ind || r.ind === f.ind)
    && (f.score === '' || (sc[r.code] ?? -1) >= +f.score) && (f.pe === '' || (r.pe > 0 && r.pe <= +f.pe)) && (f.yld === '' || (r.yld ?? -1) >= +f.yld)
    && (f.r20 === '' || (r.r20 ?? -999) >= +f.r20) && (f.rev === '' || (r.revyoy ?? -999) >= +f.rev) && (f.val === '' || (r.val ?? 0) >= +f.val)
    && (!f.inst || (r.i5 ?? 0) > 0) && (!f.ma20 || (r.ma20 != null && r.c >= r.ma20)) && (!f.ma60 || (r.ma60 != null && r.c >= r.ma60));
  const res = G.rows.filter(pass).sort((a, b) => (sc[b.code] ?? -1) - (sc[a.code] ?? -1));
  const tbl = (rows, rm) => `<div class="tblwrap"><table class="t"><tr><th>標的</th><th>產業</th><th class="n">評分</th><th class="n">收盤</th><th class="n">漲跌</th><th class="n">近 1 月（含息）</th><th class="n">本益比</th><th class="n">殖利率</th><th class="n">營收 YoY</th><th class="n">法人 5 日</th><th></th></tr>
    ${rows.map(r => `<tr class="click" data-go="${r.etf ? '#/etf/d/' + r.code : G.href('ov', r.code)}"><td><b class="num">${r.code}</b> ${esc(r.name)} ${G.badge(r.m, r.etf)}</td><td>${esc(r.ind)}</td><td class="n"><b>${sc[r.code] ?? '—'}</b></td><td class="n">${px(r.c)}</td><td class="n">${pct(r.chgp)}</td><td class="n">${pct(r.r20, 1)}</td><td class="n">${r.pe ? fmt(r.pe, 1) : '—'}</td><td class="n">${r.yld == null ? '—' : fmt(r.yld, 1) + '%'}</td><td class="n">${pct(r.revyoy, 1)}</td><td class="n">${sgi(r.i5)}</td><td>${G.star(r.code)}</td></tr>`).join('')}</table></div>`;
  const inp = (k, ph, w2 = 84) => `<input class="txt" type="number" step="any" data-f="${k}" value="${f[k]}" placeholder="${ph}" style="width:${w2}px">`;
  const wrows = w.map(c => G.row[c]).filter(Boolean);
  el.innerHTML = `<div class="page-h"><div><div class="sub">個股 AI 分析</div><h1>自選選股</h1></div></div>
    ${card(`我的自選（${wrows.length}）`, wrows.length ? tbl(wrows) : '<div class="empty"><b>自選是空的</b>在任何個股或 ETF 旁點 ☆ 就會加進來；ETF 介紹與個股分析共用同一份自選。</div>')}
    <section class="card" style="margin-top:14px"><h2>條件選股</h2><div class="tools" id="scr">
      <select class="sel" data-f="scope"><option value="all" ${f.scope === 'all' ? 'selected' : ''}>全市場</option><option value="watch" ${f.scope === 'watch' ? 'selected' : ''}>只看自選</option></select>
      <select class="sel" data-f="etf"><option value="stock" ${f.etf === 'stock' ? 'selected' : ''}>個股</option><option value="etf" ${f.etf === 'etf' ? 'selected' : ''}>ETF</option><option value="all" ${f.etf === 'all' ? 'selected' : ''}>個股＋ETF</option></select>
      <select class="sel" data-f="mk"><option value="">上市＋上櫃</option><option value="L" ${f.mk === 'L' ? 'selected' : ''}>上市</option><option value="O" ${f.mk === 'O' ? 'selected' : ''}>上櫃</option></select>
      <select class="sel" data-f="ind" style="max-width:150px"><option value="">全部產業</option>${inds.map(i => `<option ${f.ind === i ? 'selected' : ''}>${esc(i)}</option>`).join('')}</select>
      <label class="chk">評分 ≥${inp('score', '不限', 70)}</label><label class="chk">本益比 ≤${inp('pe', '不限', 70)}</label><label class="chk">殖利率 ≥${inp('yld', '不限', 70)}</label>
      <label class="chk">近 1 月含息 ≥${inp('r20', '不限', 70)}%</label><label class="chk">營收 YoY ≥${inp('rev', '不限', 70)}%</label><label class="chk">成交值 ≥${inp('val', '不限', 70)} 億</label>
      ${[['inst', '法人 5 日買超'], ['ma20', '站上 20MA'], ['ma60', '站上 60MA']].map(([k, t]) => `<label class="chk"><input type="checkbox" data-f="${k}" ${f[k] ? 'checked' : ''}>${t}</label>`).join('')}
      <button class="btn sm" id="scr-reset">清除條件</button></div>
      <div class="small mut" style="margin:8px 0">符合 ${res.length} 檔${res.length > 100 ? '，依評分列出前 100 檔' : ''}</div>${res.length ? tbl(res.slice(0, 100)) : '<div class="empty"><b>沒有符合的標的</b>放寬一兩個條件再試。</div>'}</section>
    ${G.src('選股是把同一套透明規則評分與公開數據套用到全市場的篩選結果，排序只代表規則得分高低。' + G.TR() + G.DISCLAIM)}`;
  el.querySelector('#scr').addEventListener('change', e => { const t = e.target, k = t.dataset.f; if (!k) return; f[k] = t.type === 'checkbox' ? t.checked : t.value; G.ls.set('scr', f); G.st.keepScroll = window.scrollY; G.route(); });
  el.querySelector('#scr-reset').addEventListener('click', () => { G.ls.set('scr', { scope: 'all', mk: '', ind: '', score: '', pe: '', yld: '', r20: '', rev: '', val: '', inst: false, ma20: false, ma60: false, etf: 'stock' }); G.route(); });
  el.addEventListener('click', e => { const tr = e.target.closest('tr[data-go]'); if (tr && !e.target.closest('.star')) G.go(tr.dataset.go); });
};

/* ============ 9. 任務報告 ============ */
P.report = async (el, code) => {
  const [s, r] = await G.stock(code), sc = G.score(r), mo = G.momentum(r), nar = G.narr(r, sc), i5 = instSum(s, 5), i20 = instSum(s, 20);
  el.innerHTML = G.head(r, '任務報告', `<button class="btn" id="r-png">下載 PNG</button><button class="btn" id="r-csv">下載 CSV</button><button class="btn" id="r-html">下載離線 HTML</button>`) + `
    <div id="report" class="stack" style="background:var(--bg);padding:2px">
      <section class="card"><h2><span>${esc(r.name)}（${r.code}）分析報告</span><span class="small mut">資料日 ${date(G.meta.date)}・股海萬事通 v${G.meta.version}</span></h2>
        <div class="grid g3"><div class="score-ring"><div><div class="score-num num">${sc.total ?? '—'}</div><div class="small mut">綜合評分</div></div></div>
        <div class="bars span2">${G.scoreBars(sc)}</div></div></section>
      <div class="grid g3">
        ${card('行情', kv([['收盤', px(r.c)], ['漲跌', pct(r.chgp)], ['成交量', int(r.vol) + ' 張'], ['含息報酬 1 月／3 月／1 年', `${G.pctR(r.r20)}／${G.pctR(r.r60)}／${G.pctR(r.r250)}`], ['含息報酬 3 年／5 年', `${G.pctR(r.r750)}／${G.pctR(r.r1250)}`], ['市值', r.cap ? int(r.cap) + ' 億' : '—']]))}
        ${card('籌碼', kv([['外資 5／20 日', `${sgi(i5.f)}／${sgi(i20.f)}`], ['投信 5／20 日', `${sgi(i5.t)}／${sgi(i20.t)}`], ['自營 5／20 日', `${sgi(i5.d)}／${sgi(i20.d)}`], ['主力動能', mo.v == null ? '—' : (mo.v > 0 ? '+' : '') + mo.v], ['千張大戶', r.big == null ? '—' : fmt(r.big) + '%']]))}
        ${card('基本面與估值', r.etf ? '<div class="mut small">ETF 無財報資料</div>' : kv([['月營收 YoY', pct(r.revyoy, 1)], ['累計 EPS', fmt(r.eps) + ' 元'], ['年化 ROE', r.roe == null ? '—' : fmt(r.roe, 1) + '%'], ['本益比／淨值比', `${r.pe ? fmt(r.pe, 1) : '—'}／${r.pb ? fmt(r.pb, 1) : '—'}`], ['殖利率', r.yld == null ? '—' : fmt(r.yld) + '%']]))}
      </div>
      ${card('K 線（近 120 日，含息還原價）', '<canvas id="r-k"></canvas>')}
      ${card('AI 研判（透明規則模型）', nar.map(t => `<p style="margin:0 0 6px">${esc(t)}</p>`).join(''))}
      ${card('評分明細', G.GROUPS.map(([g, t, w]) => `<h3 style="margin:8px 0 2px">${t}　<span class="num">${sc.groups[g].score == null ? '資料不足' : fmt(sc.groups[g].score, 1) + ' / ' + w}</span></h3>` + sc.groups[g].items.map(i => `<div class="rule"><span>${i.name}</span><span class="pts num">${i.pts == null ? '—' : i.pts} / ${i.max}</span><span class="why">${i.why}</span></div>`).join('')).join(''))}
      <div class="note">資料來源：臺灣證券交易所、證券櫃檯買賣中心、集保結算所公開資料（${date(G.meta.date)} 盤後）。${G.TR()}${G.DISCLAIM}</div>
    </div>`;
  G.kchart(document.getElementById('r-k'), s, { n: 120, ma: [20, 60], vol: true, mini: false });
  const dl = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  const base = `股海萬事通_${r.code}_${G.meta.date}`;
  el.querySelector('#r-csv').addEventListener('click', () => {
    const ma5 = G.ind.sma(s.c, 5), ma20 = G.ind.sma(s.c, 20), ma60 = G.ind.sma(s.c, 60), kd = G.ind.kd(s.h, s.l, s.c), m = G.ind.macd(s.c), rs = G.ind.rsi(s.c), f = v => v == null ? '' : +v.toFixed(3);
    const lines = [[`${r.code} ${r.name}`, `資料日 ${G.meta.date}`, `綜合評分 ${sc.total}`, ...G.GROUPS.map(([g, t]) => `${t} ${sc.groups[g].score == null ? '' : sc.groups[g].score.toFixed(1)}`)].join(','),
      '日期,開盤(含息還原),最高(含息還原),最低(含息還原),收盤(含息還原),成交量(張),MA5,MA20,MA60,K,D,DIF,MACD,柱狀體,RSI,外資(張),投信(張),自營商(張),融資餘額(張),融券餘額(張)'];
    s.d.forEach((d, i) => lines.push([d, s.o[i], s.h[i], s.l[i], s.c[i], s.v[i], f(ma5[i]), f(ma20[i]), f(ma60[i]), f(kd.K[i]), f(kd.D[i]), f(m.dif[i]), f(m.sig[i]), f(m.hist[i]), f(rs[i]), s.f[i] ?? '', s.t[i] ?? '', s.dl[i] ?? '', s.mg[i] ?? '', s.ms[i] ?? ''].join(',')));
    dl(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }), base + '.csv');
  });
  const snapshot = async () => {
    const node = document.getElementById('report').cloneNode(true);
    const src = document.getElementById('report').querySelectorAll('canvas');
    node.querySelectorAll('canvas').forEach((c, i) => { const img = document.createElement('img'); img.src = src[i].toDataURL('image/png'); img.style.width = '100%'; c.replaceWith(img); });
    node.querySelectorAll('.star,a.btn').forEach(x => x.remove());
    return node;
  };
  el.querySelector('#r-html').addEventListener('click', async () => {
    const css = await fetch('app.css').then(x => x.text()), node = await snapshot();
    const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(r.name)} ${r.code} 分析報告 ${G.meta.date}</title><style>${css}\nbody{padding:16px;max-width:1100px;margin:0 auto}</style></head><body>${node.outerHTML}</body></html>`;
    dl(new Blob([html], { type: 'text/html;charset=utf-8' }), base + '.html');
  });
  el.querySelector('#r-png').addEventListener('click', async e => {
    const b = e.currentTarget; b.disabled = true; b.textContent = '產生中…';
    try {
      if (!window.html2canvas) await new Promise((ok, no) => { const sc2 = document.createElement('script'); sc2.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'; sc2.onload = ok; sc2.onerror = () => no(new Error('無法載入 PNG 轉檔元件（需要網路）')); document.head.appendChild(sc2); });
      const cv = await window.html2canvas(document.getElementById('report'), { backgroundColor: '#F2F4F8', scale: Math.min(2, window.devicePixelRatio || 1.5) });
      cv.toBlob(bl => dl(bl, base + '.png'), 'image/png');
    } catch (err) { alert('PNG 產生失敗：' + err.message + '。可改用「下載離線 HTML」。'); }
    b.disabled = false; b.textContent = '下載 PNG';
  });
};

/* ============ 10. 產業星鏈 ============ */
P.chain = async (el, code) => {
  const [s, r] = await G.stock(code);
  const peers = (s.peers || []).map(p => [G.row[p[0]], p[1]]).filter(p => p[0]).slice(0, 10);
  if (r.etf || !peers.length) { el.innerHTML = G.head(r, '產業星鏈') + `<div class="empty"><b>${r.etf ? 'ETF 沒有產業星鏈' : '同產業可比對的公司不足'}</b>${r.etf ? '可到 ETF 詳情看前十大成分股與行業分布。' : '需要同產業至少 60 個共同交易日的資料。'}</div>`; return; }
  const W = 640, H = 460, cx = W / 2, cy = H / 2, R = 170, maxCap = Math.max(r.cap || 1, ...peers.map(p => p[0].cap || 1));
  const rad = c => 16 + Math.sqrt((c || 1) / maxCap) * 26, col = x => x > 0 ? G.C.up : x < 0 ? G.C.dn : '#8B97AB';
  const nodes = peers.map(([p, c], i) => { const a = -Math.PI / 2 + i / peers.length * Math.PI * 2; return { p, c, x: cx + Math.cos(a) * R * (W / H) * 0.86, y: cy + Math.sin(a) * R }; });
  const svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;max-height:520px" role="img" aria-label="同產業相關係數星狀圖">
    ${nodes.map(n => `<line x1="${cx}" y1="${cy}" x2="${n.x}" y2="${n.y}" stroke="#9FB0D0" stroke-width="${Math.max(1, n.c * 7)}" opacity="${0.25 + Math.max(0, n.c) * 0.6}"/>`).join('')}
    ${nodes.map(n => `<a href="#/chain/${n.p.code}"><circle cx="${n.x}" cy="${n.y}" r="${rad(n.p.cap)}" fill="#fff" stroke="${col(n.p.chgp)}" stroke-width="3"/><text x="${n.x}" y="${n.y - 3}" text-anchor="middle" font-size="12" font-weight="700" fill="#17233B">${esc(n.p.name.slice(0, 5))}</text><text x="${n.x}" y="${n.y + 11}" text-anchor="middle" font-size="10.5" fill="#5C6A82">ρ ${n.c.toFixed(2)}</text></a>`).join('')}
    <circle cx="${cx}" cy="${cy}" r="${rad(r.cap) + 6}" fill="#14213D"/><text x="${cx}" y="${cy - 3}" text-anchor="middle" font-size="14" font-weight="800" fill="#fff">${esc(r.name.slice(0, 5))}</text><text x="${cx}" y="${cy + 13}" text-anchor="middle" font-size="11" fill="#F2C94C">${r.code}</text></svg>`;
  el.innerHTML = G.head(r, '產業星鏈') + `<div class="grid g2">${card(`${esc(r.ind)}：與 ${esc(r.name)} 走勢最相關的同業`, svg + '<div class="small mut">圓圈大小＝市值、外框顏色＝當日漲跌（紅漲綠跌）、連線粗細＝相關係數 ρ。點任一公司可換成中心。</div>')}
    ${card('同業對照', `<div class="tblwrap"><table class="t"><tr><th>公司</th><th class="n">ρ</th><th class="n">漲跌</th><th class="n">近 1 月（含息）</th><th class="n">本益比</th><th class="n">市值（億）</th></tr>
      <tr style="background:var(--soft)"><td><b class="num">${r.code}</b> ${esc(r.name)}</td><td class="n">—</td><td class="n">${pct(r.chgp)}</td><td class="n">${pct(r.r20, 1)}</td><td class="n">${r.pe ? fmt(r.pe, 1) : '—'}</td><td class="n">${r.cap ? int(r.cap) : '—'}</td></tr>
      ${peers.map(([p, c]) => `<tr class="click" data-go="${G.href('ov', p.code)}"><td><b class="num">${p.code}</b> ${esc(p.name)}</td><td class="n">${c.toFixed(2)}</td><td class="n">${pct(p.chgp)}</td><td class="n">${pct(p.r20, 1)}</td><td class="n">${p.pe ? fmt(p.pe, 1) : '—'}</td><td class="n">${p.cap ? int(p.cap) : '—'}</td></tr>`).join('')}</table></div>`)}</div>
    ${G.src('「星鏈」的連結是：同一個官方產業別（證交所／櫃買公司基本資料）＋近 250 個交易日的日報酬相關係數。它不是上下游供應鏈關係——官方沒有免費、可機讀的供應鏈資料，本站不自行編造。')}`;
  el.addEventListener('click', e => { const tr = e.target.closest('tr[data-go]'); if (tr) G.go(tr.dataset.go); });
};

/* ============ 11. 產業比較 ============ */
P.indcmp = async el => {
  const inds = await G.load('industry.json'), cur = G.row[G.st.code], st = G.ls.get('indsort', { k: 'r20', d: -1 });
  const cols = [['n', '家數'], ['chgp', '當日'], ['r5', '5 日含息'], ['r20', '1 月含息'], ['r60', '3 月含息'], ['r250', '1 年含息'], ['pe', '本益比'], ['pb', '淨值比'], ['yld', '殖利率'], ['revyoy', '營收 YoY'], ['roe', 'ROE'], ['i5', '法人 5 日（張）'], ['val', '成交值（億）']];
  const list = inds.slice().sort((a, b) => ((a[st.k] ?? -1e9) - (b[st.k] ?? -1e9)) * st.d);
  const isPct = k => ['chgp', 'r5', 'r20', 'r60', 'r250', 'revyoy'].includes(k);
  const cellv = (x, k) => x[k] == null ? '—' : isPct(k) ? pct(x[k], 1) : k === 'i5' ? sgi(x[k]) : k === 'n' ? x[k] : fmt(x[k], 1);
  const mine = inds.find(x => x.ind === (cur && cur.ind)), mates = mine ? G.rows.filter(r => r.ind === mine.ind && !r.etf) : [];
  const rank = (k, desc = true) => { const v = mates.filter(r => r[k] != null).sort((a, b) => desc ? b[k] - a[k] : a[k] - b[k]); const i = v.findIndex(r => r.code === cur.code); return i < 0 ? '—' : `第 ${i + 1} / ${v.length}`; };
  const top = list.slice().sort((a, b) => (b.r20 ?? -99) - (a.r20 ?? -99));
  el.innerHTML = `<div class="page-h"><div><div class="sub">個股 AI 分析</div><h1>產業比較</h1></div></div>
    ${mine && cur ? card(`${esc(cur.name)} 在「${esc(mine.ind)}」（${mine.n} 家）的排名`, `<div class="stats">${stat('市值', rank('cap'))}${stat('近 1 月含息報酬', rank('r20'))}${stat('月營收 YoY', rank('revyoy'))}${stat('年化 ROE', rank('roe'))}${stat('殖利率', rank('yld'))}${stat('本益比（低→高）', rank('pe', false))}</div>`) : ''}
    ${card('各產業近 1 月含息報酬中位數', '<canvas id="ind-cv"></canvas>', null)}
    <section class="card" style="margin-top:14px"><h2>產業一覽（中位數，點欄位排序）</h2><div class="tblwrap"><table class="t" id="ind-t"><tr><th>產業</th>${cols.map(([k, t]) => `<th class="n" data-sort="${k}">${t}${st.k === k ? (st.d < 0 ? ' ▼' : ' ▲') : ''}</th>`).join('')}<th>市值前幾大</th></tr>
      ${list.map(x => `<tr ${mine && x.ind === mine.ind ? 'style="background:var(--acc-soft)"' : ''}><td><b>${esc(x.ind)}</b></td>${cols.map(([k]) => `<td class="n">${cellv(x, k)}</td>`).join('')}<td>${x.top.slice(0, 4).map(c => `<a href="${G.href('ov', c)}">${esc(G.nameOf(c))}</a>`).join('、')}</td></tr>`).join('')}</table></div></section>
    ${G.src('產業別採官方分類（證交所、櫃買公司基本資料／月營收彙總表）。報酬、本益比、殖利率、ROE 為該產業各公司的中位數；法人買賣超與成交值為加總。不含 ETF。' + G.TR())}`;
  G.plot(document.getElementById('ind-cv'), top.map(x => x.ind.replace(/工業|業$/, '').slice(0, 4)), [{ h: 200, series: [{ type: 'bar', data: top.map(x => x.r20), sign: true }], fmt: v => v.toFixed(0) + '%' }]);
  el.querySelector('#ind-t').addEventListener('click', e => { const th = e.target.closest('th[data-sort]'); if (!th) return; const k = th.dataset.sort; G.ls.set('indsort', { k, d: st.k === k ? -st.d : -1 }); G.st.keepScroll = window.scrollY; G.route(); });
};

/* ============ 12. 基本面 ============ */
P.fund = async (el, code) => {
  const [s, r] = await G.stock(code);
  if (r.etf) { el.innerHTML = G.head(r, '基本面') + ETF_NOTE(r); return; }
  const f = s.fin[s.fin.length - 1], info = s.info || {}, k = v => v == null ? '—' : int(v / 1000);
  const rev = s.rev.slice().reverse();
  el.innerHTML = G.head(r, '基本面') + `<div class="grid g3">
    ${card('公司', `<dl class="kv left"><dt>全名</dt><dd>${esc(info.full || '—')}</dd><dt>產業別</dt><dd>${esc(r.ind)}</dd><dt>董事長</dt><dd>${esc(info.chair || '—')}</dd><dt>實收資本</dt><dd class="num">${info.cap ? int(info.cap / 1e8) + ' 億元' : '—'}</dd><dt>上市櫃日</dt><dd class="num">${info.listed ? date(info.listed) : '—'}</dd><dt>網站</dt><dd>${info.site ? `<a href="${esc(/^https?:/.test(info.site) ? info.site : 'http://' + info.site)}" target="_blank" rel="noopener">官方網站</a>` : '—'}</dd></dl>`)}
    ${card(`月營收${rev[0] ? '（' + G.ym(rev[0][0]) + '）' : ''}`, rev[0] ? `<div class="stats">${stat('當月營收', int(rev[0][1] / 1000) + ' 百萬')}${stat('月增', pct(rev[0][2], 1))}${stat('年增', pct(rev[0][3], 1))}${stat('累計年增', pct(rev[0][5], 1))}</div>` : '<div class="mut small">無資料</div>')}
    ${card(`獲利${f ? '（' + f.p.replace('Q', ' 年第 ') + ' 季累計）' : ''}`, f ? `<div class="stats">${stat('累計 EPS', fmt(f.eps) + ' 元')}${stat('營業利益率', r.opm == null ? '—' : fmt(r.opm, 1) + '%')}${stat('年化 ROE', r.roe == null ? '—' : fmt(r.roe, 1) + '%')}${stat('負債比', r.debt == null ? '—' : fmt(r.debt, 1) + '%')}</div>` : '<div class="mut small">無資料</div>')}
    ${card('月營收紀錄', rev.length ? `<div class="tblwrap"><table class="t"><tr><th>年月</th><th class="n">營收（百萬）</th><th class="n">月增</th><th class="n">年增</th><th class="n">累計年增</th></tr>${rev.map(x => `<tr><td class="num">${G.ym(x[0])}</td><td class="n">${int(x[1] / 1000)}</td><td class="n">${pct(x[2], 1)}</td><td class="n">${pct(x[3], 1)}</td><td class="n">${pct(x[5], 1)}</td></tr>`).join('')}</table></div>` : '<div class="mut small">無資料</div>', null, 'span2')}
    ${card('股利分派', s.div.length ? `<div class="tblwrap"><table class="t"><tr><th>年度</th><th class="n">現金</th><th class="n">股票</th><th>進度</th></tr>${s.div.slice().reverse().map(d => `<tr><td class="num">${esc(d[0])}</td><td class="n">${fmt(d[1], 2)}</td><td class="n">${fmt(d[2], 2)}</td><td>${esc(d[3])}</td></tr>`).join('')}</table></div>` : '<div class="mut small">無資料</div>')}
    ${card('財務報表摘要（百萬元，累計）', s.fin.length ? `<div class="tblwrap"><table class="t"><tr><th>期間</th><th class="n">營收</th><th class="n">營業利益</th><th class="n">稅後淨利</th><th class="n">EPS</th><th class="n">資產</th><th class="n">負債</th><th class="n">權益</th><th class="n">每股淨值</th></tr>${s.fin.slice().reverse().map(x => `<tr><td class="num">${x.p}</td><td class="n">${k(x.rev)}</td><td class="n">${k(x.op)}</td><td class="n">${k(x.ni)}</td><td class="n">${fmt(x.eps)}</td><td class="n">${k(x.assets)}</td><td class="n">${k(x.liab)}</td><td class="n">${k(x.equity)}</td><td class="n">${fmt(x.bps)}</td></tr>`).join('')}</table></div>` : '<div class="mut small">無資料</div>', null, 'span3')}
  </div>${G.src(`來源：證交所／櫃買 OpenAPI「每月營業收入彙總表」「綜合損益表」「資產負債表」「公司基本資料」「股利分派情形」。官方 OpenAPI 只提供最新一期，歷史由本站自建置日起逐期累積（目前月營收 ${G.meta.range.rev_months.length} 期、財報 ${G.meta.range.fin_periods.length} 期）。年化 ROE＝累計淨利÷期末權益×(4÷季數)。`)}`;
};

/* ============ 13. 財報估值 ============ */
P.val = async (el, code) => {
  const [s, r] = await G.stock(code);
  if (r.etf) { el.innerHTML = G.head(r, '財報估值') + ETF_NOTE(r); return; }
  const mates = G.rows.filter(x => x.ind === r.ind && !x.etf), med = k => { const v = mates.map(x => x[k]).filter(x => x != null && (k !== 'pe' || x > 0)).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const pos = (k, v) => { const a = mates.map(x => x[k]).filter(x => x != null && (k !== 'pe' || x > 0)).sort((x, y) => x - y); if (v == null || !a.length) return null; return a.filter(x => x <= v).length / a.length * 100; };
  const f = s.fin[s.fin.length - 1], q = f ? +f.p.slice(-1) : null, epsA = f && f.eps != null && q ? f.eps * 4 / q : null;
  const line = (t, k, unit, lowGood) => { const p = pos(k, r[k]); return `<tr><td>${t}</td><td class="n"><b>${r[k] == null || (k === 'pe' && !(r[k] > 0)) ? '—' : fmt(r[k]) + unit}</b></td><td class="n">${med(k) == null ? '—' : fmt(med(k)) + unit}</td><td class="n">${p == null || (k === 'pe' && !(r.pe > 0)) ? '—' : `高於 ${fmt(p, 0)}% 同業`}</td></tr>`; };
  el.innerHTML = G.head(r, '財報估值') + `<div class="grid g2">
    ${card(`與同產業比較（${esc(r.ind)}，${mates.length} 家）`, `<div class="tblwrap"><table class="t"><tr><th></th><th class="n">${esc(r.name)}</th><th class="n">產業中位數</th><th class="n">產業內位置</th></tr>${line('本益比', 'pe', ' 倍')}${line('股價淨值比', 'pb', ' 倍')}${line('殖利率', 'yld', '%')}${line('年化 ROE', 'roe', '%')}${line('營業利益率', 'opm', '%')}${line('月營收 YoY', 'revyoy', '%')}</table></div>`)}
    ${card('估值拆解', kv([['收盤價', px(r.c) + ' 元'], ['官方本益比', r.pe > 0 ? fmt(r.pe) + ' 倍' : '未列（通常為虧損）'], ['最新累計 EPS', f ? `${fmt(f.eps)} 元（${f.p}）` : '—'], ['簡單年化 EPS', epsA == null ? '—' : fmt(epsA) + ' 元'], ['以年化 EPS 計的本益比', epsA > 0 ? fmt(r.c / epsA, 1) + ' 倍' : '—'], ['每股淨值', f && f.bps != null ? fmt(f.bps) + ' 元' : '—'], ['股價淨值比', r.pb ? fmt(r.pb) + ' 倍' : '—'], ['殖利率', r.yld == null ? '—' : fmt(r.yld) + '%'], ['市值', r.cap ? int(r.cap) + ' 億元' : '—']]))}
    ${card('估值面評分', G.score(r).groups.val.items.map(i => `<div class="rule"><span>${i.name}</span><span class="pts num">${i.pts == null ? '—' : i.pts} / ${i.max}</span><span class="why">${i.why}　規則：${i.rule}</span></div>`).join(''), null, 'span2')}
  </div>${G.src('官方本益比、殖利率、股價淨值比來自證交所「個股日本益比、殖利率及股價淨值比」與櫃買對應報表（以近四季 EPS、最近年度股利計算）。「簡單年化 EPS」是把累計 EPS 依季數線性放大，只是粗估，季節性明顯的公司會失真。本頁不估算合理價、不設目標價。')}`;
};

/* ============ 14. 籌碼風險 ============ */
P.chip = async (el, code) => {
  const [s, r] = await G.stock(code), n = Math.min(90, s.c.length), a = s.c.length - n, sc = G.score(r);
  const mg = s.mg.slice(a), ms = s.ms.slice(a), hasMg = mg.some(v => v != null), lm = s.mg[s.mg.length - 1], lsv = s.ms[s.ms.length - 1];
  const td = s.tdcc.slice().reverse();
  const flags = [];
  if (r.mg5 != null && r.mg5 > 5) flags.push(`融資餘額近 5 日增加 ${fmt(r.mg5, 1)}%`);
  if (lm && lsv != null && lsv / lm > 0.3) flags.push(`券資比 ${fmt(lsv / lm * 100, 1)}%，高於 30%`);
  if (r.vola != null && r.vola >= 60) flags.push(`20 日年化波動 ${fmt(r.vola, 1)}%，高於 60%`);
  if (r.val != null && r.val < 0.1) flags.push(`當日成交值 ${fmt(r.val, 2)} 億元，低於 1,000 萬元`);
  if (r.i5p != null && r.i5p <= -5) flags.push(`法人近 5 日賣超占量 ${fmt(r.i5p, 1)}%`);
  if (r.bigchg != null && r.bigchg < -0.5) flags.push(`千張大戶持股比單週減少 ${fmt(Math.abs(r.bigchg))} 個百分點`);
  if (r.hi52 && (r.c / r.hi52 - 1) * 100 <= -30) flags.push(`距期間高點回落 ${fmt((r.c / r.hi52 - 1) * 100, 1)}%`);
  el.innerHTML = G.head(r, '籌碼風險') + `<div class="grid g3">
    ${card('信用交易', hasMg ? `<div class="stats">${stat('融資餘額', int(lm) + ' 張')}${stat('融券餘額', int(lsv) + ' 張')}${stat('券資比', lm ? fmt(lsv / lm * 100, 1) + '%' : '—')}${stat('融資 5 日', pct(r.mg5, 1))}</div>` : '<div class="mut small">無融資融券資料（可能非信用交易標的，或資料回補中）</div>')}
    ${card('集保大戶', td.length ? `<div class="stats">${stat('千張大戶持股', fmt(td[0][4]) + '%')}${stat('千張大戶人數', int(td[0][3]))}${stat('400 張以上', fmt(td[0][5]) + '%')}${stat('股東總人數', int(td[0][1]))}</div><div class="small mut" style="margin-top:6px">資料日 ${date(td[0][0])}</div>` : '<div class="mut small">無集保資料</div>')}
    ${card('目前觸發的風險訊號', flags.length ? flags.map(f => `<div style="padding:3px 0"><span class="badge warn">留意</span> ${f}</div>`).join('') : '<div class="mut small">固定門檻下未觸發任何訊號</div>')}
    ${hasMg ? card(`融資融券餘額（近 ${n} 日，張）`, `<div class="chart-info" id="ch-info"></div><canvas id="ch-cv"></canvas>`, null, 'span3') : ''}
    ${card('集保股權分散（每週）', td.length ? `<div class="tblwrap"><table class="t"><tr><th>資料日</th><th class="n">股東人數</th><th class="n">千張大戶人數</th><th class="n">千張大戶持股</th><th class="n">400 張以上持股</th></tr>${td.map(x => `<tr><td class="num">${date(x[0])}</td><td class="n">${int(x[1])}</td><td class="n">${int(x[3])}</td><td class="n">${fmt(x[4])}%</td><td class="n">${fmt(x[5])}%</td></tr>`).join('')}</table></div>` : '<div class="mut small">無資料</div>', null, 'span2')}
    ${card('風險面評分', sc.groups.risk.items.map(i => `<div class="rule"><span>${i.name}</span><span class="pts num">${i.pts == null ? '—' : i.pts} / ${i.max}</span><span class="why">${i.why}</span></div>`).join(''))}
  </div>${G.src(`來源：證交所／櫃買「融資融券餘額」、集保結算所「集保戶股權分散表」。集保開放資料只提供最新一週，週變化由本站自 ${G.meta.range.tdcc.length ? date(G.meta.range.tdcc[0]) : '建置日'} 起逐週累積（目前 ${G.meta.range.tdcc.length} 週）。${G.meta.range.margin_from ? `融資融券自 ${date(G.meta.range.margin_from)} 起。` : ''}處置／注意股票名單未納入本版。`)}`;
  if (hasMg) G.plot(document.getElementById('ch-cv'), s.d.slice(a).map(d => date(d).slice(5)), [
    { h: 130, title: '收盤（還原）', series: [{ type: 'line', data: s.c.slice(a), color: G.C.ink }] },
    { h: 120, title: '融資餘額', series: [{ type: 'line', data: mg, color: G.C.up }] }, { h: 100, title: '融券餘額', series: [{ type: 'line', data: ms, color: G.C.dn }] }],
    { onHover: i => { document.getElementById('ch-info').innerHTML = `<b class="num">${date(s.d[a + i])}</b><span>融資 <b class="num">${int(mg[i])}</b></span><span>融券 <b class="num">${int(ms[i])}</b></span>`; } });
};

/* ============ 15. AI 研判 ============ */
P.ai = async (el, code) => {
  const [, r] = await G.stock(code), sc = G.score(r), nar = G.narr(r, sc);
  el.innerHTML = G.head(r, 'AI 研判（透明規則模型）') + ETF_NOTE(r) + `<div class="grid g3" style="margin-top:12px">
    ${card('綜合評分', `<div class="score-ring"><div><div class="score-num num">${sc.total ?? '—'}</div><div class="small mut">滿分 100</div></div><div class="bars">${G.scoreBars(sc)}</div></div>`)}
    ${card('研判文字', nar.map(t => `<p style="margin:0 0 8px">${esc(t)}</p>`).join(''), null, 'span2')}
    ${G.GROUPS.map(([g, t, w]) => card(`${t}　<span class="num">${sc.groups[g].score == null ? '資料不足' : fmt(sc.groups[g].score, 1) + ' / ' + w}</span>`, sc.groups[g].items.map(i => `<div class="rule"><span>${i.name}</span><span class="pts num">${i.pts == null ? '—' : i.pts} / ${i.max}</span><span class="why">${i.why}<br>規則：${i.rule}</span></div>`).join(''))).join('')}
    ${card('這個分數怎麼算', `<div class="small" style="line-height:1.8">每條規則只看一個公開數據，達標給固定分數。各面向分數＝(得分 ÷ 有資料的規則滿分) × 面向權重（技術 30、籌碼 25、基本 25、估值 10、風險 10）；某條規則缺資料就不計入滿分，整個面向都沒資料（例如 ETF 的基本面）就把其餘面向等比例換算成 100 分。<br>它是規則計算，不是機器學習，也不是任何機構或個人的專有模型；同一天同一檔，任何人照規則都算得出同一個分數。</div>`)}
  </div>${G.src(G.DISCLAIM + '「AI 研判」的文字由上述規則命中情形組成，僅描述現況。')}`;
};

/* ============ 16. 相關新聞 ============ */
P.news = async (el, code) => {
  const [s, r] = await G.stock(code);
  const q = encodeURIComponent(r.name + ' ' + r.code);
  el.innerHTML = G.head(r, '相關新聞') + `<div class="grid g3"><section class="card span2"><h2>重大訊息（公開資訊觀測站）</h2>
    ${s.news.length ? s.news.map(x => `<details style="border-bottom:1px solid var(--soft);padding:8px 0"><summary style="cursor:pointer"><span class="mut num">${date(x[0])} ${x[1]}</span>　${esc(x[2])}</summary><div class="small mut" style="margin-top:6px;white-space:pre-wrap">${esc(x[3])}${x[3].length >= 400 ? '…' : ''}</div></details>`).join('') : `<div class="empty"><b>近期沒有重大訊息</b>${r.etf ? 'ETF 的公告請看發行投信官網。' : '本站自建置日起每日累積官方重大訊息。'}</div>`}</section>
    ${card('到外部網站看更多', `<div class="stack"><a class="btn" style="display:flex" target="_blank" rel="noopener" href="https://mops.twse.com.tw/mops/#/web/t05st01">公開資訊觀測站：歷史重大訊息</a>
      <a class="btn" style="display:flex" target="_blank" rel="noopener" href="https://news.google.com/search?q=${q}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant">Google 新聞搜尋「${esc(r.name)}」</a></div>
      <div class="small mut" style="margin-top:10px">本站只收錄官方重大訊息的主旨與摘要，不轉載媒體報導內容；媒體新聞請點連結到原站閱讀。</div>`)}</div>
    ${G.src('來源：證交所／櫃買 OpenAPI「上市（櫃）公司每日重大訊息」。官方只提供當日資料，本站每日累積，建置日以前的訊息不在此列。')}`;
};

/* ============ 資料與模型說明 ============ */
P.about = async el => {
  const m = G.meta, rg = m.range, st = Object.entries(m.status || {});
  el.innerHTML = `<div class="page-h"><div><div class="sub">股海萬事通 v${m.version}</div><h1>資料與模型說明</h1></div></div><div class="stack">
    ${card('資料範圍', kv([['資料日（盤後）', date(m.date)], ['建置時間', m.built], ['收錄證券', `${m.counts.all} 檔（個股 ${m.counts.stock}、ETF ${m.counts.etf}）`], ['ETF', `上市 ${m.counts.etf_L}、上櫃 ${m.counts.etf_O}`], ['行情區間（含息報酬用）', `${date(rg.from)}～${date(rg.to)}（${rg.days} 個交易日${rg.holes ? `，回補中尚有 ${rg.holes} 處缺日` : ''}）`], ['K 線與回測區間', `最近 ${rg.k_days} 個交易日`], ['三大法人', rg.inst_from ? date(rg.inst_from) + ' 起' : '—'], ['融資融券', rg.margin_from ? date(rg.margin_from) + ' 起' : '—'], ['ETF 淨值歷史', rg.nav_from ? date(rg.nav_from) + ' 起（自建置日累積）' : '—'], ['集保股權分散', rg.tdcc.length ? `${rg.tdcc.length} 週（${date(rg.tdcc[0])} 起累積）` : '—'], ['ETF 前十大持股', rg.hold_months.length ? `${G.ym(rg.hold_months[0])}～${G.ym(rg.hold_months[rg.hold_months.length - 1])}，對應到 ${rg.hold_matched} 檔` : '—'], ['ETF 年度總費用率', rg.fee_year ? `${rg.fee_year} 年，對應到 ${rg.fee_matched} 檔` : '無資料']]))}
    ${card('資料來源與本次更新狀態', `<div class="tblwrap"><table class="t"><tr><th>來源</th><th>狀態</th><th class="n">筆數</th><th>備註</th><th>時間</th></tr>${st.map(([k, v]) => `<tr><td style="white-space:normal">${esc(k)}</td><td>${v.ok ? '<span class="badge L">成功</span>' : '<span class="badge new">失敗</span>'}</td><td class="n">${v.n ?? '—'}</td><td style="white-space:normal">${esc(v.msg || '')}</td><td class="num">${esc(v.at)}</td></tr>`).join('')}</table></div>`)}
    ${card('誠實聲明', `<ul style="margin:0;padding-left:20px;line-height:1.9">
      <li>全部是<b>盤後資料</b>，每個交易日約 17:30 更新（融資融券較晚公布，22:45 再補一次）；不是即時報價。</li>
      <li>ETF 成分股只有<b>前十大</b>，來源是投信投顧公會月報（每月更新）；「進出紀錄」是相鄰兩期快照的比對，看不到前十大以外的變動。</li>
      <li>ETF 淨值歷史、集保大戶週變化、月營收與財報歷史，都是<b>自建置日起累積</b>，建置前的不補。</li>
      <li>ETF 總費用率採公會「各項費用比率」全年合計；拿不到就標「無資料」。管理費、保管費另列，兩者不能互相代替。</li>
      <li>規模＝發行單位數 × 淨值的估算；殖利率＝近 12 個月已除息配息合計 ÷ 最新收盤價。</li>
      <li><b>報酬一律是含息還原口徑</b>（配息在除息日以參考價再投入）：優先用官方「除權除息計算結果表」與「ETF 分割(反分割)恢復買賣參考價」，沒有官方列的日子用當日官方漲跌基準回推。價格跳動超過 20% 卻找不到官方依據時，不會默默當成漲跌，而是在該檔頁面標示「含息還原可能不完整」。歷史不夠長的期間顯示「資料不足」。</li>
      <li>配息行事曆的「已公告」與「推估」分開兩頁；推估只依歷史月份，不是公告。填息、月現金流都是回顧計算，不代表未來。</li>
      <li>大盤風險溫度計只描述市場冷熱，權重與門檻全部公開；可回算的只有指數與成交量類指標，家數、法人、融資自建置日起累積。融資維持率沒有免費官方來源，標無資料。</li>
      <li>投資組合穿透只拆到 ETF 前十大，其餘歸「未揭露」，所以單一個股曝險是下限。定期定額是歷史回顧，未計稅負。組合與試算設定只存在這台裝置的瀏覽器。</li>
      <li>不提供買賣建議、不預測漲跌、不設目標價。評分是透明規則的機械計算，不是任何人的專有 AI 模型。</li></ul>`)}
    ${card('評分規則全表', `<div class="tblwrap"><table class="t"><tr><th>面向（權重）</th><th>規則</th><th class="n">滿分</th><th>給分方式</th></tr>${G.GROUPS.map(([g, t, w]) => G.RULES.filter(x => x.g === g).map(x => `<tr><td>${t}（${w}）</td><td>${x.name}</td><td class="n">${x.max}</td><td style="white-space:normal">${x.rule}</td></tr>`).join('')).join('')}</table></div>`)}
    ${Object.keys(m.delisted || {}).length ? card('已下市移除的 ETF', Object.entries(m.delisted).map(([c, v]) => `<span class="chip">${c} ${esc(v.name || '')}（${date(v.removed)} 移除）</span>`).join(' ')) : ''}
  </div>`;
};
})();
