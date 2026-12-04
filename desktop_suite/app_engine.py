"""Phoenix Creator Bench (SagaArchitect) — local-first Universe Bible & canon engine.

Reconciles the 3-pane studio API (main) with the record-integrity guarantees of
PR #187: legacy schema preserved, damaged stores fail closed and are never
overwritten, every mutation runs under an exclusive lock with an fsynced
temporary file and atomic replacement.
"""
from __future__ import annotations

import json
import os
import re
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

KINDS = {"Character", "Faction", "Location", "Timeline", "Lore", "Storyboard Scene"}
CANON = {"Locked", "Draft", "Needs Review"}
REQUIRED_ENTRY_FIELDS = ("id", "kind", "name", "era", "canon", "body")
DEFAULT_UNIVERSE = "My Universe Bible"
DEFAULT_SUMMARY = "Local-first canon repository, character sheets, faction ledgers, and timeline continuity."


class RecordError(ValueError):
    pass


class NotFound(RecordError):
    pass


# ---------------------------------------------------------------- storage

def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise RecordError("Duplicate JSON key")
        result[key] = value
    return result


def read_records(path, empty, validate):
    if path.is_symlink():
        raise RecordError("Symbolic-link store is not supported")
    try:
        raw = path.read_bytes()
    except FileNotFoundError:
        return empty()
    try:
        data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
        validate(data)
    except (ValueError, TypeError, UnicodeError, KeyError) as exc:
        raise RecordError("Existing records cannot be read; original preserved. Restore a reviewed backup before saving.") from exc
    return data


def atomic_write(path, payload: bytes):
    pending = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=path.name + ".", suffix=".tmp", delete=False) as out:
            pending = Path(out.name)
            out.write(payload)
            out.flush()
            os.fsync(out.fileno())
        os.replace(pending, path)
        pending = None
    finally:
        if pending is not None:
            pending.unlink(missing_ok=True)


