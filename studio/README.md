# Studio: one 8-bit "how things work" Short per day

Channel: English, YouTube Shorts, mesmerizing mechanical motion. Style is fixed: **8-bit pixel art (180x320 logical pixels, x6 upscale), ONE flat background colour (no gradient, stars or scanlines), chiptune soundtrack synthesized in code, tiny pixel-font English captions, no voiceover. about 15 s (14-15.5 s, hard max 16 s), loopable.** The owner asked for 15-second videos from now on (earlier episodes were 25-27 s).
Every frame is drawn in a canvas by `film.js` (a pure function of t) and every sound is synthesized by `song.js`; both read `score.js` (single source of truth) so picture and sound hit together.
Requirements are pre-installed in the cloud sandbox: Node 22, ffmpeg, Chromium (the engine finds it). No npm install.

## Layout
- `engine/` vendored renderer + synth. Never edit it. `index.html`, `package.json`: project shell.
- `episodes/<slug>/{score,song,film}.js` the sources of each finished episode. `episodes/engine` is the best template (4 scenes x 4 bars, flat background, digits in the font, reusable helpers: palette/ramps, `shape()` outlined+bevelled rasterizer, `gearFn/drawGear`, 5x7 font `text()/glyphs()`, flame/gas dither, cut flash). `episodes/gears` has 8 mechanisms (gear train, cam follower, geneva drive, piston, planetary, escapement, rack and pinion, gear wall) to lift scene code from.
- `shorts/<slug>-short.mp4` and `shorts/<slug>-cover.jpg` are what Metricool downloads from `https://raw.githubusercontent.com/javidalishov700-blip/shorts-media/main/shorts/<file>`. **The repo must stay public.**
- `EPISODES.md` log of episodes. Read it first, never repeat a mechanism, append a row for every new episode.

## Making an episode (all commands from the work dir, e.g. /home/user/work/<slug>)
1. `mkdir -p /home/user/work/<slug> && cp -r studio/engine studio/index.html studio/package.json /home/user/work/<slug>/ && cp studio/episodes/engine/{score,song,film}.js /home/user/work/<slug>/` (start from the template, rewrite the story).
2. Edit `score.js` (scenes, motion functions of t, event lists, markers), `film.js` (scenes), `song.js` (SFX hits on score events). Keep the total at about 15 s: choose a tempo of 140-160 BPM and a whole number of bars, e.g. 160 BPM x 10 bars = 15.0 s, 150 BPM x 9 bars = 14.4 s, 140 BPM x 8 bars = 13.7 s. 2-3 scenes of 4-5 bars (or 4-5 scenes of 2 bars) so something changes every ~3-5 s; the hook (motion, sound and text) must start in the first second, and the end should loop back to the start. Titles <= 12 characters at scale 2 (156 px safe width), subtitles <= 25 chars at scale 1. Font has A-Z 0-9 & + - = , . ! and space only (add glyphs if needed, 5x7).
3. Safe zones for Shorts (logical px, 180x320): top 37 and bottom 70 rows and the right 23 columns are covered by the YouTube UI. Keep titles at y>=38 and everything important at y<=248, x<=157.
4. Music: `LUFS=-14 node song.js` (writes out/music.wav). You can vary progression/instruments per episode but keep the chiptune palette (pulse/triangle/noise). Mechanism SFX must sit on events from score.js.
5. Look: `node engine/render.js stills <t1> <t2> ...` then READ the PNGs (out/stills). Check legibility, overlap, parts touching, motion that reads, no text in the UI zones. Fix and re-render.
6. `node engine/render.js video` (about 15 s) -> `node engine/render.js mux` (-> out/<folder>.mp4) -> `check`, `qa`, `verify` (sound +-20 ms, picture +-1 frame at every cut marker) and `pacing` (its "0 hits in first 3 s" warning is a heuristic, ignore). **`verify` and `qa` must pass.** Run `render.js` from the work dir root only.
7. Gotchas learned: scene cut times need `+1e-6` epsilon in `sceneAt`; make the cut a single all-white frame then 0.55/0.25 dithered fades so the cut is the steepest picture change; avoid pickups right before a sync hit; keep rotation under ~45 degrees/frame (strobing); no `Math.random`/`Date.now` (use `U.hash`).
8. Cover: `node engine/render.js stills <t>` at a frame where title + mechanism are both visible -> save as JPEG 1080x1920 (`python3 -c "from PIL import Image; Image.open(...).convert('RGB').save('cover.jpg', quality=92)"`).

## Publishing
1. Copy the mp4 to `shorts/<slug>-short.mp4` and the cover to `shorts/<slug>-cover.jpg`, copy sources into `episodes/<slug>/`, add a row to `EPISODES.md`, commit, `git push origin main` (retry up to 4x). Verify both raw URLs return 200.
2. Metricool (brand id 8631674, timezone Asia/Baku, YouTube channel on armurcloud@gmail.com): `createScheduledPost` with `media: [<raw mp4 url>]`, `videoThumbnailUrl: <raw cover url>` (if Metricool rejects the thumbnail, e.g. VIDEO_THUMBNAIL_NOT_APPLICABLE, retry without it and say so in the final report), `providers:[{network:"youtube"}]`, `publicationDate {dateTime, timezone:"Asia/Baku"}` at **10:00 Asia/Baku**, `autoPublish: true`, `youtubeData {title <= 70 chars, type:"short", privacy:"public", tags[8-10], category:"SCIENCE_TECHNOLOGY", madeForKids:false, isAiGeneratedContent:false}`; `text` = 1-2 sentence English description + #Shorts + 4 hashtags.
3. Before creating, `getScheduledPosts` for that date: never double-schedule a day.
4. Final report: episode number, mechanism, title, publish time, Metricool plannerUrl, results of verify/qa, anything unverified (the audio is only measured, never heard).
