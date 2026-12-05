"""Serve the real desktop Flask app against a synthetic store directory (argv[2]). Test use only."""
import json, os, pathlib, sys
root = pathlib.Path(sys.argv[1]); store = pathlib.Path(sys.argv[2])
sys.path.insert(0, str(root))
import app_engine as engine
engine._db = lambda: store / "universe_bible.json"
engine._export_dir = lambda: (store / "exports").mkdir(exist_ok=True) or store / "exports"
engine.start_server(8765, root, json.loads((root / "app_meta.json").read_text()))
