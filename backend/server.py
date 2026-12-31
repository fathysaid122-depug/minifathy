#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
server.py — راوتر على مزاجك (سيرفر محلي)

بيشتغل على اللابتوب، وبيخلي الـPWA والودجت يقرأوا ويكتبوا الحالة في مكان واحد.

التشغيل:
    python server.py
    python server.py --path "D:/iCloudDrive/Scriptable/MiniFathy"
    python server.py --port 8787 --site "C:/Users/me/minifathy-pwa"

المسارات:
    GET  /state   يرجّع الحالة من state.json
    POST /state   يكتب حالة (بعد التحقق من الـschema، بكتابة ذرّية)
    POST /ask     ياخد نص، يحطه في inbox.json، ويحدّث سطر الوكيل
    GET  /tasks   يرجّع المهام من tasks.json
    POST /tasks   يكتب المهام (بعد التحقق، بكتابة ذرّية)
    GET  /health  ok + المسار + وقت آخر تعديل
    GET  /*       أي ملف تاني: بيخدم مجلد الموقع (index.html وأصحابه) لو موجود

بايثون 3.8+ · stdlib بس · مفيش أي مكتبة خارجية.
"""

import argparse
import json
import re
import os
import socket
import sys
import threading
import time
import traceback
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

# ───────────────────────── ثوابت ─────────────────────────

STATE_FILE = "state.json"
INBOX_FILE = "inbox.json"
TASKS_FILE = "tasks.json"
LOG_FILE = "router.log"

MAX_LINE = 60
MAX_ASK = 300
MAX_INBOX = 50
MAX_BODY = 1024 * 1024
MAX_TASKS = 500
MAX_TITLE = 80
MAX_NOTE = 500
DEFAULT_PORT = 8787

STATUSES = ("busy", "needs_you", "done", "idle")
ANGLES = ("front", "quarter", "side", "back")
REQUIRED = ("state", "line", "updated_at", "expires_in_minutes", "priority")
ALLOWED = set(REQUIRED) | {"angle", "label", "status", "agent", "source"}

# المهام: نفس فكرة الحالة — كل حقل معروف، والباقي بيترفض.
TASK_ALLOWED = {"id", "title", "date", "time", "note", "done", "done_at", "created_at", "updated_at", "deleted"}
TASK_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TASK_TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

# قفل الكتابة: كل كتابة على الملفات بتمسك القفل، فمفيش ملف نص/نص.
WRITE_LOCK = threading.Lock()


# ───────────────────────── أدوات ─────────────────────────

def say(text=""):
    """طبع فوري — عشان العنوان يبان أول ما السيرفر يقوم حتى لو الإخراج لملف."""
    try:
        print(text, flush=True)
    except UnicodeEncodeError:
        print(str(text).encode("utf-8", "replace").decode("ascii", "replace"), flush=True)


def log(message):
    stamp = datetime.now().strftime("%H:%M:%S")
    line = "[%s] %s" % (stamp, message)
    try:
        print(line, flush=True)
    except UnicodeEncodeError:
        print(line.encode("utf-8", "replace").decode("ascii", "replace"), flush=True)


def lan_ip():
    """أفضل تخمين لعنوان اللابتوب على الشبكة المحلية. مش بيفتح اتصال حقيقي."""
    candidates = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("8.8.8.8", 80))
            candidates.append(s.getsockname()[0])
        finally:
            s.close()
    except Exception:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127."):
                candidates.append(ip)
    except Exception:
        pass
    for ip in candidates:
        if ip.startswith(("192.168.", "10.", "172.")):
            return ip
    return candidates[0] if candidates else "127.0.0.1"


def candidate_folders():
    """أماكن iCloud المتوقعة، ويندوز وماك."""
    home = os.path.expanduser("~")
    out = []
    profile = os.environ.get("USERPROFILE")
    if profile:
        out.append(os.path.join(profile, "iCloudDrive", "Scriptable", "MiniFathy"))
    out.append(os.path.join(home, "iCloudDrive", "Scriptable", "MiniFathy"))
    out.append(os.path.join(home, "Library", "Mobile Documents",
                            "iCloud~dk~simonbs~Scriptable", "Documents", "MiniFathy"))
    seen, uniq = set(), []
    for p in out:
        key = os.path.normcase(os.path.abspath(p))
        if key not in seen:
            seen.add(key)
            uniq.append(p)
    return uniq


def find_folder(explicit):
    """بيرجع (المسار, موجود؟, اللي جرّبناه)."""
    tried = []
    if explicit:
        tried.append(os.path.abspath(explicit))
        return os.path.abspath(explicit), os.path.isdir(os.path.abspath(explicit)), tried
    for path in candidate_folders():
        tried.append(path)
        if os.path.isdir(path):
            return path, True, tried
    return tried[0] if tried else os.getcwd(), False, tried


def now_iso():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def parse_iso(value):
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        return datetime.fromisoformat(text)
    except Exception:
        return None


def read_json(path):
    """(البيانات, الخطأ). الملف مش موجود ≠ ملف بايظ."""
    if not os.path.exists(path):
        return None, "missing"
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f), None
    except json.JSONDecodeError as e:
        return None, "JSON بايظ: %s" % e
    except OSError as e:
        return None, "مش قادر أقرا: %s" % e


def write_json_atomic(path, data):
    """ملف مؤقت ← استبدال. الاسم النهائي مش بيتكتب فيه نص ناقص أبدًا."""
    folder = os.path.dirname(os.path.abspath(path)) or "."
    if not os.path.isdir(folder):
        os.makedirs(folder, exist_ok=True)
    tmp = os.path.join(folder, "." + os.path.basename(path) + ".tmp")
    text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        try:
            os.fsync(f.fileno())
        except OSError:
            pass
    os.replace(tmp, path)
    return path


def truncate(text, limit):
    text = " ".join(str(text or "").split())
    if len(text) <= limit:
        return text
    return text[: max(0, limit - 1)].rstrip() + "…"


def validate_state(data):
    """بيرجع (الحالة المطبّعة, قائمة الأخطاء). التحقق زي state.schema.json."""
    errors = []
    if not isinstance(data, dict):
        return None, ["المطلوب كائن JSON"]

    for key in data:
        if key not in ALLOWED:
            errors.append("حقل غير معروف: %s" % key)

    for key in REQUIRED:
        if key == "updated_at":
            continue
        if key not in data:
            errors.append("حقل مطلوب ناقص: %s" % key)
    if errors:
        return None, errors

    state = data.get("state")
    if not isinstance(state, str) or not state.strip():
        errors.append("state لازم نص مش فاضي")
    elif len(state) > 60:
        errors.append("state أطول من ٦٠ حرف")

    line = data.get("line")
    if not isinstance(line, str):
        errors.append("line لازم نص")
    elif len(line) > MAX_LINE:
        errors.append("line أطول من ٦٠ حرف")

    updated = data.get("updated_at")
    if updated is None:
        updated = now_iso()
    elif parse_iso(updated) is None:
        errors.append("updated_at مش تاريخ ISO صحيح")

    expires = data.get("expires_in_minutes")
    if not isinstance(expires, int) or isinstance(expires, bool):
        errors.append("expires_in_minutes لازم رقم صحيح")
    elif expires < 1 or expires > 10080:
        errors.append("expires_in_minutes لازم بين ١ و ١٠٠٨٠")

    priority = data.get("priority")
    if not isinstance(priority, int) or isinstance(priority, bool):
        errors.append("priority لازم رقم صحيح")
    elif priority < 0 or priority > 3:
        errors.append("priority لازم بين ٠ و ٣")

    if "status" in data and data["status"] not in STATUSES:
        errors.append("status لازم واحد من: %s" % ", ".join(STATUSES))
    if "angle" in data and data["angle"] not in ANGLES:
        errors.append("angle لازم واحد من: %s" % ", ".join(ANGLES))
    if "label" in data:
        if not isinstance(data["label"], str) or len(data["label"]) > 22:
            errors.append("label لازم نص لحد ٢٢ حرف")

    if errors:
        return None, errors

    clean = {
        "state": state.strip(),
        "line": line,
        "updated_at": updated,
        "expires_in_minutes": expires,
        "priority": priority,
    }
    for key in ("angle", "label", "status", "agent", "source"):
        if key in data and data[key] not in (None, ""):
            clean[key] = data[key]
    return clean, []


def validate_tasks(data):
    """بيرجع (كائن المهام المطبّع, قائمة الأخطاء)."""
    if not isinstance(data, dict):
        return None, ["المطلوب كائن JSON فيه tasks"]
    items = data.get("tasks")
    if not isinstance(items, list):
        return None, ["tasks لازم تكون ليستة"]

    errors = []
    if len(items) > MAX_TASKS:
        return None, ["عدد المهام أكبر من %d" % MAX_TASKS]

    clean = []
    for i, item in enumerate(items):
        where = "مهمة %d" % (i + 1)
        if not isinstance(item, dict):
            errors.append("%s: مش كائن JSON" % where)
            continue
        unknown = [k for k in item if k not in TASK_ALLOWED]
        if unknown:
            errors.append("%s: حقل غير معروف: %s" % (where, ", ".join(sorted(unknown))))
            continue
        tid = item.get("id")
        if not isinstance(tid, str) or not tid.strip() or len(tid) > 64:
            errors.append("%s: id مطلوب (نص لحد ٦٤ حرف)" % where)
            continue
        title = truncate(item.get("title"), MAX_TITLE)
        if not title:
            errors.append("%s: العنوان فاضي" % where)
            continue
        date = item.get("date") or ""
        if date:
            if not TASK_DATE_RE.match(str(date)):
                errors.append("%s: التاريخ لازم YYYY-MM-DD" % where)
                continue
            try:
                datetime.strptime(str(date), "%Y-%m-%d")
            except ValueError:
                errors.append("%s: تاريخ مش موجود في التقويم: %s" % (where, date))
                continue
        clock = item.get("time") or ""
        if clock and not TASK_TIME_RE.match(str(clock)):
            errors.append("%s: الوقت لازم HH:MM" % where)
            continue
        updated = item.get("updated_at")
        if updated in (None, ""):
            updated = now_iso()
        elif parse_iso(updated) is None:
            errors.append("%s: updated_at مش تاريخ ISO صحيح" % where)
            continue
        clean.append({
            "id": tid.strip(),
            "title": title,
            "date": str(date),
            "time": str(clock),
            "note": truncate(item.get("note") or "", MAX_NOTE),
            "done": item.get("done") is True,
            "done_at": item.get("done_at") if isinstance(item.get("done_at"), str) else "",
            "created_at": item.get("created_at") if isinstance(item.get("created_at"), str) else updated,
            "updated_at": updated,
            "deleted": item.get("deleted") is True,
        })

    if errors:
        return None, errors
    return {"tasks": clean, "updated_at": now_iso()}, []


# ───────────────────────── السيرفر ─────────────────────────

class MiniFathyServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False

    def __init__(self, addr, handler, folder, site_dir=None):
        super().__init__(addr, handler)
        self.folder = folder
        self.site_dir = site_dir

    def state_path(self):
        return os.path.join(self.folder, STATE_FILE)

    def tasks_path(self):
        return os.path.join(self.folder, TASKS_FILE)

    def inbox_path(self):
        return os.path.join(self.folder, INBOX_FILE)


class Handler(BaseHTTPRequestHandler):
    server_version = "MiniFathyRouter/1.0"
    protocol_version = "HTTP/1.1"

    # ── أدوات رد ──

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "86400")

    def _send(self, code, payload, ctype="application/json; charset=utf-8"):
        if isinstance(payload, (dict, list)):
            body = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
        elif isinstance(payload, bytes):
            body = payload
        else:
            body = str(payload).encode("utf-8")
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass
        return code

    def log_message(self, fmt, *args):  # بنكتب لوحدنا
        pass

    def _note(self, result):
        log("%s %s ← %s" % (self.command, self.path, result))

    def _body_json(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None, "Content-Length غلط"
        if length <= 0:
            return None, "مفيش body"
        if length > MAX_BODY:
            return None, "الـbody أكبر من %d بايت" % MAX_BODY
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8")), None
        except UnicodeDecodeError:
            return None, "الـbody مش UTF-8"
        except json.JSONDecodeError as e:
            return None, "JSON بايظ: %s" % e

    # ── المسارات ──

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()
        self._note("204 preflight")

    def do_GET(self):
        path = urlparse(self.path).path.rstrip("/") or "/"
        try:
            if path == "/health":
                return self._health()
            if path == "/state":
                return self._get_state()
            if path == "/inbox":
                return self._get_inbox()
            if path == "/tasks":
                return self._get_tasks()
            return self._static(path)
        except Exception:
            log("خطأ غير متوقع:\n" + traceback.format_exc())
            return self._send(500, {"ok": False, "error": "خطأ داخلي في السيرفر"})

    def do_POST(self):
        path = urlparse(self.path).path.rstrip("/") or "/"
        try:
            if path == "/state":
                return self._post_state()
            if path == "/ask":
                return self._post_ask()
            if path == "/tasks":
                return self._post_tasks()
            return self._send(404, {"ok": False, "error": "مسار مش موجود: %s" % path})
        except Exception:
            log("خطأ غير متوقع:\n" + traceback.format_exc())
            return self._send(500, {"ok": False, "error": "خطأ داخلي في السيرفر"})

    # ── GET ──

    def _health(self):
        st = self.server.state_path()
        mtime = None
        exists = os.path.exists(st)
        if exists:
            try:
                mtime = datetime.fromtimestamp(os.path.getmtime(st)).astimezone().isoformat(timespec="seconds")
            except OSError:
                mtime = None
        payload = {
            "ok": True,
            "folder": self.server.folder,
            "folder_exists": os.path.isdir(self.server.folder),
            "state_file": st,
            "state_exists": exists,
            "state_modified": mtime,
            "tasks_file": self.server.tasks_path(),
            "tasks_exists": os.path.exists(self.server.tasks_path()),
            "site": self.server.site_dir,
            "time": now_iso(),
            "version": self.server_version,
        }
        self._note("200 health")
        return self._send(200, payload)

    def _get_state(self):
        data, err = read_json(self.server.state_path())
        if err == "missing":
            self._note("200 مفيش state.json")
            return self._send(200, {
                "ok": True,
                "state": "",
                "line": "",
                "updated_at": None,
                "note": "مفيش state.json على الراوتر لسه",
            })
        if err:
            self._note("500 state بايظ")
            return self._send(500, {"ok": False, "error": err})
        self._note("200 state")
        return self._send(200, data)

    def _get_inbox(self):
        data, err = read_json(self.server.inbox_path())
        if err == "missing":
            self._note("200 inbox فاضي")
            return self._send(200, {"ok": True, "items": []})
        if err:
            self._note("500 inbox بايظ")
            return self._send(500, {"ok": False, "error": err})
        self._note("200 inbox")
        return self._send(200, data)

    def _get_tasks(self):
        data, err = read_json(self.server.tasks_path())
        if err == "missing":
            self._note("200 مفيش tasks.json")
            return self._send(200, {"ok": True, "tasks": [], "updated_at": None, "note": "مفيش tasks.json على الراوتر لسه"})
        if err:
            self._note("500 tasks بايظ")
            return self._send(500, {"ok": False, "error": err})
        if isinstance(data, list):
            data = {"tasks": data, "updated_at": None}
        if not isinstance(data, dict) or not isinstance(data.get("tasks"), list):
            self._note("500 tasks شكله غلط")
            return self._send(500, {"ok": False, "error": "tasks.json شكله مش متوقع"})
        self._note("200 tasks (%d)" % len(data.get("tasks") or []))
        return self._send(200, data)

    # ── POST ──

    def _post_tasks(self):
        body, err = self._body_json()
        if err:
            self._note("400 %s" % err)
            return self._send(400, {"ok": False, "error": err})
        clean, errors = validate_tasks(body)
        if errors:
            self._note("400 تحقق المهام فشل")
            return self._send(400, {"ok": False, "error": "المهام مش مطابقة", "details": errors[:20]})
        with WRITE_LOCK:
            path = write_json_atomic(self.server.tasks_path(), clean)
        self._note("200 اتكتبت %s (%d مهمة)" % (os.path.basename(path), len(clean["tasks"])))
        return self._send(200, {"ok": True, "count": len(clean["tasks"]), "updated_at": clean["updated_at"], "path": path})

    def _post_state(self):
        body, err = self._body_json()
        if err:
            self._note("400 %s" % err)
            return self._send(400, {"ok": False, "error": err})
        clean, errors = validate_state(body)
        if errors:
            self._note("400 تحقق فشل")
            return self._send(400, {"ok": False, "error": "الحالة مش مطابقة للـschema", "details": errors})
        with WRITE_LOCK:
            path = write_json_atomic(self.server.state_path(), clean)
        self._note("200 اتكتبت %s" % os.path.basename(path))
        return self._send(200, {"ok": True, "state": clean, "path": path})

    def _post_ask(self):
        body, err = self._body_json()
        if err:
            self._note("400 %s" % err)
            return self._send(400, {"ok": False, "error": err})
        if not isinstance(body, dict):
            self._note("400 body مش كائن")
            return self._send(400, {"ok": False, "error": "المطلوب كائن JSON فيه text"})
        text = truncate(body.get("text"), MAX_ASK)
        if not text:
            self._note("400 نص فاضي")
            return self._send(400, {"ok": False, "error": "النص فاضي"})

        with WRITE_LOCK:
            current, cerr = read_json(self.server.state_path())
            if cerr == "missing" or not isinstance(current, dict):
                current = {
                    "state": "ask",
                    "line": "",
                    "updated_at": now_iso(),
                    "expires_in_minutes": 60,
                    "priority": 2,
                }
            current = dict(current)
            current["line"] = truncate(text, MAX_LINE)
            current["updated_at"] = now_iso()
            current["agent"] = current.get("agent") or "فتحي"
            current["source"] = "سؤال من التطبيق"
            clean, errors = validate_state(current)
            if errors:
                self._note("400 الحالة مش صالحة بعد السؤال")
                return self._send(400, {"ok": False, "error": "الحالة الحالية مش صالحة", "details": errors})
            write_json_atomic(self.server.state_path(), clean)

            inbox, ierr = read_json(self.server.inbox_path())
            items = inbox.get("items") if isinstance(inbox, dict) else None
            items = items if isinstance(items, list) else []
            items.append({"text": text, "at": now_iso()})
            items = items[-MAX_INBOX:]
            write_json_atomic(self.server.inbox_path(), {"items": items})

        self._note("200 سؤال اتكتب (%d في الصندوق)" % len(items))
        return self._send(200, {"ok": True, "line": clean["line"], "text": text, "inbox_count": len(items)})

    # ── الملفات الثابتة (الموقع نفسه) ──

    def _static(self, path):
        site = self.server.site_dir
        if not site or not os.path.isdir(site):
            self._note("404 مفيش موقع")
            return self._send(404, {"ok": False, "error": "مسار مش موجود: %s" % path,
                                    "hint": "شغّل السيرفر بـ--site لمجلد الموقع، أو استخدم /state و/health"})
        rel = unquote(path).lstrip("/")
        if rel in ("", "/"):
            rel = "index.html"
        target = os.path.abspath(os.path.join(site, rel))
        root = os.path.abspath(site)
        if not target.startswith(root):
            self._note("403 محاولة خروج من المجلد")
            return self._send(403, {"ok": False, "error": "المسار بره مجلد الموقع"})
        if os.path.isdir(target):
            target = os.path.join(target, "index.html")
        if not os.path.isfile(target):
            self._note("404 %s" % rel)
            return self._send(404, {"ok": False, "error": "مفيش الملف: %s" % rel})
        ctype = guess_type(target)
        try:
            with open(target, "rb") as f:
                data = f.read()
        except OSError as e:
            self._note("500 قراءة فشلت")
            return self._send(500, {"ok": False, "error": "مش قادر أقرا الملف: %s" % e})
        self._note("200 %s (%d بايت)" % (rel, len(data)))
        return self._send(200, data, ctype)


def guess_type(path):
    ext = os.path.splitext(path)[1].lower()
    return {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
        ".md": "text/markdown; charset=utf-8",
        ".txt": "text/plain; charset=utf-8",
        ".ico": "image/x-icon",
    }.get(ext, "application/octet-stream")


def create_server(folder, port=DEFAULT_PORT, host="0.0.0.0", site_dir=None):
    return MiniFathyServer((host, port), Handler, folder, site_dir)


def main(argv=None):
    parser = argparse.ArgumentParser(description="راوتر على مزاجك — سيرفر محلي")
    parser.add_argument("--path", help="مجلد MiniFathy (افتراضي: بيدوّر في iCloud)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="البورت (افتراضي 8787)")
    parser.add_argument("--host", default="0.0.0.0", help="العنوان اللي يسمع عليه (افتراضي 0.0.0.0)")
    parser.add_argument("--site", help="مجلد موقع PWA اللي يخدمه (index.html)")
    args = parser.parse_args(argv)

    folder, exists, tried = find_folder(args.path)

    say("")
    print("  على مزاجك — الراوتر")
    say("  ────────────────────")
    if not exists:
        say("  تحذير: المجلد مش موجود:")
        print("    %s" % folder)
        say("  اللي جرّبناه:")
        for p in tried:
            say("    - %s" % p)
        print("  السيرفر شغال برضه، بس مش هيقدر يقرا أو يكتب حالة.")
        say("  الحل: شغّله بـ --path \"المسار الصح\"، أو اعمل المجلد.")
    else:
        say("  المجلد: %s" % folder)

    site = args.site
    if site and not os.path.isdir(site):
        say("  تحذير: مجلد الموقع مش موجود: %s" % site)
        site = None

    try:
        httpd = create_server(folder, args.port, args.host, site)
    except OSError as e:
        if getattr(e, "errno", None) in (48, 98, 10048):
            say("")
            print("  البورت %d مشغول (%s)." % (args.port, e.strerror or e))
            say("  جرّب: python server.py --port %d" % (args.port + 1))
            print("  أو اقفل البرنامج اللي شغال عليه.")
            return 1
        say("  مش قادر أشغّل السيرفر: %s" % e)
        return 1

    ip = lan_ip()
    port = httpd.server_address[1]
    say("")
    print("  جاهز. حط العنوان ده في config.json (host):")
    say("    http://%s:%d" % (ip, port))
    print("")
    say("  المسارات:")
    print("    GET  http://%s:%d/state" % (ip, port))
    say("    POST http://%s:%d/state" % (ip, port))
    print("    POST http://%s:%d/ask" % (ip, port))
    say("    GET  http://%s:%d/tasks" % (ip, port))
    print("    POST http://%s:%d/tasks" % (ip, port))
    say("    GET  http://%s:%d/health" % (ip, port))
    if site:
        say("    GET  http://%s:%d/  ← الموقع نفسه (نفس الأصل، فالتزامن بيشتغل)" % (ip, port))
    print("")
    say("  للخروج: Ctrl+C")
    print("")

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        say("\n  وقفت. سلام.")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
