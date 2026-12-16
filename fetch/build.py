"""把 store/ 的累積資料建成網站用的靜態 JSON（dist/data）。不連網。"""
import bisect
import datetime as dt
import difflib
import json
import math
import os
import re
import shutil
import statistics
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import ROOT, STORE, TZ, day_list, load, load_day, parse_ymd, r2  # noqa: E402

DIST = Path(os.environ.get("GUHAI_DIST", ROOT / "dist"))
MAX_DAYS = int(os.environ.get("SERIES_DAYS", "560"))
# 上市、上櫃與代碼表對同一產業的叫法不一，統一成上市的名稱，產業比較與穿透才不會拆成兩列
IND_ALIAS = {"金融保險": "金融保險業", "金融業": "金融保險業", "農業科技": "農業科技業"}
VERSION = "1.3"

IND = {"01": "水泥工業", "02": "食品工業", "03": "塑膠工業", "04": "紡織纖維", "05": "電機機械", "06": "電器電纜",
       "08": "玻璃陶瓷", "09": "造紙工業", "10": "鋼鐵工業", "11": "橡膠工業", "12": "汽車工業", "14": "建材營造",
       "15": "航運業", "16": "觀光餐旅", "17": "金融保險業", "18": "貿易百貨", "19": "綜合", "20": "其他",
       "21": "化學工業", "22": "生技醫療業", "23": "油電燃氣業", "24": "半導體業", "25": "電腦及週邊設備業",
       "26": "光電業", "27": "通信網路業", "28": "電子零組件業", "29": "電子通路業", "30": "資訊服務業",
       "31": "其他電子業", "32": "文化創意業", "33": "農業科技業", "34": "電子商務", "35": "綠能環保",
       "36": "數位雲端", "37": "運動休閒", "38": "居家生活", "80": "管理股票", "91": "存託憑證"}


def wj(rel, obj):
    p = DIST / "data" / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def px(x):
    if x is None:
        return None
    return round(x, 3 if abs(x) < 10 else 2)


# ------------------------------------------------------------ 技術指標（與前端同一套定義）
def sma(a, n):
    out, s = [None] * len(a), 0.0
    for i, v in enumerate(a):
        s += v
        if i >= n:
            s -= a[i - n]
        if i >= n - 1:
            out[i] = s / n
    return out


def ema(a, n):
    out, k, e = [], 2 / (n + 1), None
    for v in a:
        e = v if e is None else e + k * (v - e)
        out.append(e)
    return out


def rsi(c, n=14):
    if len(c) <= n:
        return None
    g = l = 0.0
    for i in range(1, n + 1):
        d = c[i] - c[i - 1]
        g += max(d, 0)
        l += max(-d, 0)
    g /= n
    l /= n
    for i in range(n + 1, len(c)):
        d = c[i] - c[i - 1]
        g = (g * (n - 1) + max(d, 0)) / n
        l = (l * (n - 1) + max(-d, 0)) / n
    return 100.0 if l == 0 else 100 - 100 / (1 + g / l)


def kd(h, l, c, n=9):
    k = d = 50.0
    for i in range(len(c)):
        if i < n - 1:
            continue
        hh, ll = max(h[i - n + 1:i + 1]), min(l[i - n + 1:i + 1])
        rsv = 50.0 if hh == ll else (c[i] - ll) / (hh - ll) * 100
        k = k * 2 / 3 + rsv / 3
        d = d * 2 / 3 + k / 3
    return k, d


def macd_hist(c):
    if len(c) < 35:
        return None
    dif = [a - b for a, b in zip(ema(c, 12), ema(c, 26))]
    sig = ema(dif, 9)
    return dif[-1] - sig[-1]


def ret(c, n):
    return None if len(c) <= n or not c[-1 - n] else (c[-1] / c[-1 - n] - 1) * 100


def ret_cal(dts, c, n, cal):
    """近 n 個交易日報酬，基準日取「共同交易日曆」往前 n 日（每檔都對同一天），
    該檔在基準日沒成交（分割前暫停交易、冷門標的）就用基準日之前最近一筆；基準日時還沒上市 → None。
    不用各檔自己的第 n 筆，否則暫停交易過的標的基準日會比別人早幾天，同指數的 ETF 會差出好幾個百分點。"""
    if len(cal) <= n or not c:
        return None
    j = bisect.bisect_right(dts, cal[-1 - n]) - 1
    if j < 0 or not c[j]:
        return None
    return (c[-1] / c[j] - 1) * 100


def vola(c, n=20):
    if len(c) <= n:
        return None
    r = [math.log(c[i] / c[i - 1]) for i in range(len(c) - n, len(c)) if c[i - 1] > 0 and c[i] > 0]
    return statistics.pstdev(r) * math.sqrt(252) * 100 if len(r) > 5 else None


# ------------------------------------------------------------ 讀取每日資料 -> 序列
MKT = {}   # date -> 大盤區塊（上市摘要 mk、上櫃家數 oh、法人金額 tb/ob、融資金額 mt/ot）


def load_series():
    """S＝近 MAX_DAYS 日的完整序列（K 線、法人、融資）；L＝全部回補日的 [日期, 收盤, 漲跌]（算長期含息報酬）。"""
    all_days = day_list()
    short = set(all_days[-MAX_DAYS:])
    S = defaultdict(lambda: {k: [] for k in ("d", "o", "h", "l", "c", "v", "val", "chg", "f", "t", "dl", "mg", "ms")})
    L = defaultdict(lambda: {"d": [], "c": [], "chg": []})
    market, names, oshares, pe, navs = {}, {}, {}, {}, defaultdict(list)
    latest = None
    loaded = []
    MKT.clear()
    have = {"inst": None, "margin": None, "nav": None}
    for d in all_days:
        day = load_day(d)
        if "tq" not in day:
            continue
        latest = d
        loaded.append(d)
        mk = {k: day[k] for k in ("mk", "oh", "tb", "ob", "mt", "ot") if day.get(k) is not None}
        if mk:
            MKT[d] = mk
        for mk, qk, ik, mgk in (("L", "tq", "ti", "tm"), ("O", "oq", "oi", "om")):
            q, inst, mg = day.get(qk) or {}, day.get(ik), day.get(mgk)
            if inst and not have["inst"]:
                have["inst"] = d
            if mg and not have["margin"]:
                have["margin"] = d
            for code, r in q.items():
                if len(r) == 3:                      # 精簡格式 [收盤, 漲跌, 張數]
                    if r[0] is None:
                        continue
                    lg = L[code]
                    lg["d"].append(d); lg["c"].append(r[0]); lg["chg"].append(r[1])
                    market[code] = mk
                    continue
                if r[3] is None or r[0] is None:
                    continue
                market[code] = mk
                lg = L[code]
                lg["d"].append(d); lg["c"].append(r[3]); lg["chg"].append(r[6])
                if d not in short:
                    continue
                s = S[code]
                s["d"].append(d)
                s["o"].append(r[0]); s["h"].append(r[1]); s["l"].append(r[2]); s["c"].append(r[3])
                s["v"].append(int(round(r[4] / 1000))); s["val"].append(r[5]); s["chg"].append(r[6])
                i3 = inst.get(code) if inst else None
                for k, j in (("f", 0), ("t", 1), ("dl", 2)):
                    s[k].append((i3[j] or 0) if i3 else (0 if inst is not None else None))
                m2 = mg.get(code) if mg else None
                s["mg"].append(m2[0] if m2 else None)
                s["ms"].append(m2[1] if m2 else None)
        if day.get("tn"):
            names.update({c: [n, "L"] for c, n in day["tn"].items()})
        if day.get("on"):
            names.update({c: [n, "O"] for c, n in day["on"].items()})
        if day.get("os"):
            oshares.update(day["os"])
        if day.get("pe"):
            pe = day["pe"]
        if day.get("nav"):
            have["nav"] = have["nav"] or d
            for code, v in day["nav"].items():
                navs[code].append([d] + v)
    meta = load("etf/meta.json", {}) or {}
    mis = (load("etf/mis.json", {}) or {}).get("nav", {})
    for code, e in meta.items():
        if S[code]["d"] or not latest:
            if code not in names and S[code]["d"]:
                names[code] = [e.get("name", code), e.get("m", "L")]
            continue
        v = mis.get(code) or (navs.get(code) or [[None] * 6])[-1][1:]
        p = (v[1] or v[4] or v[2]) if v else None
        if not p:
            del S[code]
            continue
        s = S[code]
        s["d"].append(latest)
        for k in ("o", "h", "l", "c"):
            s[k].append(p)
        for k, val in (("v", 0), ("val", 0), ("chg", None), ("f", None), ("t", None), ("dl", None), ("mg", None), ("ms", None)):
            s[k].append(val)
        if not L[code]["d"] or L[code]["d"][-1] != latest:
            L[code]["d"].append(latest); L[code]["c"].append(p); L[code]["chg"].append(None)
        market[code] = e.get("m", "L")
        names[code] = [e.get("name", code), market[code]]
    return loaded, latest, S, L, market, names, oshares, pe, navs, have


