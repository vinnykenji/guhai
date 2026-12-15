"""官方公開資料來源的抓取與解析。每個函式只負責「一個端點 -> 精簡結構」。

來源一覽（全部免金鑰）：
  證交所 www.twse.com.tw/rwd、openapi.twse.com.tw、mis.twse.com.tw
  櫃買中心 www.tpex.org.tw（/www 報表與 /openapi）、info.tpex.org.tw
  集保結算所 opendata.tdcc.com.tw
  投信投顧公會 www.sitca.org.tw
刻意不使用證交所「e添富」(ETFortune) 的 ajax 端點：該站使用條款禁止爬蟲。
"""
import csv
import io
import re

from bs4 import BeautifulSoup

from common import get_json, http, num, ok_code, r2, roc_to_ymd, strip

TWSE = "https://www.twse.com.tw/rwd/zh"
TWSE_OA = "https://openapi.twse.com.tw/v1"
TPEX = "https://www.tpex.org.tw/www/zh-tw"
TPEX_OA = "https://www.tpex.org.tw/openapi/v1"


def _slash(d):
    return f"{d[:4]}/{d[4:6]}/{d[6:]}"


def _k(x):
    """股數 -> 張（四捨五入）"""
    v = num(x)
    return None if v is None else int(round(v / 1000))


# ---------------------------------------------------------------- 每日行情
def _paren(x):
    """'1,849(29)' -> (1849, 29)"""
    m = re.match(r"\s*([\d,]+)\s*(?:\(([\d,]+)\))?", strip(x))
    return (int(m.group(1).replace(",", "")), int((m.group(2) or "0").replace(",", ""))) if m else (None, None)


def twse_quotes(d):
    """回傳 (quotes, names, mk)；非交易日/尚未公布回傳 (None, None, None)。
    quotes[code] = [開, 高, 低, 收, 成交股數, 成交金額, 漲跌]
    mk = 大盤摘要：加權指數收盤與漲跌、總成交金額、股票上漲/漲停/下跌/跌停/持平家數（同一份 MI_INDEX 回應）"""
    j = get_json(f"{TWSE}/afterTrading/MI_INDEX?date={d}&type=ALLBUT0999&response=json")
    tables = j.get("tables", [])
    tbl = next((t for t in tables if "每日收盤行情" in (t.get("title") or "")), None)
    if j.get("stat") != "OK" or not tbl or not tbl.get("data"):
        return None, None, None
    q, names = {}, {}
    for r in tbl["data"]:
        code = r[0].strip()
        if not ok_code(code):
            continue
        sign, diff = strip(r[9]), num(r[10])
        chg = None
        if diff is not None and "X" not in sign.upper():
            chg = -diff if "-" in sign else diff
        q[code] = [num(r[5]), num(r[6]), num(r[7]), num(r[8]),
                   int(num(r[2]) or 0), int(num(r[4]) or 0), chg]
        names[code] = r[1].strip()
    mk = {}
    try:
        for t in tables:
            for r in t.get("data") or []:
                k = strip(r[0])
                if k == "發行量加權股價指數":
                    v = num(r[3])
                    mk["ix"], mk["ixchg"] = num(r[1]), (-v if (v is not None and "-" in strip(r[2])) else v)
                elif k.startswith("總計"):
                    mk["val"] = num(r[1])
                elif k.startswith("上漲") and len(r) >= 3:
                    mk["up"], mk["upl"] = _paren(r[2])
                elif k.startswith("下跌") and len(r) >= 3:
                    mk["dn"], mk["dnl"] = _paren(r[2])
                elif k == "持平" and len(r) >= 3:
                    mk["flat"] = _paren(r[2])[0]
    except Exception as e:  # noqa: BLE001
        print("  mk parse", d, e)
    return q, names, mk


def compact(q):
    """較舊的日子只留 [收盤, 漲跌, 成交張數]（只用來算長期含息報酬，不畫 K 線），檔案小很多。"""
    return {c: [r[3], r[6], int(round((r[4] or 0) / 1000))] for c, r in q.items() if r[3] is not None}


def tpex_quotes(d):
    j = get_json(f"{TPEX}/afterTrading/dailyQuotes?date={_slash(d)}&type=AL&response=json")
    tbls = j.get("tables") or []
    if not tbls or not tbls[0].get("data"):
        return None, None
    if roc_to_ymd(tbls[0].get("date") or j.get("date") or d) != d:
        return None, None  # 櫃買對非交易日會回最近交易日，需比對日期
    q, names, shares = {}, {}, {}
    for r in tbls[0]["data"]:
        code = r[0].strip()
        if not ok_code(code):
            continue
        q[code] = [num(r[4]), num(r[5]), num(r[6]), num(r[2]),
                   int(num(r[8]) or 0), int(num(r[9]) or 0), num(r[3])]
        names[code] = r[1].strip()
        s = num(r[15]) if len(r) > 15 else None
        if s:
            shares[code] = int(s)
    return q, (names, shares)


