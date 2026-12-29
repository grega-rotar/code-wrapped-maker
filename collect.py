#!/usr/bin/env python3
"""Counts your Claude Code usage on this computer and your year on GitHub.

    python3 collect.py              this computer -> stats/computer-<code>.json and stats/github.json
    python3 collect.py --name mac   the same with a name you choose
    python3 collect.py --year 2026  another year than this one

Only counts are written: no prompt text, paths, project names or repo names. The words that are
counted are the ones in words.txt. Claude Code deletes its logs after 30 days, so days that are
already in stats/ are kept: run this now and then. Needs Python 3.9 and, for GitHub, "gh".
"""
import argparse, collections, datetime, hashlib, json, multiprocessing, os, re, shutil, subprocess, sys, uuid
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
NOT_TYPED = re.compile(r"\[Pasted text[^\]]*\]|\[Image[^\]]*\]|https?://\S+|`[^`]*`")


def word_list():
    words = {}
    with open(os.path.join(HERE, "words.txt"), encoding="utf-8") as f:
        for line in f:
            parts = [p.strip() for p in line.strip().split(" | ")]
            if parts[0] and not line.startswith("#"):
                try:
                    words[parts[0]] = re.compile(r"(?<!\w)(?:%s)(?!\w)" % "|".join([re.escape(parts[0])] + parts[1:]))
                except re.error as e:
                    sys.exit("words.txt: %s: %s" % (line.strip(), e))
    return words


WORDS = word_list()


def count_words(text):
    """The words of words.txt in one prompt. Long pasted text is not counted."""
    text = NOT_TYPED.sub("", text).lower()
    if len(text) >= 600:
        return {}
    found = {w: len(r.findall(text)) for w, r in WORDS.items()}
    return {w: n for w, n in found.items() if n}


def typed(text):
    text = text.strip()
    return bool(text) and text[0] not in "</"


