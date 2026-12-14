# The film this skill came from

"Let your music take shape": 19.6 s, 1080x1920, for a liquid music player. The user loved
it. Read these files for ideas, not to run them: they import the player's own source code
(`../src/...`) and its screenshots, which are not here.

- `score.ts`: the measured hits, and `fusionTime`, which maps song time to action time.
- `camera.ts`: one shot for each beat, 24 of them. A good guide to pace and angles.
- `body.ts`: takes the app's real shader and real animation timeline and drives them from
  the score. It changes the shader with checked text replacements, so the app itself is
  never edited. Also morphs the liquid into the word "shape".
- `main.ts`: the words, the faces printed on the player, the room colours from each cover.
- `grid.ts`: the golden grid.

## Story, beat by beat

| Time | What happens |
| --- | --- |
| 0-1.0 | Macro of one drop, the second spirals in |
| 1.01 | First touch: they press against each other |
| 1.5-1.89 | Pushed apart, stepping at 12 fps, held breath before the slam |
| 1.89 | Slam and burst, then nearly frozen while the camera orbits 54 degrees |
| 2.78 | Hard cut to a low angle inside the splash |
| 3.68 | Everything snaps back into one drop, the room goes dark |
| 4.56 | Drums enter: the player lands, "Let" |
| 5.47 / 6.34 | "your" in front, then "music" three times, each further back |
| 7.2 | Hard cut to a close-up |
| 8.11 | iPod, new room colour, "take" |
| 9.9 | Walkman, "shape" |
| 11.18-11.67 | Whip turn; side-on at the hit, it is the phone |
| 13.45-15.21 | The line builds word by word; the liquid becomes "shape" |
| 16.08-17.0 | Golden grid: frame, diagonals, spiral, one on each beat |
| 18.75-19.6 | Picture and song fade together |