def find_holes(loaded):
    """回補尚未補到的交易日（兩個已載入日之間、非休市的平日）。跨越缺口時不能用『漲跌基準』推算事件。"""
    closed = set(load("closed.json", []) or [])
    prev_ok = {}
    for a, b in zip(loaded, loaded[1:]):
        d = parse_ymd(a) + dt.timedelta(days=1)
        end = parse_ymd(b)
        gap = False
        while d < end:
            if d.weekday() < 5 and d.strftime("%Y%m%d") not in closed:
                gap = True
                break
            d += dt.timedelta(days=1)
        prev_ok[b] = (a, not gap)
    return prev_ok


def nav_rows(nv, days):
    """[日期, 市價, 盤後預估淨值, 預估折溢價%, 官方淨值]。
    官方淨值在次一營業日才揭露（來源欄位為「前一營業日單位淨值」），所以最新一日只有預估值。"""
    official = {}
    for x in nv:
        i = days.index(x[0]) if x[0] in days else -1
        if i > 0 and x[5]:
            official[days[i - 1]] = x[5]
    return [[x[0], x[2], x[3], x[4], official.get(x[0])] for x in nv]


# 溫度計的指標、權重與線性對應區間（低於 lo ＝ 0 分、高於 hi ＝ 100 分），網站上原樣公開
RISK_PARTS = [
    ("ma240", "加權指數距年線（240 日均線）", 15, -20, 20, "%", "pv"),
    ("ma60", "加權指數距季線（60 日均線）", 10, -12, 12, "%", "pv"),
    ("hi", "加權指數距資料區間最高點", 15, -30, 0, "%", "pv"),
    ("r20", "加權指數近 1 月漲跌", 10, -12, 12, "%", "pv"),
    ("r60", "加權指數近 3 月漲跌", 5, -20, 20, "%", "pv"),
    ("volr", "成交金額對 20 日均量比", 5, 0.6, 1.6, "倍", "pv"),
    ("breadth", "站上季線的股票比例", 15, 10, 90, "%", ""),
    ("adv5", "近 5 日上漲家數占比", 5, 25, 75, "%", ""),
    ("inst20", "三大法人近 20 日買賣超 ÷ 日均成交金額", 10, -1.5, 1.5, "倍", ""),
    ("mg20", "融資餘額近 20 日變化", 10, -8, 8, "%", ""),
]
ZONES = [(20, "冰冷"), (40, "偏冷"), (60, "中性"), (80, "偏熱"), (101, "過熱")]
ZONE_TEXT = {
    "冰冷": "市場跌深、恐慌偏高，不代表已經落底。",
    "偏冷": "氣氛偏保守、弱勢股居多，可能續弱，也不代表已經便宜。",
    "中性": "多空訊號互見，沒有明顯過熱或恐慌。",
    "偏熱": "漲多、追價意願偏高，回檔時波動可能放大。",
    "過熱": "多數指標在高檔、情緒樂觀，不代表馬上會跌，但追高的風險較高。",
}


def _lin(x, lo, hi):
    return None if x is None else max(0.0, min(100.0, (x - lo) / (hi - lo) * 100))


def _score(vals, only=None):
    num_, den = 0.0, 0.0
    for k, _, w, lo, hi, _, grp in RISK_PARTS:
        if only and grp != only:
            continue
        sc = _lin(vals.get(k), lo, hi)
        if sc is not None:
            num_ += sc * w
            den += w
    return (num_ / den, den) if den else (None, 0)


def zone_of(score):
    return next(z for lim, z in ZONES if score < lim)


