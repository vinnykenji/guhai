"""每日更新主流程：先把「最新交易日」補齊，再更新 ETF／基本面／公會／集保，最後在時間預算內回補歷史。

環境變數：
  BACKFILL_DAYS   行情要回補的日曆天數（預設 3720，約 10.2 年）
  FULL_DAYS       完整 OHLC＋三大法人的日曆天數（預設 800）；更早的只存精簡收盤，供長期含息報酬用
  MARGIN_DAYS     融資融券回補的日曆天數（預設 90）
  HOLD_MONTHS     公會前十大持股回補月數（預設 13）
  SPEC_LIMIT      單次最多抓幾檔 ETF 商品規格（預設 420）
  MAX_MINUTES     單次執行時間上限（預設 300）
  LIGHT=1         只補最新交易日缺漏（晚間補融資融券用）
"""
import datetime as dt
import os
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sources as S  # noqa: E402
import common as C  # noqa: E402
from common import (MAX_MINUTES, STATS, STATUS, T0, HOST_DOWN, day_list, guarded, load, load_day, mark, parse_ymd, used, save, save_day,  # noqa: E402
                    today, ymd)

BACKFILL_DAYS = int(os.environ.get("BACKFILL_DAYS", "3720"))   # 約 10.2 年：10 年定期定額試算與長期含息報酬要用
FULL_DAYS = int(os.environ.get("FULL_DAYS", "800"))           # 這個天數以內存完整 OHLC＋法人；更早只存精簡收盤
MARGIN_DAYS = int(os.environ.get("MARGIN_DAYS", "90"))
HOLD_MONTHS = int(os.environ.get("HOLD_MONTHS", "13"))
SPEC_LIMIT = int(os.environ.get("SPEC_LIMIT", "420"))
SPEC_PER_RUN = int(os.environ.get("SPEC_PER_RUN", "45"))
INDEX_MONTHS_PER_RUN = int(os.environ.get("INDEX_MONTHS_PER_RUN", "45"))
LIGHT = os.environ.get("LIGHT") == "1"

TODAY = today()
CLOSED = set(load("closed.json", []))


def weekdays_back(n):
    d = TODAY
    for _ in range(n + 1):
        if d.weekday() < 5:
            yield ymd(d)
        d -= dt.timedelta(days=1)


LIGHT_DAYS = int(os.environ.get("LIGHT_DAYS", "45"))   # 大盤溫度計用的輕量資料（法人金額、融資金額、上櫃家數）回補天數
LIGHT_PARTS = {"tb", "ob", "oh", "mt", "ot"}