def twse_inst(d):
    """inst[code] = [外資, 投信, 自營]（買賣超，張）"""
    j = get_json(f"{TWSE}/fund/T86?date={d}&selectType=ALLBUT0999&response=json")
    if j.get("stat") != "OK" or not j.get("data"):
        return None
    out = {}
    for r in j["data"]:
        code = r[0].strip()
        if ok_code(code):
            f = (num(r[4]) or 0) + (num(r[7]) or 0)
            out[code] = [int(round(f / 1000)), _k(r[10]), _k(r[11])]
    return out


def tpex_inst(d):
    j = get_json(f"{TPEX}/insti/dailyTrade?date={_slash(d)}&type=Daily&sect=AL&response=json")
    tbls = j.get("tables") or []
    if not tbls or not tbls[0].get("data"):
        return None
    if roc_to_ymd(tbls[0].get("date") or d) != d:
        return None
    out = {}
    for r in tbls[0]["data"]:
        code = r[0].strip()
        if ok_code(code) and len(r) >= 24:
            out[code] = [_k(r[10]), _k(r[13]), _k(r[22])]
    return out


def _twse_margin_total(tables):
    for t in tables:
        for r in t.get("data") or []:
            if strip(r[0]).startswith("融資金額"):
                v = num(r[5])
                return v * 1000 if v is not None else None
    return None


def twse_margin(d):
    """回傳 (margin, 融資金額合計(元))；margin[code] = [融資餘額, 融券餘額]（張）"""
    j = get_json(f"{TWSE}/marginTrading/MI_MARGN?date={d}&selectType=ALL&response=json")
    tbl = next((t for t in j.get("tables", []) if "彙總" in (t.get("title") or "")), None)
    if not tbl or not tbl.get("data"):
        return None
    out = {}
    for r in tbl["data"]:
        code = r[0].strip()
        if ok_code(code):
            out[code] = [int(num(r[6]) or 0), int(num(r[12]) or 0)]
    return out, _twse_margin_total(j.get("tables", []))


def twse_margin_total(d):
    """只取「信用交易統計」摘要（selectType=MS，回應很小）：全市場融資金額（元）"""
    j = get_json(f"{TWSE}/marginTrading/MI_MARGN?date={d}&selectType=MS&response=json")
    return _twse_margin_total(j.get("tables", []))


def _tpex_margin_total(tbl):
    for r in tbl.get("summary") or []:
        if any("融資金" in strip(x) for x in r[:3]):
            v = num(r[6])
            return v * 1000 if v is not None else None
    return None


def tpex_margin(d):
    j = get_json(f"{TPEX}/margin/balance?date={_slash(d)}&response=json")
    tbls = j.get("tables") or []
    if not tbls or not tbls[0].get("data"):
        return None
    if roc_to_ymd(tbls[0].get("date") or d) != d:
        return None
    out = {}
    for r in tbls[0]["data"]:
        code = r[0].strip()
        if ok_code(code):
            out[code] = [int(num(r[6]) or 0), int(num(r[14]) or 0)]
    return out, _tpex_margin_total(tbls[0])


# ---------------------------------------------------------------- 大盤：指數、家數、法人金額、期貨
def twse_index_month(ym):
    """證交所「每日市場成交資訊」(FMTQIK) 一個月：[(date, 加權指數, 漲跌點數, 成交金額)]"""
    j = get_json(f"{TWSE}/afterTrading/FMTQIK?date={ym}01&response=json")
    return [(roc_to_ymd(r[0]), num(r[4]), num(r[5]), num(r[2])) for r in j.get("data") or [] if roc_to_ymd(r[0])]


def tpex_index_month(ym):
    """櫃買「日成交量值指數」一個月：[(date, 櫃買指數, 漲跌, 成交金額(元))]"""
    j = get_json(f"{TPEX}/afterTrading/tradingIndex?date={ym[:4]}/{ym[4:6]}/01&response=json")
    out = []
    for r in (j.get("tables") or [{}])[0].get("data") or []:
        d, amt = roc_to_ymd(r[0]), num(r[2])
        if d:
            out.append((d, num(r[4]), num(r[5]), amt * 1000 if amt is not None else None))
    return out


def tpex_highlight(d):
    """櫃買「上櫃股票當日彙總資訊」：上漲/漲停/下跌/跌停/平盤家數"""
    j = get_json(f"{TPEX}/afterTrading/highlight?date={_slash(d)}&response=json")
    t = (j.get("tables") or [{}])[0]
    if not t.get("data") or (t.get("date") and roc_to_ymd(t["date"]) != d) or (j.get("date") and str(j["date"]) != d):
        return None
    f = dict(zip(t.get("fields") or [], t["data"][0]))
    g = lambda k: int(num(f.get(k)) or 0)  # noqa: E731
    return {"up": g("上漲家數"), "upl": g("漲停家數"), "dn": g("下跌家數"), "dnl": g("跌停家數"), "flat": g("平盤家數")}


