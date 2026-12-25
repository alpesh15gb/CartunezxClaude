# Cartunez website (v12, white studio)

Static site: no server code. `python3 tools/build.py` writes `dist/`, which nginx serves.

- **Content:** `tools/legacy-data.json` holds the catalogue (82 parts), builds, services and FAQ.
- **Look:** layout in `src/assets/css/site.css`, colours and the hero in `themes.css`. `--theme cinema` or `--theme bay` swaps the look.
- **3D hero:** `src/assets/js/hero3d.js` (three.js) loads after the page paints. The car is "Car Concept" by Eric Chadwick (CC BY 4.0), credited in the footer.
- **Scroll sequence:** `src/assets/js/seq.js` plays pre-rendered frames as you scroll. `tools/make-sequence.py video.mp4 src/assets/seq/name` makes frames from a real video of a build.
- **Shop:** cart in the browser; orders go to WhatsApp by default. Fill `src/assets/js/config.js` with a Medusa v2 URL, publishable key and payment provider to take orders and payments through Medusa. Each Medusa variant's SKU must match the site code (CT-xxxxxxxx).
- **Deploy:** copy `dist/` into the nginx container; `deploy/nginx-cartunez.in.conf` gives pretty URLs, caching and gzip.