def update_day(d, parts):
    """補齊某一日的缺漏區塊（證交所、櫃買兩個主機並行）。回傳 'ok' / 'closed' / 'pending'。
    區塊：tq/oq 行情、ti/oi 個股法人、tm/om 個股融資券、mk 上市大盤摘要、oh 上櫃家數、
          tb/ob 三大法人買賣金額、mt/ot 全市場融資金額"""
    if d in CLOSED:
        return "closed"
    day = load_day(d)
    recent = (TODAY - parse_ymd(d)).days
    res = {}
    redo_mk = "tq" in day and "mk" not in day and recent <= LIGHT_DAYS      # 舊檔沒有大盤摘要：重抓一次行情回應

    def want(key):
        if key == "tq":
            return "tq" not in day or redo_mk
        return key not in day and key in parts

    def run_group(steps):
        for key, fn in steps:
            if not want(key):
                continue
            try:
                if key == "mt" and isinstance(res.get("tm"), tuple):
                    res[key] = res["tm"][1]
                elif key == "ot" and isinstance(res.get("om"), tuple):
                    res[key] = res["om"][1]
                elif key == "ot":
                    r = S.tpex_margin(d)
                    res[key] = r[1] if r else None
                else:
                    res[key] = fn()
            except Exception as e:  # noqa: BLE001
                print(f"  {d} {key} failed: {e}")
                res[key] = "ERR"

    g_twse = [("tq", lambda: S.twse_quotes(d)), ("ti", lambda: S.twse_inst(d)), ("tm", lambda: S.twse_margin(d)),
              ("tb", lambda: S.twse_inst_amt(d)), ("mt", lambda: S.twse_margin_total(d))]
    g_tpex = [("oq", lambda: S.tpex_quotes(d)), ("oi", lambda: S.tpex_inst(d)), ("om", lambda: S.tpex_margin(d)),
              ("ob", lambda: S.tpex_inst_amt(d)), ("oh", lambda: S.tpex_highlight(d)), ("ot", None)]
    with ThreadPoolExecutor(2) as ex:
        list(ex.map(run_group, [g_twse, g_tpex]))

    r = res.get("tq")
    if "tq" not in day:
        if r == "ERR" or r is None:
            return "pending"
        q, names, mk = r
        if q is None:
            if recent > 1:
                CLOSED.add(d)
                return "closed"
            return "pending"
        day["tq"] = S.compact(q) if recent > FULL_DAYS else q
        if mk:
            day["mk"] = mk
        if recent <= 12:
            day["tn"] = names
    elif redo_mk and r and r != "ERR" and r[2]:
        day["mk"] = r[2]
    r = res.get("oq")
    if r and r != "ERR" and r[0]:
        day["oq"] = S.compact(r[0]) if recent > FULL_DAYS else r[0]
        if recent <= 12:
            day["on"], day["os"] = r[1][0], r[1][1]
    for key, tot in (("tm", "mt"), ("om", "ot")):
        r = res.get(key)
        if r and r != "ERR":
            day[key] = r[0]
            if r[1] is not None:
                day[tot] = r[1]
    for key in ("ti", "oi", "tb", "ob", "oh", "mt", "ot"):
        r = res.get(key)
        if r is not None and r != "ERR" and key not in day:
            day[key] = r
    if res:
        save_day(d, day)
    return "ok"


ALL_PARTS = {"oq", "ti", "oi", "tm", "om"} | LIGHT_PARTS


def latest_days():
    """最近 8 個日曆天內的交易日全部補齊（含晚到的融資融券）。"""
    got = []
    for d in weekdays_back(8):
        st = update_day(d, ALL_PARTS)
        if st == "ok":
            got.append(d)
    save("closed.json", sorted(CLOSED))
    return got


@guarded("PE／殖利率／淨值比（證交所、櫃買 OpenAPI）")
def step_pe():
    res = S.pe_latest()
    for d, m in res.items():
        if not d:
            continue
        day = load_day(d)
        if "tq" in day:
            day["pe"] = {**day.get("pe", {}), **m}
            save_day(d, day)
    return next(iter(res.values()), {})


@guarded("ETF 淨值與折溢價（證交所基本市況報導）")
def step_nav():
    d, nav, full, ref = S.mis_etf_nav()
    if d:
        day = load_day(d)
        if "tq" in day:
            day["nav"] = nav
            save_day(d, day)
    save("etf/mis.json", {"date": d, "full": full, "ref": ref, "nav": nav})
    return nav


