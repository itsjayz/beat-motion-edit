# Beat Motion Edit

A skill for [Claude Code](https://claude.com/claude-code) that makes short 3D motion
graphics videos timed to a song. Cuts, collisions, camera moves and words land on the
beat, with text in front of and behind the subject, slow motion, whip turns and a
golden-ratio grid to end on.

It first built the promo for [Liquid Frequency](https://github.com/itsjayz/thevoid).

## Install

Mac, Linux or Git Bash:

```bash
git clone https://github.com/itsjayz/beat-motion-edit.git ~/.claude/skills/beat-motion-edit
```

Windows PowerShell:

```powershell
git clone https://github.com/itsjayz/beat-motion-edit.git "$HOME\.claude\skills\beat-motion-edit"
```

Then start a new Claude Code session. You need Node.js 20.19 or newer, and Chrome or Edge.

## Use

Give Claude a song file and ask:

> /beat-motion-edit make a 15 second video for my app with this song, text "Made for
> mornings", start with the logo breaking apart on the first beat

Claude measures the hits in the song, plans the shots, shows you a quick draft with
sound, and renders the final (1080x1920, 60 fps) once you like it. Everything is rendered
on your own computer. You get one file with the song and one without.

Use music you have the right to publish. No song is included.

## Inside

- `SKILL.md`: how Claude works on an edit
- `assets/template/`: the starter film, beat finder, renderer and beat checker
- `references/liquid-film/`: code and shot list of the first film, to learn from

The lettering is [Unbounded](https://github.com/googlefonts/unbounded), under the SIL Open
Font License (`assets/template/display-LICENSE.txt`).
