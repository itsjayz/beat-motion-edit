---
name: beat-motion-edit
description: Makes a short 3D motion graphics video (an edit, promo, reel or teaser) whose cuts, collisions, camera moves and words land exactly on the beats of a song, with real z depth, text in front of and behind the subject, speed ramps and slow motion (twixtor look), whip turns and a golden-ratio grid ending. Use it whenever the user asks for a motion graphics video, an edit synced to music, a beat-matched promo, a reel, short or story for an app, product, logo or brand, kinetic typography with depth, or "another video like the last one" / "that edit style", even if they do not name this skill. Not for cutting together existing footage, and not for animation inside a website or app.
---

# Beat motion edit

You write a small 3D film in code, time every move to onsets measured in the song, and
render it to mp4 on the user's own computer. The template already handles motion blur,
depth of field, bloom, lettering, encoding, sound and checking. Spend your effort on the
idea: what collides, what it becomes, what each beat reveals.

## What makes the style work

1. **The song is measured, never guessed.** A hit that is 80 ms late feels wrong even to
   people who cannot say why.
2. **The opening carries the film.** The first strong beats belong to the physical event
   the user names (two drops colliding, a box opening, a logo assembling). Build toward
   it, hit on the beat, then nearly freeze just after it while the camera keeps moving.
   That contrast is the twixtor feeling.
3. **Depth is real.** Words stand at different z: one in front of the subject, one behind
   and seen through it, repeats further back and dimmer. Beads or dust near the lens go
   out of focus. Nothing is a flat layer sliding over another.
4. **Whip and brake.** The camera covers most of a move at once on the beat, then drifts.
   It never stands still and never eases evenly, except in slow motion.
5. **Each section has its own idea.** New form, new colour, new angle.

## Learned from the user's notes

They asked for these changes after watching, so start from here:

- Do not repeat a transition. Three melts in a row felt "recurring". Vary: morph, whip
  turn with the swap hidden side-on, hard cut to a close-up, fly past the lens.
- Keep text clear of the edges. `words.js` holds resting words inside a safe margin; flying
  in and out or a deliberate close-up crop is fine.
- Low-fps stepping suits a held breath just before a hit. During fast motion it looks like
  lag. Use two or three windows of under half a second.
- No white flashes. Glass seen side-on can mirror a softbox whole: dim
  `scene.environmentIntensity` for that moment.
- The closing golden grid ("cinematic proportional grid") was a favourite. Offer it.
- The song fades out with the picture. `render.mjs` does this.
- Show a draft early. A long render before they have seen anything costs them time and
  credits.
- If the video is about an app, the app and the video are separate things. Change only the
  one they mean, and ask if it is unclear.

## Steps

### 1. Brief

Needed: the song, the exact words on screen, the subject. Take them from the conversation,
the project folder and any reference videos; look at frames of those. Ask only for what is
missing, in one go. Otherwise: vertical 1080x1920, 15-20 s, 60 fps. Show no text beyond
what they gave.

If the subject exists already (an app with a 3D scene, a product photo, a logo), use the
real thing. Load their actual shader, model or screenshots from a page outside their source
folders, and drive it from the score. `references/liquid-film/` shows how that was done
with a live app; its README also has the story beat by beat.

### 2. Set up

Copy `assets/template/` to a folder the user keeps, such as `<project>/promo/`. In a git
repository add it to `.git/info/exclude`, so it is not published by accident. Copy the song
in as `song.mp3`, then:

```bash
npm install
node analyze.mjs            # or: node analyze.mjs song.mp3 <start> <length>
```

`tools.mjs`, `beats.mjs`, `analyze.mjs`, `check.mjs`, `render.mjs`, `engine.js`, `words.js`
and `grid.js` work as they are. You write `score.js`, `camera.js` and `scene.js`.

### 3. Score

Choose the hits from what `analyze.mjs` prints. LOW onsets are the heavy moments, MID the
lighter answers. PULSE shows the grid they sit on. Prefer onsets within about 5 dB of the
loudest; the weak ones just after a hit are its tail. If the song opens quietly, begin
where it opens up with `SONG_START`. Put `END` on or just after a beat, with about two
seconds for the last picture. Fill in `HITS`, `SOFT`, `STEPS`, `FAST` and the `action`
curve.

Then write the story as a table, one row for each hit: time, what happens, camera, words.
Share it in a few lines, and go on without waiting unless something is truly undecided.

### 4. Build

- `camera.js`: one shot for each beat. Alternate sides and distances. Hard-cut to a
  close-up every few beats.
- `scene.js`: keep the structure, replace the demo. Everything must follow from `t` alone,
  with no state carried between frames: frames are drawn out of order, several moments for
  each. Seed any randomness.
- Arrive on the beat: start the move before it and let `settle()` overshoot after it.
- Words: `words.add(text, fly(beat, out, {x, y, z, em, ink}))`, and `words.lockup(rows)` for
  the last line. When the camera looks from the side, offset far words in x by about
  z x tan(yaw) to keep them centred.
- Solid things and words with z below 0 show through glass (`transmission`). Transparent
  materials do not.
- The last shot faces the grid square on.

`display.woff2` is Unbounded ExtraBold (open licence). Swap it if the brand has a typeface.

### 5. Look, then draft

```bash
node render.mjs stills                    # 40 moments across the film on one sheet
node render.mjs stills 1.0 1.02 1.05 1.9  # dense around a hit
node render.mjs draft                     # a few minutes; half size, with the song
node check.mjs
```

Read `out/stills.jpg`. Check framing, legibility, empty frames, clipped words, flashes, and
the frames right around each collision, where geometry tends to break. Fix, look again.

`check.mjs` compares the moment of greatest change with each hit. Aim for within 0.04 s.
"Weak" means a beat where nothing visible happens: give it something or take it out of
`HITS`. Judge its remarks by eye: a whip turn peaks early by nature.

Open the draft on the user's screen, say it is soft because it is a quick version, and ask
for all changes in one message. Render the final only once they approve the draft.

### 6. Final

```bash
node render.mjs final                 # out/final.mp4 with the song, out/final-silent.mp4
node render.mjs patch 3.2 3.7         # redraws only these seconds, for a late fix
node check.mjs out/final.mp4
```

Run the final in the background; it prints the minutes left. Work from a time it printed
when the user asks how long. You can edit files while it runs: it does not reload. After
it, look at frames from the finished file, copy both versions to where the user wants them,
open the one with the song, and say what you checked and that you cannot hear it yourself.

For a small change after the final, use `patch`, then look at the frames on both sides of
the joins.

## If something goes wrong

- **Slow**: time depends on the graphics card. Lower `--samples` before `--scale`. The half
  size draft took about 3 minutes for 12 s on integrated graphics.
- **Streaks of separate copies instead of blur**: add the time to `FAST`.
- **ffmpeg missing**: `npm install-scripts approve ffmpeg-static`, then `npm rebuild`.
- **The film needs files from the app's own dev server**: serve the film page there and pass
  `--url http://localhost:5173/promo/index.html`. The page has to expose the same
  `window.film` as `engine.js`. Do not edit files during such a render: that server reloads
  the page and the render stops.