def step_etf_meta():
    meta = load("etf/meta.json", {})
    gone = load("etf/delisted.json", {})

    tl = guarded("上市 ETF 清單（證交所）")(S.twse_etf_list)() or {}
    fb = guarded("基金基本資料彙總表（證交所 OpenAPI）")(S.twse_fund_basic)() or {}
    ol = guarded("上櫃 ETF 清單（櫃買中心）")(S.tpex_etf_list)() or {}
    mis = load("etf/mis.json", {})
    if not tl and not ol:
        return meta
    universe = {}
    for c, v in tl.items():
        universe[c] = {"m": "L", **v}
    for c, v in ol.items():
        universe[c] = {"m": "O", **v}
    # 清單若單邊失敗，保留該市場既有資料，避免誤判下市
    for c, e in list(meta.items()):
        if c not in universe:
            if (e.get("m") == "L" and not tl) or (e.get("m") == "O" and not ol):
                continue
            gone[c] = {"name": e.get("name"), "removed": ymd(TODAY)}
            del meta[c]
    for c, v in universe.items():
        e = meta.setdefault(c, {"first_seen": ymd(TODAY)})
        e.update({k: v[k] for k in ("m", "name", "listed", "issuer") if v.get(k)})
        if v.get("index"):
            e["index"] = v["index"]
        if v.get("site"):
            e["site"] = v["site"]
        if v.get("tptype"):
            e["tptype"] = v["tptype"]
        b = fb.get(c)
        if b:
            e.update({k: b[k] for k in ("full", "en", "ftype", "foreign", "uid", "inception", "manager", "units", "bench") if b.get(k)})
            if b.get("index") and b["index"] != "不適用":
                e["index"] = b["index"]
        if mis.get("full", {}).get(c) and not e.get("full"):
            e["full"] = mis["full"][c]
        if mis.get("ref", {}).get(c):
            e["nav_page"] = mis["ref"][c]

    # 商品規格（管理費、保管費、收益分配…）：新 ETF 立即抓，其餘 45 天輪替更新
    # 官方規格頁查無此檔（404）的，30 天後才再試，不要每輪都去敲
    todo = [c for c, e in meta.items() if "spec" not in e
            and (TODAY - parse_ymd(e.get("spec_miss", "20000101"))).days > 30]
    stale = sorted((c for c, e in meta.items() if "spec" in e and (TODAY - parse_ymd(e.get("spec_at", "20000101"))).days > 45),
                   key=lambda c: meta[c].get("spec_at", ""))
    n_ok = n_fail = 0
    per_mkt = {"L": 0, "O": 0}
    for c in (todo + stale[:15])[:SPEC_LIMIT]:
        if used() > 0.4:
            break
        e = meta[c]
        # 每輪每個市場最多 SPEC_PER_RUN 檔，把證交所的請求額度留給行情回補
        if per_mkt[e["m"]] >= SPEC_PER_RUN:
            continue
        per_mkt[e["m"]] += 1
        try:
            spec = S.twse_etf_spec(c) if e["m"] == "L" else S.tpex_etf_spec(c, e.get("tptype"))
            if spec:
                e["spec"], e["spec_at"] = spec, ymd(TODAY)
                n_ok += 1
            else:
                n_fail += 1
        except Exception as ex:  # noqa: BLE001
            n_fail += 1
            if "HTTP 404" in str(ex):
                e["spec_miss"] = ymd(TODAY)
            print("  spec fail", c, ex)
        if (n_ok + n_fail) % 40 == 0:
            save("etf/meta.json", meta)
    mark("ETF 商品規格（證交所、櫃買中心）", n_fail == 0 or n_ok > 0, n_ok, f"失敗 {n_fail}" if n_fail else "")
    save("etf/meta.json", meta)
    save("etf/delisted.json", gone)
    return meta


def year_chunks(start, end):
    s = parse_ymd(start)
    e = parse_ymd(end)
    while s <= e:
        t = min(e, dt.date(s.year, 12, 31))
        yield ymd(s), ymd(t)
        s = t + dt.timedelta(days=1)


