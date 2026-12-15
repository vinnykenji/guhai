"""共用工具：HTTP（依主機限速）、數字/日期解析、store 讀寫、來源狀態紀錄。"""
import datetime as dt
import gzip
import json
import os
import random
import re
import time
from pathlib import Path
from urllib.parse import urlparse

import requests

ROOT = Path(__file__).resolve().parent.parent
STORE = Path(os.environ.get("GUHAI_STORE", ROOT / "store"))
TZ = dt.timezone(dt.timedelta(hours=8))
UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/126.0 Safari/537.36 guhai/1.0 (personal daily after-market fetch)")

# 每個主機兩次請求之間的最小間隔（秒）——官方站台有流量限制，寧慢勿快
GAP = {
    "www.twse.com.tw": 6.0,     # 證交所對連續請求很敏感：約 140 次／8 分鐘後開始一律回 404（實測），所以放慢到 6 秒
    "openapi.twse.com.tw": 1.2,
    "mis.twse.com.tw": 2.0,
    "www.tpex.org.tw": 1.6,
    "info.tpex.org.tw": 1.6,
    "www.sitca.org.tw": 2.5,
    "opendata.tdcc.com.tw": 2.0,
}
_last = {}
_session = requests.Session()
_session.headers.update({"User-Agent": UA, "Accept-Language": "zh-TW,zh;q=0.9"})
T0 = time.time()
MAX_MINUTES = float(os.environ.get("MAX_MINUTES", "300"))


def used():
    """已用掉的時間預算比例（0～1）。"""
    return (time.time() - T0) / 60 / MAX_MINUTES


STATS = {}           # 主機 -> [請求數, 總秒數, 總位元組]
_fails = {}          # 主機連續失敗次數
HOST_DOWN = set()    # 本次執行內視為無法連線的主機（快速失敗，不再逐一重試）


CANARY = {"www.twse.com.tw": "https://www.twse.com.tw/rwd/zh/ETF/list?response=json"}


def _canary(host):
    wait = _last.get(host, 0) + GAP.get(host, 1.5) - time.time()
    if wait > 0:
        time.sleep(wait)
    try:
        r = _session.get(CANARY[host], timeout=(15, 40))
        _last[host] = time.time()
        return r.status_code == 200 and len(r.content) > 500
    except Exception:  # noqa: BLE001
        _last[host] = time.time()
        return False



def http(url, method="GET", data=None, tries=3, timeout=60, headers=None):
    host = urlparse(url).netloc
    if host in HOST_DOWN:
        raise RuntimeError(f"{host} 本次執行已判定無法連線，略過")
    gap = GAP.get(host, 1.5)
    if host.endswith("tpex.org.tw"):
        timeout = max(timeout, 120)   # 櫃買偶爾一個回應要 1 分鐘以上
    err = None
    for i in range(tries):
        wait = _last.get(host, 0) + gap * random.uniform(0.9, 1.3) - time.time()
        if wait > 0:
            time.sleep(wait)
        try:
            t_req = time.time()
            r = _session.request(method, url, data=data, timeout=(15, timeout), headers=headers)
            _last[host] = time.time()
            dt_req = _last[host] - t_req
            STATS[host] = [STATS.get(host, [0, 0, 0])[0] + 1, STATS.get(host, [0, 0, 0])[1] + dt_req, STATS.get(host, [0, 0, 0])[2] + len(r.content)]
            if dt_req > 8:
                print(f"  [slow] {dt_req:.0f}s {len(r.content) // 1024}KB {url[:110]}", flush=True)
            if r.status_code == 200 and r.content:
                _fails[host] = 0
                return r
            err = f"HTTP {r.status_code}"
            if r.status_code in (403, 404):
                # 404 可能只是「這一筆不存在」，也可能是被限流（證交所限流時一律回 404）。
                # 用一個確定存在的網址當探針分辨：探針正常＝單筆不存在；探針也失敗＝限流，冷卻後再探一次。
                if host in CANARY and url != CANARY[host]:
                    if not _canary(host):
                        print(f"[cooldown] {host} 探針也回錯誤，疑似限流，暫停 180 秒", flush=True)
                        time.sleep(180)
                        if not _canary(host):
                            HOST_DOWN.add(host)
                            print(f"[host down] {host}：冷卻後探針仍失敗，本輪停止存取", flush=True)
                raise RuntimeError(f"{url} -> {err}")
        except RuntimeError:
            raise
        except Exception as e:  # noqa: BLE001
            _last[host] = time.time()
            err = f"{type(e).__name__}: {str(e)[:120]}"
        time.sleep(3 * (i + 1))
    _fails[host] = _fails.get(host, 0) + 1
    if _fails[host] >= 5:
        HOST_DOWN.add(host)
        print(f"[host down] {host}：連續 {_fails[host]} 次失敗（{err}）", flush=True)
    raise RuntimeError(f"{url} -> {err}")