def mutate_records(path, empty, validate, mutate):
    """Read-modify-write under an exclusive cross-process lock.

    A stale lock blocks rather than being deleted; ``mutate`` returns a value
    passed back to the caller together with the saved data.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    lock = path.with_name(path.name + ".write-lock")
    try:
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError as exc:
        raise RecordError("Another save is active or a previous save was interrupted. Review the lock before retrying.") from exc
    try:
        os.close(fd)
        data = read_records(path, empty, validate)
        result = mutate(data)
        validate(data)
        payload = json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False).encode("utf-8")
        atomic_write(path, payload)
        return data, result
    finally:
        lock.unlink()


def append_record(path, empty, validate, insert, entry):
    data, _ = mutate_records(path, empty, validate, lambda d: insert(d, entry))
    return data


# ---------------------------------------------------------------- validation

def required_text(body, name, *, allow_empty=False, limit=200000):
    value = body.get(name)
    if not isinstance(value, str) or len(value) > limit or (not allow_empty and not value.strip()):
        raise RecordError("Invalid field: " + name)
    return value


def text_list(value, name):
    if value is None:
        return []
    if isinstance(value, str):
        value = value.split(",")
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value) or len(value) > 500:
        raise RecordError("Invalid field: " + name)
    return [v.strip()[:500] for v in value if v.strip()]


def validate_rows(rows, fields):
    if not isinstance(rows, list):
        raise RecordError("Expected record list")
    for row in rows:
        if not isinstance(row, dict) or not all(isinstance(row.get(key), str) for key in fields):
            raise RecordError("Invalid stored record")
        for opt in ("tags", "relations"):
            if opt in row and not (isinstance(row[opt], list) and all(isinstance(v, str) for v in row[opt])):
                raise RecordError("Invalid stored record")


def empty():
    return {"universe": DEFAULT_UNIVERSE, "entries": []}


def validate(data):
    if not isinstance(data, dict) or not isinstance(data.get("universe"), str):
        raise RecordError("Invalid universe")
    if "summary" in data and not isinstance(data["summary"], str):
        raise RecordError("Invalid summary")
    validate_rows(data.get("entries"), REQUIRED_ENTRY_FIELDS)
    ids = [row["id"] for row in data["entries"]]
    if len(ids) != len(set(ids)):
        raise RecordError("Duplicate record id")


def _now_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def _check_category(entry):
    if entry["kind"] not in KINDS or entry["canon"] not in CANON:
        raise RecordError("Invalid canon category")


def new_entry(body):
    if not isinstance(body, dict):
        raise RecordError("Expected JSON object")
    entry = {"id": "e" + uuid4().hex,
             "kind": required_text(body, "kind", limit=100).strip(),
             "name": required_text(body, "name", limit=500).strip(),
             "era": required_text(body, "era", allow_empty=True, limit=500).strip(),
             "canon": required_text(body, "canon", limit=100).strip(),
             "body": required_text(body, "body", allow_empty=True),
             "tags": text_list(body.get("tags"), "tags"),
             "relations": text_list(body.get("relations"), "relations"),
             "updated_at": _now_utc()}
    _check_category(entry)
    return entry


def entry_patch(body):
    """Validate a partial update; returns only the fields to change."""
    if not isinstance(body, dict):
        raise RecordError("Expected JSON object")
    patch = {}
    limits = {"kind": 100, "name": 500, "era": 500, "canon": 100}
    for field in ("kind", "name", "era", "canon", "body"):
        if field in body:
            value = required_text(body, field, allow_empty=field in ("era", "body"), limit=limits.get(field, 200000))
            patch[field] = value if field == "body" else value.strip()
    for field in ("tags", "relations"):
        if field in body:
            patch[field] = text_list(body[field], field)
    if not patch:
        raise RecordError("No editable fields supplied")
    return patch


# ---------------------------------------------------------------- domain ops

def _db():
    import platform_exclusive
    return platform_exclusive.local_data_dir("phoenix-creator-bench") / "universe_bible.json"


def _export_dir() -> Path:
    docs = Path.home() / "Documents" / "PhoenixCreatorBench-Exports"
    try:
        docs.mkdir(parents=True, exist_ok=True)
        return docs
    except OSError:
        fallback = _db().parent / "exports"
        fallback.mkdir(parents=True, exist_ok=True)
        return fallback


def load_bible():
    return read_records(_db(), empty, validate)


def _mutate(fn):
    return mutate_records(_db(), empty, validate, fn)


def save_record(body):
    entry = new_entry(body)
    return append_record(_db(), empty, validate, lambda data, row: data["entries"].insert(0, row), entry)


def update_record(entry_id, body):
    patch = entry_patch(body)

    def apply(data):
        row = next((e for e in data["entries"] if e.get("id") == entry_id), None)
        if row is None:
            raise NotFound("Entry not found: " + entry_id)
        candidate = dict(row, **patch)
        _check_category(candidate)
        row.update(patch)  # unknown/legacy fields on the row are preserved
        row["updated_at"] = _now_utc()
        return row

    return _mutate(apply)


def delete_record(entry_id):
    def apply(data):
        for i, row in enumerate(data["entries"]):
            if row.get("id") == entry_id:
                return data["entries"].pop(i)
        raise NotFound("Entry not found: " + entry_id)

    return _mutate(apply)


def update_meta(body):
    if not isinstance(body, dict):
        raise RecordError("Expected JSON object")
    patch = {}
    if "universe" in body:
        patch["universe"] = required_text(body, "universe", limit=500).strip()
    if "summary" in body:
        patch["summary"] = required_text(body, "summary", allow_empty=True, limit=5000).strip()
    if not patch:
        raise RecordError("No editable fields supplied")
    data, _ = _mutate(lambda d: d.update(patch))
    return data


def continuity_report(data):
    """Server-side unlinked-relation audit (mirrors the studio inspector)."""
    names = {(e.get("name") or "").strip().lower() for e in data["entries"]}
    missing = [{"from": e["name"], "id": e["id"], "relation": r}
               for e in data["entries"] for r in e.get("relations", []) or []
               if r.strip().lower() not in names]
    return {"ok": True, "entries": len(data["entries"]),
            "locked": sum(1 for e in data["entries"] if e.get("canon") == "Locked"),
            "unresolved_relations": missing, "clean": not missing}


def _slugify(name: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9_-]+", "_", (name or "universe_bible").strip()).strip("_")
    return s[:48] or "universe_bible"


def compile_markdown(data: dict) -> str:
    lines = [f"# {data.get('universe') or 'Universe Bible'}", ""]
    if data.get("summary"):
        lines.extend([data["summary"], ""])
    lines.append(f"_Exported: {_now_utc()} — {len(data.get('entries', []))} canon entries_")
    lines.append("")
    for e in data.get("entries", []):
        tags = ", ".join(e.get("tags") or [])
        rels = ", ".join(e.get("relations") or [])
        lines.append(f"## [{e.get('kind', 'Lore')}] {e.get('name', 'Untitled')}")
        lines.append(f"- **Era / Arc:** {e.get('era') or 'Unspecified'}")
        lines.append(f"- **Canon Status:** {e.get('canon') or 'Draft'}")
        if tags:
            lines.append(f"- **Tags:** {tags}")
        if rels:
            lines.append(f"- **Linked Entities:** {rels}")
        lines.append("")
        lines.append(e.get("body") or "_No canon notes yet._")
        lines.append("")
    return "\n".join(lines)


def export_bible(fmt):
    if fmt not in ("md", "json"):
        raise RecordError("Unsupported export format: " + str(fmt)[:20])
    data = load_bible()  # fails closed on a damaged store
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    out_path = _export_dir() / f"{_slugify(data.get('universe', 'universe_bible'))}_{stamp}_{uuid4().hex[:6]}.{fmt}"
    content = compile_markdown(data) if fmt == "md" else json.dumps(data, indent=2, ensure_ascii=False)
    atomic_write(out_path, content.encode("utf-8"))
    return {"ok": True, "format": fmt, "path": str(out_path),
            "bytes": out_path.stat().st_size, "entries": len(data["entries"])}


# ---------------------------------------------------------------- HTTP

def create_app(port, bundle_root, meta):
    from flask import Flask, jsonify, request, send_from_directory
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 2 * 1024 * 1024
    ui_dir, assets_dir = bundle_root / "ui", bundle_root / "assets"
    UNAVAILABLE = "Save failed or store unavailable. Do not discard your draft; inspect local records before retrying."

    @app.before_request
    def local_only():
        host = f"127.0.0.1:{port}"
        if request.host != host or (request.headers.get("Origin") and request.headers["Origin"] != f"http://{host}"):
            return jsonify({"ok": False, "error": "Invalid local request origin"}), 403

    def json_body():
        if not request.is_json:
            return None, (jsonify({"ok": False, "error": "JSON required"}), 415)
        return request.get_json(silent=True), None

    def guarded(fn):
        try:
            return fn()
        except NotFound as exc:
            return jsonify({"ok": False, "error": str(exc)}), 404
        except RecordError as exc:
            msg = str(exc)
            if msg.startswith(("Invalid", "Expected", "No editable", "Unsupported")):
                return jsonify({"ok": False, "error": msg}), 400
            return jsonify({"ok": False, "error": msg or UNAVAILABLE}), 503
        except OSError:
            return jsonify({"ok": False, "error": UNAVAILABLE}), 503

    @app.route("/")
    def index():
        return send_from_directory(ui_dir, "index.html")

    @app.route("/assets/<path:f>")
    def assets(f):
        return send_from_directory(assets_dir, f)

    @app.route("/api/health")
    def health():
        try:
            data = load_bible()
        except (RecordError, OSError):
            return jsonify({"ok": False, "app": meta["title"], "error": "Local records unavailable; existing data preserved"}), 503
        return jsonify({"ok": True, "app": meta["title"], "entries": len(data["entries"]),
                        "mode": "local-records-only", "full_engine_integrated": False})

    @app.route("/api/platform")
    def plat():
        import platform_exclusive
        return jsonify(platform_exclusive.get_system_overview())

    @app.route("/api/bible", methods=["GET", "POST"])
    def records():
        if request.method == "GET":
            try:
                return jsonify(load_bible())
            except (RecordError, OSError):
                return jsonify({"ok": False, "error": "Cannot read local records. Existing file preserved."}), 503
        body, err = json_body()
        if err:
            return err
        try:
            new_entry(body)
        except RecordError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400

        def go():
            data = save_record(body)
            return jsonify({"ok": True, "entry": data["entries"][0], "bible": data})
        return guarded(go)

    @app.route("/api/bible/meta", methods=["PUT"])
    def bible_meta():
        body, err = json_body()
        if err:
            return err
        return guarded(lambda: jsonify({"ok": True, "bible": update_meta(body)}))

    @app.route("/api/bible/<entry_id>", methods=["PUT", "DELETE"])
    def bible_entry(entry_id):
        if request.method == "DELETE":
            def rm():
                data, removed = delete_record(entry_id)
                return jsonify({"ok": True, "deleted": removed["id"], "bible": data})
            return guarded(rm)
        body, err = json_body()
        if err:
            return err

        def up():
            data, row = update_record(entry_id, body)
            return jsonify({"ok": True, "entry": row, "bible": data})
        return guarded(up)

    @app.route("/api/continuity")
    def continuity():
        try:
            return jsonify(continuity_report(load_bible()))
        except (RecordError, OSError):
            return jsonify({"ok": False, "error": "Cannot read local records. Existing file preserved."}), 503

    @app.route("/api/export", methods=["POST"])
    def export():
        body, err = json_body()
        if err:
            return err
        fmt = str((body or {}).get("format") or "md").lower() if isinstance(body, dict) else ""
        return guarded(lambda: jsonify(export_bible(fmt)))

    @app.route("/api/<path:unknown>", methods=["GET", "POST", "PUT", "DELETE"])
    def api_not_found(unknown):
        return jsonify({"ok": False, "error": "Unknown API endpoint"}), 404

    return app


def start_server(port, bundle_root, meta):
    create_app(port, bundle_root, meta).run(host="127.0.0.1", port=port, debug=False, use_reloader=False, threaded=True)
