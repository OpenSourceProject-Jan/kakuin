# -*- coding: utf-8 -*-
"""Log sự kiện chuẩn hóa (append-only) tại .team/events.ndjson: nguồn sự thật cho UI 3D và phát lại."""
import json
import time
from pathlib import Path


def path(workdir):
    return Path(workdir) / ".team" / "events.ndjson"


def emit(workdir, type, **fields):
    p = path(workdir)
    p.parent.mkdir(parents=True, exist_ok=True)
    fields.update(ts=round(time.time(), 3), type=type)
    with open(p, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(fields, ensure_ascii=False) + "\n")


def read(workdir, since=0):
    """Đọc các dòng hoàn chỉnh từ byte offset `since`. Trả (danh sách sự kiện, offset kế tiếp)."""
    p = path(workdir)
    if not p.exists():
        return [], since
    data = p.read_bytes()[since:]
    end = data.rfind(b"\n") + 1
    out = []
    for line in data[:end].splitlines():
        try:
            out.append(json.loads(line))
        except Exception:
            pass
    return out, since + end
