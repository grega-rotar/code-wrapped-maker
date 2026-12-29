# Code Wrapped

Your year with Claude Code as a 50-second video for a story: tokens, subagents, what it would cost on the API, your top words and your year on GitHub. GitHub makes the video for you, with sound.

**[See the example video](https://github.com/grega-rotar/code-wrapped-maker/releases/download/video/code-wrapped.mp4)** (made-up numbers)

## Make yours

You need `python3`, [`gh`](https://cli.github.com) (run `gh auth login` once) and Claude Code's logs on your computer.

```bash
gh repo create my-code-wrapped --private --template grega-rotar/code-wrapped-maker
sleep 5 && gh repo clone my-code-wrapped && cd my-code-wrapped
python3 collect.py
git add stats && git commit -m "My numbers" && git push
```

About two minutes later the video is in your repo under **Releases**. Or get it here:

```bash
gh run watch && gh release download video --clobber
```

**With Claude Code:** open the cloned folder in it and type `/code-wrapped`. It does all of this and shows you the numbers first.

**More computers:** clone your repo there too and run the last two lines again. Every computer gets its own file in `stats/`, and the video adds them up.

**If `git` asks for a password or says "Permission denied (publickey)":** run `gh auth setup-git && gh config set git_protocol https`, then try again.

## What is counted

`collect.py` reads the logs on your computer and writes only counts to `stats/`: tokens per day and model, prompts, commands, subagents, and the words listed in `words.txt`. From GitHub it takes your contributions per day, and commits and main language of your five busiest repos. No prompt text, no paths, no project names and no repo names. Look at `stats/` before you push, and keep your copy private if you like.

- Claude Code deletes its logs after 30 days. Days that were counted once are kept, so run `collect.py` now and then.
- Tokens include text that is read again from the cache. That is most of them.
- The cost is what the tokens would cost at API list prices (`PRICES` in `combine.py`), not what you paid.

## Make it your own

| Change | Where |
|---|---|
| The words that are counted, also in your language | `words.txt`, then run `collect.py` again |
| Texts, colours, scenes | `build.mjs` |
| The music | put your own track in `audio/music.mp3`. The beat should be 128 BPM; `MUSIC_START` in the workflow is the second where it starts. Only use music you have the rights to |
| The effects and the built-in beat | `sound.py`, which makes all of it from scratch |

To see it on your computer: `npm ci && npm run build`, then `npx hyperframes preview build`.

In a private repo one video uses about 20 of your free GitHub Actions minutes. In a public repo it is free.

The video is rendered with [HyperFrames](https://github.com/heygen-com/hyperframes) and animated with [GSAP](https://gsap.com). The font is [Anybody](https://github.com/Etcetera-Type-Co/Anybody) (SIL Open Font License). This project is not made by or connected to Anthropic, GitHub or Spotify.
