"""Download model weights before practice, while online."""

import gc


def prepare():
    import whisper
    from demucs.pretrained import get_model

    print("Checking Demucs htdemucs…", flush=True)
    model = get_model("htdemucs")
    assert "vocals" in model.sources
    del model
    gc.collect()
    print("Checking Whisper base…", flush=True)
    whisper.load_model("base", device="cpu")
    print("Both local models are available.")


if __name__ == "__main__":
    prepare()