def build_risk(latest, universe, etf_set, L, ADJ):
    ix = load("index.json", {}) or {}
    T, O = ix.get("T", {}), ix.get("O", {})
    out = {"date": latest, "parts_def": [[k, n, w, lo, hi, u, g] for k, n, w, lo, hi, u, g in RISK_PARTS],
           "zones": [[lim if lim <= 100 else 100, z, ZONE_TEXT[z]] for lim, z in ZONES]}
    if not T:
        out["missing"] = "尚未取得加權指數資料"
        return out

    def series(M):
        ds = sorted(d for d in M if d <= latest)
        return ds, [M[d][0] for d in ds], [M[d][2] for d in ds]

    def stats(M, i=None):
        ds, c, val = series(M)
        if not ds:
            return None
        i = len(ds) - 1 if i is None else i
        cl = c[i]

        def ma(n):
            return sum(c[i - n + 1:i + 1]) / n if i >= n - 1 else None

        def dist(n):
            m = ma(n)
            return (cl / m - 1) * 100 if m else None

        def rr(n):
            return (cl / c[i - n] - 1) * 100 if i >= n and c[i - n] else None
        hi_i = max(range(i + 1), key=lambda j: c[j])
        v20 = [v for v in val[max(0, i - 20):i] if v]
        return {"date": ds[i], "close": cl, "chg": M[ds[i]][1], "chgp": (M[ds[i]][1] / (cl - M[ds[i]][1]) * 100) if M[ds[i]][1] is not None and cl != M[ds[i]][1] else None,
                "hi": c[hi_i], "hi_date": ds[hi_i], "from": ds[0], "n": i + 1, "hi_pct": (cl / c[hi_i] - 1) * 100,
                "ma20": dist(20), "ma60": dist(60), "ma120": dist(120), "ma240": dist(240),
                "r5": rr(5), "r20": rr(20), "r60": rr(60), "r120": rr(120),
                "val": val[i], "val20": sum(v20) / len(v20) if len(v20) >= 10 else None,
                "volr": val[i] / (sum(v20) / len(v20)) if (val[i] and len(v20) >= 10) else None}

    # 站上季線比例（個股，含息還原價）：逐日回算近 270 個交易日
    cnt, above = defaultdict(int), defaultdict(int)
    for code in universe:
        if code in etf_set:
            continue
        lc, ldts = ADJ[code]["lc"], L[code]["d"]
        n = len(lc)
        if n < 60:
            continue
        ps = [0.0]
        for v in lc:
            ps.append(ps[-1] + v)
        for i in range(max(59, n - 270), n):
            cnt[ldts[i]] += 1
            if lc[i] >= (ps[i + 1] - ps[i - 59]) / 60:
                above[ldts[i]] += 1
    breadth = {d: above[d] / cnt[d] * 100 for d in cnt if cnt[d] >= 300}

    tds, tc, tval = series(T)
    mdays = sorted(d for d in MKT if d <= latest)

    def market_vals(d):
        """某一日的『非價量』指標：上漲家數占比、法人、融資。資料不足回 None。"""
        v = {}
        j = mdays.index(d) if d in mdays else -1
        win5 = [x for x in mdays[max(0, j - 4):j + 1]] if j >= 0 else []
        adv = []
        for x in win5:
            up = (MKT[x].get("mk", {}).get("up") or 0) + (MKT[x].get("oh", {}).get("up") or 0)
            dn = (MKT[x].get("mk", {}).get("dn") or 0) + (MKT[x].get("oh", {}).get("dn") or 0)
            if up + dn > 300:
                adv.append(up / (up + dn) * 100)
        v["adv5"] = sum(adv) / len(adv) if len(adv) >= 3 else None
        win20 = mdays[max(0, j - 19):j + 1] if j >= 0 else []
        ins = [(MKT[x].get("tb", {}).get("tot"), MKT[x].get("ob", {}).get("tot")) for x in win20]
        ins = [a + (b or 0) for a, b in ins if a is not None]
        tv = [(T.get(x, [0, 0, 0])[2] or 0) + (O.get(x, [0, 0, 0])[2] or 0) for x in win20]
        tv = [x for x in tv if x]
        v["inst20"] = sum(ins) / (sum(tv) / len(tv)) if (len(ins) >= 18 and tv) else None
        v["_inst_n"] = len(ins)
        mg = [(x, (MKT[x].get("mt") or 0) + (MKT[x].get("ot") or 0)) for x in mdays[max(0, j - 20):j + 1] if MKT[x].get("mt")]
        v["mg20"] = (mg[-1][1] / mg[0][1] - 1) * 100 if (len(mg) >= 19 and mg[0][1]) else None
        return v

    hist = []
    start = max(0, len(tds) - 250)
    for i in range(start, len(tds)):
        st = stats(T, i)
        vals = {k: st[k] for k in ("ma240", "ma60", "r20", "r60", "volr")}
        vals["hi"] = st["hi_pct"]
        pv, _ = _score(vals, "pv")
        vals["breadth"] = breadth.get(tds[i])
        vals.update(market_vals(tds[i]))
        full, den = _score(vals)
        hist.append([tds[i], None if pv is None else round(pv, 1), round(full, 1) if (full is not None and den >= 85) else None])
    st = stats(T)
    vals = {k: st[k] for k in ("ma240", "ma60", "r20", "r60", "volr")}
    vals["hi"] = st["hi_pct"]
    vals["breadth"] = breadth.get(st["date"])
    mv = market_vals(st["date"])
    vals.update(mv)
    score, den = _score(vals)
    parts = []
    for k, name, w, lo, hi, unit, grp in RISK_PARTS:
        sc = _lin(vals.get(k), lo, hi)
        parts.append({"k": k, "name": name, "w": w, "lo": lo, "hi": hi, "unit": unit, "val": r2(vals.get(k), 2),
                      "score": None if sc is None else round(sc, 1)})
    j = mdays.index(st["date"]) if st["date"] in mdays else -1

    def inst_sum(n):
        win = mdays[max(0, j - n + 1):j + 1] if j >= 0 else []
        acc = {"f": 0.0, "t": 0.0, "d": 0.0, "tot": 0.0, "n": 0}
        for x in win:
            a, b = MKT[x].get("tb"), MKT[x].get("ob") or {}
            if not a:
                continue
            acc["n"] += 1
            for kk in ("f", "t", "d", "tot"):
                acc[kk] += (a.get(kk) or 0) + (b.get(kk) or 0)
        return {kk: (round(v / 1e8, 1) if kk != "n" else v) for kk, v in acc.items()}

    mgs = [(x, (MKT[x].get("mt") or 0) + (MKT[x].get("ot") or 0), MKT[x].get("ot") is not None) for x in mdays[:j + 1] if MKT[x].get("mt")] if j >= 0 else []

    def mg_chg(n):
        return (mgs[-1][1] / mgs[-1 - n][1] - 1) * 100 if len(mgs) > n and mgs[-1 - n][1] else None
    today = MKT.get(st["date"], {})
    fut = load("fut.json", {}) or {}
    fds = sorted(fut)
    out.update({
        "score": None if score is None else round(score, 1), "zone": zone_of(score) if score is not None else None,
        "text": ZONE_TEXT[zone_of(score)] if score is not None else None, "weight_used": den,
        "parts": parts, "T": {k: (r2(v, 2) if isinstance(v, float) else v) for k, v in st.items()},
        "O": {k: (r2(v, 2) if isinstance(v, float) else v) for k, v in (stats(O) or {}).items()} or None,
        "adv": {"T": today.get("mk"), "O": today.get("oh")},
        "breadth": {"pct": r2(breadth.get(st["date"]), 1), "above": above.get(st["date"]), "n": cnt.get(st["date"])},
        "inst": {"d5": inst_sum(5), "d20": inst_sum(20)},
        "margin": {"amt": round(mgs[-1][1] / 1e8, 1) if mgs else None, "date": mgs[-1][0] if mgs else None,
                   "c5": r2(mg_chg(5), 2), "c20": r2(mg_chg(20), 2), "n": len(mgs), "maint": None},
        "fut": {"date": fds[-1], "net": fut[fds[-1]], "prev": fut[fds[-2]] if len(fds) > 1 else None} if fds else None,
        "hist": hist, "hist_full_from": next((h[0] for h in hist if h[2] is not None), None),
    })
    return out


SPLIT_WORDS = ("分割", "減資", "面額")


def adjust(lg, exrows, prev_ok):
    """含息還原（配息再投入口徑）。對長序列 lg 逐日找「當日參考價 ÷ 前一交易日收盤」的還原係數：
      1) 官方表：除權除息計算結果表、ETF 分割(反分割)恢復買賣參考價（用表內自帶的前收與參考價，不受缺日影響）
      2) 沒有官方列時，用當日官方漲跌回推參考價（收盤 − 漲跌）；只在前一筆確實是前一交易日時才用
      3) 兩者都沒有、價格卻跳動超過 20% → 記為 gap（無法確認，含息報酬可能不完整）
    回傳 (events, cumf, splitf, gaps)；cumf[i]＝第 i 日價格要乘的還原係數，splitf 只含分割類事件（算填息用）。"""
    d, c, chg = lg["d"], lg["c"], lg["chg"]
    n = len(c)
    fac, sfac = [1.0] * n, [1.0] * n
    events, gaps = [], []
    for i in range(1, n):
        prev = c[i - 1]
        f, kind = None, None
        ex = exrows.get(d[i]) if exrows else None
        adjacent = prev_ok.get(d[i], (None, False)) == (d[i - 1], True)
        if ex and ex[0] and ex[1] and ex[0] > 0:
            f, kind = ex[1] / ex[0], ex[3] or "除權息"
        elif chg[i] is not None and prev and adjacent:
            ref = c[i] - chg[i]
            if ref > 0 and abs(ref / prev - 1) > 0.003:
                f = ref / prev
                kind = "分割／減資等（依當日漲跌基準推算）" if abs(f - 1) > 0.15 else "除權息（依當日漲跌基準推算）"
        elif chg[i] is None and prev and adjacent and abs(c[i] / prev - 1) > 0.2:
            gaps.append([d[i], round((c[i] / prev - 1) * 100, 1)])
        if f and 0.02 < f < 50 and abs(f - 1) > 1e-6:
            fac[i] = f
            if any(w in kind for w in SPLIT_WORDS):
                sfac[i] = f
            events.append([d[i], round(f, 6), kind])
    cumf, splitf = [1.0] * n, [1.0] * n
    cum = scum = 1.0
    for i in range(n - 1, 0, -1):
        cum *= fac[i]
        scum *= sfac[i]
        cumf[i - 1], splitf[i - 1] = cum, scum
    return events, cumf, splitf, gaps


def stock_divm(exrows, cut, latest):
    """個股近 12 個月的現金股利（依除息月份）：只取官方表中純「息」的列；「權息」合併者無法拆出現金部分，另計數。"""
    out, mixed = {}, 0
    for d, r in (exrows or {}).items():
        if not (cut < d <= latest):
            continue
        if r[3] == "息" and r[2]:
            mth = str(int(d[4:6]))
            out[mth] = round(out.get(mth, 0) + r[2], 4)
        elif r[3] and "息" in r[3]:
            mixed += 1
    return {"m": out, "mixed": mixed}


def max_dd(c):
    peak, mdd = None, 0.0
    for v in c:
        peak = v if peak is None or v > peak else peak
        if peak:
            mdd = min(mdd, v / peak - 1)
    return mdd * 100 if c else None


def fill_records(lg, splitf, divs, prev_ok):
    """填息紀錄：除息日起第幾個交易日，收盤價首次 ≥ 除息前一交易日收盤價（分割已還原、未含息）。
    回傳 [[除息日, 配息, 除息前收盤, 填息天數或 None, 已過交易日數]]"""
    d, n = lg["d"], len(lg["d"])
    idx = {x: i for i, x in enumerate(d)}
    rs = [v * f for v, f in zip(lg["c"], splitf)]
    out = []
    for exd, pay, amt in divs:
        i = idx.get(exd)
        if i is None or i == 0 or not amt or prev_ok.get(exd, (None, False)) != (d[i - 1], True):
            continue
        base = rs[i - 1]
        days = next((j - i + 1 for j in range(i, n) if rs[j] >= base - 1e-9), None)
        out.append([exd, amt, px(base), days, n - i])
    return out


