import io
import json
import os
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from fastapi import HTTPException

from backend.search import Lookup, search


class CatalogueTests(unittest.TestCase):
    @patch("backend.search.urlopen")
    def test_titles_only(self, get):
        get.return_value = io.BytesIO(
            json.dumps(
                {
                    "results": [
                        {
                            "trackId": 7,
                            "trackName": "Sound check",
                            "artistName": "Artist",
                            "kind": "song",
                            "trackTimeMillis": 124000,
                            "previewUrl": "not needed",
                        }
                    ]
                }
            ).encode()
        )
        hits = search(Lookup(query="sound & check", source="songs"))
        self.assertEqual(
            hits,
            [dict(id="7", title="Sound check", artist="Artist", album="", seconds=124)],
        )
        url = urlparse(get.call_args.args[0].full_url)
        self.assertEqual(url.hostname, "itunes.apple.com")
        self.assertEqual(parse_qs(url.query)["term"], ["sound & check"])

    @patch.dict(os.environ, {"YOUTUBE_API_KEY": "test-only"})
    @patch("backend.search.urlopen")
    def test_youtube_metadata(self, get):
        get.return_value = io.BytesIO(
            json.dumps(
                {
                    "items": [
                        {
                            "id": {"videoId": "abcdefghijk"},
                            "snippet": {
                                "title": "A &amp; B",
                                "channelTitle": "Example",
                            },
                        },
                        {"id": {"videoId": "invalid"}},
                    ]
                }
            ).encode()
        )
        hits = search(Lookup(query="example", source="youtube"))
        self.assertEqual(
            hits, [dict(id="abcdefghijk", title="A & B", artist="Example")]
        )
        req = get.call_args.args[0]
        self.assertEqual(urlparse(req.full_url).hostname, "youtube.googleapis.com")
        self.assertNotIn("test-only", req.full_url)
        self.assertIn("test-only", req.headers.values())

    @patch.dict(os.environ, {"YOUTUBE_API_KEY": ""})
    @patch("backend.search.urlopen")
    def test_no_key(self, get):
        with self.assertRaises(HTTPException) as cm:
            search(Lookup(query="example", source="youtube"))
        self.assertEqual(cm.exception.status_code, 409)
        get.assert_not_called()

    @patch("backend.search.urlopen", side_effect=TimeoutError())
    def test_offline(self, get):
        with self.assertRaises(HTTPException) as cm:
            search(Lookup(query="example", source="songs"))
        self.assertEqual(cm.exception.status_code, 502)