def step_corp_actions():
    """除權息參考價（還原股價用）＋ ETF 配息紀錄。首次回補到 BACKFILL 起點／配息 6 年。"""
    ex = load("exright.json", {"from": None, "rows": {}})
    div = load("etf/div.json", {"from": None, "rows": {}})
    end = ymd(TODAY + dt.timedelta(days=45))
    want_from = ymd(TODAY - dt.timedelta(days=BACKFILL_DAYS + 10))
    start = want_from if (not ex["from"] or ex["from"] > want_from) else ymd(TODAY - dt.timedelta(days=40))
    n = 0
    okT = okO = True
    for s, e in year_chunks(start, ymd(TODAY)):
        try:
            for d, code, prev, ref, val, kind in S.twse_exright(s, e):
                ex["rows"].setdefault(code, {})[d] = [prev, ref, val, kind]
                n += 1
        except Exception as x:  # noqa: BLE001
            okT = False
            print("  twse exright", s, e, x)
        try:
            for d, code, prev, ref, val, kind, cash in S.tpex_exright(s, e):
                ex["rows"].setdefault(code, {})[d] = [prev, ref, val, kind]
                if code.startswith("00") and cash:
                    cur = div["rows"].setdefault(code, {}).get(d)
                    div["rows"][code][d] = [cur[0] if cur else "", cash]
                n += 1
        except Exception as x:  # noqa: BLE001
            okO = False
            print("  tpex exright", s, e, x)
    if okT and okO:
        ex["from"] = min(ex["from"] or start, start)
    save("exright.json", ex)
    mark("除權息計算結果表（證交所、櫃買中心）", okT or okO, n, "" if okT and okO else "部分區間失敗")

    # ETF 分割／反分割（官方恢復買賣參考價）：一次抓整段
    try:
        sp = S.twse_etf_splits(want_from, ymd(TODAY + dt.timedelta(days=30)))
        for d, code, prev, ref, kind in sp:
            ex["rows"].setdefault(code, {})[d] = [prev, ref, None, kind]
        save("exright.json", ex)
        mark("ETF 分割（反分割）恢復買賣參考價（證交所）", True, len(sp))
    except Exception as x:  # noqa: BLE001
        mark("ETF 分割（反分割）恢復買賣參考價（證交所）", False, msg=x)

    d_from = ymd(TODAY - dt.timedelta(days=max(366 * 6, BACKFILL_DAYS + 200)))
    start = d_from if (not div["from"] or div["from"] > d_from) else ymd(TODAY - dt.timedelta(days=150))
    n, ok = 0, True

    def put(code, exd, pay, amt):
        cur = div["rows"].setdefault(code, {}).get(exd)
        if amt is None and cur and cur[1] is not None:
            return                      # 已有金額就不被「未公告」蓋掉
        div["rows"][code][exd] = [pay or (cur[0] if cur else ""), amt]

    for s, e in year_chunks(start, end):
        try:
            for code, exd, pay, amt in S.twse_etf_div(s, e):
                put(code, exd, pay, amt)
                n += 1
        except Exception as x:  # noqa: BLE001
            ok = False
            print("  etf div", s, e, x)
    # 上櫃 ETF：櫃買 InfoHub（含未來已公告與發放日）；順便取得基金統編供公會資料對應
    try:
        meta = load("etf/meta.json", {}) or {}
        touched = False
        for code, exd, pay, amt, uid in S.tpex_etf_div():
            put(code, exd, pay, amt)
            n += 1
            if uid and code in meta and meta[code].get("uid") != uid:
                meta[code]["uid"] = uid
                touched = True
        if touched:
            save("etf/meta.json", meta)
        mark("上櫃 ETF 收益分配（櫃買中心 InfoHub）", True)
    except Exception as x:  # noqa: BLE001
        mark("上櫃 ETF 收益分配（櫃買中心 InfoHub）", False, msg=x)
    # 上櫃 ETF 較早的配息：櫃買除權息表（僅含除息日與金額）
    if not div["from"] or div["from"] > d_from:
        for s, e in year_chunks(d_from, want_from):
            try:
                for d, code, prev, ref, val, kind, cash in S.tpex_exright(s, e):
                    if code.startswith("00") and cash:
                        put(code, d, "", cash)
            except Exception as x:  # noqa: BLE001
                ok = False
                print("  tpex div hist", s, e, x)
    if ok and n:
        div["from"] = min(div["from"] or start, start)
    save("etf/div.json", div)
    mark("ETF 收益分配（證交所）", n > 0 and ok, n)


def months_back(n):
    y, m = TODAY.year, TODAY.month
    for _ in range(n):
        yield f"{y}{m:02d}"
        m -= 1
        if m == 0:
            y, m = y - 1, 12