def twse_inst_amt(d):
    """證交所「三大法人買賣金額統計表」(BFI82U)：{f 外資, t 投信, d 自營, tot 合計}（買賣差額，元）"""
    j = get_json(f"{TWSE}/fund/BFI82U?dayDate={d}&type=day&response=json")
    if j.get("stat") != "OK" or not j.get("data"):
        return None
    out = {"f": 0, "t": 0, "d": 0, "tot": None}
    for r in j["data"]:
        k, v = strip(r[0]), num(r[3]) or 0
        if k.startswith("外資"):
            out["f"] += v
        elif k.startswith("投信"):
            out["t"] += v
        elif k.startswith("自營商"):
            out["d"] += v
        elif k.startswith("合計"):
            out["tot"] = v
    if out["tot"] is None:
        out["tot"] = out["f"] + out["t"] + out["d"]
    return out


def tpex_inst_amt(d):
    j = get_json(f"{TPEX}/insti/summary?date={_slash(d)}&type=Daily&response=json")
    t = (j.get("tables") or [{}])[0]
    if not t.get("data") or roc_to_ymd(t.get("date") or d) != d:
        return None
    out = {}
    for r in t["data"]:
        k, v = strip(r[0]), num(r[3]) or 0
        if k.startswith("外資及陸資合計"):
            out["f"] = v
        elif k == "投信":
            out["t"] = v
        elif k.startswith("自營商合計"):
            out["d"] = v
        elif k.startswith("三大法人合計"):
            out["tot"] = v
    out.setdefault("tot", out.get("f", 0) + out.get("t", 0) + out.get("d", 0))
    return out


def taifex_foreign_tx():
    """期交所 OpenAPI「三大法人-區分各期貨契約-依日期」：外資及陸資的臺股期貨未平倉淨口數。回傳 (date, 口數)"""
    j = get_json("https://openapi.taifex.com.tw/v1/MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate")
    for r in j:
        if strip(r.get("ContractCode")) == "臺股期貨" and strip(r.get("Item")).startswith("外資"):
            return str(r.get("Date")), int(num(r.get("OpenInterest(Net)")) or 0)
    return None, None


def pe_latest():
    """回傳 {date: {code: [本益比, 殖利率, 股價淨值比]}}（上市＋上櫃最新一日）"""
    out = {}
    for r in get_json(f"{TWSE_OA}/exchangeReport/BWIBBU_ALL"):
        d = roc_to_ymd(r.get("Date"))
        out.setdefault(d, {})[r["Code"].strip()] = [num(r.get("PEratio")), num(r.get("DividendYield")), num(r.get("PBratio"))]
    try:
        for r in get_json(f"{TPEX_OA}/tpex_mainboard_peratio_analysis"):
            d = roc_to_ymd(r.get("Date"))
            out.setdefault(d, {})[r["SecuritiesCompanyCode"].strip()] = [
                num(r.get("PriceEarningRatio")), num(r.get("YieldRatio")), num(r.get("PriceBookRatio"))]
    except Exception as e:  # noqa: BLE001
        print("tpex pe failed", e)
    return out


def mis_etf_nav():
    """證交所基本市況報導網站 ETF 淨值揭露（上市＋上櫃全部 ETF）。
    回傳 (date, {code: [發行單位數, 市價, 預估淨值, 折溢價%, 前一日淨值]}, {code: 全名}, {code: 投信揭露頁})"""
    j = get_json("https://mis.twse.com.tw/stock/data/all_etf.txt")
    nav, full, ref, dates = {}, {}, {}, {}
    for g in j.get("a1", []):
        for m in g.get("msgArray") or []:
            code = str(m.get("a", "")).strip()
            if not code:
                continue
            nav[code] = [num(m.get("c")), num(m.get("e")), num(m.get("f")), num(m.get("g")), num(m.get("h"))]
            full[code] = str(m.get("b", "")).strip()
            ref[code] = g.get("refURL") or ""
            dates[m.get("i")] = dates.get(m.get("i"), 0) + 1
    date = max(dates, key=dates.get) if dates else None
    return date, nav, full, ref


# ---------------------------------------------------------------- ETF 清單與規格
def twse_etf_list():
    j = get_json(f"{TWSE}/ETF/list?response=json")
    out = {}
    for r in j.get("data", []):
        # 加掛外幣的 ETF 會寫成「006205(新臺幣)<br>00625K(人民幣)」，拆成兩檔
        codes = [re.sub(r"[（(].*$", "", strip(x)).strip() for x in re.split(r"<br\s*/?>", r[1])]
        nms = [re.sub(r"[（(][^（()）]*幣[^（()）]*[)）]$|[（(]美元[)）]$", "", strip(x)).strip() for x in re.split(r"<br\s*/?>", r[2])]
        for i, c in enumerate(codes):
            if c:
                out[c] = {"name": nms[i] if i < len(nms) else nms[0], "listed": roc_to_ymd(r[0]), "issuer": r[3].strip(),
                          "index": (r[4] or "").strip()}
    return out