def local(t):
    """(day, hour) here for a UTC log timestamp."""
    here = datetime.datetime.strptime(t[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=datetime.timezone.utc).astimezone()
    return str(here.date()), here.hour


def scan(path):
    """One log file: replies, commands, prompts, and when a subagent was busy."""
    is_sub = "/subagents/" in path.replace(os.sep, "/")
    replies, commands, prompts, busy, first = {}, {}, {}, set(), None
    with open(path, encoding="utf-8", errors="replace") as lines:
        for line in lines:
            try:
                e = json.loads(line)
                t = e["timestamp"]
                local(t)
            except (ValueError, KeyError, TypeError):
                continue
            if is_sub:
                first = min(first or t, t)
                busy.add(t[:15] + ("0" if t[15] < "5" else "5"))
            m = e.get("message")
            if not isinstance(m, dict):
                continue
            content = m.get("content")
            blocks = [b for b in content if isinstance(b, dict)] if isinstance(content, list) else []
            if e.get("type") == "assistant":
                for b in blocks:
                    if b.get("type") == "tool_use" and b.get("name") == "Bash":
                        commands[b.get("id")] = t
                if m.get("usage") and m.get("model") != "<synthetic>":
                    key = (m.get("id") or e.get("uuid"), e.get("requestId"))
                    replies[key] = larger(replies.get(key), (t, str(m.get("model")), token_classes(m["usage"]), is_sub))
            elif e.get("type") == "user" and not is_sub and not e.get("isMeta") and not e.get("isSidechain"):
                text = content if isinstance(content, str) else " ".join(b.get("text") or "" for b in blocks if b.get("type") == "text")
                if typed(text) and not any(b.get("type") == "tool_result" for b in blocks) and e.get("entrypoint") in (None, "cli", "claude-vscode", "claude-desktop"):
                    prompts[e.get("uuid")] = (t, count_words(text))
    return replies, commands, prompts, busy, first


def token_classes(u):
    """input, output, cache read, 5-minute cache write, 1-hour cache write"""
    split = u.get("cache_creation") or {}
    hour = split.get("ephemeral_1h_input_tokens") or 0
    five = max(split.get("ephemeral_5m_input_tokens") or 0, (u.get("cache_creation_input_tokens") or 0) - hour)
    return u.get("input_tokens") or 0, u.get("output_tokens") or 0, u.get("cache_read_input_tokens") or 0, five, hour


def larger(a, b):
    """The same reply is logged several times while it streams, and again in resumed sessions."""
    return (min(a[0], b[0]), a[1], tuple(map(max, a[2], b[2])), a[3] and b[3]) if a else b


def model_name(name):
    name = re.sub(r"-20\d{6}$", "", re.sub(r"\[.*", "", name))
    return name if re.fullmatch(r"claude-[a-z0-9.-]{1,40}", name) else "other"


def new_day():
    return {"tokens": {}, "subagentTokens": 0, "commands": 0, "prompts": 0, "helpers": 0, "helpersAtOnce": 0, "words": collections.Counter()}


def collect(folder):
    files = [os.path.join(d, n) for d, _, names in os.walk(os.path.join(folder, "projects")) for n in names
             if n.endswith(".jsonl") and n != "journal.jsonl"]
    files.sort(key=os.path.getsize, reverse=True)
    replies, commands, prompts, busy = {}, {}, {}, collections.Counter()
    days = collections.defaultdict(new_day)
    with multiprocessing.Pool(max(1, min(12, (os.cpu_count() or 2) // 2))) as pool:
        for r, c, p, active, first in pool.imap_unordered(scan, files):
            for key, reply in r.items():
                replies[key] = larger(replies.get(key), reply)
            commands.update(c); prompts.update(p); busy.update(active)
            if first:
                days[local(first)[0]]["helpers"] += 1
    for t, model, usage, is_sub in replies.values():
        day, name = days[local(t)[0]], model_name(model)
        day["tokens"][name] = [x + y for x, y in zip(day["tokens"].get(name, [0] * 5), usage)]
        day["subagentTokens"] += sum(usage) if is_sub else 0
    for t in commands.values():
        days[local(t)[0]]["commands"] += 1
    for t, n in busy.items():
        day = days[local(t + ":00")[0]]
        day["helpersAtOnce"] = max(day["helpersAtOnce"], n)

    # history.jsonl also has the prompts of deleted logs, so it wins on every day it covers.
    found, covered, history = [], set(), os.path.join(folder, "history.jsonl")
    if os.path.exists(history):
        with open(history, encoding="utf-8", errors="replace") as lines:
            for line in lines:
                try:
                    e = json.loads(line)
                    date, text = str(datetime.datetime.fromtimestamp(e["timestamp"] / 1000).date()), e["display"]
                except (ValueError, KeyError, TypeError):
                    continue
                covered.add(date)
                if typed(text):
                    found.append((date, count_words(text)))
    found += [(local(t)[0], words) for t, words in prompts.values() if local(t)[0] not in covered]
    for date, words in found:
        days[date]["prompts"] += 1
        days[date]["words"].update(words)
    return dict(days)


def gh(query):
    out = subprocess.run(["gh", "api", "graphql", "-f", "query=" + query], capture_output=True, text=True)
    if out.returncode:
        sys.exit("GitHub did not answer. Sign in with: gh auth login\n" + out.stderr[-400:])
    return json.loads(out.stdout)["data"]


def github(year):
    """Contributions per day, and commits and language of your repos. No repo names are kept."""
    start, end = "%d-01-01T00:00:00Z" % year, "%d-12-31T23:59:59Z" % year
    me = gh('{viewer{login id contributionsCollection(from:"%s",to:"%s"){contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}' % (start, end))["viewer"]
    calendar = me["contributionsCollection"]["contributionCalendar"]
    repos, after = [], ""
    while True:
        page = gh("""{viewer{repositories(first:100,%s affiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER],ownerAffiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER])
            {pageInfo{hasNextPage endCursor} nodes{id pushedAt primaryLanguage{name}}}}}""" % after)["viewer"]["repositories"]
        repos += [r for r in page["nodes"] if r and (r["pushedAt"] or "") >= start]
        if not page["pageInfo"]["hasNextPage"]:
            break
        after = 'after:"%s",' % page["pageInfo"]["endCursor"]

    def count(part):
        d = gh("{" + " ".join('r%d:node(id:"%s"){... on Repository{defaultBranchRef{target{... on Commit{history(since:"%s",until:"%s",author:{id:"%s"}){totalCount}}}}}}'
                              % (k, r["id"], start, end, me["id"]) for k, r in enumerate(part)) + "}")
        for k, r in enumerate(part):
            target = ((d.get("r%d" % k) or {}).get("defaultBranchRef") or {}).get("target") or {}
            yield (target.get("history") or {}).get("totalCount", 0), (r["primaryLanguage"] or {}).get("name") or "Other"

    with ThreadPoolExecutor(4) as pool:
        parts = pool.map(lambda i: list(count(repos[i:i + 15])), range(0, len(repos), 15))
        commits = sorted(([n, lang] for part in parts for n, lang in part if n), key=lambda r: -r[0])
    today = str(datetime.date.today())
    days = [[d["date"], d["contributionCount"]] for w in calendar["weeks"] for d in w["contributionDays"] if d["date"] <= today]
    return {"year": year, "login": me["login"], "contributions": days, "total": calendar["totalContributions"],
            "repos": commits[:5], "reposTotal": len(commits)}


def save(path, text):
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)


def main():
    today = datetime.date.today()
    code = hashlib.sha256(("code-wrapped %x" % uuid.getnode()).encode()).hexdigest()[:6]
    ap = argparse.ArgumentParser(description="Count Claude Code usage and GitHub contributions.")
    ap.add_argument("--name", default="computer-" + code, help="name of this computer in stats/")
    ap.add_argument("--dir", default=os.environ.get("CLAUDE_CONFIG_DIR", "~/.claude"), help="default: ~/.claude")
    ap.add_argument("--year", type=int, default=today.year - (today.month < 3), help="until March: last year")
    ap.add_argument("--no-github", action="store_true", help="only count this computer")
    a = ap.parse_args()
    folder, stats = os.path.expanduser(a.dir), os.path.join(HERE, "stats")
    if not os.path.isdir(os.path.join(folder, "projects")):
        sys.exit("No Claude Code logs in " + folder)
    os.makedirs(stats, exist_ok=True)

    path = os.path.join(stats, (re.sub(r"[^a-z0-9-]+", "-", a.name.lower()).strip("-") or "computer") + ".json")
    if os.path.basename(path) == "github.json":
        sys.exit("Choose another name.")
    days = collect(folder)
    if os.path.exists(path):  # logs of old days may be gone already: keep the fuller count
        size = lambda d: sum(map(sum, d["tokens"].values()))
        with open(path, encoding="utf-8") as f:
            for date, day in json.load(f)["days"].items():
                if date not in days or size(day) > size(days[date]):
                    days[date] = day
    save(path, '{"days": {\n' + ",\n".join('"%s": %s' % (d, json.dumps(days[d], sort_keys=True, ensure_ascii=False)) for d in sorted(days)) + "\n}}\n")
    print("%s: %d days, %.1f million tokens, %d prompts" % (os.path.relpath(path, HERE), len(days), sum(sum(map(sum, d["tokens"].values())) for d in days.values()) / 1e6, sum(d["prompts"] for d in days.values())))
    if not a.no_github:
        if not shutil.which("gh"):
            sys.exit("For your GitHub year, install the GitHub CLI (https://cli.github.com) and run: gh auth login")
        data = github(a.year)
        save(os.path.join(stats, "github.json"), json.dumps(data) + "\n")
        print("stats/github.json: %d contributions in %d, %d repos" % (data["total"], a.year, data["reposTotal"]))


if __name__ == "__main__":
    main()