def step_index(per_month_run=None):
    """加權指數、櫃買指數的每日收盤與成交金額（官方按月提供）。當月每次更新，歷史月份每輪補一批。"""
    ix = load("index.json", {"T": {}, "O": {}, "done": {"T": [], "O": []}})
    cur = f"{TODAY.year}{TODAY.month:02d}"
    n_months = BACKFILL_DAYS // 30 + 2
    pr = INDEX_MONTHS_PER_RUN if per_month_run is None else per_month_run
    for mkt, fn, per_run in (("T", S.twse_index_month, pr), ("O", S.tpex_index_month, pr)):
        todo = [ym for ym in months_back(n_months) if ym == cur or ym not in ix["done"][mkt]][:per_run + 1]
        n = 0
        for ym in todo:
            if used() > 0.5:
                break
            try:
                rows = fn(ym)
                for d, close, chg, val in rows:
                    if close:
                        ix[mkt][d] = [close, chg, val]
                if ym != cur and ym not in ix["done"][mkt]:
                    ix["done"][mkt].append(ym)
                n += 1
            except Exception as e:  # noqa: BLE001
                print("  index", mkt, ym, e)
                break
        mark("加權指數與成交金額（證交所）" if mkt == "T" else "櫃買指數與成交金額（櫃買中心）", n > 0, len(ix[mkt]),
             f"已有 {len(ix['done'][mkt]) + 1} 個月")
    save("index.json", ix)
    try:
        d, net = S.taifex_foreign_tx()
        if d and net is not None:
            fut = load("fut.json", {}) or {}
            fut[d] = net
            save("fut.json", fut)
        mark("外資臺股期貨未平倉淨口數（期交所 OpenAPI）", bool(d), msg=f"資料日 {d}")
    except Exception as e:  # noqa: BLE001
        mark("外資臺股期貨未平倉淨口數（期交所 OpenAPI）", False, msg=e)


def step_tdcc():
    try:
        d, agg = S.tdcc_dispersion()
        d = S.roc_to_ymd(d) or d
        if d and agg and load(f"tdcc/{d}.json.gz") is None:
            save(f"tdcc/{d}.json.gz", {"date": d, "rows": agg})
        mark("集保戶股權分散表（集保結算所，每週）", True, len(agg), f"資料日 {d}")
    except Exception as e:  # noqa: BLE001
        mark("集保戶股權分散表（集保結算所，每週）", False, msg=e)


def step_sitca():
    # --- 月前十大持股 ---
    try:
        hidden, sel, months, classes = S.sitca_top10_open()
        classes = [c for c in S.ETF_CLASSES if c in classes]
        idx = load("hold/index.json", {})
        want = sorted(months)[-HOLD_MONTHS:]
        latest = want[-1] if want else None
        n_req = 0
        for ym in sorted(want, reverse=True):
            info = idx.get(ym, {})
            age = (TODAY - parse_ymd(info["at"])).days if info.get("at") else 999
            if info.get("done") and not (ym == latest and age >= 5):
                continue
            if used() > 0.85:
                break
            data = {} if (ym == latest and info.get("done")) else (load(f"hold/{ym}.json", {}) or {})
            done_cls = set() if (ym == latest and info.get("done")) else set(info.get("cls", []))
            try:
                hidden, sel, _, _ = S.sitca_top10_open(ym)
            except Exception as e:  # noqa: BLE001
                print("  sitca open", ym, e)
                continue
            for cls in classes:
                if cls in done_cls:
                    continue
                try:
                    res = S.sitca_top10(hidden, sel, ym, cls)
                    for k, v in res.items():
                        data[k] = v
                    done_cls.add(cls)
                    n_req += 1
                except Exception as e:  # noqa: BLE001
                    print("  sitca top10", ym, cls, e)
            save(f"hold/{ym}.json", data)
            idx[ym] = {"cls": sorted(done_cls), "done": len(done_cls) == len(classes), "at": ymd(TODAY), "n": len(data)}
            save("hold/index.json", idx)
        mark("基金投資明細－月前十大（投信投顧公會）", True, len(idx), f"最新月份 {latest}")
    except Exception as e:  # noqa: BLE001
        mark("基金投資明細－月前十大（投信投顧公會）", False, msg=e)

    # --- 年度各項費用比率 ---
    for year in (TODAY.year - 1,):
        cur = load(f"etf/fee_{year}.json")
        if cur and (TODAY - parse_ymd(cur.get("at", "20000101"))).days < 30:
            mark("各項費用比率－全年（投信投顧公會）", True, len(cur.get("rows", {})), f"{year} 年（沿用快取）")
            continue
        try:
            rows, names = S.sitca_fee(year)
            save(f"etf/fee_{year}.json", {"year": year, "at": ymd(TODAY), "rows": rows, "names": names})
            mark("各項費用比率－全年（投信投顧公會）", True, len(rows), f"{year} 年")
        except Exception as e:  # noqa: BLE001
            mark("各項費用比率－全年（投信投顧公會）", bool(cur), msg=f"{year} 年：{e}")