# ------------------------------------------------------------ ETF 分類（多標籤，依名稱＋指數）
ISSUERS = ["元大", "國泰", "富邦", "群益", "復華", "中信", "中國信託", "統一", "凱基", "永豐", "台新", "兆豐", "第一金", "野村",
           "安聯", "摩根", "街口", "新光", "大華", "聯博", "貝萊德", "富蘭克林華美", "華南永昌", "合庫", "玉山", "聯邦",
           "施羅德", "東方匯理", "匯理", "瀚亞", "景順", "路博邁", "保德信", "台中銀", "FT", "FH"]
THEMES = [
    ("AI", r"AI|人工智慧|機器人|智慧"),
    ("半導體", r"半導體|晶圓|晶片|IC設計|費城|SOX"),
    ("科技", r"科技|資訊|電子|5G|通訊|網路|雲端|數位|NASDAQ|那斯達克|納斯達克|FANG|尖牙|創新|元宇宙|資安|軟體|MAG7|電商"),
    ("電力基建", r"電力|基建|基礎建設|公用事業|電網|核能|電廠|重電"),
    ("金融", r"金融|銀行|保險|金控"),
    ("高股息", r"高股息|高息|股息|優息|股利|豐收|鑫收|息收|收益成長|優選收益|入息|月配|Dividend"),
    ("ESG", r"ESG|永續|低碳|公司治理|綠色|減碳|淨零"),
    ("電動車", r"電動車|智能車|智慧車|電池|車用|未來車|EV"),
    ("醫療生技", r"醫療|生技|健康|製藥|基因|醫材"),
    ("綠能", r"綠能|潔淨能源|太陽能|綠電|再生能源|氣候|能源轉型|低碳|綠色能源"),
    ("航太衛星", r"航太|太空|衛星|國防|軍工|低軌"),
    ("REITs", r"REIT|不動產|房地產"),
    ("黃金原物料", r"黃金|白銀|原油|石油|黃豆|銅|原物料|商品|礦業|天然氣"),
    ("特別股", r"特別股"),
]
MARKETS = [
    ("美國", r"美國|美股|美債|標普|S&P|NASDAQ|那斯達克|納斯達克|道瓊|費城|羅素|MAG7|FANG|尖牙"),
    ("中國／香港", r"中國|陸股|滬|深|上証|上證|A50|恒生|恆生|香港|港股|中概|中証|中證"),
    ("日本", r"日本|日經|東證|日股"),
    ("印度", r"印度|Nifty"),
    ("越南", r"越南"),
    ("歐洲", r"歐洲|歐元|德國|英國|STOXX"),
    ("韓國", r"韓國|KOSPI"),
    ("新興／亞洲", r"新興|亞洲|亞太|東協|東南亞"),
    ("全球", r"全球|世界|環球|國際"),
]


def issuer_short(issuer, name):
    for k in ISSUERS:
        if issuer and k in issuer:
            return {"中國信託": "中信", "匯理": "東方匯理"}.get(k, k)
    for k in ISSUERS:
        if name.startswith(k):
            return {"中國信託": "中信", "FT": "富蘭克林華美", "FH": "復華", "匯理": "東方匯理"}.get(k, k)
    return (issuer or "其他").replace("證券投資信託股份有限公司", "").replace("投信", "")[:6] or "其他"


BUCKET_ORDER = {}


def bucket(v, edges, labels, none="無資料"):
    BUCKET_ORDER.setdefault(tuple(labels), labels + [none])
    if v is None:
        return none
    for e, lab in zip(edges, labels):
        if v < e:
            return lab
    return labels[-1]


def classify(code, e, m):
    """回傳 tags: {群組: [值…]}；m 為數值指標 dict。"""
    name = e.get("name", "")
    spec = e.get("spec") or {}
    text = " ".join([name, e.get("full", ""), e.get("index", ""), spec.get("idx_desc", ""), spec.get("cat", ""), e.get("ftype", "")])
    ftype = e.get("ftype", "") + spec.get("cat", "")
    suffix = code[-1] if code[-1].isalpha() else ""
    active = suffix in ("A", "D") and len(code) == 6 or name.startswith("主動") or "主動式" in ftype
    lev = suffix in ("L", "R") or bool(re.search(r"正2|反1|槓桿|反向|單日正向|單日反向", text))
    fut = suffix == "U" or "期貨信託" in text or "期貨ETF" in ftype or "期貨" in ftype
    bond = suffix == "B" or (suffix == "D" and active) or "債" in ftype or e.get("tptype") == "bond"
    bal = suffix == "T" or bool(re.search(r"平衡|多重資產|股債", ftype + name))
    foreign = e.get("foreign") == "是" or "國外" in ftype or "跨國" in ftype or e.get("tptype") == "foreign" or "境外" in ftype
    mk = [lab for lab, pat in MARKETS if re.search(pat, text, re.I)]
    if mk:
        foreign = True if not re.search(r"台灣|臺灣|台股", name) or foreign else foreign
    if bond and not foreign and not re.search(r"台灣|臺灣|櫃買|新臺幣|國內", text):
        foreign = True
    types = ["上市" if e.get("m") == "L" else "上櫃"]
    if active:
        types.append("主動式")
    if lev:
        types.append("槓桿反向")
    if fut:
        types.append("期貨型")
    if bond:
        types.append("債券型")
    if bal:
        types.append("平衡型")
    if not bond and not fut and not bal and not lev:
        types.append("股票型")
    if foreign:
        types.append("海外成分")
    themes = [lab for lab, pat in THEMES if re.search(pat, text, re.I) and not (lab == "高股息" and bond)]
    if not foreign and not bond and not fut:
        mk = ["台灣"] + mk
    tags = {"市場與類型": types, "投資方向": themes, "各市場": mk or (["台灣"] if not foreign else ["其他／未分類"])}
    if bond:
        bt = []
        for lab, pat in (("公債", r"公債|政府債|美債(?!.*公司)|國債"), ("投資等級公司債", r"投資等級|投等|A級|BBB|AAA|AA|公司債|優質"),
                         ("非投資等級債", r"非投資等級|非投等|非投|高收益"), ("金融債", r"金融債|銀行債|金融"),
                         ("新興市場債", r"新興|主權債"), ("產業債", r"科技|電信|醫療|公用|能源|電能"),
                         ("通膨／特殊", r"抗通膨|TIPS|浮動|可轉債")):
            if re.search(pat, text):
                bt.append(lab)
        if "非投資等級債" in bt and "投資等級公司債" in bt:
            bt.remove("投資等級公司債")
        tags["債券類"] = bt or ["其他債券"]
        mt = re.search(r"(\d+)\s*[-~至]\s*(\d+)\s*年?|(\d+)\s*年?(?:期)?\s*(?:\+|以上)|(\d+)\s*年", name + " " + e.get("index", ""))
        yrs = None
        if mt:
            yrs = float(mt.group(2) or mt.group(3) or mt.group(4))
            if mt.group(1) and not mt.group(2):
                yrs = float(mt.group(1))
        tags["債券年期"] = [bucket(yrs, [3.01, 10.01], ["短期（≤3年）", "中期（3–10年）", "長期（>10年）"], "未標示年期")]
        cr = "非投資等級" if "非投資等級債" in bt else ("公債" if "公債" in bt else ("投資等級" if ("投資等級公司債" in bt or "金融債" in bt) else "未標示"))
        tags["債券信用"] = [cr]
    iss = issuer_short(e.get("issuer", ""), name)
    tags["發行公司"] = [iss]
    if active:
        tags["主動式發行公司"] = [iss]
        tags["主動式經理人"] = [e.get("manager") or "無資料"]
    freq = m.get("freq") or "無資料"
    tags["配息頻率"] = [freq]
    tags["殖利率"] = [bucket(m.get("yld"), [0.0001, 2, 4, 6, 8], ["近一年未配息", "<2%", "2–4%", "4–6%", "6–8%", "≥8%"])]
    tags["規模"] = [bucket(m.get("aum"), [10, 50, 100, 500, 1000], ["<10億", "10–50億", "50–100億", "100–500億", "500–1000億", "≥1000億"])]
    tags["費用率"] = [bucket(m.get("ter"), [0.2, 0.5, 1.0], ["<0.2%", "0.2–0.5%", "0.5–1%", "≥1%"])]
    tags["成立年限"] = [bucket(m.get("age"), [1, 3, 5, 10], ["未滿1年", "1–3年", "3–5年", "5–10年", "10年以上"])]
    rb = lambda v: bucket(v, [-10, 0, 10, 20], ["跌逾10%", "跌0–10%", "漲0–10%", "漲10–20%", "漲逾20%"], "資料不足")  # noqa: E731
    tags["近1月漲跌（含息）"], tags["近3月漲跌（含息）"], tags["近1年漲跌（含息）"] = [rb(m.get("r20"))], [rb(m.get("r60"))], [rb(m.get("r250"))]
    tags["風險"] = [bucket(m.get("vola"), [10, 20, 35], ["低波動（<10%）", "中波動（10–20%）", "高波動（20–35%）", "極高波動（≥35%）"], "資料不足")]
    tags["折溢價"] = [bucket(m.get("prem"), [-1, 0, 1], ["折價逾1%", "折價0–1%", "溢價0–1%", "溢價逾1%"])]
    tags["成交量"] = [bucket(m.get("vol20"), [100, 1000, 10000], ["日均<100張", "日均100–1千張", "日均1千–1萬張", "日均≥1萬張"], "資料不足")]
    if not bond and not fut:
        tags["台積電占比"] = [bucket(m.get("tsmc"), [0.0001, 10, 20, 30], ["前十大無台積電", "<10%", "10–20%", "20–30%", "≥30%"])]
    tags["集中度"] = [bucket(m.get("top10"), [30, 50, 70], ["前十大<30%", "前十大30–50%", "前十大50–70%", "前十大≥70%"])]
    return tags


