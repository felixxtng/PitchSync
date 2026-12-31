# PitchSync

Practise singing on your Mac with live pitch feedback. Follow the singer, try a harmony or loop a tricky phrase while you adjust the vocal and backing levels.

![PitchSync Studio with song search, live tuner and vocal range keyboard](docs/images/studio.png)

[Install on Mac](#first-launch-on-an-apple-silicon-mac) · [Update](#updating-pitchsync) · [Check your range](#check-your-range) · [Follow the pitch line](#follow-the-pitch-line) · [Loop a phrase](#retry-a-phrase)

PitchSync analyses recordings on your laptop. You can use the microphone without a song, and you never need to upload a recording of your voice. The examples below use a synthetic vocal exercise and a virtual microphone in the running app.

## First launch on an Apple Silicon Mac

1. Clone this repository or extract the ZIP. In VS Code, select **File → Open Folder** and choose the folder containing this README, setup.sh and start.sh.
2. Open **Terminal → New Terminal**. With [Homebrew](https://brew.sh/) installed, run these commands in the project folder.

```bash
brew install python@3.11 ffmpeg
bash setup.sh --ai
bash start.sh
```

The installer creates a private Python environment here, installs the analysis packages and downloads Demucs htdemucs and Whisper base. Use a normal Apple Silicon terminal. The first install needs internet, some free disk space for the libraries, and time for the downloads. If a build tool is missing, install Apple's Command Line Tools using `xcode-select --install` and rerun setup. Python 3.12 also works with this project. You don't need Node to run the included build.

**Open [PitchSync](http://127.0.0.1:8712)** in Chrome if the browser does not open automatically. Leave the terminal running. Use **Ctrl+C** to stop. On later launches, run only `bash start.sh` from this directory.

**Lighter setup** — Run `bash setup.sh` without the AI flag, then `bash start.sh`. This gives you the tuner, full-mix pitch estimates, timed lyric import and all practice controls except separate vocal volume. Run setup with the AI flag later, restart and choose **Separate vocals** on an existing song. For automatic lyrics, import the original recording with **Vocal separation + lyrics**.

## Updating PitchSync

### From 0.2 through 0.4

Stop PitchSync with Ctrl+C. From the cloned repository, run `git pull --ff-only`, then `bash start.sh`. Reload the tab. No new dependencies are required. When you open an older song, the app rebuilds its pitch line and chords locally once. It preserves your lyrics and practice history.

### From 0.1

Stop the running server with **Ctrl+C**. Extract this release separately and run the setup in its own folder. The same macOS user will see the existing library and scores by default. If you set a custom PITCHSYNC_HOME, use that folder again. The browser profile stays available on the same address. No new API key is required for the Songs tab or local practice.

## First practice

1. Choose **Calibrate range → Start voice check** and allow microphone access. Hum, listen and sing along. You can start without knowing your voice type.
2. Choose **Enable mic** for song practice. The live tuner also works without a song.
3. Choose **Find a song → Upload audio or video** and select vocal separation for a mixed recording. Keep the app open during analysis. The library displays progress. Start with a short clip, as CPU analysis can take several minutes. Supported formats include MP3, WAV, M4A, FLAC, MP4, MOV and WebM. Use 1 second to 10 minutes of audio and a file of at most 500 MB.
4. Open the ready song. Press play and follow the purple melody line as it reaches the white cursor. Your live pitch appears on the left. Use the original vocal slider to fade the singer while leaving the backing in place. The app mixes down to mono for practice.
5. Start with **Smart range** and **Melody**. Switch to **Harmony** to practise fitting the chord. Use wired headphones to keep the backing out of your mic. If your trace consistently arrives late, increase mic delay compensation in voice settings. Bluetooth response times vary.

## Check your range

- Open **Calibrate range → Start voice check**. Wear headphones and allow mic access. Hum somewhere easy for six seconds. PitchSync uses the middle pitch of your hum as a starting point. If it hears too little, it uses the middle of your saved range.
- Listen to each example. Follow the purple line with your voice in green as the guide plays again more softly. Alternate between slides and individual steps. Take a breath or leave out a note whenever you need to. Nothing waits for a perfect match.
![Voice check with a rising and falling purple guide and a green microphone trace](docs/images/voice-check.png)

**Example** — The green line stays near one pitch as the purple guide drops below it. Follow the guide down if it feels comfortable. The check moves on even if you miss the slide.

<details>
<summary>How PitchSync estimates your range and learns from practice</summary>

- The check saves your estimated range and pitch accuracy locally. It uses the central 94% of pitches heard during your turns, ignoring the demonstrations, initial hum and silence. This estimates what you sang today. It cannot determine how comfortable those notes felt. Fewer than two seconds of singing leaves your profile unchanged. Too little variation keeps your previous range.
- Accuracy shows how often you sang within half a semitone of the guide in each part of the tested range. A dash means too little singing to estimate it. This is separate from your song scoring tolerance. The check compares the actual octave. Songs allow octave matches.
- **Voice settings** shows the current breakdown. Completed Melody takes update the pitch history in the octave you sang. Harmony takes leave it alone. Older results have limited weight so improvements can show up. Checking your voice again replaces the pitch history when enough singing is detected. Neither poor results nor old difficulty flags cause Smart range to avoid a note. The range limits still guide octave choices.
- Close the check early to discard it. Manual limits, presets, pitch tolerance and microphone delay are available through **Voice settings**.

</details>

## Find a song

- Click **Find a song** in Studio or Library. Type a title and artist, for example “Perfect Ed Sheeran”. Results already in your practice library appear as you type. Choose one to practise immediately.
- **Songs** searches Apple's Singapore iTunes catalogue when you submit the form. Compare the title, artist, album and duration. The YouTube icon opens a search in a new tab. **Use title** fills the library name for a recording you supply.
- **YouTube** opens results on YouTube by default. Optional in-app results use the official [YouTube Data API](https://developers.google.com/youtube/v3/docs/search/list). Open a result on YouTube or choose its title for your file.
- **Upload audio or video** is always available, even offline. Drop a recording on this button or directly on Studio. Select the analysis mode and import. For video, FFmpeg reads the first audio stream locally and feeds the decoded audio directly to PitchSync. This avoids a separate MP3 conversion. Online searches retrieve metadata only. PitchSync does not download or convert YouTube videos.
- Search text goes to the chosen catalogue when you submit it. External links open in your regular browser. PitchSync sends no song files or mic data to a search provider.

### Optional YouTube results inside PitchSync

Enable YouTube Data API v3 in a [Google Cloud project](https://console.cloud.google.com/apis/library/youtube.googleapis.com) and create an API key restricted to that API. Search calls consume your project's quota. In the default macOS zsh terminal, run these commands from the project folder. Paste the key at the hidden prompt and press Return.

```zsh
read -rs 'YOUTUBE_API_KEY?YouTube API key: '
export YOUTUBE_API_KEY
bash start.sh
```

This uses the key in the current terminal session. It stays out of the frontend and project files. Stop the server and run `unset YOUTUBE_API_KEY` before restarting to disable inline results. Your recordings and history remain available.

## Follow the pitch line

The purple line shows the singer’s measured pitch every 10 milliseconds. Watch where it meets the white cursor. The shaded band shows your tolerance in **Melody**. Green means you’re inside it. Yellow and red show increasing distance. Gaps indicate a breath or an uncertain pitch.

### Melody

![Melody mode showing a wavy A3 vocal line, live microphone trace and a reading of minus 4 cents](docs/images/melody.png)

**Example** — Both the target and the microphone read **A3**, but the singer’s pitch rises and falls within that note. At this instant the microphone is 4 cents low, well inside the selected ±25 cents. You can stay where you are. If the gap grows and you see **Sing higher**, lift your pitch slightly.

### Harmony

![Harmony mode showing C, E and G as accepted pitches over a C major chord while the microphone reads A3](docs/images/harmony.png)

**Example** — Switch to **Harmony** over the same C major chord. A3 matches the melody here, but the chord tones are **C, E and G**. Try lowering your voice to G3. The purple line still follows the singer. The **Accepted** list tells you what counts for harmony.

The strip above the graph shows current and upcoming chords. Blank sections mean the detector is uncertain. Harmony can still use the estimated key when a chord is missing.

### Where the guide comes from

- **Vocal separation + lyrics** uses Demucs to isolate the singer for pitch tracking. The chord detector listens to bass and other instruments, excluding drums and vocals. Older full imports reuse the saved vocal and filter percussion from the remaining backing.
- **Quick analysis** follows the mixed audio, so an instrument can dominate the line. Choose **Separate vocals** to run Demucs on the saved mono mix and keep existing lyrics. A full import of the original stereo recording can improve separation and adds automatic transcription.
- PitchSync joins brief dropouts only when neighbouring pitches agree. Melody scoring follows bends and vibrato, so their timing matters. Earlier versions scored whole notes. Compare new scores with other attempts on this version.

## Retry a phrase

![Loop controls with the first 3.5 seconds selected, Vocals only enabled and backing at zero](docs/images/loop.png)

**Example** — To practise an opening phrase, select the first lyric and click its repeat icon. In this exercise, the green handles cover the first 3.5 seconds. Listen once with **Vocals only**, then switch it off and lower **Vocals** to try the phrase yourself.

- Use **Vocals only** to hear the separated singer. Toggle again to restore the previous blend. Moving either slider during solo switches to manual mixing from the solo levels. For instrumental practice set Vocals to zero and Backing to 100%.
- Use **Show 8s** for a wider view or **Show 5s** for more space per note.

- Click a lyric to jump to its start. Use the repeat symbol beside a single line, or **Select lines to loop**, followed by the first and last lines. Shift-clicking a lyric selects from the current line.
- Drag the waveform to seek. Turn on **Loop** and drag its green handles. Seeking outside the loop turns it off. The shortest loop is 0.25 seconds.
- Use **3s** for a count-in when starting playback. Change speed from 0.5× to 1.25× without changing the intended key. Speed and transposition changes pause the player while FFmpeg prepares a new local audio buffer.
- If the words are incorrect, use **Import LRC** to replace them with your own timed text. Each line should start with a time tag like `[00:12.50]`. LRC files highlight whole lines. Automatic transcription supplies word-level timing when available.

## Review a take

![Progress report showing 39 percent in tune and 100 percent coverage](docs/images/progress.png)

**Example** — The mic heard a voice throughout the target section (**100% coverage**), but only **39%** of those readings were within tolerance. The median can still look good when you alternate between singing too high and too low. Replay the phrase and watch where the lines separate.

Pause, finish the track or complete a loop to save an attempt. Seeking resets the current take. Pause before navigating away to save your current attempt. Open **Progress** and click a saved row to retry that interval with its previous speed, scoring mode and shift. Your current vocal profile and tolerance remain in effect.

## Reading the feedback

| Control | Behaviour |
| --- | --- |
| Smart range | Chooses an octave per note, favouring a smooth line inside your range. A very narrow range may leave a note outside it. |
| Octave flexible | Moves the entire displayed melody by whole octaves to reduce out-of-range notes. Playback stays in the original key. |
| Transpose | Moves the entire song and displayed melody together by up to 12 semitones. The suggested shift minimises out-of-range notes. |
| Melody | Compares your voice against the melody's pitch class. All three range modes accept octave matches. The graph aligns octaves visually. “Your voice” shows your actual register. |
| Harmony | Uses any tone of the estimated major or minor triad. If the chord is uncertain, it uses the estimated major or natural minor scale. No available target means no score for that moment. |

**In tune** counts the percentage of detected singing frames that fall within the selected tolerance, initially ±25 cents. **Coverage** counts the percentage of eligible frames with detectable singing while the mic was on. A good result needs both. The median pitch offset indicates a tendency to sing sharp or flat. The app requires eight voiced target frames (roughly 0.2 seconds) to save an attempt. The progress view shows up to 500 recent attempts. It does not grade diction, rhythm or vocal health.

## Local data and limits

- The server binds only to 127.0.0.1. Microphone samples are analysed in a browser AudioWorklet and discarded. Only take summaries are sent to the local server. Audio analysis does not need an API key, account or cloud inference.
- The local library defaults to `~/.pitchsync/`. It stores a SQLite database, timed analysis and a two-channel practice file holding mono mix and isolated vocal, about 21 MB per minute. The uploaded source copy is removed after processing. Remove a song with the library trash button to delete the app's copy and its attempts. Your original file is untouched.
- Voice settings and per-note accuracy counts live in the browser's local storage. Model weights stay in the Torch and Whisper caches. If the weights are missing the libraries may download them again. Setup with the AI flag preloads them. Set `PITCHSYNC_HOME` before startup to choose another library folder.
- Vocal separation can leave bleed. Whisper can miss lyrics or invent words, especially in instrumental sections. Melody analysis follows one predominant voice. Chord and key estimates use major/minor templates and a single global key, so complex chords, key changes, harmonies, slides and dense mixes can produce wrong targets. This is a practice aid.
- If your mic is silent, check Chrome site permissions and **System Settings → Privacy & Security → Microphone**. Use the local address above. Check the selected input in macOS Sound settings. Enable the mic again after changing devices.
- If analysis fails, check the terminal, free disk space and internet access for the initial model installation. Remove the failed entry and re-import. A quick import is useful for testing without model files. After moving the folder between machines, create a fresh virtual environment by extracting a new copy and running setup there.

## Development and checks

The included `dist/` is built from React, TypeScript and Vite. The Python backend uses FastAPI, SQLite, FFmpeg, NumPy, SciPy, librosa, Demucs and Whisper. Both neural models use CPU for portability. No Apple GPU acceleration is assumed.

With Node 22.12+ and the Python environment installed, run these commands to test or rebuild.

```bash
npm ci
npm test
.venv/bin/python -m unittest discover -s tests -v
npm run build
```

For frontend hot reload, keep the backend running and start `npm run dev` in another terminal. The Vite server proxies API calls to the local backend. Rebuild after editing to update the normal launcher.

- `web/public/pitch.js` contains the real-time pitch detector.
- `web/audio.ts` handles mic access, buffering, mixing and playback time.
- `web/assessment.ts` contains voice check timing, range estimates and practice history.
- `web/music.ts` contains range adaptation, LRC parsing and scoring.
- `web/studio.tsx` and `web/visuals.tsx` control practice and graph drawing.
- `backend/tracking.py` measures continuous vocal pitch and estimates chords from harmonic spectral peaks.
- `backend/analysis.py` processes the audio. `backend/server.py` manages the library and API.

Automated tests cover vibrato, slides, silence, microphone input, isolated major and minor triads in all twelve keys, percussion, cached audio and pitch scoring. Browser checks used Chromium with a virtual microphone on Linux, including a spoken MP3 through both models. The Songs search was verified against live catalogue metadata. Inline YouTube results were tested using a simulated API response. A local MP4 with a calibration tone was imported and scored end to end. Real singing, Mac hardware, Safari and Bluetooth latency have not been validated.
