"""Single local process for the prebuilt web interface and analysis queue."""

import os
import shutil
import threading
import time
import urllib.request
import webbrowser

import uvicorn

URL = "http://127.0.0.1:8712"


def launch():
    for _ in range(80):
        time.sleep(0.25)
        try:
            with urllib.request.urlopen(URL + "/api/library", timeout=1) as r:
                if r.status == 200:
                    webbrowser.open(URL)
                    return
        except OSError:
            pass


if __name__ == "__main__":
    if not shutil.which("ffmpeg"):
        raise SystemExit("FFmpeg is missing. Install it before starting PitchSync.")
    print("PitchSync · Open " + URL + " · Press Ctrl+C to quit.", flush=True)
    if not os.environ.get("PITCHSYNC_NO_OPEN"):
        threading.Thread(target=launch, daemon=True).start()
    uvicorn.run("backend.server:app", host="127.0.0.1", port=8712, workers=1)
