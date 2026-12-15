/* 股海萬事通 v1.1 — ETF 介紹：分類方格牆、分類頁、詳情、ETF 比較、配息行事曆 */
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
      <div class="tools"><a class="btn primary" href="#/ov/${code}">AI 分析這檔</a><button class="btn ${G.cmp.has(code) ? 'on' : ''}" id="cmp-add">${G.cmp.has(code) ? '已加入比較' : '加入比較'}</button>${G.cmp.list().length ? `<a class="btn" href="#/etf/cmp">去比較（${G.cmp.list().length}）</a>` : ''}<a class="btn" href="#/k/${code}">K 線工作台</a></div></div>
    ${G.adjWarn(d.adj)}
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
    ${card('價格與淨值', `<div class="stats">${stat('市價', px(d.c))}${stat('預估淨值', d.nav == null ? '無資料' : px(d.nav))}${stat('折溢價（對預估淨值）', d.prem == null ? '無資料' : sg(d.prem, 2, '%'))}</div>
      <div class="small mut" style="margin:10px 0 4px">含息報酬（配息再投入）</div>
      <div class="stats">${stat('近 1 月', G.pctR(d.r.r20))}${stat('近 3 月', G.pctR(d.r.r60))}${stat('近 6 月', G.pctR(d.r.r120))}${stat('近 1 年', G.pctR(d.r.r250))}${stat('近 3 年', G.pctR(d.r.r750))}${stat('近 5 年', G.pctR(d.r.r1250))}</div>
      <div class="small mut" style="margin-top:6px">${G.histNote(d.adj)}期間以交易日計（1 月＝20 日、1 年＝250 日、5 年＝1,250 日）。</div>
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
      ${d.upcoming.length ? `<div class="note" style="margin-bottom:10px">已公告的下一次除息：${d.upcoming.map(u => `<b class="num">${date(u[0])}</b> ${u[2] == null ? '金額待公告' : '每單位 ' + fmt(u[2], 3) + ' 元'}${u[1] ? '，' + date(u[1]) + ' 發放' : ''}`).join('；')}。<a href="#/etf/cal">看配息行事曆</a></div>` : ''}
      ${d.fill.length ? `<div class="small" style="margin-bottom:8px">填息：近 ${d.fill.length} 次中 ${d.fill.filter(f => f[3] != null).length} 次已填息。<a href="#/etf/cal/fill/${code}">看填息紀錄</a></div>` : ''}
      <div class="tblwrap" style="max-height:330px;overflow:auto"><table class="t"><tr><th>除息日</th><th>發放日</th><th class="n">每單位配息</th><th class="n">當期殖利率（以最新收盤）</th></tr>${d.divs.map(x => `<tr><td class="num">${date(x[0])}</td><td class="num">${x[1] ? date(x[1]) : '—'}</td><td class="n">${fmt(x[2], 3)}</td><td class="n">${d.c ? fmt(x[2] / d.c * 100) + '%' : '—'}</td></tr>`).join('')}</table></div>
      <div class="small mut" style="margin-top:6px">整年配息殖利率＝近 12 個月已除息的配息合計 ÷ ${date(G.meta.date)} 收盤價 ${px(d.c)}。這是回顧值，不代表未來配息；配息可能含收益平準金或本金。</div>` : `<div class="mut small">${d.freq === '不配息' ? '這檔不配息。' : '查無配息紀錄（未配過息，或資料未涵蓋）。'}</div>`, 'span3')}
    </div>${G.src(`來源：證交所／櫃買中心（清單、商品規格、行情、法人、收益分配）、證交所基本市況報導網站（淨值與折溢價）、集保結算所、投信投顧公會。規模＝發行單位數 × 淨值的估算。${G.TR()}${G.DISCLAIM}`)}`;
  box.querySelector('#cmp-add').addEventListener('click', () => { const r2 = G.cmp.toggle(code); if (r2 === 'full') { alert('比較最多 5 檔，請先到「ETF比較」移除一檔。'); return; } G.st.keepScroll = window.scrollY; G.route(); });
  const n = Math.min(250, s.c.length), a = s.c.length - n;
  G.plot(box.querySelector('#e-px'), s.d.slice(a).map(x => date(x).slice(2)), [{ h: 190, series: [{ type: 'line', data: s.c.slice(a), color: G.C.acc, width: 1.8 }] }, { h: 60, title: '成交量（張）', series: [{ type: 'bar', data: s.v.slice(a), color: '#A9B5CB' }] }],
    { onHover: i => { const el = box.querySelector('#e-info'); if (el) el.innerHTML = `<b class="num">${date(s.d[a + i])}</b><span>收盤（含息還原） <b class="num">${px(s.c[a + i])}</b></span><span>量 <b class="num">${int(s.v[a + i])}</b> 張</span>`; } });
  if (n60.length) G.plot(box.querySelector('#e-inst'), n60.map(x => date(x[0]).slice(5)), [{ h: 150, series: [{ type: 'bar', data: n60.map(x => x[1] + x[2] + x[3]), sign: true }] }],
    { onHover: i => { const el = box.querySelector('#e-iinfo'), x = n60[i]; if (el && x) el.innerHTML = `<b class="num">${date(x[0])}</b><span>外資 <b>${sgi(x[1])}</b></span><span>投信 <b>${sgi(x[2])}</b></span><span>自營 <b>${sgi(x[3])}</b></span>`; } });
};

/* ---------- 比較清單（最多 5 檔，存在這台裝置） ---------- */
G.cmp = {
  list: () => G.ls.get('cmpetf', []).filter(c => G.isETF(c)),
  has: c => G.ls.get('cmpetf', []).includes(c),
  toggle(c) { let l = G.cmp.list(); if (l.includes(c)) l = l.filter(x => x !== c); else { if (l.length >= 5) return 'full'; l.push(c); } G.ls.set('cmpetf', l); G.renderNav(); return l.includes(c); }
};
const COLORS = ['#2B59D9', '#D12D3F', '#C98A00', '#16855A', '#7A4FD0'];
const etfOnly = (fn, msgEl) => c => { if (!G.isETF(c)) { const m = document.querySelector(msgEl); if (m) m.textContent = `${c} ${G.nameOf(c)} 不是 ETF，這裡只能加入 ETF。`; return; } fn(c); };

/* ---------- ETF 比較 ---------- */
const compare = async (box, arg) => {
  if (arg) { const l = arg.split(',').map(x => x.toUpperCase()).filter(c => G.isETF(c)).slice(0, 5); if (l.length) { G.ls.set('cmpetf', l); G.renderNav(); } }
  const list = G.cmp.list();
  G.acHandlers.cmpetf = etfOnly(c => { const r = G.cmp.has(c) ? true : G.cmp.toggle(c); if (r === 'full') { document.querySelector('#cmp-msg').textContent = '最多比較 5 檔，請先移除一檔。'; return; } G.route(); }, '#cmp-msg');
  const head = `<div class="page-h"><div><div class="sub">2–5 檔並排，${date(G.meta.date)} 盤後資料</div><h1>ETF 比較</h1></div></div>
    <section class="card"><div class="tools"><div class="ac" style="flex:1;min-width:200px;max-width:340px"><input class="codein" data-pick="cmpetf" placeholder="輸入 ETF 代號或名稱加入比較" aria-label="加入比較"></div>
      <div class="sel-chips">${list.map((c, i) => `<span class="sel-chip" style="background:${COLORS[i]}"><a href="#/etf/d/${c}" style="color:#fff">${c} ${esc(G.nameOf(c))}</a><button data-rm="${c}" aria-label="移除 ${c}">×</button></span>`).join('')}</div></div>
      <div class="small up" id="cmp-msg" style="margin-top:6px"></div>
      <div class="small mut" style="margin-top:6px">常用組合：<a href="#/etf/cmp/0050,006208">0050 vs 006208</a>　<a href="#/etf/cmp/0056,00878,00919">0056／00878／00919</a>　<a href="#/etf/cmp/0050,0056,00878,006208,00919">五檔大型 ETF</a>${list.length ? '　<a href="#" id="cmp-clear">清空</a>' : ''}</div></section>`;
  const wire = () => box.addEventListener('click', e => {
    const b = e.target.closest('[data-rm]'); if (b) { G.cmp.toggle(b.dataset.rm); G.go('#/etf/cmp'); return; }
    if (e.target.id === 'cmp-clear') { e.preventDefault(); G.ls.set('cmpetf', []); G.renderNav(); G.go('#/etf/cmp'); }
    const sg2 = e.target.closest('#tr-rng button'); if (sg2) { G.ls.set('cmprng', +sg2.dataset.n); G.st.keepScroll = window.scrollY; G.route(); }
  });
  if (list.length < 2) { box.innerHTML = head + `<div class="empty"><b>${list.length ? '再加一檔就能比較' : '先加入 2–5 檔 ETF'}</b>在上方輸入代號或名稱，或到任一檔 ETF 詳情按「加入比較」。</div>`; wire(); return; }
  const D = await Promise.all(list.map(c => G.load('etf/' + c + '.json')));
  const row = (t, f, cls = '') => `<tr><td>${t}</td>${D.map((d, i) => `<td class="${cls}">${f(d, i)}</td>`).join('')}</tr>`;
  const sec = t => `<tr class="sec"><td colspan="${D.length + 1}">${t}</td></tr>`;
  const v = (x, dgt = 2, u = '') => x == null ? nd : `<span class="num">${fmt(x, dgt)}${u}</span>`;
  const tsmc = d => { if (!d.hold.length) return nd; const h = d.hold.find(x => x[1] === '2330'); return h ? `<span class="num">${fmt(h[3])}%</span>` : '前十大無台積電'; };
  // 前十大重疊
  const key = h => h[1] && h[1] !== '' ? h[1] : h[2];
  const ovl = (a, b) => { if (!a.hold.length || !b.hold.length) return null; const mb = new Map(b.hold.map(h => [key(h), h[3] || 0])); let n = 0, w = 0; for (const h of a.hold) if (mb.has(key(h))) { n++; w += Math.min(h[3] || 0, mb.get(key(h))); } return { n, w }; };
  const common = new Map();
  D.forEach((d, i) => d.hold.forEach(h => { const k = key(h); if (!common.has(k)) common.set(k, { code: h[1], name: h[2], w: new Array(D.length).fill(null) }); common.get(k).w[i] = h[3]; }));
  const shared = [...common.values()].filter(x => x.w.filter(y => y != null).length >= 2).sort((a, b) => b.w.filter(y => y != null).length - a.w.filter(y => y != null).length || G.sum(b.w) - G.sum(a.w));
  // 含息走勢（共同基準 100）
  const rng = G.ls.get('cmprng', 250);
  const sets = D.map(d => new Map(d.tr.d.map((x, i) => [x, d.tr.c[i]])));
  let dates = D[0].tr.d.filter(x => sets.every(m => m.has(x)));
  const maxCommon = dates.length;
  dates = dates.slice(-Math.min(rng + 1, dates.length));
  const series = D.map((d, i) => { const base = sets[i].get(dates[0]); return dates.map(x => sets[i].get(x) / base * 100); });
  const enough = maxCommon > rng;
  box.innerHTML = head + `${D.map(d => G.adjWarn(d.adj)).filter(Boolean).slice(0, 1).join('')}
    <section class="card" style="margin-top:14px"><h2><span>含息績效走勢（共同基準 100）</span><span class="seg" id="tr-rng">${[[250, '1 年'], [750, '3 年'], [1250, '5 年'], [99999, '最長']].map(([n, t]) => `<button data-n="${n}" class="${rng === n ? 'on' : ''}">${t}</button>`).join('')}</span></h2>
      <div class="chart-info" id="tr-info"></div><canvas id="tr-cv"></canvas>
      <div class="legend" style="margin-top:6px">${D.map((d, i) => `<span><i style="background:${COLORS[i]}"></i>${d.code} ${esc(d.name)}</span>`).join('')}</div>
      <div class="small mut" style="margin-top:6px">起點 ${date(dates[0])}＝100，共 ${dates.length - 1} 個共同交易日${!enough && rng < 99999 ? `；<b>共同歷史只有 ${maxCommon - 1} 個交易日，不足所選期間</b>，顯示的是現有全部` : ''}。含息＝配息在除息日以參考價再投入，分割已還原。</div></section>
    <section class="card" style="margin-top:14px"><h2>並排比較</h2><div class="tblwrap"><table class="t cmp"><tr><th></th>${D.map((d, i) => `<th><span style="color:${COLORS[i]}">■</span> <a href="#/etf/d/${d.code}"><b class="num">${d.code}</b><br>${esc(d.name)}</a></th>`).join('')}</tr>
      ${sec('基本')}${row('追蹤指數', d => d.index ? esc(d.index) : (d.tags['市場與類型'].includes('主動式') ? '主動式，無追蹤指數' : nd))}${row('發行公司', d => esc(d.issuer_s || d.issuer))}${row('類型', d => d.tags['市場與類型'].map(esc).join('、'))}
      ${sec('價格與規模')}${row('市價', d => `<span class="num">${px(d.c)}</span> ${pct(d.chgp)}`)}${row('預估淨值', d => d.nav == null ? nd : `<span class="num">${px(d.nav)}</span>`)}${row('折溢價', d => d.prem == null ? nd : sg(d.prem, 2, '%'))}${row('規模（估）', d => v(d.aum, 0, ' 億'))}${row('成交量（20 日均）', d => `<span class="num">${int(d.vol20)} 張</span>`)}
      ${sec('費用')}${row('年度總費用率', d => d.fee ? `<b class="num">${fmt(d.fee.ter)}%</b> <span class="small mut">（${d.fee_year}）</span>` : nd)}${row('　經理費／保管費（實收）', d => d.fee ? `<span class="num">${fmt(d.fee.fee_mgmt)}%／${fmt(d.fee.fee_custody)}%</span>` : nd)}${row('　交易成本', d => d.fee ? `<span class="num">${fmt(d.fee.fee_trade)}%</span>` : nd)}${row('管理費（契約費率）', d => d.mgmt ? `<span class="small">${esc(d.mgmt)}</span>` : nd)}
      ${sec('配息')}${row('配息頻率', d => esc(d.freq))}${row('近 12 月配息', d => d.divs.length ? `<span class="num">${fmt(d.div12, 3)} 元</span>` : (d.freq === '不配息' ? '不配息' : nd))}${row('殖利率（近 12 月）', d => d.yld == null ? nd : `<span class="num">${fmt(d.yld)}%</span>`)}${row('除息月份', d => Object.keys(d.months).length ? Object.keys(d.months).map(Number).sort((a, b) => a - b).join('、') + ' 月' : '—')}
      ${sec('含息報酬（配息再投入）')}${[['r20', '近 1 月'], ['r60', '近 3 月'], ['r120', '近 6 月'], ['r250', '近 1 年'], ['r750', '近 3 年'], ['r1250', '近 5 年']].map(([k, t]) => row(t, d => G.pctR(d.r[k]))).join('')}
      ${sec('風險')}${row('年化波動（近 1 年）', d => v(d.vola250, 1, '%'))}${row('最大回撤（近 1 年）', d => d.mdd250 == null ? nd : `<span class="num dn">${fmt(d.mdd250, 1)}%</span>`)}${row(`最大回撤（全部歷史）`, d => d.mddall == null ? nd : `<span class="num dn">${fmt(d.mddall, 1)}%</span> <span class="small mut">${d.adj.n} 日</span>`)}
      ${sec('持股（僅前十大）')}${row('台積電占比', tsmc)}${row('前十大合計', d => v(d.top10, 1, '%'))}${row(`前十大持股`, d => d.hold.length ? `<span class="small">${d.hold.map(h => `${esc(h[2])} ${fmt(h[3], 1)}%`).join('<br>')}</span><div class="small mut">${G.ym(d.hold_ym)}</div>` : nd)}${row('產業分布（前十大內）', d => d.sect.length ? `<span class="small">${d.sect.slice(0, 6).map(x => `${esc(x[0])} ${fmt(x[1], 1)}%`).join('<br>')}</span>` : nd)}
      </table></div><div class="small mut" style="margin-top:8px">「資料不足」＝該期間超過本站已累積的歷史，或官方來源沒有這檔的資料，不以其他數字代替。</div></section>
    <section class="card" style="margin-top:14px"><h2>前十大持股重疊</h2>
      <div class="tblwrap"><table class="t"><tr><th></th>${D.map((d, i) => `<th class="n" style="text-align:center"><span style="color:${COLORS[i]}">■</span> ${d.code}</th>`).join('')}</tr>
      ${D.map((a, i) => `<tr><td><span style="color:${COLORS[i]}">■</span> <b class="num">${a.code}</b> ${esc(a.name)}</td>${D.map((b, j) => { if (i === j) return '<td class="ovl mut">—</td>'; const o = ovl(a, b); return o ? `<td class="ovl"><b class="num">${fmt(o.w, 1)}%</b><br><span class="small mut">${o.n} 檔相同</span></td>` : `<td class="ovl">${nd}</td>`; }).join('')}</tr>`).join('')}</table></div>
      <div class="note warn" style="margin-top:8px">這是<b>前十大持股重疊</b>，不是全持股重疊：只比兩邊各自的前十大。重疊權重＝相同成分在兩邊占比取較小者加總。前十大以外即使持有相同股票也不會算進來，所以實際重疊通常更高。</div></section>
    <section class="card" style="margin-top:14px"><h2>共同持股清單（出現在 2 檔以上的前十大）</h2>
      ${shared.length ? `<div class="tblwrap"><table class="t"><tr><th>成分</th>${D.map((d, i) => `<th class="n"><span style="color:${COLORS[i]}">■</span> ${d.code}</th>`).join('')}</tr>${shared.map(x => `<tr><td>${/^\d{4}$/.test(x.code) && G.nm[x.code] ? `<a href="${G.href('ov', x.code)}"><b class="num">${x.code}</b> ${esc(x.name)}</a>` : esc(x.name)}</td>${x.w.map(w => `<td class="n">${w == null ? '<span class="faint">不在前十大</span>' : fmt(w) + '%'}</td>`).join('')}</tr>`).join('')}</table></div>` : '<div class="mut small">這幾檔的前十大沒有相同成分（或缺前十大資料）。</div>'}</section>
    ${G.src(`${G.TR()}前十大持股來自投信投顧公會月報（${D.map(d => d.hold_ym ? G.ym(d.hold_ym) : '無').join('／')}）；費用率為公會年度資料；淨值為盤後預估值。${G.DISCLAIM}`)}`;
  wire();
  G.plot(box.querySelector('#tr-cv'), dates.map(x => date(x).slice(2)), [{ h: 280, series: series.map((data, i) => ({ type: 'line', data, color: COLORS[i], width: 1.8 })) }],
    { onHover: i => { const el = box.querySelector('#tr-info'); if (el) el.innerHTML = `<b class="num">${date(dates[i])}</b>` + D.map((d, k) => `<span style="color:${COLORS[k]}">${d.code} <b class="num">${fmt(series[k][i], 1)}</b></span>`).join(''); } });
};

/* ---------- 配息行事曆 ---------- */
const stackBars = (cv, labels, layers, colors) => G.reg(cv, () => {
  const { ctx, w } = G.setup(cv, 240), L = 6, R = 52, pw = w - L - R, bw = pw / labels.length, tot = labels.map((_, i) => G.sum(layers.map(l => l[i]))), mx = Math.max(1, ...tot) * 1.12, Y = v => 214 - v / mx * 196;
  ctx.clearRect(0, 0, w, 240); ctx.textAlign = 'left';
  for (const g of [0, mx / 1.12 / 2, mx / 1.12]) { ctx.strokeStyle = '#E6EAF1'; ctx.beginPath(); ctx.moveTo(L, Y(g) + .5); ctx.lineTo(L + pw, Y(g) + .5); ctx.stroke(); ctx.fillStyle = '#8B97AB'; ctx.fillText(Math.round(g).toLocaleString(), L + pw + 4, Y(g)); }
  labels.forEach((lb, i) => { let acc = 0; layers.forEach((l, k) => { if (!l[i]) return; ctx.fillStyle = colors[k % colors.length]; ctx.fillRect(L + i * bw + bw * 0.18, Y(acc + l[i]), bw * 0.64, Y(acc) - Y(acc + l[i])); acc += l[i]; }); ctx.fillStyle = '#5C6A82'; ctx.textAlign = 'center'; ctx.fillText(lb, L + i * bw + bw / 2, 228); if (tot[i] && bw >= 42) { ctx.fillStyle = '#17233B'; ctx.fillText(Math.round(tot[i]).toLocaleString(), L + i * bw + bw / 2, Y(tot[i]) - 8); } });
});
const calendar = async (box, tab, arg) => {
  tab = ['up', 'proj', 'fill', 'cash'].includes(tab) ? tab : 'up';
  const C = await G.load('cal.json'), w = new Set(G.watch.list());
  const scope = G.ls.get('calscope', 'all'), only = scope === 'watch';
  const tabs = `<div class="page-h"><div><div class="sub">資料日 ${date(C.date)}（盤後）</div><h1>配息行事曆</h1></div>
      ${tab === 'up' || tab === 'proj' ? `<div class="seg" id="cal-scope"><button data-s="all" class="${!only ? 'on' : ''}">全部</button><button data-s="watch" class="${only ? 'on' : ''}">只看自選（${[...w].filter(c => G.isETF(c)).length}）</button></div>` : ''}</div>
    <div class="tabs">${[['up', '已公告除息'], ['proj', '未來月份推估'], ['fill', '填息紀錄'], ['cash', '月現金流試算']].map(([k, t]) => `<a class="btn ${tab === k ? 'on' : ''}" href="#/etf/cal/${k}">${t}</a>`).join('')}</div>`;
  const en = c => `<a href="#/etf/d/${c}"><b class="num">${c}</b> ${esc(G.nameOf(c))}</a>`;
  const scopeWire = () => { const el = box.querySelector('#cal-scope'); if (el) el.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { G.ls.set('calscope', b.dataset.s); G.route(); } }); };
  if (tab === 'up') {
    const rows = C.up.filter(r => !only || w.has(r[0]));
    const horizon = rows.length ? rows[rows.length - 1][1] : null;
    box.innerHTML = tabs + `<section class="card"><h2><span>未來已公告的除息（${rows.length} 筆）</span><span class="small mut">${date(C.date)} 之後約 60–75 天內</span></h2>
      ${rows.length ? `<div class="tblwrap"><table class="t"><tr><th>除息日</th><th>ETF</th><th class="n">配息金額（每單位）</th><th>發放日</th><th class="n">配息占股價比</th><th>頻率</th><th></th></tr>
        ${rows.map((r, i) => `<tr ${i && rows[i - 1][1] !== r[1] ? 'style="border-top:2px solid var(--line)"' : ''}><td class="num"><b>${date(r[1])}</b></td><td>${en(r[0])} ${G.badge(G.nm[r[0]].m, 0)}</td><td class="n">${r[3] == null ? '<span class="badge warn">待公告</span>' : `<b>${fmt(r[3], 3)}</b> 元`}</td><td class="num">${r[2] ? date(r[2]) : '<span class="faint">未列</span>'}</td><td class="n">${r[5] == null ? '—' : fmt(r[5]) + '%'}</td><td>${esc(r[6])}</td><td>${G.star(r[0])}</td></tr>`).join('')}</table></div>`
        : `<div class="empty"><b>${only ? '自選的 ETF 目前沒有已公告的除息' : '目前沒有已公告的未來除息'}</b>${only ? '切到「全部」看整個市場，或到「未來月份推估」看歷史上通常幾月除息。' : ''}</div>`}</section>
      ${G.src('只列<b>已公告</b>的除息。來源：上市 ETF 為證交所「ETF 收益分配」公告、上櫃 ETF 為櫃買中心 ETF InfoHub 收益分配；日期已公告但金額還沒出來的標「待公告」。配息占股價比＝配息金額 ÷ ' + date(C.date) + ' 收盤價。配息可能含收益平準金或本金。')}`;
    scopeWire(); return;
  }
  if (tab === 'proj') {
    const by = {}; C.proj.filter(r => !only || w.has(r[0])).forEach(r => { (by[r[1]] = by[r[1]] || []).push(r); });
    const yms = Object.keys(by).sort().slice(0, 12);
    box.innerHTML = tabs + `<div class="note warn" style="margin-bottom:12px"><b>這一頁是推估，不是公告。</b>做法：某檔去年同一個月有除息，就推估明年同月可能再除息，金額欄是去年同月的實際配息，只供對照。實際是否配、配多少、哪一天，以投信公告為準；已公告的不會出現在這裡，請看「已公告除息」。</div>
      ${yms.length ? `<div class="mgrid">${yms.map(ym => `<div class="mbox"><h3><span>${G.ym(ym)}（推估）</span><span class="mut num">${by[ym].length} 檔</span></h3><div class="chips">${by[ym].slice(0, only ? 999 : 400).map(r => `<a class="chip" href="#/etf/d/${r[0]}" title="依 ${date(r[2])} 除息推估">${r[0]} ${esc(G.nameOf(r[0]))} <span class="mut num">去年 ${fmt(r[3], 3)}</span></a>`).join('')}</div></div>`).join('')}</div>`
        : `<div class="empty"><b>${only ? '自選的 ETF 沒有可推估的月份' : '沒有可推估的資料'}</b>需要近 12 個月內有實際除息紀錄。</div>`}
      ${G.src('依歷史月份推估：取每檔近 12 個月實際除息的月份，平移一年。改過配息頻率、剛成立或停止配息的 ETF 會不準。')}`;
    scopeWire(); return;
  }
  if (tab === 'fill') {
    const code = (arg && G.isETF(arg.toUpperCase()) ? arg.toUpperCase() : G.ls.get('fillcode', '0056'));
    G.acHandlers.fill = etfOnly(c => { G.ls.set('fillcode', c); G.go('#/etf/cal/fill/' + c); }, '#fill-msg');
    if (!G.isETF(code)) { box.innerHTML = tabs + '<div class="empty"><b>請選一檔 ETF</b></div>'; return; }
    G.ls.set('fillcode', code);
    const d = await G.load('etf/' + code + '.json'), f = d.fill, done = f.filter(x => x[3] != null), avg = done.length ? G.sum(done.map(x => x[3])) / done.length : null;
    box.innerHTML = tabs + `<section class="card"><div class="tools"><div class="ac" style="flex:1;min-width:200px;max-width:340px"><input class="codein" data-pick="fill" placeholder="換一檔：輸入 ETF 代號或名稱"></div>
        <div class="small mut">常看：${['0056', '00878', '00919', '0050', '00929'].filter(c => G.isETF(c)).map(c => `<a href="#/etf/cal/fill/${c}">${c}</a>`).join('　')}</div></div><div class="small up" id="fill-msg" style="margin-top:6px"></div></section>
      <section class="card" style="margin-top:14px"><h2><span>${en(code)} 填息紀錄</span><span class="small mut">${f.length} 次除息</span></h2>
      ${f.length ? `<div class="stats" style="margin-bottom:10px">${stat('已填息', `${done.length} / ${f.length} 次`)}${stat('平均填息天數', avg == null ? '—' : fmt(avg, 1) + ' 個交易日')}${stat('最快／最慢', done.length ? `${Math.min(...done.map(x => x[3]))}／${Math.max(...done.map(x => x[3]))} 日` : '—')}</div>
        <div class="tblwrap"><table class="t"><tr><th>除息日</th><th class="n">配息（元）</th><th class="n">除息前收盤（參考價）</th><th class="n">配息占比</th><th>填息</th></tr>
        ${f.map(x => `<tr><td class="num">${date(x[0])}</td><td class="n">${fmt(x[1], 3)}</td><td class="n">${px(x[2])}</td><td class="n">${fmt(x[1] / x[2] * 100)}%</td><td>${x[3] != null ? `<b class="num up">${x[3]}</b> 個交易日${x[3] === 1 ? '（除息當天即填息）' : ''}` : `<span class="badge warn">未填息</span> <span class="small mut">至 ${date(C.date)} 已過 ${x[4]} 個交易日</span>`}</td></tr>`).join('')}</table></div>`
        : `<div class="empty"><b>沒有可計算的填息紀錄</b>${d.divs.length ? `這檔有配息紀錄，但除息日不在本站已累積的行情區間內（${date(d.adj.from)} 起，共 ${d.adj.n} 個交易日），不硬算。` : (d.freq === '不配息' ? '這檔不配息。' : '查無配息紀錄。')}</div>`}</section>
      ${G.src(`算法：以除息前一個交易日的收盤價為參考價，從除息日起算，收盤價第一次回到（≥）參考價的那天是第幾個交易日，就是填息天數（除息當天就站回＝1）。只看收盤價，不看盤中高點；期間若有分割已先還原，不含息。到資料日還沒回到參考價的標「未填息」。行情涵蓋 ${date(d.adj.from)} 起 ${d.adj.n} 個交易日，更早的除息不列。過去的填息速度不代表未來。`)}`;
    return;
  }
  // 月現金流試算
  const P = G.ls.get('cash', []);
  G.acHandlers.cash = (c, i) => { i.value = c + ' ' + G.nameOf(c); i.dataset.code = c; };
  const lots = p => p.mode === 'amt' ? (C.cash[p.code] ? p.val / (C.cash[p.code].c * 1000) : 0) : p.val;
  const valid = P.filter(p => C.cash[p.code]);
  const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const layers = valid.map(p => months.map(m => (C.cash[p.code].m[m] || 0) * lots(p) * 1000));
  const tot = months.map((_, i) => G.sum(layers.map(l => l[i]))), year = G.sum(tot), mv = G.sum(valid.map(p => lots(p) * 1000 * C.cash[p.code].c));
  const zero = tot.filter(x => !x).length;
  box.innerHTML = tabs + `<section class="card"><h2>組合</h2><div class="tools">
      <div class="ac" style="flex:1;min-width:180px;max-width:300px"><input class="codein" id="cs-code" data-pick="cash" placeholder="ETF 代號或名稱"></div>
      <select class="sel" id="cs-mode"><option value="lots">張數</option><option value="amt">金額（元）</option></select>
      <input class="txt" id="cs-val" type="number" min="0" step="any" placeholder="數量" style="width:120px"><button class="btn primary" id="cs-add">加入</button>
      <button class="btn" id="cs-demo">載入範例：0056／00878／00919 各 10 張</button>${P.length ? '<button class="btn" id="cs-clear">清空</button>' : ''}</div>
      <div class="small up" id="cs-err" style="margin-top:6px"></div>
      ${P.length ? `<div class="tblwrap" style="margin-top:10px"><table class="t"><tr><th>ETF</th><th class="n">持有</th><th class="n">市值（元）</th><th>頻率</th><th>除息月份</th><th class="n">近 12 月每單位配息</th><th class="n">估年配息（元）</th><th></th></tr>
        ${P.map((p, i) => { const c = C.cash[p.code]; if (!c) return `<tr><td>${en(p.code)}</td><td colspan="6" class="mut">近 12 個月沒有配息紀錄，無法估算</td><td><button class="btn sm" data-del="${i}">移除</button></td></tr>`; const l = lots(p), per = G.sum(Object.values(c.m)); return `<tr><td><span style="color:${COLORS[valid.indexOf(p) % 5]}">■</span> ${en(p.code)}</td><td class="n">${fmt(l, l % 1 ? 2 : 0)} 張${p.mode === 'amt' ? `<div class="small mut">${int(p.val)} 元</div>` : ''}</td><td class="n">${int(l * 1000 * c.c)}</td><td>${esc(c.f)}</td><td class="num">${Object.keys(c.m).map(Number).sort((a, b) => a - b).join('、')} 月</td><td class="n">${fmt(per, 3)}</td><td class="n"><b>${int(per * l * 1000)}</b></td><td><button class="btn sm" data-del="${i}">移除</button></td></tr>`; }).join('')}</table></div>` : '<div class="empty" style="padding:22px"><b>還沒有組合</b>加入 ETF 和張數（或金額），或先按範例看看。</div>'}</section>
    ${valid.length ? `<div class="grid g4" style="margin-top:14px">${card('估年配息', `<div class="score-num num" style="font-size:26px">${int(year)} 元</div>`)}${card('平均每月', `<div class="score-num num" style="font-size:26px">${int(year / 12)} 元</div>`)}${card('組合殖利率（回顧）', `<div class="score-num num" style="font-size:26px">${mv ? fmt(year / mv * 100) : '—'}%</div>`)}${card('沒有配息的月份', `<div class="score-num num" style="font-size:26px">${zero} 個月</div>`)}</div>
      <section class="card" style="margin-top:14px"><h2>各月估計現金流（元，依除息月份）</h2><canvas id="cs-cv"></canvas>
        <div class="legend" style="margin-top:6px">${valid.map((p, i) => `<span><i style="background:${COLORS[i % 5]}"></i>${p.code} ${esc(G.nameOf(p.code))}</span>`).join('')}</div>
        <div class="tblwrap" style="margin-top:10px"><table class="t"><tr><th></th>${months.map(m => `<th class="n">${m} 月</th>`).join('')}</tr>
          ${valid.map((p, k) => `<tr><td><span style="color:${COLORS[k % 5]}">■</span> ${p.code}</td>${layers[k].map(x => `<td class="n">${x ? int(x) : '<span class="faint">·</span>'}</td>`).join('')}</tr>`).join('')}
          <tr><td><b>合計</b></td>${tot.map(x => `<td class="n"><b>${x ? int(x) : '0'}</b></td>`).join('')}</tr></table></div></section>` : ''}
    <div class="note warn" style="margin-top:14px"><b>這是歷史估算，不是保證。</b>算法：每檔取近 12 個月<b>實際</b>除息的月份與每單位金額 × 持有單位數，假設明年照舊。配息金額每期都會變，也可能改頻率或停配；配息可能來自收益平準金或本金。現金實際入帳在發放日，通常比除息日晚 2–5 週，表上是依除息月份歸屬。未計二代健保補充保費與所得稅。金額換張數以 ${date(C.date)} 收盤價計。</div>`;
  if (valid.length) stackBars(box.querySelector('#cs-cv'), months.map(m => m + '月'), layers, COLORS);
  const save = () => { G.ls.set('cash', P); G.st.keepScroll = window.scrollY; G.route(); };
  box.querySelector('#cs-add').addEventListener('click', () => {
    const ci = box.querySelector('#cs-code'); let code = ci.dataset.code; if (!code) { const r = G.resolve(ci.value); code = r.code; }
    const val = +box.querySelector('#cs-val').value, mode = box.querySelector('#cs-mode').value, err = box.querySelector('#cs-err');
    if (!code || !G.isETF(code)) { err.textContent = '請從清單選一檔 ETF（多個相近結果時不會替你猜）。'; return; }
    if (!(val > 0)) { err.textContent = '數量要大於 0。'; return; }
    P.push({ code, mode, val }); save();
  });
  box.querySelector('#cs-demo').addEventListener('click', () => { P.length = 0; ['0056', '00878', '00919'].filter(c => G.isETF(c)).forEach(code => P.push({ code, mode: 'lots', val: 10 })); save(); });
  box.addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (b) { P.splice(+b.dataset.del, 1); save(); } if (e.target.id === 'cs-clear') { P.length = 0; save(); } });
};

G.etfRoute = async (box, parts) => {
  if (parts[0] === 'd' && parts[1]) return detail(box, parts[1].toUpperCase());
  if (parts[0] === 'cat' && parts[1]) return cat(box, parts.slice(1).join('/'));
  if (parts[0] === 'cmp') return compare(box, parts[1]);
  if (parts[0] === 'cal') return calendar(box, parts[1], parts[2]);
  return wall(box);
};
})();
