import json
import os
import shutil
import sqlite3
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from importlib.util import find_spec
from pathlib import Path
from threading import RLock
from typing import Literal

from fastapi import FastAPI, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .analysis import FORMATS, analyse, render, refresh_guide, isolate_saved_mix
from .search import search, youtube_enabled

ROOT = Path(__file__).resolve().parents[1]
STORE = Path(os.environ.get("PITCHSYNC_HOME", Path.home() / ".pitchsync")).expanduser()
STORE.mkdir(mode=0o700, parents=True, exist_ok=True)
jobs = ThreadPoolExecutor(max_workers=1)
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.post("/api/search")(search)
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
)


@contextmanager
def db():
    conn = sqlite3.connect(STORE / "library.db", timeout=15)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            yield conn
    finally:
        conn.close()


with db() as c:
    c.executescript("""
    CREATE TABLE IF NOT EXISTS songs(id TEXT PRIMARY KEY,title TEXT,status TEXT,stage TEXT,created INTEGER);
    CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY,song TEXT,body TEXT,created INTEGER);
    UPDATE songs SET status='error',stage='Interrupted. Remove and import again.' WHERE status='busy';
    """)
for f in STORE.glob("render-*.wav"):
    f.unlink(missing_ok=True)


@app.middleware("http")
async def private(request: Request, call_next):
    if request.method != "GET" and request.headers.get("X-PitchSync") != "local":
        return JSONResponse(
            {"detail": "Open the local app to do this."}, status_code=403
        )
    response = await call_next(request)
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"
    return response


def get_song(sid, ready=True):
    with db() as c:
        row = c.execute("SELECT * FROM songs WHERE id=?", (sid,)).fetchone()
    if row is None:
        raise HTTPException(404, "Song not found")
    if ready and row["status"] != "ready":
        raise HTTPException(409, "Song is not ready")
    return dict(row)


def process(sid, mode):
    def update(stage, status="busy"):
        with db() as c:
            c.execute(
                "UPDATE songs SET stage=?,status=? WHERE id=?", (stage, status, sid)
            )

    try:
        analyse(STORE / sid, mode, update)
        update("Ready", "ready")
    except Exception as e:
        traceback.print_exc()
        update(
            (str(e) or type(e).__name__)[:300]
            + " · Remove and retry, or use quick analysis.",
            "error",
        )
        shutil.rmtree(STORE / sid, ignore_errors=True)


def models_available():
    return all(
        find_spec(p) is not None for p in ("torch", "demucs", "whisper", "torchaudio")
    )


@app.get("/api/library")
def library():
    with db() as c:
        songs = [
            dict(s) for s in c.execute("SELECT * FROM songs ORDER BY created DESC")
        ]
        attempts = [
            dict(
                **json.loads(a["body"]),
                created=a["created"],
                song=a["song"],
                id=a["id"],
            )
            for a in c.execute("SELECT * FROM attempts ORDER BY id DESC LIMIT 500")
        ]
    return dict(
        songs=songs, attempts=attempts, ai=models_available(), youtube=youtube_enabled()
    )


@app.post("/api/import")
def upload(
    file: UploadFile,
    mode: Literal["quick", "full"] = "quick",
    title: str = Form("", max_length=150),
):
    ext = Path(file.filename or "").suffix.lower()
    if ext[1:] not in FORMATS:
        raise HTTPException(400, "Choose MP3, WAV, M4A, FLAC, MP4, MOV or WebM.")
    if mode == "full" and not models_available():
        raise HTTPException(409, "Install the AI extras first.")
    sid = uuid.uuid4().hex
    folder = STORE / sid
    folder.mkdir(mode=0o700)
    try:
        with (folder / "source").open("wb") as out:
            while chunk := file.file.read(1024 * 1024):
                if out.tell() + len(chunk) > 500 * 1024**2:
                    raise HTTPException(413, "Choose a file under 500 MB.")
                out.write(chunk)
        with db() as c:
            c.execute(
                "INSERT INTO songs VALUES(?,?,'busy','Queued',unixepoch())",
                (sid, title.strip() or Path(file.filename).stem[:150]),
            )
        jobs.submit(process, sid, mode + "-" + ext[1:])
    except Exception:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    return {"id": sid}


@app.get("/api/song/{sid}")
def detail(sid: str):
    song = get_song(sid)
    return {**song, **json.loads((STORE / sid / "analysis.json").read_text())}


metadata_lock = RLock()


