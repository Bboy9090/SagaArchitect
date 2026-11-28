"""Phoenix Creator Bench (SagaArchitect) — Local-First 3-Pane Universe Bible & Canon Engine."""
from __future__ import annotations

import json
import os
import re
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from flask import Flask, jsonify, request, send_from_directory
import platform_exclusive

DEFAULT_BIBLE = {
    "universe": "My Universe Bible",
    "summary": "Local-first canon repository, character sheets, faction ledgers, and timeline continuity.",
    "entries": [],
}


def _db() -> Path:
    return platform_exclusive.local_data_dir("phoenix-creator-bench") / "universe_bible.json"


def _export_dir() -> Path:
    docs = Path.home() / "Documents" / "PhoenixCreatorBench-Exports"
    try:
        docs.mkdir(parents=True, exist_ok=True)
        return docs
    except Exception:
        fallback = platform_exclusive.local_data_dir("phoenix-creator-bench") / "exports"
        fallback.mkdir(parents=True, exist_ok=True)
        return fallback


def load_bible() -> dict:
    p = _db()
    if p.exists():
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                data.setdefault("universe", DEFAULT_BIBLE["universe"])
                data.setdefault("summary", DEFAULT_BIBLE["summary"])
                data.setdefault("entries", [])
                return data
        except Exception:
            pass
    return {
        "universe": DEFAULT_BIBLE["universe"],
        "summary": DEFAULT_BIBLE["summary"],
        "entries": [],
    }


def save_bible(data: dict) -> None:
    """Atomic save (aligned with MacBook PR #187 data-integrity protection)."""
    p = _db()
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix="bible_", suffix=".tmp", dir=str(p.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        os.replace(tmp_name, p)
    except Exception:
        Path(tmp_name).unlink(missing_ok=True)
        raise


def _now_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def _slugify(name: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9_-]+", "_", (name or "universe_bible").strip()).strip("_")
    return s[:48] or "universe_bible"


def _compile_markdown(data: dict) -> str:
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


def start_server(port: int, bundle_root: Path, meta: dict):
    app = Flask(__name__)
    ui_dir, assets_dir = bundle_root / "ui", bundle_root / "assets"

    @app.route("/")
    def index():
        return send_from_directory(ui_dir, "index.html")

    @app.route("/assets/<path:f>")
    def assets(f):
        return send_from_directory(assets_dir, f)

    @app.route("/api/health")
    def health():
        data = load_bible()
        return jsonify({"ok": True, "app": meta["title"], "entries": len(data.get("entries", []))})

    @app.route("/api/platform")
    def plat():
        return jsonify(platform_exclusive.get_system_overview())

    @app.route("/api/bible/meta", methods=["PUT"])
    def bible_meta():
        data = load_bible()
        b = request.get_json(force=True, silent=True) or {}
        if "universe" in b and str(b["universe"]).strip():
            data["universe"] = str(b["universe"]).strip()
        if "summary" in b:
            data["summary"] = str(b["summary"]).strip()
        save_bible(data)
        return jsonify({"ok": True, "bible": data})

    @app.route("/api/bible", methods=["GET", "POST"])
    def bible():
        data = load_bible()
        if request.method == "GET":
            return jsonify(data)
        b = request.get_json(force=True, silent=True) or {}
        name = str(b.get("name") or "").strip()
        if not name:
            return jsonify({"ok": False, "error": "Entity name is required"}), 400
        tags = b.get("tags") or []
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.split(",") if t.strip()]
        relations = b.get("relations") or []
        if isinstance(relations, str):
            relations = [r.strip() for r in relations.split(",") if r.strip()]
        ts_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        entry = {
            "id": f"e{ts_ms}",
            "kind": str(b.get("kind") or "Lore").strip(),
            "name": name,
            "era": str(b.get("era") or "Current Era").strip(),
            "canon": str(b.get("canon") or "Draft").strip(),
            "tags": tags,
            "relations": relations,
            "body": str(b.get("body") or ""),
            "updated_at": _now_utc(),
        }
        data["entries"].insert(0, entry)
        save_bible(data)
        return jsonify({"ok": True, "entry": entry, "bible": data})

    @app.route("/api/bible/<entry_id>", methods=["PUT", "DELETE"])
    def bible_entry(entry_id: str):
        data = load_bible()
        entries = data.get("entries", [])
        idx = next((i for i, e in enumerate(entries) if e.get("id") == entry_id), None)
        if idx is None:
            return jsonify({"ok": False, "error": f"Entry not found: {entry_id}"}), 404
        if request.method == "DELETE":
            removed = entries.pop(idx)
            save_bible(data)
            return jsonify({"ok": True, "deleted": removed["id"], "bible": data})
        b = request.get_json(force=True, silent=True) or {}
        e = entries[idx]
        for field in ("kind", "name", "era", "canon", "body"):
            if field in b:
                val = str(b[field])
                if field == "name" and not val.strip():
                    return jsonify({"ok": False, "error": "Entity name cannot be empty"}), 400
                e[field] = val.strip() if field != "body" else val
        if "tags" in b:
            tags = b["tags"]
            e["tags"] = [t.strip() for t in tags.split(",") if t.strip()] if isinstance(tags, str) else list(tags or [])
        if "relations" in b:
            rels = b["relations"]
            e["relations"] = [r.strip() for r in rels.split(",") if r.strip()] if isinstance(rels, str) else list(rels or [])
        e["updated_at"] = _now_utc()
        save_bible(data)
        return jsonify({"ok": True, "entry": e, "bible": data})

    @app.route("/api/export", methods=["POST"])
    def export_bible():
        data = load_bible()
        b = request.get_json(force=True, silent=True) or {}
        fmt = str(b.get("format") or "md").lower()
        if fmt not in ("md", "json"):
            return jsonify({"ok": False, "error": f"Unsupported export format: {fmt}"}), 400
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        fname = f"{_slugify(data.get('universe', 'universe_bible'))}_{stamp}.{fmt}"
        out_path = _export_dir() / fname
        content = _compile_markdown(data) if fmt == "md" else json.dumps(data, indent=2, ensure_ascii=False)
        out_path.write_text(content, encoding="utf-8")
        return jsonify({
            "ok": True,
            "format": fmt,
            "path": str(out_path),
            "bytes": out_path.stat().st_size,
            "entries": len(data.get("entries", [])),
        })

    @app.route("/api/<path:unknown>", methods=["GET", "POST", "PUT", "DELETE"])
    def api_not_found(unknown):
        return jsonify({"ok": False, "error": f"Unknown API endpoint: /api/{unknown}"}), 404

    app.run(host="127.0.0.1", port=port, debug=False, use_reloader=False, threaded=True)