def step_fundamentals():
    info = guarded("公司基本資料（證交所、櫃買 OpenAPI）")(S.company_info)()
    if info:
        save("fund/company.json", {**(load("fund/company.json", {}) or {}), **info})   # 單一市場失敗時保留另一市場舊資料
    try:
        ym, rev, ind = S.monthly_revenue()
        if ym and rev:
            save(f"rev/{ym}.json", rev)
            save("fund/industry_names.json", {**(load("fund/industry_names.json", {}) or {}), **ind})
        mark("每月營業收入（證交所、櫃買 OpenAPI）", bool(rev), len(rev or {}), f"資料年月 {ym}")
    except Exception as e:  # noqa: BLE001
        mark("每月營業收入（證交所、櫃買 OpenAPI）", False, msg=e)
    try:
        p, fin = S.financials()
        if p and fin:
            save(f"fin/{p}.json", fin)
        mark("綜合損益表／資產負債表（證交所、櫃買 OpenAPI）", bool(fin), len(fin or {}), f"期間 {p}")
    except Exception as e:  # noqa: BLE001
        mark("綜合損益表／資產負債表（證交所、櫃買 OpenAPI）", False, msg=e)
    try:
        items = S.news_today()
        by_month = {}
        for c, d, t, subj, body in items:
            by_month.setdefault(d[:6], []).append([c, d, t, subj, body])
        for m, rows in by_month.items():
            cur = load(f"news/{m}.json", []) or []
            seen = {(r[0], r[1], r[2], r[3]) for r in cur}
            cur += [r for r in rows if (r[0], r[1], r[2], r[3]) not in seen]
            save(f"news/{m}.json", cur)
        mark("每日重大訊息（證交所、櫃買 OpenAPI）", True, len(items))
    except Exception as e:  # noqa: BLE001
        mark("每日重大訊息（證交所、櫃買 OpenAPI）", False, msg=e)
    dv = guarded("股利分派情形（證交所、櫃買 OpenAPI）")(S.stock_dividends)()
    if dv:
        save("fund/div.json", {**(load("fund/div.json", {}) or {}), **dv})


def backfill():
    """由近到遠回補；時間用完就停，下次執行會接續。"""
    done = set(day_list())
    n = 0
    for d in weekdays_back(BACKFILL_DAYS):
        if used() > 0.88:
            print("backfill: 時間預算用完，下次接續")
            break
        if d in CLOSED:
            continue
        age = (TODAY - parse_ymd(d)).days
        parts = ({"oq"} | ({"ti", "oi"} if age <= FULL_DAYS else set()) | ({"tm", "om"} if age <= MARGIN_DAYS else set())
                 | (LIGHT_PARTS if age <= LIGHT_DAYS else set()))
        if d in done:
            day = load_day(d)
            if all(k in day for k in parts) and "tq" in day and ("mk" in day or age > LIGHT_DAYS):
                continue
        st = update_day(d, parts)
        n += 1
        if n % 20 == 0:
            save("closed.json", sorted(CLOSED))
            print(f"backfill: {n} 天，目前 {d}", flush=True)
    # 補行交易日（2018 年以前偶有週六交易）：以大盤指數歷史裡的實際交易日為準，補上平日迴圈沒走到的日子
    ix = load("index.json", {}) or {}
    for d in sorted(set(ix.get("T", {})) - set(day_list()), reverse=True):
        age = (TODAY - parse_ymd(d)).days
        if age > BACKFILL_DAYS or age <= 2 or used() > 0.9:
            continue
        update_day(d, {"oq"} | ({"ti", "oi"} if age <= FULL_DAYS else set()))
        print(f"backfill: 補行交易日 {d}", flush=True)
    save("closed.json", sorted(CLOSED))
    have = day_list()
    mark("歷史行情與法人回補", True, len(have), f"{have[0] if have else '-'} ~ {have[-1] if have else '-'}")