def get_json(url, **kw):
    r = http(url, **kw)
    return json.loads(r.content.decode("utf-8-sig"))


_TAG = re.compile(r"<[^>]+>")


def strip(s):
    return _TAG.sub("", str(s if s is not None else "")).replace("　", " ").strip()


def num(s):
    """'1,234.5' / '+0.01' / '--' / '' -> float 或 None"""
    if s is None:
        return None
    if isinstance(s, (int, float)):
        return float(s)
    t = strip(s).replace(",", "").replace("%", "").replace("+", "")
    if t in ("", "-", "--", "---", "N/A", "X", "除權", "除息", "除權息", "不適用"):
        return None
    try:
        return float(t)
    except ValueError:
        return None


def r2(x, n=2):
    return None if x is None else round(x, n)


def today():
    return dt.datetime.now(TZ).date()


def ymd(d):
    return d.strftime("%Y%m%d")


def parse_ymd(s):
    return dt.date(int(s[:4]), int(s[4:6]), int(s[6:8]))


def roc_to_ymd(s):
    """'1151214' / '115/12/14' / '115年12月14日' / '2026.12.14' / '2026/12/14' -> '20261214'"""
    s = strip(s)
    m = re.findall(r"\d+", s)
    if not m:
        return None
    if len(m) == 1:
        t = m[0]
        if len(t) == 8:
            return t
        if len(t) == 7:
            return f"{int(t[:3]) + 1911}{t[3:]}"
        if len(t) == 6:
            return f"{int(t[:2]) + 1911}{t[2:]}"
        return None
    if len(m) >= 3:
        y = int(m[0])
        if y < 1911:
            y += 1911
        return f"{y:04d}{int(m[1]):02d}{int(m[2]):02d}"
    return None


CODE_RE = re.compile(r"^(\d{4}[A-Z]?|00\d{2,4}[A-Z]?)$")


def ok_code(c):
    return bool(CODE_RE.match(c))


# ---------- store ----------
def jpath(*parts):
    p = STORE.joinpath(*parts)
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def load(rel, default=None):
    p = STORE / rel
    if not p.exists():
        return default
    if p.suffix == ".gz":
        with gzip.open(p, "rt", encoding="utf-8") as f:
            return json.load(f)
    return json.loads(p.read_text(encoding="utf-8"))


def save(rel, obj):
    p = jpath(*rel.split("/"))
    s = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    if p.suffix == ".gz":
        with gzip.GzipFile(p, "wb", mtime=0) as f:
            f.write(s.encode("utf-8"))
    else:
        p.write_text(s, encoding="utf-8")


def load_day(d):
    return load(f"day/{d}.json.gz", {"date": d})


def save_day(d, obj):
    save(f"day/{d}.json.gz", obj)


def day_list():
    p = STORE / "day"
    if not p.exists():
        return []
    return sorted(f.name[:8] for f in p.glob("*.json.gz"))


# ---------- 來源狀態（會顯示在網站「資料來源」頁） ----------
STATUS = {}


def mark(key, ok, n=None, msg=""):
    STATUS[key] = {"ok": bool(ok), "n": n, "msg": str(msg)[:200],
                   "at": dt.datetime.now(TZ).strftime("%Y-%m-%d %H:%M")}
    print(("[ok] " if ok else "[FAIL] ") + key, n if n is not None else "", msg, flush=True)


def guarded(key):
    """裝飾器：來源失敗不中斷整體流程，只記錄狀態。"""
    def deco(fn):
        def wrap(*a, **kw):
            try:
                res = fn(*a, **kw)
                n = len(res) if hasattr(res, "__len__") else None
                mark(key, True, n)
                return res
            except Exception as e:  # noqa: BLE001
                mark(key, False, msg=f"{type(e).__name__}: {e}")
                return None
        return wrap
    return deco
