/* 股海萬事通 v1.0 — ETF 介紹：分類方格牆、分類頁、詳情 */
(() => {
const { esc, fmt, int, px, pct, sg, sgi, date, sum } = G;
const SEP = '~', AND = '|';
const stack = G.st.stack = { on: false, sel: [] };
const has = (r, tag) => { const [g, v] = tag.split(SEP); return (r.tags[g] || []).includes(v); };
const match = (rows, tags) => rows.filter(r => tags.every(t => has(r, t)));
const label = t => t.split(SEP)[1];
const card = (title, body, cls = '') => `<section class="card ${cls}"><h2><span>${title}</span></h2>${body}</section>`;
const stat = (l, v) => `<div class="stat"><span class="l">${l}</span><span class="v num">${v}</span></div>`;
const nd = '<span class="faint">無資料</span>';

const tile = r => `<a class="tile" href="#/etf/d/${r.code}">
  <div class="hd"><span class="code num">${r.code}</span>${G.badge(r.m, 0)}${r.new ? '<span class="badge new">新上市</span>' : ''}</div>
  <div class="nm">${esc(r.name)}</div>
  <div class="row"><span class="px num">${px(r.c)}</span>${pct(r.chgp)}</div>
  <div class="meta"><span>殖利率 <b class="num">${r.yld == null ? '—' : fmt(r.yld, 1) + '%'}</b></span><span>規模 <b class="num">${r.aum == null ? '—' : int(r.aum) + '億'}</b></span><span>折溢價 <b class="num">${r.prem == null ? '—' : (r.prem > 0 ? '+' : '') + fmt(r.prem) + '%'}</b></span></div>
  ${G.star(r.code)}</a>`;

/* ---------- 分類方格牆（ETF 首頁） ---------- */
const wall = async box => {
  const E = await G.load('etf.json'), rows = E.rows, m = G.meta;
  G.st.etfBack = null;
  const base = stack.on ? match(rows, stack.sel) : rows;
  const w = G.watch.list().map(c => rows.find(r => r.code === c)).filter(Boolean), news = rows.filter(r => r.new);
  G.acHandlers.etf = c => G.pick(c);
  const cell = (g, v, n) => {
    const tag = g + SEP + v, sel = stack.sel.includes(tag);
    const cnt = stack.on ? (sel ? base.length : base.filter(r => has(r, tag)).length) : n;
    return `<button class="cell ${sel ? 'sel' : ''} ${cnt === 0 ? 'zero' : ''}" data-tag="${esc(tag)}"><span class="lab">${esc(v)}</span><span class="cnt">${cnt}</span></button>`;
  };
  box.innerHTML = `<div class="page-h"><div><div class="sub">全部上市＋上櫃 ETF，${date(m.date)} 盤後資料</div><h1>ETF 介紹 <span class="num mut" style="font-weight:600">${m.counts.etf} 檔</span></h1></div>
    <div class="tools"><div class="ac" style="width:min(320px,70vw)"><input class="codein" data-pick="etf" placeholder="搜尋 ETF 代號或名稱" aria-label="搜尋 ETF"></div>
      <button class="btn ${stack.on ? 'on' : ''}" id="stack-btn" aria-pressed="${stack.on}">${stack.on ? '疊加中：點方格取交集' : '疊加多個分類'}</button></div></div>
    ${w.length ? `<section class="wall-sec"><h2>我的自選 ETF</h2><div class="tiles">${w.map(tile).join('')}</div></section>` : ''}
    ${news.length ? `<section class="wall-sec"><h2>新上市（近 45 天掛牌）</h2><div class="tiles">${news.map(tile).join('')}</div></section>` : ''}
    ${E.wall.map((sec, i) => `<section class="wall-sec s${i + 1}"><h2>${sec.section}</h2>${sec.groups.map(g => `<div class="wall-g">${sec.groups.length > 1 || g.g !== sec.section ? `<h3>${g.g}</h3>` : ''}<div class="cells">${g.cells.map(([v, n]) => cell(g.g, v, n)).join('')}</div></div>`).join('')}</section>`).join('')}
    ${stack.on ? `<div class="stackbar"><div class="tags">${stack.sel.length ? `已選 ${stack.sel.map(t => `<b>${esc(label(t))}</b>`).join(' ∩ ')}，交集 <b class="num">${base.length}</b> 檔` : '點選方格開始疊加；每格數字會變成「再加上它」之後剩幾檔'}</div>
      <button class="btn sm" id="stack-clear">清除</button><button class="btn sm primary" id="stack-go" ${stack.sel.length ? '' : 'disabled'}>查看這 ${base.length} 檔</button></div>` : ''}
    ${G.src('分類依 ETF 名稱、追蹤指數與官方類別以關鍵字多標籤判定，同一檔可以同時屬於多個分類；判定不到的不硬分。每格數字是該分類的檔數。新上市 ETF 會在每日更新時自動加入，下市自動移除。' + G.DISCLAIM)}`;
  const rerender = () => { G.st.keepScroll = window.scrollY; G.route(); };
  box.querySelector('#stack-btn').addEventListener('click', () => { stack.on = !stack.on; if (!stack.on) stack.sel = []; rerender(); });
  box.addEventListener('click', e => {
    const c = e.target.closest('.cell');
    if (c) {
      const tag = c.dataset.tag;
      if (!stack.on) return G.go('#/etf/cat/' + encodeURIComponent(tag));
      stack.sel = stack.sel.includes(tag) ? stack.sel.filter(x => x !== tag) : stack.sel.concat(tag);
      return rerender();
    }
    if (e.target.id === 'stack-clear') { stack.sel = []; rerender(); }
    if (e.target.id === 'stack-go' && stack.sel.length) G.go('#/etf/cat/' + encodeURIComponent(stack.sel.join(AND)));
  });
};

/* ---------- 分類頁：只有「回首頁」＋標題＋方格 ---------- */
const cat = async (box, enc) => {
  const E = await G.load('etf.json'), tags = enc.split(AND).filter(Boolean);
  const list = match(E.rows, tags).sort((a, b) => (b.aum ?? -1) - (a.aum ?? -1));
  G.st.etfBack = { hash: location.hash, title: tags.map(label).join(' ∩ ') };
  box.innerHTML = `<div class="cat-h"><a class="btn" href="#/etf">← 回首頁</a><h1>${tags.map(t => esc(label(t))).join(' ∩ ')} <span class="num mut" style="font-weight:600">${list.length} 檔</span></h1></div>
    ${list.length ? `<div class="tiles">${list.map(tile).join('')}</div>` : '<div class="empty"><b>這個組合沒有 ETF</b>回首頁換一個分類，或少疊一個條件。</div>'}`;
};

/* ---------- ETF 詳情 ---------- */
const SECT_COLORS = ['#2B59D9', '#D12D3F', '#C98A00', '#16855A', '#7A4FD0', '#0E8FA3', '#B8507A', '#5C6A82', '#8A6D3B', '#3C8C3C', '#A0A8B8'];
const detail = async (box, code) => {
  if (!G.isETF(code)) { box.innerHTML = `<div class="empty"><b>${esc(code)} 不是收錄中的 ETF</b>可能已下市，或這是個股。<a href="#/etf">回 ETF 介紹</a></div>`; return; }
  const [d, [s, r]] = await Promise.all([G.load('etf/' + code + '.json'), G.stock(code)]);
  const back = G.st.etfBack || { hash: '#/etf', title: 'ETF 介紹' }, rg = G.meta.range;
  const link = (u, t) => u && /^https?:/.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>` : '';
  const links = [link(d.site, '投信官網'), link(d.pcf, '申購買回清單'), link(d.nav_page, '即時淨值揭露')].filter(Boolean).join('　');
  const fee = d.fee;
  const n60 = d.inst.filter(x => x[1] != null), i5 = n60.slice(-5), i20 = n60.slice(-20);
  const isum = (a, k) => sum(a.map(x => x[k]));
  const td = d.tdcc.slice().reverse(), navs = d.navs;
  const maxS = d.sect.length ? sum(d.sect.map(x => x[1])) : 0;
  const chg = (c, title, arr, f) => arr.length ? `<div><span class="k ${c}">${title}</span>${arr.map(f).join('、')}</div>` : '';
  const nm = x => `${esc(x[1])}${x[0] && /^\d{4}$/.test(x[0]) && G.nm[x[0]] ? `(<a href="${G.href('ov', x[0])}">${x[0]}</a>)` : ''}`;
  box.innerHTML = `<div class="cat-h"><a class="btn" href="${back.hash}">← 返回${esc(back.title.length > 14 ? '分類頁' : back.title)}</a></div>
    <div class="page-h"><div><div class="sub">${esc(d.cat || d.ftype || 'ETF')}</div>
      <h1>${esc(d.name)} <span class="num mut" style="font-weight:600">${code}</span> ${G.badge(d.m, 0)} ${d.new ? '<span class="badge new">新上市</span>' : ''} ${G.star(code)}</h1>
      <div class="quote"><span class="px num ${G.cls(d.chg)}">${px(d.c)}</span>${sg(d.chg, 2)} ${pct(d.chgp)}<span class="small mut">${date(G.meta.date)} 收盤（盤後資料）</span></div></div>
      <div class="tools"><a class="btn primary" href="#/ov/${code}">AI 分析這檔</a><a class="btn" href="#/k/${code}">K 線工作台</a></div></div>
    <div class="chips" style="margin-bottom:12px">${Object.entries(d.tags).filter(([g]) => ['市場與類型', '投資方向', '各市場', '債券類', '配息頻率'].includes(g)).flatMap(([g, vs]) => vs.map(v => `<a class="chip" href="#/etf/cat/${encodeURIComponent(g + SEP + v)}">${esc(v)}</a>`)).join('')}</div>
    <div class="grid g3">
    ${card('基本資料', `<dl class="kv left"><dt>基金全名</dt><dd>${esc(d.full || '—')}</dd><dt>追蹤指數</dt><dd>${d.index ? esc(d.index) : (d.tags['市場與類型'].includes('主動式') ? '主動式，無追蹤指數' : nd)}</dd>
      <dt>發行公司</dt><dd>${esc(d.issuer || d.issuer_s || '—')}</dd><dt>經理人</dt><dd>${d.manager ? esc(d.manager) : nd}</dd><dt>成立／掛牌</dt><dd class="num">${d.inception ? date(d.inception) : '—'}／${date(d.listed)}</dd>
      <dt>追蹤方式</dt><dd>${d.method ? esc(d.method) : nd}</dd><dt>收益分配</dt><dd>${d.dist ? esc(d.dist) : nd}</dd></dl>
      ${d.idx_desc ? `<div class="small mut" style="margin-top:8px">${esc(d.idx_desc)}${d.idx_by ? '（編製：' + esc(d.idx_by) + '）' : ''}</div>` : ''}${links ? `<div class="small" style="margin-top:8px">${links}</div>` : ''}`, 'span2')}
    ${card('規模與費用', `<dl class="kv"><dt>規模（估）</dt><dd class="num">${d.aum == null ? '無資料' : fmt(d.aum, 1) + ' 億元'}</dd><dt>發行單位數</dt><dd class="num">${d.units ? int(d.units / 1000) + ' 千單位' : '無資料'}</dd>
      <dt>年度總費用率${d.fee_year ? `（${d.fee_year}）` : ''}</dt><dd class="num">${fee ? `<b>${fmt(fee.ter)}%</b>` : '無資料'}</dd>
      ${fee ? `<dt class="small">　其中經理費</dt><dd class="num small">${fmt(fee.fee_mgmt)}%</dd><dt class="small">　其中保管費</dt><dd class="num small">${fmt(fee.fee_custody)}%</dd><dt class="small">　交易成本</dt><dd class="num small">${fmt(fee.fee_trade)}%</dd><dt class="small">　其他</dt><dd class="num small">${fmt(fee.fee_other)}%</dd>` : ''}</dl>
      <dl class="kv left" style="margin-top:8px"><dt>管理費（公開說明書費率）</dt><dd>${d.mgmt ? esc(d.mgmt) : nd}</dd><dt>保管費（同上）</dt><dd>${d.custody ? esc(d.custody) : nd}</dd></dl>
      <div class="small mut" style="margin-top:8px">總費用率＝投信投顧公會「各項費用比率」全年合計（含交易成本）；管理費、保管費是契約費率，另列，不等於總費用率。${fee ? '' : '這檔在公會年度資料裡對應不到（多半是成立未滿一個完整年度）。'}</div>`)}
    ${card('價格與淨值', `<div class="stats">${stat('市價', px(d.c))}${stat('預估淨值', d.nav == null ? '無資料' : px(d.nav))}${stat('折溢價（對預估淨值）', d.prem == null ? '無資料' : sg(d.prem, 2, '%'))}${stat('近 1 月', pct(d.r.r20, 1))}${stat('近 3 月', pct(d.r.r60, 1))}${stat('近 1 年', pct(d.r.r250, 1))}</div>
      <div class="chart-info" id="e-info" style="margin-top:8px"></div><canvas id="e-px"></canvas>`, 'span2')}
    ${card('每日淨值變化', navs.length ? `<div class="tblwrap" style="max-height:330px;overflow:auto"><table class="t"><tr><th>日期</th><th class="n">收盤</th><th class="n">淨值</th><th class="n">淨值日變動</th><th class="n">折溢價</th></tr>${navs.slice().reverse().slice(0, 60).map((x, i, a) => { const p = a[i + 1], v = x[4] ?? x[2], pv = p ? (p[4] ?? p[2]) : null, est = x[4] == null; return `<tr><td class="num">${date(x[0])}</td><td class="n">${px(x[1])}</td><td class="n">${px(v)}${est ? ' <span class="badge">預估</span>' : ''}</td><td class="n">${pv ? pct((v / pv - 1) * 100) : '—'}</td><td class="n">${est ? sg(x[3], 2, '%') : (x[1] && v ? sg((x[1] / v - 1) * 100, 2, '%') : '—')}</td></tr>`; }).join('')}</table></div>
      <div class="small mut" style="margin-top:6px">淨值歷史自 ${date(rg.nav_from)} 起逐日累積，目前 ${navs.length} 日，建置日以前的不補。官方淨值要到次一營業日才揭露，所以最新一日顯示的是盤後<b>預估</b>淨值，隔天會換成官方值。來源：證交所基本市況報導網站。</div>` : '<div class="mut small">無淨值資料</div>')}
    ${card(`前十大成分股${d.hold_ym ? '（' + G.ym(d.hold_ym) + ' 月底）' : ''}`, d.hold.length ? `<div class="tblwrap"><table class="t"><tr><th class="n">#</th><th>成分</th><th>行業類別</th><th class="n">占淨值</th></tr>${d.hold.map(h => `<tr><td class="n">${h[0]}</td><td>${/^\d{4}$/.test(h[1]) && G.nm[h[1]] ? `<a href="${G.href('ov', h[1])}"><b class="num">${h[1]}</b> ${esc(h[2])}</a>` : `<span class="num mut">${esc(h[1])}</span> ${esc(h[2])}`}</td><td>${esc(h[4])}</td><td class="n">${fmt(h[3])}%</td></tr>`).join('')}
      <tr><td></td><td><b>前十大合計</b></td><td></td><td class="n"><b>${fmt(d.top10)}%</b></td></tr></table></div>
      <div class="small mut" style="margin-top:6px"><b>僅前十大</b>，不是完整持股。來源：投信投顧公會「基金投資明細－月前十大」，每月更新。</div>` : `<div class="empty" style="padding:18px"><b>無資料</b>公會月報裡對應不到這檔（新掛牌或名稱比對不到）。${link(d.pcf, '到投信看申購買回清單') || ''}</div>`, 'span2')}
    ${card('前十大的行業分布', d.sect.length ? `<div class="sectbar">${d.sect.map((x, i) => `<span style="width:${x[1] / maxS * 100}%;background:${SECT_COLORS[i % SECT_COLORS.length]}" title="${esc(x[0])} ${x[1]}%"></span>`).join('')}</div>
      <div class="legend" style="flex-direction:column">${d.sect.map((x, i) => `<span><i style="background:${SECT_COLORS[i % SECT_COLORS.length]}"></i>${esc(x[0])} <b class="num">${fmt(x[1])}%</b></span>`).join('')}</div>
      <div class="small mut" style="margin-top:6px">國內股票依官方產業別歸類；海外與債券依公會標的種類。只涵蓋前十大（合計 ${fmt(d.top10)}%）。</div>` : '<div class="mut small">無資料</div>')}
    ${card('成分股進出紀錄（前十大快照比對）', d.hold_changes.length ? d.hold_changes.map(c => `<div style="padding:8px 0;border-bottom:1px solid var(--soft)"><div class="small mut num" style="margin-bottom:4px">${G.ym(c.from)} → ${G.ym(c.to)}</div><div class="diff">
        ${chg('up', '新進', c.in, x => `${nm(x)} ${fmt(x[2])}%`)}${chg('dn', '退出', c.out, x => `${nm(x)}（原 ${fmt(x[2])}%）`)}${chg('up', '加碼', c.up, x => `${nm(x)} ${fmt(x[2])}→${fmt(x[3])}%`)}${chg('dn', '減碼', c.down, x => `${nm(x)} ${fmt(x[2])}→${fmt(x[3])}%`)}
        ${!c.in.length && !c.out.length && !c.up.length && !c.down.length ? '<span class="mut">前十大名單與權重無明顯變化</span>' : ''}</div></div>`).join('') + `<div class="small mut" style="margin-top:8px">每日更新時比對公會最新與前一期的前十大快照；公會是月報，所以異動以「月」為單位出現。<b>僅前十大</b>：「退出」只代表掉出前十大，不代表已全數賣出；加減碼門檻為權重變動 0.3 個百分點。</div>` : `<div class="mut small">至少要有兩期快照才能比對。目前收錄 ${d.hold_months.length} 期。</div>`, 'span3')}
    ${card('三大法人買賣（張）', n60.length ? `<div class="stats">${stat('外資 5／20 日', `${sgi(isum(i5, 1))}／${sgi(isum(i20, 1))}`)}${stat('投信 5／20 日', `${sgi(isum(i5, 2))}／${sgi(isum(i20, 2))}`)}${stat('自營 5／20 日', `${sgi(isum(i5, 3))}／${sgi(isum(i20, 3))}`)}</div>
      <div class="chart-info" id="e-iinfo" style="margin-top:8px"></div><canvas id="e-inst"></canvas><div class="small mut">ETF 的自營商買賣多為造市與避險。<a href="#/inst/${code}">看完整法人明細</a></div>` : '<div class="mut small">無資料</div>', 'span2')}
    ${card('大股東動向（集保千張大戶）', td.length ? `<div class="tblwrap"><table class="t"><tr><th>資料日</th><th class="n">受益人數</th><th class="n">千張大戶</th><th class="n">持有比</th></tr>${td.slice(0, 12).map((x, i) => `<tr><td class="num">${date(x[0])}</td><td class="n">${int(x[1])}</td><td class="n">${int(x[3])} 人</td><td class="n">${fmt(x[4])}%${td[i + 1] ? ' ' + sg(x[4] - td[i + 1][4], 2) : ''}</td></tr>`).join('')}</table></div>
      <div class="small mut" style="margin-top:6px">集保每週公布、只給最新一週；週變化自 ${rg.tdcc.length ? date(rg.tdcc[0]) : '建置日'} 起累積（目前 ${rg.tdcc.length} 週）。</div>` : '<div class="mut small">無資料</div>')}
    ${card('配息紀錄', d.divs.length ? `<div class="stats" style="margin-bottom:10px">${stat('整年配息殖利率', d.yld == null ? '—' : `<span class="up">${fmt(d.yld)}%</span>`)}${stat('近 12 個月配息', fmt(d.div12, 3) + ' 元')}${stat('配息頻率', esc(d.freq))}</div>
      <div class="tblwrap" style="max-height:330px;overflow:auto"><table class="t"><tr><th>除息日</th><th>發放日</th><th class="n">每單位配息</th><th class="n">當期殖利率（以最新收盤）</th></tr>${d.divs.map(x => `<tr><td class="num">${date(x[0])}</td><td class="num">${x[1] ? date(x[1]) : '—'}</td><td class="n">${fmt(x[2], 3)}</td><td class="n">${d.c ? fmt(x[2] / d.c * 100) + '%' : '—'}</td></tr>`).join('')}</table></div>
      <div class="small mut" style="margin-top:6px">整年配息殖利率＝近 12 個月已除息的配息合計 ÷ ${date(G.meta.date)} 收盤價 ${px(d.c)}。這是回顧值，不代表未來配息；配息可能含收益平準金或本金。</div>` : `<div class="mut small">${d.freq === '不配息' ? '這檔不配息。' : '查無配息紀錄（未配過息，或資料未涵蓋）。'}</div>`, 'span3')}
    </div>${G.src(`來源：證交所／櫃買中心（清單、商品規格、行情、法人、收益分配）、證交所基本市況報導網站（淨值與折溢價）、集保結算所、投信投顧公會。規模＝發行單位數 × 淨值的估算。${G.DISCLAIM}`)}`;
  const n = Math.min(250, s.c.length), a = s.c.length - n;
  G.plot(box.querySelector('#e-px'), s.d.slice(a).map(x => date(x).slice(2)), [{ h: 190, series: [{ type: 'line', data: s.c.slice(a), color: G.C.acc, width: 1.8 }] }, { h: 60, title: '成交量（張）', series: [{ type: 'bar', data: s.v.slice(a), color: '#A9B5CB' }] }],
    { onHover: i => { const el = box.querySelector('#e-info'); if (el) el.innerHTML = `<b class="num">${date(s.d[a + i])}</b><span>收盤（還原） <b class="num">${px(s.c[a + i])}</b></span><span>量 <b class="num">${int(s.v[a + i])}</b> 張</span>`; } });
  if (n60.length) G.plot(box.querySelector('#e-inst'), n60.map(x => date(x[0]).slice(5)), [{ h: 150, series: [{ type: 'bar', data: n60.map(x => x[1] + x[2] + x[3]), sign: true }] }],
    { onHover: i => { const el = box.querySelector('#e-iinfo'), x = n60[i]; if (el && x) el.innerHTML = `<b class="num">${date(x[0])}</b><span>外資 <b>${sgi(x[1])}</b></span><span>投信 <b>${sgi(x[2])}</b></span><span>自營 <b>${sgi(x[3])}</b></span>`; } });
};

G.etfRoute = async (box, parts) => {
  if (parts[0] === 'd' && parts[1]) return detail(box, parts[1].toUpperCase());
  if (parts[0] === 'cat' && parts[1]) return cat(box, parts.slice(1).join('/'));
  return wall(box);
};
})();