def twse_fund_basic():
    """OpenAPI 基金基本資料彙總表（上市）。"""
    out = {}
    for r in get_json(f"{TWSE_OA}/opendata/t187ap47_L"):
        code = (r.get("基金代號") or "").strip()
        if not code:
            continue
        out[code] = {
            "short": (r.get("基金簡稱") or "").strip(), "full": (r.get("基金中文名稱") or "").strip(),
            "en": (r.get("基金英文名稱") or "").strip(), "ftype": (r.get("基金類型") or "").strip(),
            "index": (r.get("標的指數/追蹤指數名稱") or "").strip(), "foreign": (r.get("是否包含國外成分股") or "").strip(),
            "uid": (r.get("基金統一編號") or "").strip(), "inception": roc_to_ymd(r.get("成立日期") or ""),
            "listed": roc_to_ymd(r.get("上市日期") or ""), "manager": (r.get("基金經理人") or "").strip(),
            "units": num(r.get("發行單位數/轉換數")), "bench": (r.get("績效指標中文名稱") or "").strip(),
        }
    return out


def _spec_table(tables, html_br=True):
    spec = {}
    for t in tables or []:
        f, d = t.get("fields") or [], (t.get("data") or [[]])[0]
        for k, v in zip(f, d):
            if k and k not in spec:
                v = re.sub(r"<br\s*/?>", "；", str(v or ""))
                href = re.search(r'href="([^"]+)"', v)
                spec[k] = href.group(1) if (href and k in ("基金經理公司網站", "指數編製機構網站", "申購買回清單PCF", "")) else strip(v)
        if t.get("title") == "申購買回清單PCF" and d:
            href = re.search(r'href="([^"]+)"', str(d[0]))
            spec["PCF"] = href.group(1) if href else strip(d[0])
    return spec


SPEC_KEYS = {"cat": "ETF類別", "method": "追蹤方式", "mgmt": "管理費", "custody": "保管費", "dist": "收益分配",
             "site": "基金經理公司網站", "pcf": "PCF", "idx_by": "指數編製機構", "idx_desc": "指數編製特色",
             "issuer": "基金經理公司", "index": "標的指數", "fullname": "名稱"}


def twse_etf_spec(code):
    j = get_json(f"{TWSE}/ETF/productContent?id={code}&response=json")
    if str(j.get("stat", "")).lower() != "ok":
        return None
    s = _spec_table(j.get("tables"))
    return {k: s.get(v, "") for k, v in SPEC_KEYS.items()}


def tpex_etf_list():
    """櫃買 ETF InfoHub 篩選器資料 + 商品分類清單。"""
    out = {}
    j = get_json("https://info.tpex.org.tw/api/etfFilter")
    for r in j.get("data", []):
        out[r["stockNo"].strip()] = {"name": r.get("stockName", "").strip(), "listed": roc_to_ymd(r.get("listingDate") or ""),
                                     "issuer": r.get("issuer", "").strip(), "index": (r.get("indexName") or "").strip(),
                                     "site": r.get("issuerLink") or "", "tptype": ""}
    for ty in ("domestic", "foreign", "bond", "active"):
        try:
            jj = get_json(f"{TPEX}/ETF/list?type={ty}&response=json")
            for r in (jj.get("tables") or [{}])[0].get("data") or []:
                c = r[0].strip()
                e = out.setdefault(c, {"name": r[1].strip(), "listed": roc_to_ymd(r[2]), "issuer": "", "index": "", "site": "", "tptype": ""})
                if not e["tptype"] or ty != "active":
                    e["tptype"] = e["tptype"] or ty
        except Exception as ex:  # noqa: BLE001
            print("tpex etf list", ty, ex)
    return out


def tpex_etf_spec(code, ty):
    r = http(f"{TPEX}/ETF/detail", method="POST", data={"type": ty or "bond", "code": code, "response": "json"})
    j = r.json()
    if str(j.get("stat", "")).lower() != "ok":
        return None
    s = _spec_table(j.get("tables"))
    return {k: s.get(v, "") for k, v in SPEC_KEYS.items()}


# ---------------------------------------------------------------- 配息 / 除權息
def twse_etf_div(start, end):
    """證交所「ETF 收益分配」：[(code, 除息日, 發放日, 金額或 None)]。金額 None＝已公告日期但金額未公告。"""
    j = get_json(f"{TWSE}/ETF/etfDiv?stkNo=&startDate={start}&endDate={end}&response=json")
    out = []
    for r in j.get("data") or []:
        ex = roc_to_ymd(r[2])
        if ex:
            out.append((strip(r[0]), ex, roc_to_ymd(r[4]) or "", num(r[5])))
    return out


