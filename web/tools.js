/* 股海萬事通 v1.3 — 大盤風險溫度計、投資組合透視、定期定額試算 */
(() => {
const { esc, fmt, int, px, pct, sg, sgi, date, sum, clamp } = G;
const P = G.pages;
const card = (title, body, cls = '') => `<section class="card ${cls}"><h2><span>${title}</span></h2>${body}</section>`;
const stat = (l, v) => `<div class="stat"><span class="l">${l}</span><span class="v num">${v}</span></div>`;
const ND = '<span class="faint">無資料</span>';
const ZC = { '冰冷': '#2B6CB0', '偏冷': '#4C9BD6', '中性': '#7A8799', '偏熱': '#E08A2E', '過熱': '#D12D3F' };
const COLORS = ['#2B59D9', '#D12D3F', '#C98A00', '#16855A', '#7A4FD0', '#0E8FA3', '#B8507A', '#5C6A82', '#8A6D3B', '#3C8C3C'];
const yi = v => v == null ? '—' : fmt(v, Math.abs(v) >= 100 ? 0 : 1);          // 億元

/* ================= 大盤風險溫度計 ================= */
G.riskBanner = async () => {
  try {
    const r = await G.load('risk.json');
    if (r.score == null) return '';
    return `<a class="temp-banner" href="#/risk" style="--z:${ZC[r.zone]}"><span class="small mut">大盤風險溫度</span><span class="sc num">${fmt(r.score, 0)}</span><span class="zn">${r.zone}</span><span class="tx">${esc(r.text)}</span><span class="small" style="color:var(--acc)">看指標明細</span></a>`;
  } catch (e) { return ''; }
};
const say = {
  hi: v => v == null ? '' : v > -3 ? '指數就在資料區間的高點附近。位置高不等於馬上會跌，但這時進場的人成本也高。' : v > -10 ? '比高點低了一些，屬於常見的回檔幅度。' : v > -20 ? '從高點回落超過一成，市場在修正。跌多不代表便宜，也不代表到底了。' : '從高點回落超過兩成，屬於比較深的修正。跌深只說明已經跌了多少，不說明還會不會跌。',
  ma: (y, q) => y == null ? '年線需要約一年的資料才算得出來。' : `年線是過去約一年的平均成本。指數在年線${y >= 0 ? '之上' : '之下'} ${fmt(Math.abs(y), 1)}%，代表這一年進場的人平均${y >= 0 ? '有獲利' : '在虧損'}${q != null ? `；季線（約三個月）則是${q >= 0 ? '之上' : '之下'} ${fmt(Math.abs(q), 1)}%` : ''}。離均線越遠，之後拉回或反彈的幅度通常也越大。`,
  ret: (w, m) => m == null ? '' : `近一個月${m >= 0 ? '上漲' : '下跌'} ${fmt(Math.abs(m), 1)}%。短期漲跌很容易影響情緒：漲多時容易想追、跌多時容易想砍，這兩種衝動都值得先停一下。`,
  adv: (up, dn) => up == null ? '' : `上漲 ${int(up)} 家、下跌 ${int(dn)} 家。${dn > up * 2 ? '下跌家數明顯多於上漲，是普遍性的下跌，不只是少數權值股。' : up > dn * 2 ? '上漲家數明顯多於下跌，是普遍性的上漲。' : '漲跌家數差距不大，個股表現分歧。'}指數有時被少數大型股拉著走，看家數比較知道「大部分股票」的狀況。`,
  br: v => v == null ? '需要每檔個股至少 60 個交易日的資料，歷史回補完成後才算得出來。' : `每 100 檔股票約有 ${fmt(v, 0)} 檔站在自己的季線之上。${v >= 70 ? '多數股票都在漲勢中，市場偏熱。' : v <= 30 ? '多數股票都跌破季線，市場偏冷。' : '強弱各半，沒有一面倒。'}`,
  vol: v => v == null ? '' : `今天的成交金額是近 20 日平均的 ${fmt(v, 2)} 倍。${v >= 1.4 ? '量明顯放大，代表很多人同時在買賣——可能是搶進，也可能是急著賣，要搭配漲跌一起看。' : v <= 0.75 ? '量明顯縮小，觀望的人變多。' : '量能在平常水準。'}`,
  inst: (a, b) => a == null ? '' : `外資、投信、自營商近 5 日合計${a >= 0 ? '買超' : '賣超'} ${yi(Math.abs(a))} 億元${b != null ? `，近 20 日合計${b >= 0 ? '買超' : '賣超'} ${yi(Math.abs(b))} 億元` : ''}。法人資金量大，連續同方向時對指數影響明顯；但法人也會看錯，買賣超不是跟單訊號。`,
  mg: (a, b) => b == null && a == null ? '' : `融資是散戶借錢買股票的金額。近 20 日${b == null ? '資料不足' : (b >= 0 ? '增加 ' : '減少 ') + fmt(Math.abs(b), 1) + '%'}。${b != null && b > 4 ? '融資快速增加代表借錢追價的人變多，行情反轉時容易出現被迫賣出的連鎖賣壓。' : b != null && b < -4 ? '融資明顯減少，代表槓桿在退場，常見於下跌之後。' : '變化不大。'}`,
  fut: v => v == null ? '' : `外資在台指期的未平倉淨部位是${v >= 0 ? '淨多單' : '淨空單'} ${int(Math.abs(v))} 口。外資常用期貨空單替手上的股票避險，所以淨空單不等於看壞，只能當作參考。`
};
P.risk = async el => {
  const r = await G.load('risk.json');
  if (r.score == null) { el.innerHTML = `<div class="page-h"><div><h1>大盤風險溫度計</h1></div></div><div class="empty"><b>大盤資料還沒準備好</b>${esc(r.missing || '指數歷史回補中')}，下一輪更新後會出現。</div>`; return; }
  const T = r.T, O = r.O || {}, zc = ZC[r.zone], adv = r.adv || {}, a1 = adv.T || {}, a2 = adv.O || {};
  const rc = (title, big, plain, src, cls = '') => `<section class="card rcard ${cls}"><h2><span>${title}</span></h2>${big}<div class="plain">${plain}</div><div class="srcl">${src}</div></section>`;
  const pair = items => `<div class="pair">${items.map(([l, v]) => `<div class="stat"><span class="l">${l}</span><span class="v num" style="font-size:17px">${v}</span></div>`).join('')}</div>`;
  const p1 = (v, d = 1) => v == null ? ND : pct(v, d);
  const used = r.parts.filter(p => p.score != null), miss = r.parts.filter(p => p.score == null);
  const up = (a1.up || 0) + (a2.up || 0), dn = (a1.dn || 0) + (a2.dn || 0);
  const i5 = r.inst.d5, i20 = r.inst.d20, mg = r.margin;
  el.innerHTML = `<div class="page-h"><div><div class="sub">資料日 ${date(T.date)}（盤後）</div><h1>大盤風險溫度計</h1></div></div>
    <section class="card"><div class="score-ring" style="align-items:flex-end;flex-wrap:wrap"><div><div class="score-num num" style="font-size:56px;color:${zc}">${fmt(r.score, 0)}</div><div class="small mut">0 冰冷 ⟷ 100 過熱</div></div>
      <div style="flex:1;min-width:240px"><div style="font-size:19px;font-weight:800"><span style="color:#fff;background:${zc};border-radius:5px;padding:1px 10px">${r.zone}</span></div><div style="font-size:16px;margin-top:8px;line-height:1.6">${esc(r.text)}</div></div></div>
      <div class="thermo-wrap"><div class="thermo-pin" style="left:${clamp(r.score, 2, 98)}%">${fmt(r.score, 0)}</div>
        <div class="thermo">${r.zones.map(z => `<span style="background:${ZC[z[1]]}">${z[1]}</span>`).join('')}</div><div class="thermo-scale"><span>0</span><span>20</span><span>40</span><span>60</span><span>80</span><span>100</span></div></div>
      <div class="note warn" style="margin-top:12px">溫度只描述市場「現在有多熱或多冷」，<b>僅供風險參考</b>。它不預測落底或見頂，也不是買進、賣出的建議；偏冷不代表便宜，偏熱也不代表馬上會跌。${miss.length ? `目前有 ${miss.length} 項指標資料不足沒有計分（${miss.map(p => p.name.split('（')[0]).join('、')}），分數以其餘 ${r.weight_used}% 權重換算。` : ''}</div></section>
    <div class="grid g3" style="margin-top:14px">
    ${rc('加權指數與高點距離', pair([['收盤', fmt(T.close, 2)], ['當日', p1(T.chgp, 2)], ['距高點', p1(T.hi_pct)]]), say.hi(T.hi_pct), `高點 ${fmt(T.hi, 2)}（${date(T.hi_date)}）是本站資料區間 ${date(T.from)} 起的最高收盤，不一定是歷史最高。來源：證交所每日市場成交資訊。`)}
    ${rc('櫃買指數與高點距離', O.close ? pair([['收盤', fmt(O.close, 2)], ['當日', p1(O.chgp, 2)], ['距高點', p1(O.hi_pct)]]) : ND, O.close ? say.hi(O.hi_pct) + ' 櫃買以中小型股為主，波動通常比加權指數大。' : '', O.close ? `高點 ${fmt(O.hi, 2)}（${date(O.hi_date)}），資料區間 ${date(O.from)} 起。來源：櫃買中心日成交量值指數。` : '')}
    ${rc('近期漲跌', `<table class="t"><tr><th></th><th class="n">1 週</th><th class="n">1 月</th><th class="n">3 月</th><th class="n">半年</th></tr><tr><td>加權</td><td class="n">${p1(T.r5)}</td><td class="n">${p1(T.r20)}</td><td class="n">${p1(T.r60)}</td><td class="n">${p1(T.r120)}</td></tr><tr><td>櫃買</td><td class="n">${p1(O.r5)}</td><td class="n">${p1(O.r20)}</td><td class="n">${p1(O.r60)}</td><td class="n">${p1(O.r120)}</td></tr></table>`, say.ret(T.r5, T.r20), '以交易日計：1 週＝5 日、1 月＝20 日、3 月＝60 日、半年＝120 日。指數本身不含息。')}
    ${rc('距均線（月／季／半年／年線）', `<table class="t"><tr><th></th><th class="n">月線</th><th class="n">季線</th><th class="n">半年線</th><th class="n">年線</th></tr><tr><td>加權</td><td class="n">${p1(T.ma20)}</td><td class="n">${p1(T.ma60)}</td><td class="n">${p1(T.ma120)}</td><td class="n">${p1(T.ma240)}</td></tr><tr><td>櫃買</td><td class="n">${p1(O.ma20)}</td><td class="n">${p1(O.ma60)}</td><td class="n">${p1(O.ma120)}</td><td class="n">${p1(O.ma240)}</td></tr></table>`, say.ma(T.ma240, T.ma60), '月線＝20 日、季線＝60 日、半年線＝120 日、年線＝240 日收盤均值。正數＝指數在均線之上。', 'span2')}
    ${rc('上漲／下跌與漲跌停家數', a1.up != null || a2.up != null ? `<table class="t"><tr><th></th><th class="n">上漲</th><th class="n">漲停</th><th class="n">下跌</th><th class="n">跌停</th><th class="n">持平</th></tr>${a1.up != null ? `<tr><td>上市</td><td class="n up">${int(a1.up)}</td><td class="n">${int(a1.upl)}</td><td class="n dn">${int(a1.dn)}</td><td class="n">${int(a1.dnl)}</td><td class="n">${int(a1.flat)}</td></tr>` : ''}${a2.up != null ? `<tr><td>上櫃</td><td class="n up">${int(a2.up)}</td><td class="n">${int(a2.upl)}</td><td class="n dn">${int(a2.dn)}</td><td class="n">${int(a2.dnl)}</td><td class="n">${int(a2.flat)}</td></tr>` : ''}</table>` : ND, say.adv(up || null, dn), '上市為股票（不含 ETF、權證）。來源：證交所每日收盤行情「漲跌證券數」、櫃買「上櫃股票當日彙總資訊」。')}
    ${rc('站上季線的股票比例', `<div class="big num">${r.breadth.pct == null ? ND : fmt(r.breadth.pct, 1) + '%'}</div>${r.breadth.n ? `<div class="small mut">${int(r.breadth.above)} / ${int(r.breadth.n)} 檔</div>` : ''}`, say.br(r.breadth.pct), '本站以每檔個股的含息還原收盤價與自己的 60 日均線比較後統計（不含 ETF）。')}
    ${rc('成交金額對 20 日均量比', pair([['上市今日', T.val ? yi(T.val / 1e8) + ' 億' : ND], ['20 日均', T.val20 ? yi(T.val20 / 1e8) + ' 億' : ND], ['倍數', T.volr == null ? ND : fmt(T.volr, 2) + ' 倍']]), say.vol(T.volr), '來源：證交所每日市場成交資訊（上市總成交金額）。')}
    ${rc('三大法人買賣超（上市＋上櫃，億元）', i5.n ? `<table class="t"><tr><th></th><th class="n">近 5 日</th><th class="n">近 20 日</th></tr>${[['外資', 'f'], ['投信', 't'], ['自營商', 'd'], ['合計', 'tot']].map(([t, k]) => `<tr><td>${k === 'tot' ? '<b>合計</b>' : t}</td><td class="n">${sg(i5[k], 1)}</td><td class="n">${i20.n >= 18 ? sg(i20[k], 1) : `<span class="faint">僅 ${i20.n} 日</span>`}</td></tr>`).join('')}</table>` : ND, say.inst(i5.n ? i5.tot : null, i20.n >= 18 ? i20.tot : null), `實際涵蓋 ${i5.n}／${i20.n} 個交易日。來源：證交所、櫃買「三大法人買賣金額」統計表。`)}
    ${rc('融資餘額變化', pair([['融資餘額', mg.amt == null ? ND : yi(mg.amt) + ' 億'], ['近 5 日', p1(mg.c5, 2)], ['近 20 日', mg.c20 == null ? `<span class="faint">僅 ${mg.n} 日</span>` : pct(mg.c20, 2)], ['融資維持率', ND]]), say.mg(mg.c5, mg.c20), `資料日 ${date(mg.date)}（融資融券晚間才公布，可能比行情晚一天）。上市＋上櫃融資金額合計。大盤融資維持率沒有免費、可機讀的官方來源，標「無資料」，不自行估算。來源：證交所、櫃買信用交易統計。`)}
    ${rc('外資台指期淨部位', r.fut ? `<div class="big num ${G.cls(r.fut.net)}">${r.fut.net > 0 ? '+' : ''}${int(r.fut.net)} 口</div>${r.fut.prev != null ? `<div class="small mut">前一日 ${int(r.fut.prev)} 口，變化 ${sgi(r.fut.net - r.fut.prev)}</div>` : ''}` : ND, r.fut ? say.fut(r.fut.net) : '期交所資料暫時取不到。', r.fut ? `資料日 ${date(r.fut.date)}。這一項只供參考，<b>不計入溫度分數</b>。來源：期交所 OpenAPI「三大法人－區分各期貨契約」。` : '')}
    </div>
    <section class="card" style="margin-top:14px"><h2>溫度走勢（近 1 年）</h2><div class="chart-info" id="rk-info"></div><canvas id="rk-cv"></canvas>
      <div class="legend" style="margin-top:6px"><span><i style="background:${G.C.mut}"></i>價量子分數（可回算）</span><span><i style="background:${G.C.acc}"></i>完整溫度${r.hist_full_from ? '（' + date(r.hist_full_from) + ' 起）' : '（累積中）'}</span></div>
      <div class="small mut" style="margin-top:6px">指數與成交量可以往回算，所以灰線是只用「距年線、距季線、距高點、1 月與 3 月漲跌、量比」六項算出的子分數，涵蓋近 1 年。藍線是含家數、站上季線比例、法人、融資的完整溫度；這幾項官方只給當日資料，本站從 ${r.hist_full_from ? date(r.hist_full_from) : '建置日'} 起逐日累積，更早的不補。最右端就是目前位置。</div></section>
    <section class="card" style="margin-top:14px"><h2>分數怎麼算（全部公開）</h2>
      <div class="tblwrap"><table class="t"><tr><th>指標</th><th class="n">權重</th><th class="n">目前數值</th><th class="n">0 分</th><th class="n">100 分</th><th class="n">得分</th><th class="n">貢獻</th></tr>
      ${r.parts.map(p => `<tr><td style="white-space:normal">${p.name}</td><td class="n">${p.w}%</td><td class="n">${p.val == null ? '<span class="faint">資料不足</span>' : fmt(p.val, 2) + p.unit}</td><td class="n">≤ ${p.lo}${p.unit}</td><td class="n">≥ ${p.hi}${p.unit}</td><td class="n">${p.score == null ? '—' : fmt(p.score, 1)}</td><td class="n">${p.score == null ? '—' : fmt(p.score * p.w / r.weight_used, 1)}</td></tr>`).join('')}
      <tr><td><b>溫度</b></td><td class="n">${r.weight_used}%</td><td></td><td></td><td></td><td></td><td class="n"><b>${fmt(r.score, 1)}</b></td></tr></table></div>
      <div class="small" style="margin-top:8px;line-height:1.8">每項指標把目前數值在「0 分」到「100 分」兩個門檻之間線性換算（超出就封頂），再依權重加權平均；資料不足的指標不計，其餘權重等比例放大。分區：0–20 冰冷、20–40 偏冷、40–60 中性、60–80 偏熱、80–100 過熱。門檻是固定的經驗值，不是從歷史資料最佳化出來的，也沒有預測能力。</div></section>
    <section class="card" style="margin-top:14px"><h2>新手容易踩的五個坑</h2><div class="pit">
      <div><b>追高</b>看到大漲才想買很自然，因為那時候消息最多、最有信心。只是漲多之後買進，成本也墊高了，回檔時比較難抱得住。可以先想好：如果買進後跌一成，我打算怎麼辦？</div>
      <div><b>融資槓桿</b>借錢買股票，賺的時候放大，賠的時候也放大，而且跌到一定程度會被強制賣出，沒有等它漲回來的機會。還不熟悉波動之前，用自己的閒錢比較安心。</div>
      <div><b>單壓一檔</b>把大部分資金放在同一檔，再好的公司也可能遇到意外。分散不是為了賺更多，是為了看錯時不會傷太重。可以到「投資組合」看看自己實際集中在哪裡。</div>
      <div><b>配息不等於賺錢</b>領到配息的同時股價會等額下修（除息），要等股價漲回來（填息）才算真的賺到。殖利率高有時只是股價跌很多。看報酬請看「含息報酬」，不要只看配息。</div>
      <div><b>跌深不等於便宜</b>從高點跌了三成，只說明已經跌了多少，不代表不會再跌，也不代表公司價值打七折。便不便宜要看獲利與前景，不是看跌幅。</div></div></section>
    ${G.src(`資料日 ${date(T.date)}（盤後）。來源：證交所（加權指數、成交金額、漲跌家數、三大法人買賣金額、信用交易統計）、櫃買中心（櫃買指數、上櫃彙總、法人、融資）、期交所 OpenAPI。${G.DISCLAIM}`)}`;
  const H = r.hist;
  G.plot(document.getElementById('rk-cv'), H.map(h => date(h[0]).slice(2)), [{ h: 220, series: [{ type: 'line', data: H.map(h => h[1]), color: G.C.mut, width: 1.4 }, { type: 'line', data: H.map(h => h[2]), color: G.C.acc, width: 2.2 }], fmt: v => v.toFixed(0) }],
    { onHover: i => { const e2 = document.getElementById('rk-info'); if (e2) e2.innerHTML = `<b class="num">${date(H[i][0])}</b><span>價量子分數 <b class="num">${H[i][1] == null ? '—' : fmt(H[i][1], 1)}</b></span><span>完整溫度 <b class="num">${H[i][2] == null ? '—' : fmt(H[i][2], 1)}</b></span>`; } });
};

/* ================= 投資組合透視（X-Ray） ================= */
const UNDISC = '其他／未揭露（ETF 前十大以外）';
const assetType = d => { const t = d.tags['市場與類型']; return t.includes('債券型') ? '債券' : t.includes('槓桿反向') ? '槓桿／反向' : t.includes('期貨型') ? '期貨／商品' : t.includes('平衡型') ? '平衡（股債）' : t.includes('海外成分') ? '海外股票' : '台灣股票'; };
G.xray = async items => {
  const H = items.filter(p => G.row[p.code] && p.val > 0).map(p => {
    const r = G.row[p.code], shares = p.mode === 'lots' ? p.val * 1000 : p.mode === 'shares' ? p.val : p.val / r.c;
    return { ...p, r, shares, mv: shares * r.c, etf: !!r.etf };
  });
  const total = sum(H.map(h => h.mv));
  await Promise.all(H.map(async h => { h.w = total ? h.mv / total * 100 : 0; if (h.etf) h.d = await G.load('etf/' + h.code + '.json'); else h.s = (await G.stock(h.code))[0]; }));
  const expo = new Map(), sect = new Map(), asset = new Map();
  const sectName = {};
  const add = (m, k, v) => { if (m === sect && k !== UNDISC) { const b = k.replace(/業$/, ''); k = sectName[b] || (sectName[b] = /業$/.test(k) || /其他|未分類/.test(k) ? k : k + '業'); } m.set(k, (m.get(k) || 0) + v); };
  const put = (key, name, code, src, w, direct) => { if (!expo.has(key)) expo.set(key, { key, name, code, direct: 0, via: 0, src: [] }); const e = expo.get(key); if (direct) e.direct += w; else e.via += w; e.src.push([src, w]); };
  let terW = 0, terCov = 0, yldW = 0, annual = 0, noTer = [], noHold = [], scaled = [];
  const months = Array.from({ length: 12 }, () => 0), layers = [];
  for (const h of H) {
    const lay = new Array(12).fill(0);
    if (h.etf) {
      const d = h.d; add(asset, assetType(d), h.w);
      let used = 0; const hs = sum(d.hold.map(x => x[3] || 0)), k = hs > 100 ? 100 / hs : 1;   // 槓桿型前十大合計可能超過 100%，等比例縮回，避免占比加總超過持有部位
      if (k < 1) scaled.push(h.code);
      for (const x of d.hold) { const w = h.w * (x[3] || 0) * k / 100; used += (x[3] || 0) * k; const dom = /^\d{4}$/.test(x[1]) && G.nm[x[1]]; put(dom ? x[1] : 'N:' + x[2], dom ? G.nameOf(x[1]) : x[2], dom ? x[1] : null, `${h.code} ${h.r.name}`, w, false); add(sect, x[4] || '其他／未分類', w); }
      if (!d.hold.length) noHold.push(h.code);
      const rest = h.w * Math.max(0, 100 - used) / 100; if (rest > 0.0001) { add(sect, UNDISC, rest); put('~rest', UNDISC, null, `${h.code} ${h.r.name}`, rest, false); }
      if (d.fee) { terW += h.w * d.fee.ter; terCov += h.w; } else noTer.push(h.code);
      if (d.yld != null) yldW += h.w * d.yld;
      for (const [m, a] of Object.entries(d.months || {})) lay[m - 1] += a * h.shares;
    } else {
      add(asset, '台灣股票', h.w); add(sect, h.r.ind, h.w); put(h.code, h.r.name, h.code, '直接持有', h.w, true);
      if (h.r.yld != null) yldW += h.w * h.r.yld;
      const dm = h.s.divm && h.s.divm.m; const got = dm && Object.keys(dm).length;
      if (got) for (const [m, a] of Object.entries(dm)) lay[m - 1] += a * h.shares;
      else if (h.r.yld) h.noMonth = true;
      h.estDiv = got ? sum(Object.values(dm)) * h.shares : (h.r.yld ? h.mv * h.r.yld / 100 : 0);
    }
    if (h.etf) h.estDiv = sum(lay);
    annual += h.estDiv || 0; lay.forEach((v, i) => { months[i] += v; }); layers.push(lay);
  }
  const rank = [...expo.values()].filter(e => e.key !== '~rest').map(e => ({ ...e, tot: e.direct + e.via })).sort((a, b) => b.tot - a.tot);
  const undisclosed = expo.get('~rest') ? expo.get('~rest').via : 0;
  const dup = rank.filter(e => e.src.length >= 2);
  const sectors = [...sect.entries()].sort((a, b) => b[1] - a[1]), assets = [...asset.entries()].sort((a, b) => b[1] - a[1]);
  const cost = H.filter(h => h.cost > 0), costMv = sum(cost.map(h => h.mv)), costAmt = sum(cost.map(h => h.cost * h.shares));
  return { H, total, rank, dup, sectors, assets, undisclosed, ter: terCov ? terW / 100 : null, terCov, noTer, noHold, scaled, yld: yldW / 100, annual, months, layers, costMv, costAmt, costN: cost.length };
};
P.pf = async el => {
  const demo = !!G.st.pfDemo;
  const saved = G.ls.get('pf', []);
  const items = demo ? [{ code: '0050', mode: 'amt', val: 500000 }, { code: '0056', mode: 'amt', val: 500000 }].filter(p => G.row[p.code]) : saved;
  G.acHandlers.pf = (c, i) => { i.value = c + ' ' + G.nameOf(c); i.dataset.code = c; };
  const X = await G.xray(items);
  const unit = { lots: '張', shares: '股', amt: '元' };
  const save = arr => { G.ls.set('pf', arr); G.st.keepScroll = window.scrollY; G.route(); };
  const top = `<div class="page-h"><div><div class="sub">個股＋ETF 一起看，${date(G.meta.date)} 盤後價</div><h1>投資組合透視</h1></div></div>
    ${demo ? `<div class="note warn" style="margin-bottom:12px"><b>現在看的是範例組合</b>（0050、0056 各 50 萬元），只是示範，<b>沒有存檔</b>，也不會動到你自己的組合${saved.length ? `（你已存 ${saved.length} 檔）` : ''}。<button class="btn sm" id="pf-back" style="margin-left:8px">回到我的組合</button></div>` : ''}
    <section class="card"><h2><span>${demo ? '範例組合' : '我的組合'}</span><span class="small mut">${demo ? '' : `已存 ${saved.length} 檔`}</span></h2>
      ${demo ? '' : `<div class="tools"><div class="ac" style="flex:1;min-width:180px;max-width:280px"><input class="codein" id="pf-code" data-pick="pf" placeholder="股號或名稱（個股、ETF）"></div>
        <select class="sel" id="pf-mode"><option value="lots">張數</option><option value="shares">股數</option><option value="amt">金額（元）</option></select>
        <input class="txt" id="pf-val" type="number" min="0" step="any" placeholder="數量" style="width:110px"><input class="txt" id="pf-cost" type="number" min="0" step="any" placeholder="平均成本（選填）" style="width:150px">
        <button class="btn primary" id="pf-add">加入</button></div><div class="small up" id="pf-err" style="margin-top:6px"></div>
        <div class="tools" style="margin-top:8px"><button class="btn sm" id="pf-watch">從自選匯入（${G.watch.list().length}）</button><button class="btn sm" id="pf-demo">看範例組合（0050＋0056 各半）</button>${saved.length ? '<button class="btn sm" id="pf-clear">清除全部</button>' : ''}</div>`}
      <div class="small mut" style="margin-top:8px">組合只存在這個 app 在你這台裝置的瀏覽器裡，不會上傳，重開還在；按「清除全部」或清除瀏覽器資料就會刪掉。</div></section>`;
  if (!X.H.length) { el.innerHTML = top + `<div class="empty"><b>還沒有持股</b>輸入代號或名稱、張數（或股數、金額）加入；也可以從自選匯入，或先看範例。${items.some(p => !(p.val > 0)) ? '<br>已匯入但還沒填數量的標的，請重新加入並填數量。' : ''}</div>`; wire(); return; }
  const pl = X.costN ? X.costMv - X.costAmt : null;
  const warn = [];
  X.rank.slice(0, 3).forEach(e => { if (e.tot >= 30) warn.push(`<b>${esc(e.name)}</b> 的實際曝險約占組合 ${fmt(e.tot, 1)}%（直接 ${fmt(e.direct, 1)}%＋經由 ETF ${fmt(e.via, 1)}%）。也就是說，這一家公司漲跌 10%，整個組合大約跟著動 ${fmt(e.tot / 10, 1)}%。`); else if (e.tot >= 20) warn.push(`<b>${esc(e.name)}</b> 的實際曝險約 ${fmt(e.tot, 1)}%，是組合裡最大的單一公司。`); });
  X.sectors.filter(s => s[0] !== UNDISC).slice(0, 2).forEach(s => { if (s[1] >= 40) warn.push(`<b>${esc(s[0])}</b> 占組合約 ${fmt(s[1], 1)}%。同一個產業的股票常常一起漲跌，產業逆風時分散效果有限。`); });
  if (X.H.length === 1) warn.push('組合只有一檔標的。');
  if (X.undisclosed >= 40) warn.push(`組合有 ${fmt(X.undisclosed, 1)}% 落在 ETF 前十大以外、看不到明細，實際的個股與產業集中度可能比這裡算的更高。`);
  const bar = (name, w, color, extra = '') => `<div class="hbar"><span class="nm" title="${esc(name)}">${esc(name)}</span><span class="tr"><i style="width:${clamp(w, 0, 100)}%;background:${color}"></i></span><span class="num" style="text-align:right">${fmt(w, 1)}%${extra}</span></div>`;
  el.innerHTML = top + `
    <section class="card" style="margin-top:14px"><div class="tblwrap"><table class="t"><tr><th>標的</th><th class="n">持有</th><th class="n">現價</th><th class="n">市值（元）</th><th class="n">權重</th><th class="n">平均成本</th><th class="n">未實現損益</th><th class="n">報酬率</th>${demo ? '' : '<th></th>'}</tr>
      ${X.H.map(h => { const i = saved.indexOf(saved.find(p => p.code === h.code && p.val === h.val && p.mode === h.mode)); const hasC = h.cost > 0, g = hasC ? (h.r.c - h.cost) * h.shares : null; return `<tr><td><a href="${h.etf ? '#/etf/d/' + h.code : G.href('ov', h.code)}"><b class="num">${h.code}</b> ${esc(h.r.name)}</a> ${G.badge(h.r.m, h.etf)}</td>
        <td class="n">${demo ? `${int(h.val)} ${unit[h.mode]}` : `<input class="cell-in" data-i="${i}" data-k="val" type="number" min="0" step="any" value="${h.val}"> ${unit[h.mode]}`}${h.mode !== 'shares' ? `<div class="small mut">≈ ${fmt(h.shares, 0)} 股</div>` : ''}</td>
        <td class="n">${px(h.r.c)}</td><td class="n">${int(h.mv)}</td><td class="n"><b>${fmt(h.w, 1)}%</b></td>
        <td class="n">${demo ? '—' : `<input class="cell-in" data-i="${i}" data-k="cost" type="number" min="0" step="any" value="${h.cost || ''}" placeholder="選填">`}</td>
        <td class="n">${g == null ? '—' : sgi(g)}</td><td class="n">${hasC ? pct((h.r.c / h.cost - 1) * 100) : '—'}</td>${demo ? '' : `<td><button class="btn sm" data-del="${i}">移除</button></td>`}</tr>`; }).join('')}</table></div></section>
    <div class="grid g4" style="margin-top:14px">${card('總市值', `<div class="score-num num" style="font-size:26px">${int(X.total)} 元</div><div class="small mut">${X.H.length} 檔</div>`)}
      ${card('未實現損益', pl == null ? '<div class="mut small">填了平均成本才會計算</div>' : `<div class="score-num num ${G.cls(pl)}" style="font-size:26px">${pl > 0 ? '+' : ''}${int(pl)} 元</div><div class="small">報酬率 ${pct((X.costMv / X.costAmt - 1) * 100)}${X.costN < X.H.length ? `<span class="mut">（只含有填成本的 ${X.costN} 檔）</span>` : ''}</div>`)}
      ${card('加權費用率／殖利率', `<div class="num" style="font-size:19px;font-weight:700">${X.ter == null ? '—' : fmt(X.ter, 2) + '%'}／${fmt(X.yld, 2)}%</div><div class="small mut">費用率＝各 ETF 年度總費用率 × 權重（個股為 0）${X.noTer.length ? `；${X.noTer.join('、')} 無費用率資料，未計入` : ''}</div>`)}
      ${card('預估年配息', `<div class="score-num num" style="font-size:26px">${int(X.annual)} 元</div><div class="small mut">平均每月 ${int(X.annual / 12)} 元（歷史估算）</div>`)}</div>
    <div class="grid g2" style="margin-top:14px">
    ${card('各持股權重', X.H.slice().sort((a, b) => b.w - a.w).map((h, i) => bar(`${h.code} ${h.r.name}`, h.w, COLORS[i % COLORS.length])).join(''))}
    ${card('資產類型分布', X.assets.map((a, i) => bar(a[0], a[1], COLORS[i % COLORS.length])).join('') + '<div class="small mut" style="margin-top:6px">ETF 依官方類別與名稱歸類（債券、槓桿反向、期貨商品、平衡、海外股票、台灣股票）；個股算台灣股票。</div>')}
    ${card('穿透後：實際單一個股曝險排行', `<div class="tblwrap"><table class="t"><tr><th>公司</th><th class="n">直接持有</th><th class="n">經由 ETF</th><th class="n">合計占組合</th></tr>${X.rank.slice(0, 15).map(e => `<tr><td>${e.code ? `<a href="${G.href('ov', e.code)}"><b class="num">${e.code}</b> ${esc(e.name)}</a>` : esc(e.name)}</td><td class="n">${e.direct ? fmt(e.direct, 2) + '%' : '—'}</td><td class="n">${e.via ? fmt(e.via, 2) + '%' : '—'}</td><td class="n"><b>${fmt(e.tot, 2)}%</b></td></tr>`).join('')}
      ${X.undisclosed ? `<tr><td class="mut">${UNDISC}</td><td class="n">—</td><td class="n">${fmt(X.undisclosed, 2)}%</td><td class="n">${fmt(X.undisclosed, 2)}%</td></tr>` : ''}</table></div>
      <div class="note" style="margin-top:8px"><b>以前十大估算</b>：每檔 ETF 只拆到公會月報的前十大持股，前十大以外的部分看不到明細，全部歸在「其他／未揭露」。所以排行裡的數字是<b>下限</b>，實際曝險只會更高、不會更低。${X.noHold.length ? `${X.noHold.join('、')} 沒有前十大資料，整檔歸未揭露。` : ''}${X.scaled.length ? `${X.scaled.join('、')} 的前十大合計超過 100%（槓桿或期貨部位），已等比例縮到 100% 再攤入。` : ''}</div>`, 'span2')}
    ${card('穿透後：產業分布', X.sectors.slice(0, 14).map((s, i) => bar(s[0], s[1], s[0] === UNDISC ? '#B9C2D3' : COLORS[i % COLORS.length])).join('') + '<div class="small mut" style="margin-top:6px">個股用官方產業別；ETF 用前十大成分的產業別，其餘歸未揭露。</div>')}
    ${card('重複持股與集中度提醒', `${X.dup.length ? `<div class="small mut" style="margin-bottom:4px">同一家公司從兩個以上來源持有：</div>${X.dup.slice(0, 12).map(e => `<div style="padding:6px 0;border-bottom:1px solid var(--soft)"><b>${e.code ? e.code + ' ' : ''}${esc(e.name)}</b>　合計 <b class="num">${fmt(e.tot, 2)}%</b><div class="small mut">${e.src.map(s => `${esc(s[0])} ${fmt(s[1], 2)}%`).join('　＋　')}</div></div>`).join('')}` : '<div class="mut small">沒有重複持股（以 ETF 前十大比對）。</div>'}
      <div style="margin-top:10px">${warn.length ? warn.map(w => `<div style="padding:5px 0"><span class="badge warn">留意</span> ${w}</div>`).join('') : '<div class="mut small">單一個股都低於 20%、單一產業低於 40%，沒有觸發集中度提醒。</div>'}</div>
      <div class="small mut" style="margin-top:8px">提醒門檻：單一公司實際曝險 ≥ 20% 提示、≥ 30% 加強提示；單一產業 ≥ 40%。這只是把數字攤開來看，不是要你買或賣什麼。</div>`)}
    ${card('預估月現金流分布（元，依除息月份）', `<canvas id="pf-cv"></canvas><div class="legend" style="margin-top:6px">${X.H.map((h, i) => `<span><i style="background:${COLORS[i % COLORS.length]}"></i>${h.code}</span>`).join('')}</div>
      <div class="small mut" style="margin-top:6px">ETF 用近 12 個月實際配息的月份與金額；個股用官方除權息表中近 12 個月純現金股利${X.H.some(h => h.noMonth) ? `（${X.H.filter(h => h.noMonth).map(h => h.code).join('、')} 查不到月份，只計入年配息估算、沒有畫進圖裡）` : ''}。歷史估算，不是保證；未計稅與補充保費。</div>`, 'span2')}
    </div>${G.src(`價格為 ${date(G.meta.date)} 收盤。ETF 前十大來自投信投顧公會月報、費用率為公會年度資料、殖利率為近 12 個月已除息配息 ÷ 收盤價；個股殖利率為證交所／櫃買公布值。${G.DISCLAIM}`)}`;
  G.stackBars(document.getElementById('pf-cv'), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(m => m + '月'), X.layers, COLORS);
  wire();
  function wire() {
    const q = s => el.querySelector(s);
    if (q('#pf-back')) q('#pf-back').addEventListener('click', () => { G.st.pfDemo = false; G.route(); });
    if (q('#pf-demo')) q('#pf-demo').addEventListener('click', () => { G.st.pfDemo = true; G.route(); });
    if (q('#pf-clear')) q('#pf-clear').addEventListener('click', () => { if (confirm('確定清除整個組合？這個動作無法復原。')) save([]); });
    if (q('#pf-watch')) q('#pf-watch').addEventListener('click', () => { const have = new Set(saved.map(p => p.code)); const add2 = G.watch.list().filter(c => G.row[c] && !have.has(c)).map(code => ({ code, mode: 'lots', val: 1 })); if (!add2.length) { q('#pf-err').textContent = G.watch.list().length ? '自選裡的標的都已經在組合裡了。' : '自選是空的，先在個股或 ETF 旁點 ☆。'; return; } save(saved.concat(add2)); });
    if (q('#pf-add')) q('#pf-add').addEventListener('click', () => {
      const ci = q('#pf-code'); let code = ci.dataset.code; if (!code) code = G.resolve(ci.value).code;
      const val = +q('#pf-val').value, cost = +q('#pf-cost').value, mode = q('#pf-mode').value, err = q('#pf-err');
      if (!code || !G.row[code]) { err.textContent = '請從清單選一檔標的（找不到或有多個相近結果時不會替你猜）。'; return; }
      if (!(val > 0)) { err.textContent = '數量要大於 0。'; return; }
      const it = { code, mode, val }; if (cost > 0) it.cost = cost; save(saved.concat(it));
    });
    el.addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (b) { saved.splice(+b.dataset.del, 1); save(saved); } });
    el.addEventListener('change', e => { const t = e.target.closest('.cell-in'); if (!t) return; const it = saved[+t.dataset.i]; if (!it) return; const v = +t.value; if (t.dataset.k === 'val') { if (!(v > 0)) { t.value = it.val; return; } it.val = v; } else { if (v > 0) it.cost = v; else delete it.cost; } save(saved); });
  }
};

