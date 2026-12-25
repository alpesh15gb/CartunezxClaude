#!/usr/bin/env python3
"""Turn a short video (for example a slow walk-around of a finished car in the bay) into a scroll sequence.

  python3 tools/make-sequence.py walkaround.mp4 src/assets/seq/walkaround --frames 90

Writes l/000.webp... (1280 wide), s/000.webp... (720 wide), poster.webp and manifest.json, which
assets/js/seq.js reads. Then point a section at it: <section class="seq" data-seq="assets/seq/walkaround/" data-fit="cover">.
Needs ffmpeg. Keep clips steady and 3 to 6 seconds long; 60 to 120 frames is plenty.
"""
import argparse, json, shutil, subprocess, tempfile
from pathlib import Path

a = argparse.ArgumentParser()
a.add_argument("video"); a.add_argument("out"); a.add_argument("--frames", type=int, default=90)
a.add_argument("--quality", type=int, default=72); a.add_argument("--loop", action="store_true")
o = a.parse_args()
out = Path(o.out); out.mkdir(parents=True, exist_ok=True)
dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", o.video]).strip())
fps = o.frames / dur
sizes = {"l": 1280, "s": 720}
dims = {}
for k, w in sizes.items():
    d = out / k
    if d.exists(): shutil.rmtree(d)
    d.mkdir()
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(["ffmpeg", "-v", "error", "-i", o.video, "-vf", f"fps={fps},scale={w}:-2:flags=lanczos", "-frames:v", str(o.frames), "-c:v", "libwebp", "-quality", str(o.quality), f"{t}/%03d.webp"], check=True)
        files = sorted(Path(t).glob("*.webp"))
        for i, f in enumerate(files): shutil.move(str(f), d / f"{i:03d}.webp")
    n = len(list(d.glob("*.webp")))
    h = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=height", "-of", "csv=p=0", str(d / "000.webp")]).strip()
    dims[k] = [w, int(h)]
shutil.copy(out / "l" / "000.webp", out / "poster.webp")
json.dump({"count": n, "pattern": "{size}/{i}.webp", "pad": 3, "sizes": dims, "poster": "poster.webp", "loop": o.loop}, open(out / "manifest.json", "w"))
print(f"{n} frames written to {out}")
