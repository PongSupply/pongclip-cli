# PongClip CLI

Clip table tennis match footage locally with FFmpeg. Use visual tracking for noisy clubs, or use the default audio detector.

Install Node.js 20 or newer and FFmpeg with ffprobe and libx264. On macOS with Homebrew: brew install node ffmpeg

## Usage

From the repository directory:
    node pongclip.mjs "/path/to/League Night" "/path/to/Rally Reels"
    node pongclip.mjs "match.mp4" "./rally-reels" sensitive

The sound-only default cut keeps three seconds before the first likely contact and three seconds after the last one. For a longer serve setup and follow-through, use:
    node pongclip.mjs "match.mp4" "./longer-reels" balanced 5 4

Use balanced, sensitive, or strict. Detection identifies repeated transients in the first audio channel. Nearby tables, speech, applause, and isolated serves can cause errors. A folder processes its video files sequentially, one reel per source. Existing output files are skipped. All processing is local.

## Visual ball tracking
In the repository directory, run "npm install" once to install the native ONNX runtime. The BlurBall model is included. Sound is not used for detection in this mode.
    node pongclip.mjs "/path/to/League Night" "./visual-reels" --vision
Vision follows moving ball flights near the table, with a 1-second serve lead-in and a 0.65-second follow-through by default. Visual scans use Fast by default. Fast scans the video in one pass. When the center table is visible, motion near its two ends helps recover a hidden serve and follow the last return. Add --detailed to use the denser scan throughout for brief or hard-to-see points.
Visual tracking automatically looks for a consistent tabletop near the center and uses the full frame if uncertain. To override the search area, add --court=x,y,width,height using fractions of the frame, measured from the top left:
    node pongclip.mjs "club.mp4" "./visual-reels" --vision --court=0.1,0.2,0.75,0.7
Use a fresh output directory to compare with earlier sound-based cuts. See models/CREDITS.txt for model attribution.

## Export quality
  --quality=original  Copy original video and audio, expanding the cuts to surrounding keyframes.
  --quality=source    Re-encode at source resolution with precise cuts (existing default).
  --quality=1080      High quality up to 1080p and 60 fps.
  --quality=720       Smaller output up to 720p and 30 fps.
    node pongclip.mjs "match.mp4" "./reels" --vision --quality=original
Original preserves the main video and audio tracks. Camera telemetry and secondary tracks are omitted.

## Tests

    node tests/point-phases.mjs

## License and credits

PongClip's original CLI code is available under the [MIT License](LICENSE).
The included model has its own [credits](models/CREDITS.txt) and [license notice](models/LICENSE-BlurBall.txt).
The bundled [Mediabunny source](https://github.com/Vanilagy/mediabunny/tree/v1.66.5) is distributed under the [Mozilla Public License 2.0](vendor/LICENSE-Mediabunny.txt).