TAG_GROUPS = [
    ["市場與類型", ["市場與類型"]],
    ["投資方向", ["投資方向", "各市場", "債券類"]],
    ["進階細分", ["配息頻率", "殖利率", "發行公司", "規模", "費用率", "成立年限", "近1月漲跌（含息）", "近3月漲跌（含息）", "近1年漲跌（含息）", "風險",
              "折溢價", "成交量", "台積電占比", "集中度", "債券年期", "債券信用", "主動式發行公司", "主動式經理人"]],
]
TAG_ORDER = {
    "市場與類型": ["上市", "上櫃", "股票型", "債券型", "主動式", "槓桿反向", "期貨型", "平衡型", "海外成分"],
    "投資方向": [t[0] for t in THEMES],
    "各市場": ["台灣"] + [t[0] for t in MARKETS] + ["其他／未分類"],
    "配息頻率": ["月配", "雙月配", "季配", "半年配", "年配", "不配息", "無資料"],
}


# ------------------------------------------------------------ 公會名稱對應
def norm_name(n):
    n = n or ""
    for _ in range(3):
        n = re.sub(r"[（(][^（()）]*(本基金|配息|基金之|風險|平準金|本子基金)[^（()）]*[)）]", "", n)
    if "傘型" in n and "基金之" in n:
        n = n.split("基金之", 1)[1]
    n = re.sub(r"證券投資信託基金|期貨信託基金|指數股票型|交易所交易|基金|ETF|[\s（()）\-＋+．.&,，、]", "", n, flags=re.I)
    return n.replace("臺", "台").upper()


def build_name_map(meta, fee, hold_names):
    """回傳 (公會基金名稱 -> ETF 代號, 統編 -> 代號)。
    順序：統編直接對應（上市）→ 正規化名稱完全相同 → 同投信、尚未被對應者之間一對一模糊比對。"""
    uid2code, by_norm = {}, {}
    for c, e in meta.items():
        if e.get("uid"):
            uid2code[e["uid"]] = c
    fee_names = (fee or {}).get("names", {})
    fee_rows = (fee or {}).get("rows", {})
    for uid, c in uid2code.items():
        if uid in fee_names:
            by_norm[norm_name(fee_names[uid])] = c
    for c, e in meta.items():
        for nm in (e.get("full"), (e.get("spec") or {}).get("fullname")):
            if nm:
                by_norm.setdefault(norm_name(nm), c)
    is_etf_cls = lambda uid: str(fee_rows.get(uid, {}).get("cls", "")).startswith(("AH", "AL"))  # noqa: E731
    cand = set(hold_names) | {nm for uid, nm in fee_names.items() if is_etf_cls(uid)}
    name2code, used = {}, set()
    for nm in cand:
        c = by_norm.get(norm_name(nm))
        if c:
            name2code[nm] = c
            used.add(c)
    free_codes = {k: c for k, c in by_norm.items() if c not in used}
    pairs = []
    for nm in cand - set(name2code):
        k = norm_name(nm)
        for k2, c in free_codes.items():
            if k[:2] != k2[:2]:
                continue
            r = difflib.SequenceMatcher(None, k, k2).ratio()
            if r >= 0.84:
                pairs.append((r, nm, c))
    for r, nm, c in sorted(pairs, reverse=True):
        if nm not in name2code and c not in used:
            name2code[nm] = c
            used.add(c)
    return name2code, uid2code