def twse_etf_splits(start, end):
    """證交所「ETF 分割(反分割)恢復買賣參考價格」：[(恢復買賣日, code, 停止買賣前收盤, 恢復買賣參考價, 類別)]"""
    j = get_json(f"{TWSE}/split/TWTCAU?startDate={start}&endDate={end}&response=json")
    out = []
    for r in j.get("data") or []:
        d, prev, ref = roc_to_ymd(r[0]), num(r[4]), num(r[5])
        if d and prev and ref:
            kind = strip(r[3]) or ("分割" if ref < prev else "反分割")
            out.append((d, strip(r[1]), prev, ref, kind))
    return out


def tpex_etf_div():
    """櫃買中心 ETF InfoHub 收益分配（近兩個月含未來已公告）：[(code, 除息日, 發放日, 金額或 None, 基金統編)]"""
    out = []
    for r in get_json("https://info.tpex.org.tw/api/etfDiv"):
        ex = str(r.get("ExDivDate") or "").strip()
        if len(ex) == 8 and r.get("stockNo"):
            out.append((str(r["stockNo"]).strip(), ex, str(r.get("PayDate") or "").strip(), num(r.get("DisAmount")),
                        str(r.get("fundCode") or "").strip()))
    return out


def twse_exright(start, end):
    """[(date, code, 除權息前收盤價, 參考價, 權值+息值, 權/息)]"""
    j = get_json(f"{TWSE}/exRight/TWT49U?startDate={start}&endDate={end}&response=json")
    out = []
    for r in j.get("data") or []:
        d, code = roc_to_ymd(r[0]), r[1].strip()
        if d and ok_code(code):
            out.append((d, code, num(r[3]), num(r[4]), num(r[5]), strip(r[6])))
    return out


def tpex_exright(start, end):
    """[(date, code, 前收, 參考價, 權值+息值, 權/息, 息值)]"""
    j = get_json(f"{TPEX}/bulletin/exDailyQ?startDate={_slash(start)}&endDate={_slash(end)}&response=json")
    out = []
    for r in (j.get("tables") or [{}])[0].get("data") or []:
        d, code = roc_to_ymd(r[0]), r[1].strip()
        if d and ok_code(code):
            out.append((d, code, num(r[3]), num(r[4]), num(r[7]), strip(r[8]), num(r[6])))
    return out


# ---------------------------------------------------------------- 集保股權分散
def tdcc_dispersion():
    """集保戶股權分散表（每週）。回傳 (date, {code: [總人數, 總張數, 千張大戶人數, 千張大戶持股%, 400張以上持股%]})"""
    r = http("https://opendata.tdcc.com.tw/getOD.ashx?id=1-5", timeout=180)
    text = r.content.decode("utf-8-sig", errors="replace")
    rows = csv.reader(io.StringIO(text))
    next(rows, None)
    agg, date = {}, None
    for row in rows:
        if len(row) < 6:
            continue
        date = date or row[0].strip()
        code = row[1].strip()
        if not ok_code(code):
            continue
        lv, people, shares, pct = int(num(row[2]) or 0), num(row[3]) or 0, num(row[4]) or 0, num(row[5]) or 0
        a = agg.setdefault(code, [0, 0, 0, 0.0, 0.0])
        if lv == 17:
            a[0], a[1] = int(people), int(round(shares / 1000))
        elif lv == 15:
            a[2] = int(people)
            a[3] += pct
            a[4] += pct
        elif 12 <= lv <= 14:
            a[4] += pct
    for a in agg.values():
        a[3], a[4] = round(a[3], 2), round(a[4], 2)
    return date, agg


# ---------------------------------------------------------------- 投信投顧公會（SITCA）
SITCA_TOP10 = "https://www.sitca.org.tw/ROC/Industry/IN2629.aspx?pid=IN22601_04"
SITCA_FEE = "https://www.sitca.org.tw/ROC/Industry/IN2211.aspx?pid=IN2222_01"
P = "ctl00$ContentPlaceHolder1$"
ETF_CLASSES = ["AH11", "AH12", "AH13", "AH14", "AH15", "AH21", "AH22", "AH23", "AH24", "AH25", "AH26",
               "AL11", "AL12", "AL19", "AL21", "AL22", "AL29"]


def _form(soup):
    hidden = {i.get("name"): i.get("value", "") for i in soup.select("input[type=hidden]") if i.get("name")}
    sel = {}
    for s in soup.select("select"):
        opts = [(o.get("value", ""), o.get_text(strip=True), o.has_attr("selected")) for o in s.select("option")]
        sel[s.get("name", "").split("$")[-1]] = opts
    return hidden, sel


def _selected(sel, name):
    for v, _, on in sel.get(name, []):
        if on:
            return v
    return sel.get(name, [("", "", False)])[0][0]


def _soup(resp):
    # 公會網頁為 UTF-8；交給 bs4 猜編碼會誤判成 latin-1（中文變亂碼），所以明確解碼
    return BeautifulSoup(resp.content.decode("utf-8", errors="replace"), "lxml")


