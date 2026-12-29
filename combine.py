#!/usr/bin/env python3
"""Adds up all computers in stats/ and writes stats.json for the film. Without any, the example is used."""
import collections, datetime, glob, json, os, re, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
# API list prices in US dollars per million tokens, 29 December 2026:
# input, output, cache read, 5-minute cache write, 1-hour cache write
PRICES = {
    "claude-fable-5-2": (8, 40, 0.20, 10, 16), "claude-mythos-5-2": (8, 40, 0.20, 10, 16),
    "claude-fable-5-1": (10, 50, 0.25, 12.5, 20), "claude-mythos-5-1": (10, 50, 0.25, 12.5, 20),
    "claude-fable-5": (10, 50, 1, 12.5, 20), "claude-mythos-5": (10, 50, 1, 12.5, 20),
    "claude-opus-5-6": (4, 20, 0.20, 5, 8), "claude-opus-5-5": (4, 20, 0.20, 5, 8),
    "claude-opus-5": (5, 25, 0.50, 6.25, 10), "claude-opus-4-8": (5, 25, 0.50, 6.25, 10),
    "claude-opus-4-7": (5, 25, 0.50, 6.25, 10), "claude-opus-4-6": (5, 25, 0.50, 6.25, 10), "claude-opus-4-5": (5, 25, 0.50, 6.25, 10),
    "claude-sonnet-5-6": (2, 10, 0.10, 2.5, 4), "claude-sonnet-5-5": (2, 10, 0.10, 2.5, 4), "claude-sonnet-5": (2, 10, 0.20, 2.5, 4),
    "claude-sonnet-4-6": (3, 15, 0.30, 3.75, 6), "claude-sonnet-4-5": (3, 15, 0.30, 3.75, 6),
    "claude-haiku-5-5": (0.10, 0.50, 0.01, 0.125, 0.20), "claude-haiku-4-5": (1, 5, 0.10, 1.25, 2),
}
unpriced = collections.Counter()


def cost(model, tokens):
    price = PRICES.get(model)
    if not price:  # a newer model: the price of the newest one in its family, and a warning
        family = re.match(r"claude-[a-z]+", model)
        price = next((p for m, p in PRICES.items() if family and m.startswith(family.group())), None)
        unpriced[model] += sum(tokens)
    return sum(n * p for n, p in zip(tokens, price)) / 1e6 if price else 0


target = os.path.join(HERE, "stats.json")
paths = [p for p in sorted(glob.glob(os.path.join(HERE, "stats", "*.json"))) if os.path.basename(p) != "github.json"]
if not paths:
    shutil.copy(os.path.join(HERE, "example", "stats.json"), target)
    sys.exit(print("No computers in stats/ yet: using the made-up example. Run collect.py for your own numbers."))
try:
    with open(os.path.join(HERE, "stats", "github.json"), encoding="utf-8") as f:
        github = json.load(f)
except FileNotFoundError:
    sys.exit("stats/github.json is missing: run collect.py on a computer where gh is signed in.")

total, dollars, models, words, sums = (collections.Counter() for _ in range(5))
most = 0
for path in paths:
    with open(path, encoding="utf-8") as f:
        days = json.load(f)["days"]
    for date, day in days.items():
        if not date.startswith(str(github["year"])):
            continue
        words.update(day["words"])
        most = max(most, day["helpersAtOnce"])
        for key in ("prompts", "commands", "helpers", "subagentTokens"):
            sums[key] += day[key]
        for model, classes in day["tokens"].items():
            total[date] += sum(classes)
            models[model] += sum(classes)
            dollars[date] += cost(model, classes)
            sums["read"] += classes[2]
used = sorted(d for d in total if total[d])
if not used:
    sys.exit("No Claude Code tokens in %d yet." % github["year"])
words = [[w, n] for w, n in words.most_common()]
if len(words) < 5:
    sys.exit("Only %d words of words.txt were found in your prompts, the film needs 5. Add words you use to words.txt and run collect.py again." % len(words))
for model, n in unpriced.items():
    print("Warning: no price for %s (%.1f million tokens): add it to PRICES in combine.py." % (model, n / 1e6), file=sys.stderr)
first, last = datetime.date.fromisoformat(used[0]), datetime.date.fromisoformat(used[-1])
calendar = [str(first + datetime.timedelta(i)) for i in range((last - first).days + 1)]
tokens = sum(total.values())
biggest = max(calendar, key=lambda d: dollars[d])
result = dict(github, tokensByDay=[[d, total[d]] for d in calendar], activeDays=len(used), tokensTotal=tokens,
              models=models.most_common(), words=words, prompts=sums["prompts"], commands=sums["commands"], computers=len(paths),
              helpers={"total": sums["helpers"], "sharePercent": round(100 * sums["subagentTokens"] / tokens), "mostAtOnce": most},
              costUSD=round(sum(dollars.values()), 2), costBiggestDay=[biggest, round(dollars[biggest], 2)], cacheReadPercent=round(100 * sums["read"] / tokens))
with open(target, "w", encoding="utf-8") as f:
    json.dump(result, f, ensure_ascii=False)
print("%.1f million tokens, $%.2f, %d prompts, %d subagents, %d computer(s). Top words: %s" % (
    tokens / 1e6, result["costUSD"], sums["prompts"], sums["helpers"], len(paths), ", ".join("%s %d" % (w, n) for w, n in words[:5])))
