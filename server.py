#!/usr/bin/env python3
"""실타래 로컬 서버 — Internet Archive 검색/상세 + magnet 생성 + qBittorrent 전송 프록시.
표준 라이브러리만 사용합니다. 실행: python server.py  -> http://127.0.0.1:8765
"""
import hashlib
import http.cookiejar
import json
import math
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(ROOT, "public")
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) thread-prototype/1.0"}
IA = "https://archive.org"


def fetch_json(url, timeout=20):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def fetch_bytes(url, timeout=30, limit=4_000_000):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(limit + 1)


def hash32_to_hex(v):
    v = v.strip()
    if re.fullmatch(r"[0-9a-fA-F]{40}", v):
        return v.lower()
    # base32 infohash -> hex
    try:
        import base64
        return base64.b32decode(v.upper()).hex()
    except Exception:
        return v.lower()


def parse_magnet(uri):
    out = {"ok": False, "raw": uri, "name": "", "hash": "", "trackers": []}
    m = re.search(r"xt=urn:btih:([^&\s]+)", uri or "")
    if not m and not (uri or "").startswith("magnet:?"):
        out["error"] = "magnet 링크가 아닙니다. magnet:?xt=urn:btih:... 형식인지 확인하세요."
        return out
    if not m:
        out["error"] = "infohash(xt=urn:btih:)가 없습니다."
        return out
    q = urllib.parse.parse_qs(urllib.parse.urlparse(uri).query)
    out["ok"] = True
    out["hash"] = hash32_to_hex(urllib.parse.unquote(m.group(1)))
    out["name"] = (q.get("dn", [""])[0] or "")
    out["trackers"] = [urllib.parse.unquote(t) for t in q.get("tr", [])]
    return out


# --- minimal bencode: .torrent 파일에서 info 해시(raw info 구간 해시) 추출 ---
def _bdecode(data, i=0):
    c = chr(data[i])
    if c == "i":
        j = data.index(b"e", i)
        return int(data[i + 1:j]), j + 1
    if c == "l":
        i += 1
        lst = []
        while chr(data[i]) != "e":
            v, i = _bdecode(data, i)
            lst.append(v)
        return lst, i + 1
    if c == "d":
        i += 1
        d = {}
        while chr(data[i]) != "e":
            k, i = _bdecode(data, i)
            v, i = _bdecode(data, i)
            d[k] = v
        return d, i + 1
    j = data.index(b":", i)
    ln = int(data[i:j])
    s = j + 1
    return data[s:s + ln], s + ln


def torrent_to_magnet(data, fallback_name=""):
    i = 0
    meta = None
    # info 값의 raw 구간을 찾기 위해 최상위 dict를 수동 순회
    assert chr(data[0]) == "d"
    i = 1
    info_raw = None
    top = {}
    while chr(data[i]) != "e":
        k, i2 = _bdecode(data, i)
        start = i2
        if k == b"info":
            v, i3 = _bdecode(data, i2)
            info_raw = data[start:i3]
            top[k] = v
            i = i3
        else:
            v, i = _bdecode(data, i2)
            top[k] = v
    info = top.get(b"info") or {}
    digest = hashlib.sha1(info_raw).hexdigest()
    trackers = []
    if top.get(b"announce"):
        trackers.append(top[b"announce"].decode("utf-8", "replace"))
    for t in top.get(b"announce-list") or []:
        if isinstance(t, list):
            for x in t:
                trackers.append(x.decode("utf-8", "replace"))
        else:
            trackers.append(t.decode("utf-8", "replace"))
    seen, uniq = set(), []
    for t in trackers:
        if t and t not in seen:
            seen.add(t); uniq.append(t)
    name = info.get(b"name", b"").decode("utf-8", "replace") or fallback_name
    parts = [f"magnet:?xt=urn:btih:{digest}"]
    if name:
        parts.append("dn=" + urllib.parse.quote(name))
    for t in uniq[:12]:
        parts.append("tr=" + urllib.parse.quote(t, safe=""))
    return "&".join(parts), digest, name, uniq


def trust_score(downloads):
    """다운로드 수(log) 기반 신뢰도 0~100 (깃발이 아닌 참고 지표)."""
    try:
        n = float(downloads or 0)
    except Exception:
        n = 0
    return max(5, min(99, round(18 + 62 * (math.log10(n + 10) - 1) / 3.5)))