def _big_table(soup):
    tbls = soup.find_all("table")
    return max(tbls, key=lambda t: len(t.find_all("tr"))) if tbls else None


def sitca_top10_open(ym=None):
    """開啟查詢頁；ym 不是預設月份時，先送一次「換月份」的 AutoPostBack 取得該月份的表單狀態。"""
    soup = _soup(http(SITCA_TOP10))
    hidden, sel = _form(soup)
    months = [v for v, _, _ in sel.get("ddlQ_YM", [])]
    classes = [v for v, _, _ in sel.get("ddlQ_Class", [])]
    if ym and _selected(sel, "ddlQ_YM") != ym:
        data = dict(hidden)
        data.update({P + "ddlQ_YM": ym, P + "rdo1": "rbClass", P + "ddlQ_Class": _selected(sel, "ddlQ_Class"),
                     P + "ddlQ_Comid": _selected(sel, "ddlQ_Comid"), P + "ddlQ_Comid1": _selected(sel, "ddlQ_Comid1"),
                     P + "ddlQ_Class1": "", "__EVENTTARGET": P + "ddlQ_YM"})
        soup = _soup(http(SITCA_TOP10, method="POST", data=data, timeout=180))
        hidden, sel = _form(soup)
        if _selected(sel, "ddlQ_YM") != ym:
            raise RuntimeError(f"公會查詢頁無法切換到 {ym}")
    return hidden, sel, months, classes


def sitca_top10(hidden, sel, ym, cls):
    """{基金名稱: [[名次, 標的種類, 標的代號, 標的名稱, 占淨值%]]}；回應的月份／類型與要求不符就 raise。"""
    data = dict(hidden)
    data.update({P + "ddlQ_YM": ym, P + "rdo1": "rbClass", P + "ddlQ_Class": cls,
                 P + "ddlQ_Comid": _selected(sel, "ddlQ_Comid"), P + "ddlQ_Comid1": _selected(sel, "ddlQ_Comid1"),
                 P + "ddlQ_Class1": "", P + "BtnQuery": "查詢"})
    data.pop("__EVENTTARGET", None)
    soup = _soup(http(SITCA_TOP10, method="POST", data=data, timeout=180))
    _, sel2 = _form(soup)
    if _selected(sel2, "ddlQ_YM") != ym or _selected(sel2, "ddlQ_Class") != cls:
        raise RuntimeError(f"回應為 {_selected(sel2, 'ddlQ_YM')}/{_selected(sel2, 'ddlQ_Class')}，與要求 {ym}/{cls} 不符")
    tbl = _big_table(soup)
    out, cur = {}, None
    if not tbl:
        return out
    for tr in tbl.find_all("tr"):
        cells = [c.get_text(" ", strip=True) for c in tr.find_all(["td", "th"])]
        if not cells or cells[0] in ("基金名稱",) or cells[0].startswith("合計"):
            continue
        if len(cells) >= 10:
            cur = cells[0]
            cells = cells[1:]
        if cur is None or len(cells) < 9 or not cells[0].isdigit():
            continue
        out.setdefault(cur, []).append([int(cells[0]), cells[1], cells[2].strip(), cells[3].rstrip("*").strip(), num(cells[8])])
    return out


def sitca_fee(year):
    """公會「各項費用比率」全年。回傳 ({統編: {...比率%}}, {統編: 基金名稱})；period 驗證失敗則 raise。"""
    soup = _soup(http(SITCA_FEE, timeout=180))
    hidden, sel = _form(soup)
    names = {v: t for v, t, _ in sel.get("ddlQ_Fund", []) if v}
    want = {"ddlQ_Y": str(year), "ddlQ_M": "Year"}
    for _ in range(4):
        data = dict(hidden)
        data.update({P + "ddlQ_Y": want["ddlQ_Y"], P + "ddlQ_Comid": "", P + "ddlQ_Fund": ""})
        m_opts = [v for v, _, _ in sel.get("ddlQ_M", [])]
        cur_y = _selected(sel, "ddlQ_Y")
        if cur_y != want["ddlQ_Y"]:
            data[P + "ddlQ_M"] = _selected(sel, "ddlQ_M")
            data["__EVENTTARGET"] = P + "ddlQ_Y"          # 先換年度（AutoPostBack）
        else:
            if "Year" not in m_opts:
                raise RuntimeError(f"{year} 年尚無全年資料")
            data[P + "ddlQ_M"] = "Year"
            data[P + "BtnQuery"] = "查詢"
        soup = _soup(http(SITCA_FEE, method="POST", data=data, timeout=240))
        hidden, sel = _form(soup)
        names.update({v: t for v, t, _ in sel.get("ddlQ_Fund", []) if v})
        if _selected(sel, "ddlQ_Y") == want["ddlQ_Y"] and _selected(sel, "ddlQ_M") == "Year" and P + "BtnQuery" in data:
            break
    else:
        raise RuntimeError("無法切換到全年資料")
    tbl = _big_table(soup)
    out = {}
    for tr in tbl.find_all("tr"):
        c = [x.get_text(" ", strip=True) for x in tr.find_all("td")]
        if len(c) < 19 or not re.match(r"^[A-Z]{2}\d*$", c[0]):
            continue
        ratios = [num(c[i]) for i in range(4, 19, 2)]  # a1 a2 a3 b1 b2 b3 b4 合計
        out[c[1]] = {"cls": c[0], "fee_trade": r2((ratios[0] or 0) + (ratios[1] or 0) - (ratios[2] or 0)),
                     "fee_mgmt": ratios[3], "fee_custody": ratios[4], "fee_other": r2((ratios[5] or 0) + (ratios[6] or 0)),
                     "ter": ratios[7]}
        names.setdefault(c[1], c[2])
    if len(out) < 100:
        raise RuntimeError(f"費用表列數異常 {len(out)}")
    return out, names


