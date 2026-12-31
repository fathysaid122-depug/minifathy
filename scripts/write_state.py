#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
write_state.py — بيكتب حالة ميني فتحي في state.json.

- بيتحقق من البيانات الأول (نفس قواعد state.schema.json) ويرفض الغلط.
- بيكتب بشكل ذرّي: ملف مؤقت + fsync + os.replace، فالودجت مستحيل يقرا نص ملف.
- بيرفض يكتب حالة أولوية أقل فوق حالة أعلى لسه ما انتهتش، إلا لو --force.
- بيقول لو صورة الحالة مش موجودة في poses/ (تحذير، مش رفض — الودجت بيتصرف).

أمثلة:
  python write_state.py --state thinking --line "بجرّب الودجت" --expires 45 --priority 2
  python write_state.py --state "في الجامعة" --line "وصلت ٧:٤٠" --expires 300
  python write_state.py --state thinking --angle side
  python write_state.py --show
"""

import argparse
import datetime as dt
import json
import os
import sys
import tempfile
import time
from pathlib import Path

ANGLES = ("front", "quarter", "side", "back")
STATUSES = ("busy", "needs_you", "done", "idle")
IMAGE_EXT = (".png", ".jpg", ".jpeg", ".webp")
MAX_LINE = 60
MAX_LABEL = 22
MAX_STATE = 60
MAX_EXPIRES = 10080  # أسبوع
MAX_PRIORITY = 3
FOLDER = "MiniFathy"
STATE_FILE = "state.json"
POSES_DIR = "poses"

EXIT_OK = 0
EXIT_INVALID = 2
EXIT_PRIORITY = 3
EXIT_PATH = 4


def setup_stdout():
    # على ويندوز: خلّي الكونسول UTF-8 قبل أي طباعة عربي
    if os.name == "nt":
        try:
            import ctypes
            ctypes.windll.kernel32.SetConsoleOutputCP(65001)
            ctypes.windll.kernel32.SetConsoleCP(65001)
        except Exception:
            pass
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def default_path() -> Path:
    env = os.environ.get("MINIFATHY_STATE")
    if env:
        return Path(env).expanduser()
    home = Path.home()
    for base in (home / "iCloudDrive", home / "iCloud Drive"):
        if base.is_dir():
            return base / "Scriptable" / FOLDER / STATE_FILE
    return home / "iCloudDrive" / "Scriptable" / FOLDER / STATE_FILE


def truncate(text: str, limit: int = MAX_LINE) -> str:
    s = " ".join(str(text).split())
    if len(s) <= limit:
        return s
    return s[: limit - 1].rstrip() + "…"


def normalize(name: str) -> str:
    t = str(name).strip().lower()
    for ext in IMAGE_EXT:
        if t.endswith(ext):
            t = t[: -len(ext)]
            break
    return " ".join(t.split())


def find_pose_file(state: str, angle: str, poses_dir: Path):
    """يرجع اسم ملف الصورة اللي الودجت هيلاقيه، أو None."""
    if not poses_dir.is_dir():
        return None
    names = [p.name for p in poses_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXT]
    want = normalize(state)
    by_norm = {normalize(n): n for n in names}

    if want in by_norm:
        return by_norm[want]
    angled = normalize(angle + "-" + state)
    if angled in by_norm:
        return by_norm[angled]
    for norm, raw in by_norm.items():
        if norm.endswith("-" + want) or norm.startswith(want + "-"):
            return raw
    # ممكن الحالة تشاور على صورة عن طريق index.json
    index_path = poses_dir / "index.json"
    if index_path.is_file():
        try:
            data = json.loads(index_path.read_text(encoding="utf-8"))
            states = data.get("states", data) if isinstance(data, dict) else {}
            entry = states.get(state) if isinstance(states, dict) else None
            if isinstance(entry, dict) and isinstance(entry.get("image"), str):
                return by_norm.get(normalize(entry["image"]))
        except (OSError, ValueError):
            pass
    return None


def validate(state: dict):
    """يرجع لستة أخطاء بالعربي. فاضية = سليم."""
    errors = []

    name = state.get("state")
    if not isinstance(name, str) or not name.strip():
        errors.append("state لازم يكون نص فيه اسم الحالة (نفس اسم ملف الصورة)")
    elif len(name) > MAX_STATE:
        errors.append("state أطول من %d حرف" % MAX_STATE)

    line = state.get("line")
    if not isinstance(line, str):
        errors.append("line لازم يكون نص (ينفع فاضي)")
    elif len(line) > MAX_LINE:
        errors.append("line أطول من %d حرف بعد القص" % MAX_LINE)

    when = state.get("updated_at")
    if not isinstance(when, str):
        errors.append("updated_at لازم يكون نص ISO 8601")
    else:
        try:
            dt.datetime.fromisoformat(when)
        except ValueError:
            errors.append("updated_at مش تاريخ ISO 8601 صالح — جالك: " + repr(when))

    mins = state.get("expires_in_minutes")
    if not isinstance(mins, int) or isinstance(mins, bool):
        errors.append("expires_in_minutes لازم يكون رقم صحيح")
    elif not (1 <= mins <= MAX_EXPIRES):
        errors.append("expires_in_minutes لازم بين 1 و %d" % MAX_EXPIRES)

    prio = state.get("priority")
    if not isinstance(prio, int) or isinstance(prio, bool):
        errors.append("priority لازم يكون رقم صحيح من 0 لـ %d" % MAX_PRIORITY)
    elif not (0 <= prio <= MAX_PRIORITY):
        errors.append("priority لازم بين 0 و %d" % MAX_PRIORITY)

    angle = state.get("angle")
    if angle is not None and angle not in ANGLES:
        errors.append("angle لازم يكون واحد من: " + ", ".join(ANGLES))

    status = state.get("status")
    if status is not None and status not in STATUSES:
        errors.append("status لازم يكون واحد من: " + ", ".join(STATUSES))

    label = state.get("label")
    if label is not None and (not isinstance(label, str) or len(label) > MAX_LABEL):
        errors.append("label اختياري بس لازم نص أقصاه %d حرف" % MAX_LABEL)

    agent = state.get("agent")
    if agent is not None and (not isinstance(agent, str) or len(agent) > 20):
        errors.append("agent اختياري بس لازم نص أقصاه 20 حرف")

    source = state.get("source")
    if source is not None and (not isinstance(source, str) or len(source) > 120):
        errors.append("source اختياري بس لازم نص أقصاه 120 حرف")

    return errors


def read_existing(path: Path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


def parse_iso(value):
    try:
        parsed = dt.datetime.fromisoformat(str(value))
    except (ValueError, TypeError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt.timezone.utc)
    return parsed


def is_live(state: dict, now: dt.datetime) -> bool:
    when = parse_iso(state.get("updated_at"))
    mins = state.get("expires_in_minutes")
    if when is None or not isinstance(mins, int):
        return False
    return now < when + dt.timedelta(minutes=mins)


def atomic_write(path: Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".state-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        last = None
        for attempt in range(4):
            try:
                os.replace(tmp, str(path))  # ذرّي على نفس الـvolume (ويندوز وPOSIX)
                last = None
                break
            except OSError as exc:
                last = exc
                time.sleep(0.15 * (attempt + 1))  # iCloud/مضاد الفيروسات ممكن يقفلوا الملف لحظة
        if last is not None:
            raise last
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def describe(state: dict) -> str:
    when = parse_iso(state.get("updated_at"))
    mins = state.get("expires_in_minutes")
    now = dt.datetime.now(dt.timezone.utc)
    if when is None or not isinstance(mins, int):
        return "الحالة مش مفهومة (وقت أو مدة غلط)"
    age_min = int((now - when).total_seconds() // 60)
    left = int(((when + dt.timedelta(minutes=mins)) - now).total_seconds() // 60)
    if left >= 0:
        return "حالية — اتكتبت من %d دقيقة، فاضل %d دقيقة" % (max(0, age_min), left)
    return "قديمة — اتكتبت من %d دقيقة، خلصت من %d دقيقة" % (max(0, age_min), -left)


def selftest() -> int:
    """اختبار سريع على الجهاز نفسه: مسارات ويندوز، UTF-8، كتابة ذرّية، إعادة محاولة."""
    import shutil

    checks = []

    def check(name, fn):
        try:
            fn()
            checks.append((name, True, ""))
        except Exception as exc:  # noqa: BLE001
            checks.append((name, False, str(exc)))

    tmp = tempfile.mkdtemp(prefix="minifathy-selftest-")
    try:
        arabic_dir = Path(tmp) / "مجلد فيه مسافات" / FOLDER
        target = arabic_dir / STATE_FILE

        def t_write():
            atomic_write(target, json.dumps({"state": "في البيت", "line": "اختبار ✓"}, ensure_ascii=False), )
            data = json.loads(target.read_text(encoding="utf-8"))
            assert data["state"] == "في البيت", "القيمة العربية اتلخبطت"

        def t_utf8():
            text = target.read_text(encoding="utf-8")
            assert "اختبار ✓" in text, "الترميز مش UTF-8"
            assert target.read_bytes()[:1] != b"\xef\xbb\xbf", "فيه BOM في أول الملف"

        def t_no_tmp():
            leftovers = [f for f in os.listdir(arabic_dir) if ".tmp" in f]
            assert not leftovers, "فيه ملفات مؤقتة فاضلة: " + ", ".join(leftovers)

        def t_overwrite():
            atomic_write(target, json.dumps({"state": "thinking"}, ensure_ascii=False))
            assert json.loads(target.read_text(encoding="utf-8"))["state"] == "thinking"

        def t_default_path():
            home = Path.home()
            p = default_path()
            assert isinstance(p, Path) and p.name == STATE_FILE
            assert str(home) in str(p) or os.environ.get("MINIFATHY_STATE"), "المسار الافتراضي مش تحت مجلد المستخدم"

        def t_validate():
            bad = validate({"state": "", "line": "", "updated_at": "x", "expires_in_minutes": 0, "priority": 9})
            assert len(bad) >= 4, "التحقق مش بيمسك الغلط"

        check("كتابة ملف في مسار فيه عربي ومسافات", t_write)
        check("الترميز UTF-8 من غير BOM", t_utf8)
        check("مفيش ملفات مؤقتة فاضلة", t_no_tmp)
        check("الكتابة فوق ملف موجود", t_overwrite)
        check("المسار الافتراضي تحت مجلد المستخدم", t_default_path)
        check("التحقق بيرفض البيانات الغلط", t_validate)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    print("اختبار write_state.py على الجهاز ده")
    print("النظام: %s — بايثون %s" % (os.name, sys.version.split()[0]))
    print("مسار المجلد الافتراضي: %s" % default_path())
    print("")
    failed = 0
    for name, ok_, err in checks:
        print(("✓ " if ok_ else "✗ ") + name + ((" — " + err) if err else ""))
        if not ok_:
            failed += 1
    print("")
    print("النتيجة: %d نجح، %d فشل" % (len(checks) - failed, failed))
    return EXIT_OK if failed == 0 else EXIT_INVALID


def main(argv=None) -> int:
    setup_stdout()
    parser = argparse.ArgumentParser(
        prog="write_state.py",
        description="يكتب حالة ميني فتحي في state.json بشكل ذرّي بعد التحقق.",
    )
    parser.add_argument("--state", "--mood", dest="state", help="اسم الحالة = اسم ملف الصورة في poses/ (مثال: thinking أو في الجامعة)")
    parser.add_argument("--line", default="", help="سطر الوكيل (أقصى 60 حرف)")
    parser.add_argument("--angle", default=None, help="front | quarter | side | back")
    parser.add_argument("--label", default=None, help="النص الكبير في الودجت (أقصى 22 حرف)")
    parser.add_argument("--status", default=None, help="busy | needs_you | done | idle (لون النقطة)")
    parser.add_argument("--expires", type=int, default=60, help="بعد كام دقيقة الحالة تبقى قديمة (1-10080)")
    parser.add_argument("--priority", type=int, default=1, help="0-3، الأعلى يمنع الكتابة فوقه")
    parser.add_argument("--agent", default=None, help="اختياري: اسم الوكيل")
    parser.add_argument("--source", default=None, help="اختياري: مصدر الحالة")
    parser.add_argument("--path", default=None, help="مسار state.json (افتراضي: iCloudDrive\\Scriptable\\MiniFathy)")
    parser.add_argument("--force", action="store_true", help="اكتب حتى لو فيه حالة أولوية أعلى لسه شغالة")
    parser.add_argument("--dry-run", action="store_true", help="تحقق واطبع من غير كتابة")
    parser.add_argument("--show", action="store_true", help="اطبع الحالة الحالية وحالتها الزمنية")
    parser.add_argument("--selftest", action="store_true", help="اختبر الكاتب على الجهاز ده (مسارات، UTF-8، كتابة ذرّية) واطلع")
    args = parser.parse_args(argv)

    if args.selftest:
        return selftest()

    path = Path(args.path).expanduser() if args.path else default_path()

    if args.show:
        if not path.exists():
            print("مفيش ملف: %s" % path)
            return EXIT_OK
        data = read_existing(path)
        if data is None:
            print("الملف موجود بس مش JSON سليم: %s" % path)
            return EXIT_INVALID
        print(json.dumps(data, ensure_ascii=False, indent=2))
        print("\n%s\n%s" % (path, describe(data)))
        return EXIT_OK

    if not args.state:
        parser.error("لازم --state (أو استخدم --show)")

    raw_line = " ".join((args.line or "").split())
    line = truncate(raw_line)
    if line != raw_line:
        print("تنبيه: السطر أطول من %d حرف فاتقص: %s" % (MAX_LINE, line), file=sys.stderr)

    now = dt.datetime.now().astimezone()
    state = {
        "state": args.state.strip(),
        "line": line,
        "updated_at": now.isoformat(timespec="seconds"),
        "expires_in_minutes": args.expires,
        "priority": args.priority,
    }
    if args.angle:
        state["angle"] = args.angle
    if args.label:
        state["label"] = args.label
    if args.status:
        state["status"] = args.status
    if args.agent:
        state["agent"] = args.agent
    if args.source:
        state["source"] = args.source

    errors = validate(state)
    if errors:
        print("مرفوض — البيانات فيها مشاكل:", file=sys.stderr)
        for e in errors:
            print("  - " + e, file=sys.stderr)
        return EXIT_INVALID

    existing = read_existing(path) if path.exists() else None
    if existing and not args.force:
        old_prio = existing.get("priority")
        if isinstance(old_prio, int) and old_prio > args.priority and is_live(existing, dt.datetime.now(dt.timezone.utc)):
            print(
                "مرفوض — فيه حالة أولوية %d لسه شغالة: %s\n"
                "لو عايز تكتب فوقها استخدم --force، أو استنى تنتهي مدتها."
                % (old_prio, existing.get("line") or existing.get("state") or ""),
                file=sys.stderr,
            )
            return EXIT_PRIORITY

    poses_dir = path.parent / POSES_DIR
    pose = find_pose_file(state["state"], state.get("angle") or "front", poses_dir)
    if poses_dir.is_dir() and not pose:
        available = sorted(p.stem for p in poses_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXT)
        print(
            "تحذير: مفيش صورة للحالة «%s» في %s\n"
            "الودجت هيستخدم fallback.png (أو «؟») ويكتب «صورة بديلة».\n"
            "المتاح: %s" % (state["state"], poses_dir, ", ".join(available) or "مفيش صور"),
            file=sys.stderr,
        )

    payload = json.dumps(state, ensure_ascii=False, indent=2) + "\n"

    if args.dry_run:
        print("تحقق سليم (dry-run، مفيش كتابة):")
        print(payload, end="")
        print("المسار: %s" % path)
        print("الصورة: %s" % (pose or "مفيش — هيتستخدم fallback"))
        return EXIT_OK

    try:
        atomic_write(path, payload)
    except OSError as exc:
        print("مش قادر أكتب الملف: %s\nالسبب: %s" % (path, exc), file=sys.stderr)
        print("اتأكد إن مجلد iCloud Drive موجود ومتزامن.", file=sys.stderr)
        return EXIT_PATH

    print("اتكتبت الحالة: %s" % path)
    print("%s · %s" % (state["state"], line or "(مفيش سطر)"))
    print("الصورة: %s" % (pose or "مفيش — الودجت هيقول «صورة بديلة»"))
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