def ia_search(q, mediatype="", sort="", rows=24):
    q = q.strip() or "*:*"
    if " " in q and '"' not in q and q != "*:*":
        q = f'"{q}"'
    if mediatype:
        q = f"{q} AND mediatype:{mediatype}"
    params = [("q", q)]
    for f in ("identifier", "title", "mediatype", "downloads", "date", "year", "description"):
        params.append(("fl[]", f))
    params += [("rows", rows), ("page", 1), ("output", "json")]
    if sort:
        params.append(("sort[]", sort))
    url = IA + "/advancedsearch.php?" + urllib.parse.urlencode(params)
    data = fetch_json(url)
    docs = []
    for d in data.get("response", {}).get("docs", []):
        ident = d.get("identifier", "")
        docs.append({
            "id": ident,
            "title": d.get("title") or ident,
            "mediatype": d.get("mediatype") or "",
            "downloads": int(d.get("downloads") or 0),
            "date": (d.get("date") or "")[:10],
            "year": str(d.get("year") or (d.get("date") or "")[:4]),
            "description": re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", d.get("description") or "")).strip()[:240],
            "cover": f"{IA}/services/img/{ident}" if ident else "",
            "trust": trust_score(d.get("downloads")),
            "torrent": f"{IA}/download/{ident}/{ident}_archive.torrent",
        })
    return {"count": data.get("response", {}).get("numFound", 0), "docs": docs}


SORTS = {"relevance": "", "downloads": "downloads desc", "date": "date desc", "title": "title asc"}