/* ================= 定期定額試算 ================= */
const irr = flows => {            // flows: [[月序, 金額]]，回傳月報酬率；用二分法
  const f = r => flows.reduce((s, [t, a]) => s + a / Math.pow(1 + r, t), 0);
  let lo = -0.99, hi = 1;
  if (f(lo) * f(hi) > 0) return null;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (f(lo) * f(m) <= 0) hi = m; else lo = m; }
  return (lo + hi) / 2;
};
G.dcaSim = (L, o) => {
  // L = {d, c（含息還原收盤）, ev}；o = {amt, start 'YYYYMMDD', day, drip, fee(%)}
  const { d, c, ev } = L, n = d.length;
  // 不再投入模式要用「只還原分割、不含息」的價格，另把現金配息記成現金
  const cashEv = new Map(ev.filter(e => e.cash).map(e => [e.i, e.f]));
  const p = c.slice();
  if (!o.drip) { let k = 1; for (let i = n - 1; i >= 0; i--) { p[i] = c[i] / k; if (cashEv.has(i)) k *= cashEv.get(i); } }
  let i0 = d.findIndex(x => x >= o.start); if (i0 < 0) return null;
  // 先排出扣款日：每月第一個「日期 ≥ 扣款日」的交易日；選 N 年就取最後 N×12 次
  const sched = []; { let lm = ''; for (let i = i0; i < n; i++) { const ym = d[i].slice(0, 6); if (ym !== lm && +d[i].slice(6) >= o.day) { lm = ym; sched.push(i); } } }
  if (!sched.length) return null;
  if (o.maxBuys && sched.length > o.maxBuys) sched.splice(0, sched.length - o.maxBuys);
  const buySet = new Set(sched), shortened = o.maxBuys ? sched.length < o.maxBuys : d[0] > o.start;
  i0 = sched[0];
  let shares = 0, cash = 0, invested = 0, peakU = 0, mddU = 0, worstPaper = 0, worstPaperD = null, lumpShares = 0;
  const dates = [], val = [], inv = [], flows = [], years = {}, buys = [];
  const feeK = 1 - (o.fee || 0) / 100;
  for (let i = i0; i < n; i++) {
    if (!o.drip && cashEv.has(i) && i > 0) cash += shares * p[i - 1] * (1 - cashEv.get(i));
    if (buySet.has(i)) {
      shares += o.amt * feeK / p[i]; invested += o.amt; buys.push(i);
      flows.push([buys.length - 1, -o.amt]);
      const y = d[i].slice(0, 4); years[y] = years[y] || { put: 0 }; years[y].put += o.amt;
    }
    if (!invested) continue;
    const v = shares * p[i] + cash;
    dates.push(d[i]); val.push(v); inv.push(invested);
    const paper = (v / invested - 1) * 100; if (paper < worstPaper) { worstPaper = paper; worstPaperD = d[i]; }
    const y = d[i].slice(0, 4); years[y] = years[y] || { put: 0 }; years[y].endVal = v; years[y].endInv = invested; years[y].lastI = i; if (years[y].firstI == null) years[y].firstI = i;
  }
  if (!buys.length) return null;
  const b0 = buys[0];
  for (let i = b0; i < n; i++) { peakU = Math.max(peakU, c[i]); mddU = Math.min(mddU, (c[i] / peakU - 1) * 100); }
  const fin = val[val.length - 1];
  flows.push([buys.length - 1 + Math.max(0, (n - 1 - buys[buys.length - 1]) / 21), fin]);
  const mr = buys.length >= 12 ? irr(flows) : null, ann = mr == null ? null : (Math.pow(1 + mr, 12) - 1) * 100;   // 不足 12 次扣款不年化，避免把短期漲跌放大
  // 一次投入對照：把同樣的總金額在第一個扣款日全部買進（同樣的配息設定）
  lumpShares = invested * feeK / p[b0]; let lumpCash = 0;
  if (!o.drip) for (let i = b0 + 1; i < n; i++) if (cashEv.has(i)) lumpCash += lumpShares * p[i - 1] * (1 - cashEv.get(i));
  const lump = lumpShares * p[n - 1] + lumpCash, yrsSpan = (n - 1 - b0) / 250;
  const ylist = Object.keys(years).sort().map(y => { const Y = years[y], prev = Y.firstI > 0 ? c[Math.max(b0, Y.firstI - 1)] : c[Y.firstI]; return { y, put: Y.put, inv: Y.endInv, val: Y.endVal, paper: (Y.endVal / Y.endInv - 1) * 100, under: (c[Y.lastI] / prev - 1) * 100, partial: y === d[b0].slice(0, 4) || y === d[n - 1].slice(0, 4) }; });
  const worstY = ylist.slice().sort((a, b) => a.under - b.under)[0];
  return { actual: d[b0], shortened, wantStart: o.start, dates, val, inv, invested, fin, ret: (fin / invested - 1) * 100, ann, mdd: mddU, worstPaper, worstPaperD, n: buys.length, years: ylist, worstY,
    lump, lumpRet: (lump / invested - 1) * 100, lumpAnn: yrsSpan >= 0.95 ? (Math.pow(lump / invested, 1 / yrsSpan) - 1) * 100 : null, firstData: d[0] };
};
P.dca = async el => {
  const st = Object.assign({ codes: ['0050'], amt: 10000, yrs: 5, custom: '', day: 6, drip: true, fee: 0.1425 }, G.ls.get('dca', {}));
  st.codes = st.codes.filter(c => G.row[c]).slice(0, 3);
  const save = () => { G.ls.set('dca', st); G.st.keepScroll = window.scrollY; G.route(); };
  G.acHandlers.dca = c => { const msg = el.querySelector('#dca-msg'); if (st.codes.includes(c)) { msg.textContent = '這檔已經在清單裡。'; return; } if (st.codes.length >= 3) { msg.textContent = '最多 3 檔，請先移除一檔。'; return; } st.codes.push(c); save(); };
  const latest = G.meta.date, ld = new Date(+latest.slice(0, 4), +latest.slice(4, 6) - 1, +latest.slice(6));
  let start;
  if (st.yrs === 'c' && /^\d{4}-\d{2}$/.test(st.custom)) start = st.custom.replace('-', '') + '01';
  else { const y = st.yrs === 'c' ? 5 : st.yrs; const s2 = new Date(ld.getFullYear() - y, ld.getMonth(), ld.getDate() + 1); start = `${s2.getFullYear()}${String(s2.getMonth() + 1).padStart(2, '0')}${String(s2.getDate()).padStart(2, '0')}`; }
  const head = `<div class="page-h"><div><div class="sub">用歷史含息還原價格逐月模擬，資料日 ${date(latest)}</div><h1>定期定額試算</h1></div></div>
    <section class="card"><div class="tools"><div class="ac" style="flex:1;min-width:200px;max-width:320px"><input class="codein" data-pick="dca" placeholder="加入 ETF 或個股（代號或名稱），最多 3 檔"></div>
      <div class="sel-chips">${st.codes.map((c, i) => `<span class="sel-chip" style="background:${COLORS[i]}">${c} ${esc(G.nameOf(c))}<button data-rm="${c}" aria-label="移除 ${c}">×</button></span>`).join('')}</div></div>
      <div class="small up" id="dca-msg" style="margin-top:6px"></div>
      <div class="tools" style="margin-top:10px">
        <label class="chk">每月金額<input class="txt" id="d-amt" type="number" min="100" step="100" value="${st.amt}" style="width:110px">元</label>
        <span class="seg" id="d-yrs">${[[1, '1 年'], [3, '3 年'], [5, '5 年'], [10, '10 年'], ['c', '自訂']].map(([v, t]) => `<button data-y="${v}" class="${String(st.yrs) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</span>
        ${st.yrs === 'c' ? `<label class="chk">起始年月<input class="txt" id="d-custom" type="month" value="${esc(st.custom)}" max="${latest.slice(0, 4)}-${latest.slice(4, 6)}" style="width:150px"></label>` : ''}
        <label class="chk">每月扣款日<select class="sel" id="d-day">${Array.from({ length: 28 }, (_, i) => `<option ${st.day === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
        <label class="chk"><input type="checkbox" id="d-drip" ${st.drip ? 'checked' : ''}>配息再投入</label>
        <label class="chk">手續費率<input class="txt" id="d-fee" type="number" min="0" max="3" step="0.0001" value="${st.fee}" style="width:96px">%（選填）</label></div>
      <div class="small mut" style="margin-top:8px">常用：<a href="#" data-preset="0050">0050</a>　<a href="#" data-preset="0050,0056">0050 vs 0056</a>　<a href="#" data-preset="0050,006208,00878">0050／006208／00878</a></div></section>`;
  const wire = () => {
    el.addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { st.codes = st.codes.filter(c => c !== b.dataset.rm); save(); return; } const y = e.target.closest('#d-yrs button'); if (y) { st.yrs = y.dataset.y === 'c' ? 'c' : +y.dataset.y; save(); return; } const pz = e.target.closest('[data-preset]'); if (pz) { e.preventDefault(); st.codes = pz.dataset.preset.split(',').filter(c => G.row[c]); save(); } });
    el.addEventListener('change', e => { const t = e.target; if (t.id === 'd-amt') st.amt = Math.max(100, +t.value || 10000); else if (t.id === 'd-day') st.day = +t.value; else if (t.id === 'd-drip') st.drip = t.checked; else if (t.id === 'd-fee') st.fee = clamp(+t.value || 0, 0, 3); else if (t.id === 'd-custom') st.custom = t.value; else return; save(); });
  };
  if (!st.codes.length) { el.innerHTML = head + '<div class="empty"><b>先加入 1–3 檔標的</b>輸入代號或名稱，或點上面的常用組合。</div>'; wire(); return; }
  const LS = await Promise.all(st.codes.map(c => G.long(c).catch(() => ({ d: [], c: [], ev: [] }))));
  const maxBuys = st.yrs === 'c' ? 0 : st.yrs * 12;
  const R = LS.map(L => G.dcaSim(L, { amt: st.amt, start: maxBuys ? '00000000' : start, day: st.day, drip: st.drip, fee: st.fee, maxBuys }));
  const ok = R.map((r, i) => r && r.n >= 2 ? i : -1).filter(i => i >= 0);
  const tooShort = st.codes.filter((c, i) => !(R[i] && R[i].n >= 2));
  const row = (t, f) => `<tr><td>${t}</td>${st.codes.map((c, i) => `<td>${R[i] && R[i].n >= 2 ? f(R[i], i) : '<span class="faint">資料不足</span>'}</td>`).join('')}</tr>`;
  const firstAll = LS.map(L => L.d[0]).filter(Boolean).sort()[0] || G.meta.date;
  const gapped = st.codes.filter(c => G.row[c].gaps);
  let chart = '';
  if (ok.length) chart = `<section class="card" style="margin-top:14px"><h2>成長曲線：投入本金 vs 市值</h2><div class="chart-info" id="d-info"></div><canvas id="d-cv"></canvas>
      <div class="legend" style="margin-top:6px"><span><i style="background:#8B97AB"></i>累計投入本金</span>${ok.map(i => `<span><i style="background:${COLORS[i]}"></i>${st.codes[i]} 市值</span>`).join('')}</div></section>`;
  el.innerHTML = head + `
    ${R.some(r => r && r.shortened) || tooShort.length ? `<div class="note warn" style="margin-top:12px">${st.codes.map((c, i) => R[i] && R[i].shortened && R[i].n >= 2 ? `<b>${c} ${esc(G.nameOf(c))}</b> 的價格資料從 ${date(R[i].firstData)} 開始（成立較晚，或本站歷史還在回補），不足所選期間，<b>已自動縮短，實際從 ${date(R[i].actual)} 起算</b>。` : '').join('')}${tooShort.length ? `${tooShort.join('、')} 目前可用的歷史太短（不到兩次扣款），無法試算。` : ''}不同起算日的結果不能直接比高低。</div>` : ''}
    ${gapped.length ? `<div class="note warn" style="margin-top:12px">${gapped.map(c => `<b>${c} ${esc(G.nameOf(c))}</b>`).join('、')} 的歷史價格有無法從官方資料確認的跳動（可能是減資或變更面額），含息還原在那之前可能失真，這檔的試算請保守看待，細節見該檔頁面。</div>` : ''}${G.adjWarn({}) ? `<div style="margin-top:12px">${G.adjWarn({})}</div>` : ''}
    ${ok.length ? `<section class="card" style="margin-top:14px"><h2>試算結果</h2><div class="tblwrap"><table class="t cmp"><tr><th></th>${st.codes.map((c, i) => `<th><span style="color:${COLORS[i]}">■</span> <b class="num">${c}</b><br>${esc(G.nameOf(c))}</th>`).join('')}</tr>
      ${row('實際起算日', r => `<span class="num">${date(r.actual)}</span>${r.shortened ? ' <span class="badge warn">已縮短</span>' : ''}`)}${row('扣款次數', r => `<span class="num">${r.n} 次</span>`)}
      ${row('累計投入', r => `<span class="num">${int(r.invested)} 元</span>`)}${row('期末市值', r => `<b class="num">${int(r.fin)} 元</b>`)}${row('總報酬', r => pct(r.ret, 1))}${row('年化報酬（IRR）', r => r.ann == null ? '<span class="faint">不足 1 年，不年化</span>' : pct(r.ann, 1))}
      ${row('最大回撤（標的）', r => `<span class="num dn">${fmt(r.mdd, 1)}%</span>`)}${row('最差帳面報酬', r => `<span class="num ${G.cls(r.worstPaper)}">${fmt(r.worstPaper, 1)}%</span>${r.worstPaperD ? ` <span class="small mut">${date(r.worstPaperD)}</span>` : ''}`)}${row('最差一年（標的）', r => r.worstY ? `<span class="num ${G.cls(r.worstY.under)}">${fmt(r.worstY.under, 1)}%</span> <span class="small mut">${r.worstY.y}${r.worstY.partial ? '（非完整年度）' : ''}</span>` : '—')}
      <tr class="sec"><td colspan="${st.codes.length + 1}">對照：同一筆總金額在起算日一次投入</td></tr>
      ${row('一次投入期末市值', r => `<span class="num">${int(r.lump)} 元</span>`)}${row('一次投入總報酬', r => pct(r.lumpRet, 1))}${row('一次投入年化', r => r.lumpAnn == null ? '<span class="faint">不足 1 年，不年化</span>' : pct(r.lumpAnn, 1))}</table></div>
      <div class="small mut" style="margin-top:8px">年化報酬（IRR）＝把每月扣款當成現金流出、期末市值當成流入，解出讓淨現值為零的月報酬率，再換算成年（(1＋月率)^12−1）。定期定額的錢是分批進場的，所以不能用「總報酬 ÷ 年數」；實際期間不足 1 年時不年化，避免把短期漲跌放大。最大回撤＝標的含息還原價格在期間內從高點到低點的最大跌幅；最差帳面報酬＝過程中「市值 ÷ 累計投入 − 1」的最低點，也就是你當時會在帳上看到的最大虧損。</div></section>` : ''}
    ${chart}
    ${ok.map(i => card(`<span style="color:${COLORS[i]}">■</span> ${st.codes[i]} ${esc(G.nameOf(st.codes[i]))} 逐年表`, `<div class="tblwrap"><table class="t"><tr><th>年度</th><th class="n">當年投入</th><th class="n">年底累計投入</th><th class="n">年底市值</th><th class="n">帳面報酬率</th><th class="n">標的當年含息報酬</th></tr>${R[i].years.map(y => `<tr><td class="num">${y.y}${y.partial ? ' <span class="small mut">（非完整年度）</span>' : ''}</td><td class="n">${int(y.put)}</td><td class="n">${int(y.inv)}</td><td class="n">${int(y.val)}</td><td class="n">${pct(y.paper, 1)}</td><td class="n">${pct(y.under, 1)}</td></tr>`).join('')}</table></div>`)).map(x => `<div style="margin-top:14px">${x}</div>`).join('')}
    <div class="note warn" style="margin-top:14px"><b>過去績效不代表未來。</b>這是把固定規則套在歷史價格上的回顧計算，不是預測，也不是建議。假設與限制：每月在「日期 ≥ 扣款日」的第一個交易日用收盤價買進，可買零股（不足一股也算）；選 N 年＝最近 N×12 次扣款；${st.drip ? '配息在除息日以參考價全數再投入（含息還原口徑）' : '配息不再投入，以現金保留、不計利息；官方除權息表中純「息」與無法分辨的小幅除權息事件都視為現金配息，配股仍留在股數裡'}；手續費依你填的 ${fmt(st.fee, 4)}% 於買進時扣除，<b>未計</b>賣出手續費、證交稅、股利所得稅與二代健保補充保費。${G.TR()}本站行情最早到 ${date(firstAll)}。</div>`;
  wire();
  if (ok.length) {
    const all = [...new Set(ok.flatMap(i => R[i].dates))].sort(), step = Math.max(1, Math.floor(all.length / 420)), xs = all.filter((_, k) => k % step === 0 || k === all.length - 1);
    const maps = ok.map(i => new Map(R[i].dates.map((x, k) => [x, k])));
    const ser = ok.map((i, k) => xs.map(x => maps[k].has(x) ? R[i].val[maps[k].get(x)] : null));
    const longest = ok.slice().sort((a, b) => R[b].dates.length - R[a].dates.length)[0], mk = maps[ok.indexOf(longest)];
    const invS = xs.map(x => mk.has(x) ? R[longest].inv[mk.get(x)] : null);
    G.plot(document.getElementById('d-cv'), xs.map(x => date(x).slice(2)), [{ h: 280, zero: true, series: [{ type: 'line', data: invS, color: '#8B97AB', width: 1.6 }, ...ser.map((data, k) => ({ type: 'line', data, color: COLORS[ok[k]], width: 2 }))], fmt: v => Math.abs(v) >= 1e4 ? (v / 1e4).toFixed(0) + '萬' : v.toFixed(0) }],
      { onHover: i => { const e2 = document.getElementById('d-info'); if (e2) e2.innerHTML = `<b class="num">${date(xs[i])}</b><span>本金 <b class="num">${invS[i] == null ? '—' : int(invS[i])}</b></span>` + ok.map((ci, k) => `<span style="color:${COLORS[ci]}">${st.codes[ci]} <b class="num">${ser[k][i] == null ? '—' : int(ser[k][i])}</b></span>`).join(''); } });
  }
};
})();