def main():
    if (DIST / "data").exists():
        shutil.rmtree(DIST / "data")
    web = ROOT / "web"
    DIST.mkdir(parents=True, exist_ok=True)
    for f in web.iterdir():
        if f.is_file():
            shutil.copy(f, DIST / f.name)

    days, latest, S, L, market, names, oshares, pe, navs, have = load_series()
    prev_ok = find_holes(days)
    n_holes = sum(1 for v in prev_ok.values() if not v[1])
    if not latest:
        print("store 內沒有任何交易日資料，無法建置")
        sys.exit(1)
    ld = parse_ymd(latest)
    company = load("fund/company.json", {}) or {}
    ind_names = load("fund/industry_names.json", {}) or {}
    exright = (load("exright.json", {}) or {}).get("rows", {})
    meta = load("etf/meta.json", {}) or {}
    etf_div = (load("etf/div.json", {}) or {}).get("rows", {})
    stock_div = load("fund/div.json", {}) or {}
    status = load("status.json", {}) or {}

    # 宇宙：個股＝最近 5 個交易日內有成交；ETF＝清單上全部（久未成交者沿用最後成交價）
    recent = set(days[-5:])
    universe = sorted(c for c, s in S.items() if s["d"] and c in names and (s["d"][-1] in recent or c in meta))
    etf_codes = [c for c in universe if c in meta]
    etf_set = set(etf_codes)

    # 累積型資料
    rev_hist = defaultdict(list)
    for f in sorted((STORE / "rev").glob("*.json")) if (STORE / "rev").exists() else []:
        for c, v in json.loads(f.read_text(encoding="utf-8")).items():
            rev_hist[c].append([f.stem] + v)
    fin_hist = defaultdict(list)
    for f in sorted((STORE / "fin").glob("*.json")) if (STORE / "fin").exists() else []:
        for c, v in json.loads(f.read_text(encoding="utf-8")).items():
            fin_hist[c].append(v)
    news = defaultdict(list)
    for f in sorted((STORE / "news").glob("*.json"))[-4:] if (STORE / "news").exists() else []:
        for r in json.loads(f.read_text(encoding="utf-8")):
            news[r[0]].append(r[1:])
    tdcc = defaultdict(list)
    tdcc_dates = []
    for f in sorted((STORE / "tdcc").glob("*.json.gz"))[-60:] if (STORE / "tdcc").exists() else []:
        j = load(f"tdcc/{f.name}")
        tdcc_dates.append(j["date"])
        for c, v in j["rows"].items():
            tdcc[c].append([j["date"]] + v)

    # ---------------- 個股／ETF 序列與指標 ----------------
    KEYS = ["code", "name", "m", "etf", "ind", "c", "chg", "chgp", "vol", "val", "cap", "r5", "r20", "r60", "r120", "r250",
            "r750", "r1250", "ma20", "ma60", "rsi", "k", "d", "macdh", "volr", "f5", "t5", "d5", "i5", "i20", "i5p", "mg5", "big", "bigchg",
            "pe", "pb", "yld", "revyoy", "revcyoy", "eps", "opm", "roe", "debt", "vola", "hi52", "lo52", "n", "ln", "gaps"]
    rows, M = [], {}
    rets_for_corr = {}
    events_all, ADJ = {}, {}
    for code in universe:
        s, lg = S[code], L[code]
        raw_c, raw_chg = s["c"][-1], s["chg"][-1]
        events, cumf, splitf, gaps = adjust(lg, exright.get(code), prev_ok)
        events_all[code] = events
        fmap = dict(zip(lg["d"], cumf))
        for k in ("o", "h", "l", "c"):
            s[k] = [px(v * fmap.get(dd_, 1.0)) for v, dd_ in zip(s[k], s["d"])]
        lc = [v * f for v, f in zip(lg["c"], cumf)]          # 含息還原收盤（長序列）
        ADJ[code] = {"lc": lc, "splitf": splitf, "gaps": gaps}
        c, n = s["c"], len(s["c"])
        info = company.get(code, {})
        ind = "ETF" if code in etf_set else IND_ALIAS.get(*[ind_names.get(code) or IND.get(info.get("ind", ""), "") or "其他／未分類"] * 2)
        if code not in etf_set and re.match(r"^\d{4}[A-Z]$", code):
            ind = "特別股"
        ma20, ma60 = sma(c, 20)[-1] if n >= 20 else None, sma(c, 60)[-1] if n >= 60 else None
        kk, dd = kd(s["h"], s["l"], c) if n >= 9 else (None, None)
        v20 = sum(s["v"][-20:]) / min(n, 20)
        f5 = sum(x or 0 for x in s["f"][-5:]); t5 = sum(x or 0 for x in s["t"][-5:]); d5 = sum(x or 0 for x in s["dl"][-5:])
        i5, i20 = f5 + t5 + d5, sum((a or 0) + (b or 0) + (cc or 0) for a, b, cc in zip(s["f"][-20:], s["t"][-20:], s["dl"][-20:]))
        v5 = sum(s["v"][-5:])
        has_inst = any(x is not None for x in s["f"][-5:])
        mgv = [x for x in s["mg"][-6:] if x is not None]
        mg5 = (mgv[-1] / mgv[0] - 1) * 100 if len(mgv) >= 2 and mgv[0] else None
        td = tdcc.get(code, [])
        big = td[-1][4] if td else None
        bigchg = (td[-1][4] - td[-2][4]) if len(td) >= 2 else None
        p3 = pe.get(code) or [None, None, None]
        shares = info.get("shares") or oshares.get(code)
        cap = shares * raw_c / 1e8 if shares else None
        rv = rev_hist.get(code, [])
        fn = fin_hist.get(code, [])
        f0 = fn[-1] if fn else {}
        q = int(f0["p"][-1]) if f0.get("p") else None
        eq = f0.get("equity")
        roe = (f0["ni"] / eq * 100 * 4 / q) if (f0.get("ni") is not None and eq and q) else None
        opm = (f0["op"] / f0["rev"] * 100) if (f0.get("op") is not None and f0.get("rev")) else None
        debt = (f0["liab"] / f0["assets"] * 100) if (f0.get("liab") is not None and f0.get("assets")) else None
        win = c[-250:]
        m = dict(code=code, name=names[code][0], m=market[code], etf=1 if code in etf_set else 0, ind=ind, c=raw_c, chg=raw_chg,
                 chgp=r2(raw_chg / (raw_c - raw_chg) * 100) if (raw_chg is not None and raw_c - raw_chg) else None,
                 vol=s["v"][-1], val=r2(s["val"][-1] / 1e8, 2), cap=r2(cap, 1),
                 r5=r2(ret_cal(lg["d"], lc, 5, days)), r20=r2(ret_cal(lg["d"], lc, 20, days)), r60=r2(ret_cal(lg["d"], lc, 60, days)),
                 r120=r2(ret_cal(lg["d"], lc, 120, days)), r250=r2(ret_cal(lg["d"], lc, 250, days)),
                 r750=r2(ret_cal(lg["d"], lc, 750, days)), r1250=r2(ret_cal(lg["d"], lc, 1250, days)), ln=len(lc), gaps=len(gaps),
                 ma20=px(ma20), ma60=px(ma60), rsi=r2(rsi(c), 1), k=r2(kk, 1), d=r2(dd, 1), macdh=r2(macd_hist(c), 3),
                 volr=r2(s["v"][-1] / v20, 2) if v20 else None, f5=f5 if has_inst else None, t5=t5 if has_inst else None,
                 d5=d5 if has_inst else None, i5=i5 if has_inst else None, i20=i20 if has_inst else None,
                 i5p=r2(i5 / v5 * 100, 1) if (v5 and has_inst) else None, mg5=r2(mg5, 1), big=big, bigchg=r2(bigchg),
                 pe=p3[0], pb=p3[2], yld=p3[1], revyoy=rv[-1][3] if rv else None, revcyoy=rv[-1][5] if rv else None,
                 eps=f0.get("eps"), opm=r2(opm, 1), roe=r2(roe, 1), debt=r2(debt, 1), vola=r2(vola(c), 1),
                 hi52=px(max(win)), lo52=px(min(win)), n=n)
        m["_vol20"] = v20
        m["_vola60"] = vola(c, 60)
        M[code] = m
        rows.append([m[k] for k in KEYS])
        if n >= 60 and code not in etf_set:
            rets_for_corr[code] = {s["d"][i]: c[i] / c[i - 1] - 1 for i in range(max(1, n - 250), n) if c[i - 1]}

    # ---------------- 同產業相關係數（產業星鏈） ----------------
    peers = {}
    by_ind = defaultdict(list)
    for code in universe:
        if code not in etf_set:
            by_ind[M[code]["ind"]].append(code)
    try:
        import numpy as np
        dates = days[-250:]
        for ind, codes in by_ind.items():
            cs = [c for c in codes if c in rets_for_corr]
            if len(cs) < 2:
                continue
            mat = np.array([[rets_for_corr[c].get(d, np.nan) for d in dates] for c in cs], dtype=float)
            mask = ~np.isnan(mat)
            mat0 = np.where(mask, mat, 0.0)
            cnt = mask.astype(float) @ mask.astype(float).T
            mean = mat0.sum(1) / np.maximum(mask.sum(1), 1)
            cen = np.where(mask, mat - mean[:, None], 0.0)
            cov = cen @ cen.T
            sd = np.sqrt(np.maximum((cen ** 2).sum(1), 1e-12))
            corr = cov / (sd[:, None] * sd[None, :])
            corr[cnt < 60] = np.nan
            for i, c in enumerate(cs):
                order = [j for j in np.argsort(-np.nan_to_num(corr[i], nan=-9)) if j != i and not np.isnan(corr[i][j])][:10]
                peers[c] = [[cs[j], round(float(corr[i][j]), 2)] for j in order]
    except Exception as e:  # noqa: BLE001
        print("peers corr skipped:", e)

    # ---------------- 產業彙總 ----------------
    def med(xs):
        xs = [x for x in xs if x is not None]
        return r2(statistics.median(xs)) if xs else None

    industries = []
    for ind, codes in sorted(by_ind.items()):
        ms = [M[c] for c in codes]
        industries.append({
            "ind": ind, "n": len(codes), "cap": r2(sum(x["cap"] or 0 for x in ms), 0), "val": r2(sum(x["val"] or 0 for x in ms), 1),
            "up": sum(1 for x in ms if (x["chg"] or 0) > 0), "down": sum(1 for x in ms if (x["chg"] or 0) < 0),
            "chgp": med([x["chgp"] for x in ms]), "r5": med([x["r5"] for x in ms]), "r20": med([x["r20"] for x in ms]),
            "r60": med([x["r60"] for x in ms]), "r250": med([x["r250"] for x in ms]),
            "pe": med([x["pe"] for x in ms if x["pe"]]), "pb": med([x["pb"] for x in ms]), "yld": med([x["yld"] for x in ms]),
            "revyoy": med([x["revyoy"] for x in ms]), "roe": med([x["roe"] for x in ms]),
            "i5": sum(x["i5"] or 0 for x in ms),
            "top": [c for c in sorted(codes, key=lambda c: -(M[c]["cap"] or 0))[:12]],
        })

    # ---------------- 長序列檔（定期定額、ETF 比較用）：共用日曆 days.json ＋ 各檔 l/<code>.json ----------------
    didx = {d: i for i, d in enumerate(days)}
    wj("days.json", days)
    for code in universe:
        lg, lc = L[code], ADJ[code]["lc"]
        i0 = didx[lg["d"][0]]
        arr = [None] * (len(days) - i0)
        for d_, v in zip(lg["d"], lc):
            arr[didx[d_] - i0] = round(v, 4 if v < 100 else 3)
        # 第三欄＝是否視為現金配息（定期定額「配息不再投入」時轉成現金）：官方純「息」＝是；官方含「權」＝否（配股）；
        # 由漲跌基準推算的小幅事件無法分辨，視為現金配息
        ev = [[didx[e[0]], e[1], 0 if (any(w in e[2] for w in SPLIT_WORDS) or ("權" in e[2] and "推算" not in e[2])) else 1]
              for e in events_all[code] if e[0] in didx]
        wj(f"l/{code}.json", {"i0": i0, "c": arr, "ev": ev})

    # ---------------- 大盤風險溫度計 ----------------
    wj("risk.json", build_risk(latest, universe, etf_set, L, ADJ))

    # ---------------- 個別證券檔 ----------------
    cut365 = (ld - dt.timedelta(days=365)).strftime("%Y%m%d")
    for code in universe:
        s, m = S[code], M[code]
        info = company.get(code, {})
        out = {
            "code": code, "name": m["name"], "m": m["m"], "etf": m["etf"], "ind": m["ind"],
            "d": s["d"], "o": s["o"], "h": s["h"], "l": s["l"], "c": s["c"], "v": s["v"],
            "f": s["f"], "t": s["t"], "dl": s["dl"], "mg": s["mg"], "ms": s["ms"],
            "raw": [m["c"], m["chg"]], "events": [e for e in events_all[code] if e[0] >= s["d"][0]],
            "divm": stock_divm(exright.get(code), cut365, latest) if not m["etf"] else None,
            "adj": {"n": len(L[code]["d"]), "from": L[code]["d"][0], "gaps": ADJ[code]["gaps"], "events": len(events_all[code]),
                    "r": {k: m[k] for k in ("r5", "r20", "r60", "r120", "r250", "r750", "r1250")}},
            "info": {k: info.get(k) for k in ("full", "chair", "listed", "est", "site", "cap", "shares")} if info else None,
            "rev": rev_hist.get(code, [])[-36:], "fin": fin_hist.get(code, [])[-12:],
            "news": sorted(news.get(code, []), key=lambda r: (r[0], r[1]), reverse=True)[:30],
            "tdcc": tdcc.get(code, []), "div": stock_div.get(code, [])[-12:], "peers": peers.get(code, []),
        }
        wj(f"s/{code}.json", out)

    # ---------------- ETF ----------------
    fee_year = ld.year - 1
    fee = load(f"etf/fee_{fee_year}.json") or load(f"etf/fee_{fee_year - 1}.json")
    hold_idx = load("hold/index.json", {}) or {}
    hold_data = {ym: (load(f"hold/{ym}.json", {}) or {}) for ym in sorted(hold_idx)}
    name2code, uid2code = build_name_map(meta, fee, {n for d in hold_data.values() for n in d})
    fee_by_code = {}
    if fee:
        for uid, v in fee["rows"].items():
            c = uid2code.get(uid) or name2code.get(fee["names"].get(uid, ""))
            if c and c not in fee_by_code:
                fee_by_code[c] = v
    holds = defaultdict(dict)   # code -> {ym: rows}
    unmatched = set()
    for ym, data in hold_data.items():
        for fname, rws in data.items():
            c = name2code.get(fname)
            if c and c in etf_set:
                holds[c][ym] = sorted(rws, key=lambda r: r[0])[:10]
            elif ym == max(hold_idx):
                unmatched.add(fname)
    mis = load("etf/mis.json", {}) or {}

    def stock_ind(scode):
        if scode in M:
            return M[scode]["ind"]
        i = company.get(scode, {}).get("ind", "")
        x = ind_names.get(scode) or IND.get(i) or None
        return IND_ALIAS.get(x, x)

    etf_rows, cal_up, cal_proj, cal_cash = [], [], [], {}
    for code in etf_codes:
        e, m, s = meta[code], M[code], S[code]
        nv = navs.get(code, [])
        last_nav = nv[-1] if nv else None
        units = (last_nav[1] if last_nav else None) or e.get("units")
        nav = last_nav[3] if last_nav else None
        prem = last_nav[4] if last_nav else None
        aum = units * (nav or m["c"]) / 1e8 if units else None
        dv_all = etf_div.get(code, {})
        dv = sorted(([d, v[0], v[1]] for d, v in dv_all.items() if v[1] and d <= latest), reverse=True)
        upcoming = sorted([d, v[0], v[1]] for d, v in dv_all.items() if d > latest)
        cutoff = (ld - dt.timedelta(days=365)).strftime("%Y%m%d")
        d12 = [x for x in dv if cutoff < x[0] <= latest]
        yld = sum(x[2] for x in d12) / m["c"] * 100 if m["c"] else None
        months12 = {}
        for x in d12:
            months12[str(int(x[0][4:6]))] = round(months12.get(str(int(x[0][4:6])), 0) + x[2], 4)
        spec = e.get("spec") or {}
        dist = spec.get("dist", "")
        n12 = len(d12)
        age = (ld - parse_ymd(e["listed"])).days / 365.25 if e.get("listed") else None
        if n12 >= 10:
            freq = "月配"
        elif n12 >= 6:
            freq = "雙月配"
        elif n12 >= 3:
            freq = "季配"
        elif n12 == 2:
            freq = "半年配"
        elif n12 == 1:
            freq = "年配" if (age or 9) >= 1 and not re.search(r"每月|按月|每季|按季|半年", dist) else (
                "月配" if re.search(r"每月|按月", dist) else "季配" if re.search(r"每季|按季", dist) else "半年配" if "半年" in dist else "年配")
        elif re.search(r"不分配|不配息|無收益分配|不予分配", dist):
            freq = "不配息"
        elif re.search(r"每月|按月", dist):
            freq = "月配"
        elif re.search(r"每季|按季|3月.*6月.*9月|季", dist):
            freq = "季配"
        elif "半年" in dist:
            freq = "半年配"
        elif re.search(r"每年|年度", dist):
            freq = "年配"
        else:
            freq = "不配息" if (dist == "" and not dv and (age or 0) > 2) else "無資料"
        hm = holds.get(code, {})
        yms = sorted(hm)
        cur = hm[yms[-1]] if yms else []
        top10 = sum(r[4] or 0 for r in cur) if cur else None
        tsmc = next((r[4] for r in cur if r[2] == "2330"), 0 if cur else None)
        fe = fee_by_code.get(code)
        mm = dict(freq=freq, yld=yld if dv or freq == "不配息" else (0 if n12 == 0 and (age or 0) > 1 else None), aum=aum,
                  ter=fe["ter"] if fe else None, age=age, r20=m["r20"], r60=m["r60"], r250=m["r250"],
                  vola=m["_vola60"] or m["vola"], prem=prem, vol20=m["_vol20"], tsmc=tsmc, top10=top10)
        tags = classify(code, e, mm)
        is_new = bool(e.get("listed")) and (ld - parse_ymd(e["listed"])).days <= 45
        row = {"code": code, "name": m["name"], "m": m["m"], "issuer": tags["發行公司"][0], "index": e.get("index") or "",
               "c": m["c"], "chgp": m["chgp"], "nav": nav, "prem": prem, "aum": r2(aum, 1), "yld": r2(mm["yld"]),
               "freq": freq, "ter": fe["ter"] if fe else None, "r20": m["r20"], "r60": m["r60"], "r250": m["r250"],
               "r750": m["r750"], "r1250": m["r1250"],
               "vol": m["vol"], "listed": e.get("listed"), "new": 1 if is_new else 0, "tags": tags}
        etf_rows.append(row)
        horizon = (ld + dt.timedelta(days=75)).strftime("%Y%m%d")
        for exd, pay, amt in upcoming:
            if exd <= horizon:
                cal_up.append([code, exd, pay, amt, m["c"], r2(amt / m["c"] * 100) if (amt and m["c"]) else None, freq])
        up_months = {x[0][:6] for x in upcoming}
        for x in d12:                                # 依近 12 個月實際除息月份推估下一年同月（非公告）
            y, mo = int(x[0][:4]) + 1, x[0][4:6]
            ym = f"{y}{mo}"
            if ym > latest[:6] and ym not in up_months:
                cal_proj.append([code, ym, x[0], x[2]])
        if d12:
            cal_cash[code] = {"n": m["name"], "c": m["c"], "f": freq, "y": r2(yld), "m": months12, "mk": m["m"]}

        # 成分股進出（相鄰兩期快照比對，僅前十大）
        changes = []
        for a, b in zip(yms, yms[1:]):
            pa = {r[2] or r[3]: r for r in hm[a]}
            pb = {r[2] or r[3]: r for r in hm[b]}
            ch = {"from": a, "to": b,
                  "in": [[r[2], r[3], r[4]] for k, r in pb.items() if k not in pa],
                  "out": [[r[2], r[3], r[4]] for k, r in pa.items() if k not in pb],
                  "up": [[r[2], r[3], pa[k][4], r[4]] for k, r in pb.items() if k in pa and (r[4] or 0) - (pa[k][4] or 0) >= 0.3],
                  "down": [[r[2], r[3], pa[k][4], r[4]] for k, r in pb.items() if k in pa and (pa[k][4] or 0) - (r[4] or 0) >= 0.3]}
            changes.append(ch)
        sect = defaultdict(float)
        cur_out = []
        for r in cur:
            si = stock_ind(r[2]) if r[1].startswith("國內") else None
            cat = si or (r[1] if not r[1].startswith("國內") else "其他／未分類")
            sect[cat] += r[4] or 0
            cur_out.append([r[0], r[2], r[3], r[4], cat, r[1]])
        n60 = min(len(s["d"]), 120)
        detail = {
            "code": code, "name": m["name"], "full": e.get("full") or spec.get("fullname") or mis.get("full", {}).get(code, ""),
            "en": e.get("en", ""), "m": m["m"], "issuer": e.get("issuer") or spec.get("issuer", ""), "issuer_s": tags["發行公司"][0],
            "index": e.get("index") or spec.get("index", ""), "idx_by": spec.get("idx_by", ""), "idx_desc": spec.get("idx_desc", ""),
            "ftype": e.get("ftype") or spec.get("cat", ""), "cat": spec.get("cat", ""), "method": spec.get("method", ""),
            "manager": e.get("manager", ""), "listed": e.get("listed"), "inception": e.get("inception"), "new": 1 if is_new else 0,
            "site": spec.get("site") or e.get("site", ""), "pcf": spec.get("pcf", ""), "nav_page": e.get("nav_page", ""),
            "units": units, "aum": r2(aum, 1), "mgmt": spec.get("mgmt", ""), "custody": spec.get("custody", ""),
            "dist": dist, "fee": fe, "fee_year": fee["year"] if (fee and fe) else None,
            "c": m["c"], "chg": m["chg"], "chgp": m["chgp"], "vol": m["vol"], "nav": nav, "prem": prem,
            "navs": nav_rows(nv[-250:], days),
            "r": {k: m[k] for k in ("r5", "r20", "r60", "r120", "r250", "r750", "r1250")}, "vola": m["vola"],
            "adj": {"n": len(L[code]["d"]), "from": L[code]["d"][0], "gaps": ADJ[code]["gaps"],
                    "events": [e for e in events_all[code]][-40:]},
            "mdd250": r2(max_dd(ADJ[code]["lc"][-250:]), 1), "mddall": r2(max_dd(ADJ[code]["lc"]), 1),
            "vola250": r2(vola(ADJ[code]["lc"], min(250, len(ADJ[code]["lc"]) - 1)), 1) if len(ADJ[code]["lc"]) > 30 else None,
            "vol20": int(m["_vol20"]),
            "fill": fill_records(L[code], ADJ[code]["splitf"], dv, prev_ok)[:24], "upcoming": upcoming,
            "months": months12,
            "yld": r2(mm["yld"]), "freq": freq, "div12": r2(sum(x[2] for x in d12), 4), "divs": dv[:60],
            "hold_ym": yms[-1] if yms else None, "hold": cur_out, "sect": sorted(([k, r2(v)] for k, v in sect.items()), key=lambda x: -x[1]),
            "top10": r2(top10), "hold_changes": changes[::-1][:12], "hold_months": yms,
            "inst": [[s["d"][-n60 + i], s["f"][-n60 + i], s["t"][-n60 + i], s["dl"][-n60 + i]] for i in range(n60)],
            "tdcc": tdcc.get(code, []), "tags": tags,
        }
        wj(f"etf/{code}.json", detail)

    # ---------------- 分類牆定義 ----------------
    wall = []
    for gname, groups in TAG_GROUPS:
        gl = []
        for g in groups:
            cnt = defaultdict(int)
            for r in etf_rows:
                for v in r["tags"].get(g, []):
                    cnt[v] += 1
            order = TAG_ORDER.get(g)
            if not order:
                order = next((o for o in BUCKET_ORDER.values() if set(cnt) <= set(o)), None)
            vals = [v for v in order if v in cnt] + sorted(v for v in cnt if v not in order) if order else list(cnt)
            if g in ("發行公司", "主動式發行公司", "主動式經理人"):
                vals = sorted(cnt, key=lambda v: -cnt[v])
            if vals:
                gl.append({"g": g, "cells": [[v, cnt[v]] for v in vals]})
        wall.append({"section": gname, "groups": gl})

    name_rows = [[c, M[c]["name"], M[c]["m"], M[c]["etf"]] for c in universe]
    wj("names.json", name_rows)
    wj("market.json", {"keys": KEYS, "rows": rows})
    wj("industry.json", industries)
    wj("etf.json", {"rows": etf_rows, "wall": wall})
    wj("cal.json", {"date": latest, "up": sorted(cal_up, key=lambda r: (r[1], r[0])),
                    "proj": sorted(cal_proj, key=lambda r: (r[1], r[0])), "cash": cal_cash})
    n_hold = sum(1 for c in etf_codes if holds.get(c))
    wj("meta.json", {
        "version": VERSION, "date": latest, "built": dt.datetime.now(TZ).strftime("%Y-%m-%d %H:%M"),
        "counts": {"etf": len(etf_codes), "etf_L": sum(1 for c in etf_codes if M[c]["m"] == "L"),
                   "etf_O": sum(1 for c in etf_codes if M[c]["m"] == "O"), "stock": len(universe) - len(etf_codes),
                   "all": len(universe)},
        "range": {"from": days[0], "to": latest, "days": len(days), "holes": n_holes, "k_days": min(len(days), MAX_DAYS),
                  "ex_from": (load("exright.json", {}) or {}).get("from"), "inst_from": have["inst"], "margin_from": have["margin"],
                  "nav_from": have["nav"], "tdcc": tdcc_dates, "hold_months": sorted(hold_idx),
                  "hold_matched": n_hold, "fee_year": fee["year"] if fee else None, "fee_matched": len(fee_by_code),
                  "rev_months": sorted(f.stem for f in (STORE / "rev").glob("*.json")) if (STORE / "rev").exists() else [],
                  "fin_periods": sorted(f.stem for f in (STORE / "fin").glob("*.json")) if (STORE / "fin").exists() else []},
        "status": status, "delisted": load("etf/delisted.json", {}) or {},
    })
    print(f"built: {latest} 證券 {len(universe)} 檔（ETF {len(etf_codes)}），前十大對應 {n_hold} 檔，費用率對應 {len(fee_by_code)} 檔，"
          f"公會名稱未對應 {len(unmatched)} 個")


if __name__ == "__main__":
    main()