def upgrade_guide(sid: str, isolate: bool = False):
    folder = STORE / sid
    song = detail(sid)
    isolate = isolate and not song["full"]
    if song.get("guideVersion") == 2 and not isolate:
        return song
    pair = folder / "separating.wav"
    try:
        targets = isolate_saved_mix(folder, pair) if isolate else refresh_guide(folder)
        with metadata_lock:
            # Lyrics may have been edited while the audio was being processed.
            get_song(sid)
            path = folder / "analysis.json"
            data = json.loads(path.read_text())
            data.update(targets)
            data["warnings"] = [
                w
                for w in data["warnings"]
                if not w.startswith(("No stable melody", "No clear vocal pitch"))
                and not (isolate and w.startswith("Quick analysis"))
            ]
            if not targets["notes"]:
                data["warnings"].append(
                    "No clear vocal pitch detected. Try a clearer recording."
                )
            temp = path.with_suffix(".upgrade")
            temp.write_text(json.dumps(data, allow_nan=False))
            if isolate:
                pair.replace(folder / "pair.wav")
            temp.replace(path)
            return detail(sid)
    except (ValueError, OSError, RuntimeError) as exc:
        raise HTTPException(
            422,
            (
                "Could not isolate a clear vocal. Try a full import from the original recording."
                if isolate
                else "Could not update the pitch guide. Check the saved practice audio."
            ),
        ) from exc
    finally:
        if isolate:
            pair.unlink(missing_ok=True)


@app.post("/api/song/{sid}/guide")
def upgrade(sid: str, isolate: bool = False):
    # Serialize expensive jobs with imports. A failed refresh keeps the existing song.
    get_song(sid)
    if isolate and not all(find_spec(p) for p in ("torch", "torchaudio", "demucs")):
        raise HTTPException(409, "Run bash setup.sh --ai to enable vocal separation.")
    return jobs.submit(upgrade_guide, sid, isolate).result()


@app.get("/api/song/{sid}/audio")
def audio(
    sid: str,
    shift: int = Query(0, ge=-12, le=12),
    speed: float = Query(1, ge=0.5, le=1.25),
):
    get_song(sid)
    if not shift and speed == 1:
        return FileResponse(STORE / sid / "pair.wav", media_type="audio/wav")
    out = STORE / f"render-{uuid.uuid4().hex}.wav"
    try:
        render(STORE / sid, out, shift, speed)
        return FileResponse(
            out,
            media_type="audio/wav",
            background=BackgroundTask(out.unlink, missing_ok=True),
        )
    except Exception:
        out.unlink(missing_ok=True)
        raise HTTPException(
            500,
            "Could not change playback. Check FFmpeg or restore 1× and the original key.",
        )


class Line(BaseModel):
    s: float = Field(ge=0, lt=601)
    e: float = Field(gt=0, le=601)
    text: str = Field(min_length=1, max_length=2000)


@app.put("/api/song/{sid}/lyrics")
def set_lines(sid: str, lines: list[Line]):
    with metadata_lock:
        return write_lines(sid, lines)


def write_lines(sid, lines):
    get_song(sid)
    path = STORE / sid / "analysis.json"
    data = json.loads(path.read_text())
    if (
        not lines
        or len(lines) > 2500
        or any(l.s >= l.e or l.e > data["duration"] + 0.1 for l in lines)
    ):
        raise HTTPException(400, "Check the lyric timestamps.")
    data["lines"] = [
        dict(**l.model_dump(), words=[]) for l in sorted(lines, key=lambda l: l.s)
    ]
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data))
    temp.replace(path)
    return data["lines"]


class Attempt(BaseModel):
    start: float = Field(ge=0, le=601)
    end: float = Field(ge=0, le=601)
    mode: Literal["Melody", "Harmony"]
    score: int = Field(ge=0, le=100)
    coverage: int = Field(ge=0, le=100)
    bias: int = Field(ge=-600, le=600)
    shift: int = Field(ge=-12, le=12)
    speed: float = Field(ge=0.5, le=1.25)
    threshold: int = Field(ge=10, le=60)
    adaptation: Literal["Octave", "Transpose", "Smart"]


@app.post("/api/song/{sid}/attempt")
def save_attempt(sid: str, attempt: Attempt):
    get_song(sid)
    with db() as c:
        c.execute(
            "INSERT INTO attempts(song,body,created) VALUES(?,?,unixepoch())",
            (sid, attempt.model_dump_json()),
        )
    return {"ok": True}


@app.delete("/api/song/{sid}")
def remove(sid: str):
    if get_song(sid, False)["status"] == "busy":
        raise HTTPException(409, "Wait for processing to finish first.")
    with db() as c:
        c.execute("DELETE FROM songs WHERE id=?", (sid,))
        c.execute("DELETE FROM attempts WHERE song=?", (sid,))
    shutil.rmtree(STORE / sid, ignore_errors=True)
    return {"ok": True}


if (ROOT / "dist").exists():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="app")