def qbit_request(cfg, path, data=None):
    host = (cfg.get("host") or "127.0.0.1").strip()
    port = int(cfg.get("port") or 8080)
    base = f"http://{host}:{port}"
    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    body = urllib.parse.urlencode({
        "username": cfg.get("username") or "",
        "password": cfg.get("password") or "",
    }).encode()
    req = urllib.request.Request(base + "/api/v2/auth/login", data=body, headers=UA)
    with opener.open(req, timeout=10) as r:
        text = r.read().decode("utf-8", "replace")
    if text.strip() != "Ok.":
        raise RuntimeError(f"qBittorrent 로그인 실패: {text.strip() or '응답 없음'} (Web UI 활성화/계정 확인)")
    req2 = urllib.request.Request(base + path, data=data, headers=UA)
    with opener.open(req2, timeout=15) as r:
        return r.read().decode("utf-8", "replace")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self):
        ln = int(self.headers.get("Content-Length") or 0)
        if ln <= 0:
            return {}
        try:
            return json.loads(self.rfile.read(ln).decode("utf-8", "replace"))
        except Exception:
            return {}

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(u.query)
        try:
            if u.path == "/api/search":
                q = (qs.get("q", [""])[0] or "").strip()
                if not q:
                    return self.send_json({"error": "검색어를 입력하세요."}, 400)
                mt = (qs.get("type", ["all"])[0] or "all")
                mt = "" if mt == "all" else mt
                sort = SORTS.get(qs.get("sort", ["relevance"])[0], "")
                return self.send_json(ia_search(q, mt, sort))
            if u.path == "/api/discover":
                out = {}
                junk = re.compile(r"\b(tosec|dat pack|test file)\b|^\s*(graphics|untitled)\s*$", re.I)
                scary = re.compile(
                    r"\b(horror|zombie|demon|devil|blood|nightmare|frankenstein|dracula|mummy|"
                    r"werewolf|vampire|skull|skeleton|possessed|exorcism|corpse|murder|killer)\b|"
                    r"공포|좀비|드라큘라|프랑켄슈타인|흡혈귀|유령|악마|살인", re.I)
                def curated(pool, n=9):
                    picked = []
                    for d in pool:
                        text = d["title"] + " " + d.get("description", "")
                        if junk.search(d["title"]) or scary.search(text):
                            continue
                        picked.append(d)
                        if len(picked) >= n:
                            break
                    return picked
                out["movies"] = curated(ia_search("", "movies", "downloads desc", rows=40)["docs"])
                out["software"] = curated(ia_search("", "software", "downloads desc", rows=20)["docs"])
                out["texts"] = curated(ia_search("", "texts", "downloads desc", rows=20)["docs"])
                return self.send_json(out)
            if u.path == "/api/item":
                ident = (qs.get("id", [""])[0] or "").strip()
                if not re.fullmatch(r"[A-Za-z0-9._-]+", ident):
                    return self.send_json({"error": "유효하지 않은 항목 ID입니다."}, 400)
                meta = fetch_json(f"{IA}/metadata/{ident}")
                md = meta.get("metadata", {}) or {}
                files = []
                for f in (meta.get("files") or []):
                    try:
                        size = int(f.get("size") or 0)
                    except Exception:
                        size = 0
                    files.append({"name": f.get("name", ""), "size": size,
                                  "format": f.get("format", "")})
                files.sort(key=lambda x: -x["size"])
                torrent_name = next((f["name"] for f in files if f["name"].endswith(".torrent")), None)
                return self.send_json({
                    "id": ident,
                    "title": md.get("title") or ident,
                    "description": re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", md.get("description") or "")).strip()[:600],
                    "mediatype": md.get("mediatype", ""),
                    "date": (md.get("date") or "")[:10],
                    "year": str(md.get("year") or (md.get("date") or "")[:4]),
                    "creator": md.get("creator", "") if isinstance(md.get("creator", ""), str) else ", ".join(md.get("creator") or []),
                    "downloads": int(md.get("downloads") or 0),
                    "cover": f"{IA}/services/img/{ident}",
                    "torrent": f"{IA}/download/{ident}/{torrent_name}" if torrent_name else f"{IA}/download/{ident}/{ident}_archive.torrent",
                    "files": files[:120],
                    "file_count": len(files),
                    "total_size": sum(f["size"] for f in files),
                })
            if u.path == "/api/magnet":
                uri = qs.get("uri", [""])[0]
                parsed = parse_magnet(uri)
                if parsed["ok"]:
                    parsed["summary"] = (
                        f"이름 '{parsed['name'] or '(이름 없음)'}' · 트래커 {len(parsed['trackers'])}개"
                    )
                return self.send_json(parsed, 200 if parsed["ok"] else 400)
            if u.path == "/api/magnet-for":
                ident = (qs.get("id", [""])[0] or "").strip()
                if not re.fullmatch(r"[A-Za-z0-9._-]+", ident):
                    return self.send_json({"error": "유효하지 않은 항목 ID입니다."}, 400)
                torrent_url = f"{IA}/download/{ident}/{ident}_archive.torrent"
                data = fetch_bytes(torrent_url)
                magnet, digest, name, trackers = torrent_to_magnet(data, ident)
                return self.send_json({"ok": True, "magnet": magnet, "hash": digest,
                                       "name": name, "trackers": trackers,
                                       "torrent": torrent_url})
            return self.serve_static(u.path)
        except urllib.error.HTTPError as e:
            return self.send_json({"error": f"원본 서버 응답 오류 ({e.code}). 잠시 후 다시 시도하세요."}, 502)
        except Exception as e:
            return self.send_json({"error": str(e) or "요청 처리 중 오류가 발생했습니다."}, 500)

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        body = self.read_body()
        try:
            if u.path == "/api/qbit/test":
                text = qbit_request(body, "/api/v2/app/version")
                return self.send_json({"ok": True, "version": (text or "").strip()})
            if u.path == "/api/qbit/add":
                link = (body.get("magnet") or body.get("url") or "").strip()
                if not link:
                    return self.send_json({"error": "magnet 또는 torrent URL이 필요합니다."}, 400)
                data = urllib.parse.urlencode({"urls": link}).encode()
                text = qbit_request(body, "/api/v2/torrents/add", data=data)
                return self.send_json({"ok": (text or "").strip().lower() == "ok.",
                                       "detail": (text or "").strip()})
            return self.send_json({"error": "없는 경로입니다."}, 404)
        except Exception as e:
            return self.send_json({"error": str(e), "ok": False}, 502)

    def serve_static(self, path):
        if path in ("/", ""):
            path = "/index.html"
        rel = os.path.normpath(path.lstrip("/"))
        full = os.path.join(PUBLIC, rel)
        if not full.startswith(PUBLIC) or not os.path.isfile(full):
            return self.send_json({"error": "찾을 수 없는 파일입니다."}, 404)
        types = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
                 ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml"}
        with open(full, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", types.get(os.path.splitext(full)[1], "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    port = int(os.environ.get("THREAD_PORT", "8765"))
    print(f"실타래 서버 실행 중: http://127.0.0.1:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