# ---------------------------------------------------------------- 個股基本面（OpenAPI）
def _g(r, *keys):
    for k in keys:
        if k in r and str(r[k]).strip() != "":
            return r[k]
    return None


def company_info():
    """{code: {short, name, ind, shares, chairman, listed, site}}, market 'L'/'O'"""
    out = {}
    for r in get_json(f"{TWSE_OA}/opendata/t187ap03_L"):
        c = r["公司代號"].strip()
        out[c] = {"m": "L", "short": r.get("公司簡稱", "").strip(), "full": r.get("公司名稱", "").strip(),
                  "ind": r.get("產業別", "").strip(), "shares": num(r.get("已發行普通股數或TDR原股發行股數")),
                  "cap": num(r.get("實收資本額")), "chair": r.get("董事長", "").strip(), "listed": r.get("上市日期", ""),
                  "est": r.get("成立日期", ""), "site": r.get("網址", "").strip()}
    try:
        for r in get_json(f"{TPEX_OA}/mopsfin_t187ap03_O"):
            c = r["SecuritiesCompanyCode"].strip()
            out[c] = {"m": "O", "short": r.get("CompanyAbbreviation", "").strip(), "full": r.get("CompanyName", "").strip(),
                      "ind": r.get("SecuritiesIndustryCode", "").strip(), "shares": num(r.get("IssueShares")),
                      "cap": num(r.get("Paidin.Capital.NTDollars")), "chair": r.get("Chairman", "").strip(),
                      "listed": r.get("DateOfListing", ""), "est": r.get("DateOfIncorporation", ""),
                      "site": (r.get("WebAddress") or "").strip()}
    except Exception as e:  # noqa: BLE001
        print("tpex company info failed", e)
    return out


def monthly_revenue():
    """(ym, {code: [當月營收(千元), MoM%, YoY%, 累計營收, 累計YoY%]}, {code: 產業別名稱})"""
    out, ind, yms = {}, {}, {}
    for url in (f"{TWSE_OA}/opendata/t187ap05_L", f"{TPEX_OA}/mopsfin_t187ap05_O"):
        try:
            for r in get_json(url):
                c = r["公司代號"].strip()
                ym = str(r.get("資料年月", "")).strip()
                yms[ym] = yms.get(ym, 0) + 1
                out[c] = [ym, num(r.get("營業收入-當月營收")), r2(num(r.get("營業收入-上月比較增減(%)"))),
                          r2(num(r.get("營業收入-去年同月增減(%)"))), num(r.get("累計營業收入-當月累計營收")),
                          r2(num(r.get("累計營業收入-前期比較增減(%)")))]
                if r.get("產業別"):
                    ind[c] = r["產業別"].strip()
        except Exception as e:  # noqa: BLE001
            print("revenue failed", url, e)
    ym = max(yms, key=yms.get) if yms else None
    return ym, {c: v[1:] for c, v in out.items() if v[0] == ym}, ind


FIN_KINDS = ["ci", "bd", "fh", "ins", "mim", "basi"]


