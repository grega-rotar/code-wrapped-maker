---
name: code-wrapped
description: Make this person's Code Wrapped video - count their Claude Code usage and GitHub year, show the numbers, push, and hand over the finished video. Use when they type /code-wrapped or ask for their Code Wrapped.
---

Make the video in this order. Keep messages short.

1. Check `gh auth status` and that `git remote get-url origin` is their own copy. If origin is `grega-rotar/code-wrapped-maker` and they are not its owner, make their copy first: `gh repo create my-code-wrapped --private --template grega-rotar/code-wrapped-maker`, clone it next to this folder and go on there.
2. Run `python3 collect.py`, then `python3 combine.py`. If it says a model has no price, look up the official API list price and add it to `PRICES` in `combine.py`. Never guess a price.
3. Show the numbers: tokens, API price, prompts, subagents, top 5 words, contributions, repos. Say that only counts are saved. Ask whether everything may be in the video, or whether a word should go (delete its line in `words.txt` and run `collect.py` again).
4. After a yes: `git add stats words.txt combine.py`, commit, push. Never push before the yes.
5. Wait with `gh run watch --exit-status`, then `gh release download video --clobber --dir out`. Tell them where the file is and give the release link. If the run failed, read `gh run view --log-failed` and fix the cause.
6. Mention once: on another computer, clone the same repo and run `python3 collect.py && git add stats && git commit -m "Numbers from another computer" && git push`.

Wishes for the video: texts, colours and scenes are in `build.mjs`, the music in `sound.py` or `audio/music.mp3`. Check changes with `npm ci && npm run build && npx hyperframes check build`.