def save_progress():
    """還剩多少沒補完（給排程判斷要不要自動接續下一輪）。"""
    left = 0
    for d in weekdays_back(BACKFILL_DAYS):
        if d in CLOSED or (TODAY - parse_ymd(d)).days <= 2:
            continue
        day = load_day(d)
        need = ("tq", "oq", "ti", "oi") if (TODAY - parse_ymd(d)).days <= FULL_DAYS else ("tq", "oq")
        if not all(k in day for k in need):
            left += 1
    idx = load("hold/index.json", {}) or {}
    hold_done = sum(1 for v in idx.values() if v.get("done"))
    meta = load("etf/meta.json", {}) or {}
    spec_left = sum(1 for e in meta.values() if "spec" not in e and "spec_miss" not in e)
    ixd = (load("index.json", {}) or {}).get("done", {"T": [], "O": []})
    index_left = max(0, BACKFILL_DAYS // 30 - min(len(ixd.get("T", [])), len(ixd.get("O", []))))
    prog = {"backfill_left": left, "index_months_left": index_left, "hold_months_done": hold_done, "hold_months_want": HOLD_MONTHS, "spec_left": spec_left,
            "more": bool(left > 3 or hold_done < min(HOLD_MONTHS, 12) or spec_left > 5 or index_left > 2)}
    save("progress.json", prog)
    print("[progress]", prog, flush=True)


def step(name):
    import time
    print(f"\n=== {name}（已執行 {int((time.time() - T0) / 60)} 分）===", flush=True)


def main():
    if not LIGHT and load("index.json") is None and C.MAX_MINUTES > 26:
        C.MAX_MINUTES = 26      # 第一次建立大盤資料：這一輪縮短，先讓溫度計上線，回補由下一輪接續
        print("首次建立大盤指數資料：本輪時間上限縮短為 26 分鐘")
    step("最新交易日")
    got = latest_days()
    mark("每日收盤行情／三大法人／融資融券（證交所、櫃買中心）", bool(got), len(got), f"最新交易日 {got[0] if got else '無'}")
    step("本益比與淨值")
    step_pe()
    step_nav()
    step("大盤指數")
    step_index(0 if LIGHT else INDEX_MONTHS_PER_RUN)
    if not LIGHT:
        step("ETF 清單與規格")
        step_etf_meta()
        step("除權息與配息")
        step_corp_actions()
        step("個股基本面")
        step_fundamentals()
        step("集保")
        step_tdcc()
        step("投信投顧公會（背景）＋歷史回補")
        th = threading.Thread(target=step_sitca, daemon=True)
        th.start()
        backfill()
        th.join(timeout=max(60, (0.97 - used()) * C.MAX_MINUTES * 60))
        save_progress()
    for h, (n, sec, by) in sorted(STATS.items()):
        print(f"[stats] {h}: {n} 次，平均 {sec / n:.1f}s，共 {by / 1e6:.1f}MB")
    if HOST_DOWN:
        mark("無法連線的主機", False, len(HOST_DOWN), "、".join(sorted(HOST_DOWN)))
    prev = load("status.json", {}) or {}
    prev.pop("無法連線的主機", None)
    prev.pop("ETF 收益分配（證交所、櫃買中心）", None)   # v1.0 的舊名稱
    prev.update(STATUS)
    save("status.json", prev)


if __name__ == "__main__":
    main()