def financials():
    """最新一季（累計）損益＋資產負債。回傳 (period 'YYYYQn', {code: {...}})"""
    out, per = {}, {}

    def code_of(r):
        return (_g(r, "公司代號", "SecuritiesCompanyCode") or "").strip()

    def period_of(r):
        y, q = _g(r, "年度", "Year"), _g(r, "季別", "Season")
        return f"{int(y) + 1911}Q{int(q)}" if y and q else None

    for kind in FIN_KINDS:
        for url in (f"{TWSE_OA}/opendata/t187ap06_L_{kind}", f"{TPEX_OA}/mopsfin_t187ap06_O_{kind}"):
            try:
                for r in get_json(url):
                    c, p = code_of(r), period_of(r)
                    if not c or not p:
                        continue
                    per[p] = per.get(p, 0) + 1
                    e = out.setdefault(c, {"p": p, "kind": kind})
                    e.update({
                        "rev": num(_g(r, "營業收入", "收益", "淨收益", "收入")),
                        "gp": num(_g(r, "營業毛利（毛損）淨額", "營業毛利（毛損）")),
                        "op": num(_g(r, "營業利益（損失）", "營業利益")),
                        "pre": num(_g(r, "稅前淨利（淨損）", "繼續營業單位稅前淨利（淨損）", "繼續營業單位稅前損益", "繼續營業單位稅前純益（純損）")),
                        "ni": num(_g(r, "本期淨利（淨損）", "本期稅後淨利（淨損）")),
                        "ni_p": num(_g(r, "淨利（淨損）歸屬於母公司業主", "淨利（損）歸屬於母公司業主")),
                        "eps": num(_g(r, "基本每股盈餘（元）")),
                    })
            except Exception as e:  # noqa: BLE001
                print("fin IS failed", url, e)
        for url in (f"{TWSE_OA}/opendata/t187ap07_L_{kind}", f"{TPEX_OA}/mopsfin_t187ap07_O_{kind}"):
            try:
                for r in get_json(url):
                    c, p = code_of(r), period_of(r)
                    if not c or c not in out or out[c].get("p") != p:
                        continue
                    out[c].update({
                        "assets": num(_g(r, "資產總計", "資產總額")), "liab": num(_g(r, "負債總計", "負債總額")),
                        "equity": num(_g(r, "權益總計", "權益總額")), "ca": num(_g(r, "流動資產")),
                        "cl": num(_g(r, "流動負債")), "bps": num(_g(r, "每股參考淨值")),
                        "capital": num(_g(r, "股本")),
                    })
            except Exception as e:  # noqa: BLE001
                print("fin BS failed", url, e)
    p = max(per, key=per.get) if per else None
    return p, {c: v for c, v in out.items() if v.get("p") == p}


def news_today():
    """上市櫃公司每日重大訊息：[(code, date, time, 主旨, 說明摘要)]"""
    out = []
    for url in (f"{TWSE_OA}/opendata/t187ap04_L", f"{TPEX_OA}/mopsfin_t187ap04_O"):
        try:
            for r in get_json(url):
                c = (_g(r, "公司代號", "SecuritiesCompanyCode") or "").strip()
                subj = strip(_g(r, "主旨 ", "主旨") or "").replace("\r\n", " ")
                body = re.sub(r"\s+", " ", strip(_g(r, "說明") or ""))[:400]
                d = roc_to_ymd(str(_g(r, "發言日期") or ""))
                t = str(_g(r, "發言時間") or "").zfill(6)
                if c and d:
                    out.append((c, d, f"{t[:2]}:{t[2:4]}", subj, body))
        except Exception as e:  # noqa: BLE001
            print("news failed", url, e)
    return out


def stock_dividends():
    """股利分派（上市 t187ap45_L；上櫃 t187ap39_O）：{code: [[年度, 現金股利, 股票股利, 進度]]}"""
    out = {}
    try:
        for r in get_json(f"{TWSE_OA}/opendata/t187ap45_L"):
            c = r["公司代號"].strip()
            cash = sum(num(r.get(k)) or 0 for k in ("股東配發-盈餘分配之現金股利(元/股)", "股東配發-法定盈餘公積發放之現金(元/股)", "股東配發-資本公積發放之現金(元/股)"))
            stock = sum(num(r.get(k)) or 0 for k in ("股東配發-盈餘轉增資配股(元/股)", "股東配發-法定盈餘公積轉增資配股(元/股)", "股東配發-資本公積轉增資配股(元/股)"))
            out.setdefault(c, []).append([f"{r.get('股利年度', '')}{'' if r.get('股利所屬年(季)度') in ('年度', None) else ' ' + str(r.get('股利所屬年(季)度'))}",
                                          r2(cash, 3), r2(stock, 3), r.get("決議（擬議）進度", "")])
    except Exception as e:  # noqa: BLE001
        print("div L failed", e)
    try:
        for r in get_json(f"{TPEX_OA}/mopsfin_t187ap39_O"):
            c = (_g(r, "公司代號", "SecuritiesCompanyCode") or "").strip()
            if not c:
                continue
            cash = sum(num(v) or 0 for k, v in r.items() if "現金" in k and "元/股" in k)
            stock = sum(num(v) or 0 for k, v in r.items() if "配股" in k and "元/股" in k)
            out.setdefault(c, []).append([str(_g(r, "股利年度") or ""), r2(cash, 3), r2(stock, 3), str(_g(r, "決議（擬議）進度") or "")])
    except Exception as e:  # noqa: BLE001
        print("div O failed", e)
    return out


def twse_etf_units():
    """備援：由 OpenAPI 取得上市 ETF 發行單位數。"""
    return {c: v["units"] for c, v in twse_fund_basic().items() if v.get("units")}
