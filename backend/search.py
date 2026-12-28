"""Search public catalogues for text metadata only. No audio URLs are returned."""

import html
import json
import os
import re
from typing import Literal
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from fastapi import HTTPException
from pydantic import BaseModel, Field


class Lookup(BaseModel):
    source: Literal["songs", "youtube"]
    query: str = Field(min_length=1, max_length=160)


def youtube_enabled() -> bool:
    return bool(os.getenv("YOUTUBE_API_KEY", "").strip())


def search(body: Lookup):
    q = " ".join(body.query.split())
    if not q:
        raise HTTPException(400, "Enter a title or artist.")
    yt = body.source == "youtube"
    headers = {"Accept": "application/json", "User-Agent": "PitchSync/0.2"}
    if yt:
        if not youtube_enabled():
            raise HTTPException(
                409,
                "In-app YouTube results need a YouTube Data API key. You can still search on YouTube.",
            )
        base = "https://youtube.googleapis.com/youtube/v3/search"
        params = dict(
            part="snippet",
            type="video",
            q=q,
            maxResults=6,
            fields="items(id/videoId,snippet(title,channelTitle))",
        )
        headers["X-Goog-Api-Key"] = os.environ["YOUTUBE_API_KEY"].strip()
    else:
        base = "https://itunes.apple.com/search"
        params = dict(term=q, entity="song", limit=6, country="SG")
    try:
        request = Request(base + "?" + urlencode(params), headers=headers)
        with urlopen(request, timeout=8) as response:
            data = json.loads(response.read(1024 * 1024))
        result = []
        if yt:
            for entry in data["items"]:
                vid = entry["id"]["videoId"]
                if not re.fullmatch(r"[\w-]{11}", vid, flags=re.ASCII):
                    continue
                snippet = entry["snippet"]
                result.append(
                    dict(
                        id=vid,
                        title=html.unescape(snippet["title"]),
                        artist=html.unescape(snippet["channelTitle"]),
                    )
                )
        else:
            for entry in data["results"]:
                if entry.get("kind") == "song":
                    result.append(
                        dict(
                            id=str(entry["trackId"]),
                            title=entry["trackName"],
                            artist=entry["artistName"],
                            album=entry.get("collectionName", ""),
                            seconds=round(entry.get("trackTimeMillis", 0) / 1000),
                        )
                    )
        return result[:6]
    except HTTPError as exc:
        if yt and exc.code in (400, 401, 403):
            raise HTTPException(
                502,
                "YouTube rejected the search. Check your API key and quota or open YouTube directly.",
            ) from None
        raise HTTPException(
            502, "The catalogue is unavailable. Try again or use a local file."
        ) from None
    except (OSError, ValueError, TypeError, AttributeError, KeyError):
        raise HTTPException(
            502,
            "Couldn’t reach the catalogue. Check your connection or use a local file.",
        ) from None
