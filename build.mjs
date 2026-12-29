// Builds the film into build/: index.html, its font, GSAP and cues.json (what is heard when). Numbers come from stats.json (combine.py).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const S = JSON.parse(readFileSync("stats.json")), WIDTHS = JSON.parse(readFileSync("font-widths.json"));
const W = 1080, H = 1920, BAR = 1.875; // 128 BPM, four beats
const C = { ink: "#0d0d12", lime: "#d4ff3a", cobalt: "#2a35f5", pink: "#ffb0e4", tomato: "#ff5226", white: "#ffffff", green: "#39d353" };
const n = (x) => x.toLocaleString("en-US");
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** 41_584_000_000 -> { v: 41, unit: "billion", d: 0 }: always rounded down, one decimal under 10 */
const big = (x) => { const [f, unit] = x >= 1e9 ? [1e9, "billion"] : x >= 1e6 ? [1e6, "million"] : [1e3, "thousand"], d = x / f < 10 ? 1 : 0; return { v: Math.floor(x / f * 10 ** d) / 10 ** d, unit, d, get t() { return this.v.toFixed(d); } }; };
const usd = (x) => (x < 10 ? `$${x.toFixed(2)}` : `$${n(Math.round(x))}`);
const times = (x) => (x === 1 ? "time" : "times");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const date = (d, long) => { const [, m, day] = d.split("-").map(Number); return `${day} ${long ? MONTHS[m - 1] : MONTHS[m - 1].slice(0, 3)}`; };

// ---- what is told
const T = big(S.tokensTotal), DAYS = S.tokensByDay.length;
const speed = S.tokensTotal / (DAYS * 86400), slow = speed < 10, rate = slow ? speed * 60 : speed, step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, rate))) - 1);
const perTime = Math.max(1, Math.round(rate / step) * step);
const counts = Object.fromEntries(S.words), TOP = S.words.slice(0, 5);
const pick = (list, not = [], least = 3) => list.find((w) => counts[w] >= least && !not.includes(w)) ?? S.words.find(([w]) => !not.includes(w))[0];
const HOOK = pick(["thanks", "please", "sorry"]), TWIST = pick(["wtf", "ugh", "damn", "omg", "why", "wrong", "broken", "again", "fix"], [HOOK]);
const HYPE = ["lesgo", "lfg", "haha", "lol", "wow", "omg", "amazing", "perfect", "bro", "dude", "man", "nice", "cool", "great"].filter((w) => counts[w] >= 3 && w !== TWIST).sort((a, b) => counts[b] - counts[a])[0] ?? TOP[1][0];
/** With few subagents the swarm shows commands instead. */
const TEAM = S.helpers.total >= 10, SWARM = TEAM ? S.helpers.total : Math.max(1, S.commands);
const byMonth = MONTHS.map((_, m) => S.contributions.reduce((a, [d, v]) => a + (+d.slice(5, 7) === m + 1 ? v : 0), 0)), bestMonth = byMonth.indexOf(Math.max(...byMonth));
const modelName = (m) => { const [, family, ...v] = m.split("-"); return family ? `${family[0].toUpperCase()}${family.slice(1)} ${v.join(".")}` : m; };
if (TOP.length < 5) throw new Error("the film needs five words");

// ---- geometry of the pictures, shared by the drawing and the square that opens the next scene
const box = (x, y, w, h = w) => ({ x, y, w, h });
/** What a token is: a sentence in pieces. Every piece becomes a square. */
const LINES = [["make", "it"], ["per", "fect"], ["les", "go", "ooo"]], PAINT = [C.pink, C.tomato, "#7c86ff", C.white, C.lime];
const wide = (w, size, wdth = 80) => [...w].reduce((a, c) => a + WIDTHS[wdth][c] / 1000 - 0.015, 0) * size;
const CHIP = Math.floor(Math.min(...LINES.map((l) => (920 - l.length * 36 - (l.length - 1) * 16) / wide(l.join(""), 1)))), chips = LINES.flatMap((line, row) => { let x = 80; return line.map((w, k) => {
  const pad = 18, b = { ...box(x, 640 + row * 268, wide(w, CHIP) + pad * 2, 232), w: wide(w, CHIP) + pad * 2, word: w, pad, row, k, space: row === 0 && k ? 46 : 0 }; x += b.w + 16; return b; }); });
/** The biggest font size at which the words still fit the safe width. */
const FIT = (words, size, wdth = 100) => Math.floor(Math.min(size, 905 / wide(words, 1, wdth)));
const SEED = box(480, 1040, 120);
/** The mega swarm: every dot is the same number of tokens. First a wall, then a shelf of books. */
const ALL = S.tokensTotal, DOT_IS = [1, 2, 5].flatMap((k) => Array.from({ length: 12 }, (_, e) => k * 10 ** e)).sort((a, b) => a - b).find((u) => ALL / u <= 9000), DOTS = Math.max(1, Math.floor(ALL / DOT_IS));
const WALL = Math.min(40, Math.sqrt(920 * 700 / DOTS)), wallCols = Math.ceil(920 / WALL);
const books = [0, 1, 2].flatMap((shelf) => { const list = []; let x = 80; for (let i = 0; x < 1000; i++) { const w = Math.min([62, 44, 78, 52, 90, 48, 70][(i + shelf * 3) % 7], 1000 - x); if (w < 30) break; list.push({ x, w: w - 7, h: [206, 176, 194, 158, 214, 186, 168, 200][(i * 3 + shelf * 5) % 8], y: 1066 + shelf * 240, paint: (i * 2 + shelf) % PAINT.length }); x += w; } return list; });
const shelfArea = books.reduce((a, b) => a + b.w * b.h, 0), pinkBook = books.filter((b) => b.paint === 0 && b.y > 1500)[1];
const novels = ALL * 0.75 / 90000, READ = novels >= 2 ? [novels, "novels"] : [ALL * 0.75 / 300, "book pages"], digits = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, READ[0]))) - 1), READS = Math.max(1, Math.floor(READ[0] / digits) * digits);


const CURSOR = box(80, 1086, 214);
const RECEIPT = box(110, 370, 860, 1140), SLOT = box(70, 1510, 940, 30);
const DOT = box(80, 1330, 60);
/** The swarm: every helper is a square; where it lands. */
const HELPERS = Math.min(SWARM, 4000);
let COLS = 12; while (Math.ceil(HELPERS / COLS) * 920 / COLS > 756) COLS++;
const PITCH = 920 / COLS, GAP = Math.min(4, PITCH * 0.19);
const lastHelper = box(80, 1548 - PITCH, PITCH - GAP);
const topSlab = box(80, 400, 920, 340);
const band = box(0, 1210, 1080, 250);
const first = new Date(S.contributions[0][0]).getUTCDay();
const maxCell = Math.max(1, ...S.contributions.map((c) => c[1]));
const cells = S.contributions.map(([d, v], i) => {
  const week = Math.floor((i + first) / 7), half = week < 27 ? 0 : 1, day = (i + first) % 7;
  return { ...box(80 + (week - half * 27) * 34.2, 912 + half * 330 + day * 34.2, 29), d, v, week, month: +d.slice(5, 7) - 1, level: v === 0 ? 0 : 1 + Math.min(3, Math.floor(4 * Math.sqrt(v / maxCell) * 0.999)) };
});
const bestCell = cells.reduce((a, b) => (b.v > a.v ? b : a));
const GREENS = ["#1d222b", "#0e4d2c", "#0b7a3b", "#26a641", C.green];
const repos = (S.repos.length ? S.repos : [[0, "Code"]]).map(([c, lang], i) => ({ c, lang, bar: box(170, 452 + i * 166, [520, 400, 455, 330, 385][i], 100) }));

// ---- scenes: first bar, colour of the ground, colour of the text, the square it grows from
const SCENES = [
  { id: "hook", bar: 0, bg: C.lime, fg: C.ink },
  { id: "wtf", bar: 1, bg: C.tomato, fg: C.ink, cut: true },
  { id: "intro", bar: 2, bg: C.ink, fg: C.white, from: DOT },
  { id: "what", bar: 3, bg: C.lime, fg: C.ink, from: CURSOR },
  { id: "tokens", bar: 5, bg: C.ink, fg: C.white, from: SEED },
  { id: "swarm", bar: 8, bg: C.pink, fg: C.ink, from: box(pinkBook.x, pinkBook.y - pinkBook.h, pinkBook.w, pinkBook.h) },
  { id: "cost", bar: 12, bg: C.tomato, fg: C.ink, from: lastHelper },
  { id: "words", bar: 14, bg: C.white, fg: C.ink, from: RECEIPT },
  { id: "lesgo", bar: 18, bg: C.lime, fg: C.ink, from: topSlab },
  { id: "github", bar: 19, bg: C.ink, fg: C.white, from: band },
  { id: "repos", bar: 22, bg: C.green, fg: C.ink, from: bestCell },
  { id: "card", bar: 24, bg: C.ink, fg: C.white, from: repos.at(-1).bar },
];
const LENGTH = 27 * BAR, OPEN = 0.42; // a scene opens this long before its bar and is full on the beat
const px = (v, d = 2) => +v.toFixed(d);
const rect = (b, cls = "", extra = "", id = "") => `<i ${id ? `id="${id}" ` : ""}class="${cls}" style="left:${px(b.x)}px;top:${px(b.y)}px;width:${px(b.w)}px;height:${px(b.h)}px;${extra}"></i>`;
/** One line of text. It becomes smaller when it is wider than "max", on the same baseline. */
const text = (id, x, y, size, words, { wdth = 100, wght = 800, cls = "", lh = 1, extra = "", max = 1000 - x } = {}) => {
  const plain = String(words), wide = [...plain].reduce((a, c) => a + (WIDTHS[wdth][c] ?? 760) / 1000 - 0.015, 0) + 0.02, full = size;
  if (max && !cls.includes("raw")) { size = Math.min(size, Math.floor(max / wide)); y += (full - size) * 0.82; }
  const html = cls.includes("raw") ? plain : esc(plain);
  return `<div class="t ${cls}" style="left:${x}px;top:${y}px;font-size:${size}px;line-height:${lh};${extra}"><span id="${id}" style="font-variation-settings:'wght' ${wght},'wdth' ${wdth}">${html}</span></div>`;
};

const shout = (k) => (HYPE === "lesgo" ? `lesg${"o".repeat(k)}` : HYPE);
const inner = {
  hook: text("o-a", 78, 262, 150, "I said", { wght: 900 })
    + text("o-w", 72, 400, 372, HOOK, { wdth: 60, wght: 900 })
    + text("o-b", 78, 738, 168, "to Claude", { wght: 900 })
    + text("o-n", 74, 934, 211, n(counts[HOOK]), { wdth: 150, wght: 900, cls: "mask" })
    + text("o-t", 78, 1134, 168, times(counts[HOOK]), { wght: 900, cls: "mask" }),
  wtf: text("w-a", 78, 262, 150, "and", { wght: 900 })
    + text("w-w", 72, 380, 430, TWIST, { wdth: 100, wght: 900 })
    + text("w-n", 74, 836, 316, n(counts[TWIST]), { wdth: 150, wght: 900, cls: "mask" })
    + text("w-t", 78, 1144, 168, times(counts[TWIST]), { wght: 900, cls: "mask" })
    + rect(DOT, "", `background:${C.ink}`, "w-dot"),
  intro: text("i-code", 80, 460, 402, "Code", { wdth: 80, wght: 900, cls: "mask" })
    + text("i-wrapped", 80, 822, 212, "Wrapped", { wdth: 80, wght: 900, cls: "mask" })
    + text("i-year", 326, 1060, 308, S.year, { wdth: 80, wght: 900, cls: "mask" })
    + rect(CURSOR, "", `background:${C.lime}`, "i-cursor"),
  what: text("q-a", 78, 262, FIT("What is a token?", 112), "What is a token?", { wght: 900, cls: "mask" }) + text("q-b", 78, 262, FIT("A piece of text", 118), "A piece of text", { wght: 900, cls: "mask" })
    + text("q-c", 80, 400, FIT("Claude reads and writes in pieces.", 60), "Claude reads and writes in pieces.", { cls: "mask" })
    + chips.map((c, i) => `<div id="q-${i}" class="chip" style="left:${px(c.x)}px;top:${c.y}px;width:${px(c.w)}px;height:${c.h}px"><i id="q-i${i}" style="inset:0;background:${[C.pink, C.tomato, "#7c86ff", C.white][i % 4]}"></i><span id="q-t${i}" style="left:${c.pad}px">${c.word}</span></div>`).join("")
    + rect(SEED, "", `background:${C.ink}`, "q-seed"),
  tokens: `<canvas id="t-c" width="${W}" height="${H}" style="position:absolute;inset:0"></canvas>`
    + text("t-kick", 80, 262, 62, `Since ${date(S.tokensByDay[0][0], true)} I used`, { cls: "mask" }) + text("t-num", 70, 318, 450, T.t, { wdth: 150, wght: 900 }) + text("t-unit", 80, 690, 119, `${T.unit} tokens`, { wght: 900, cls: "mask" })
    + text("t-k2", 80, 262, 62, "That is like reading", { cls: "mask" }) + text("t-n2", 74, 352, FIT(n(READS), 250, 110), n(READS), { wdth: 110, wght: 900, cls: "mask" }) + text("t-u2", 80, 380 + FIT(n(READS), 250, 110), FIT(READ[1], 170), READ[1], { wght: 900, cls: "mask" })
    + text("t-note", 80, 1572, 38, `1 square is ${DOT_IS < 1000 ? DOT_IS : `${big(DOT_IS).v} ${big(DOT_IS).unit}`} tokens`, { wght: 700, cls: "mask" }) + text("t-m2", 80, 1572, 38, `${n(perTime)} tokens a ${slow ? "minute" : "second"}, day and night`, { wght: 700, cls: "mask" }),
  swarm: `<canvas id="s-c" width="${W}" height="${H}" style="position:absolute;inset:0"></canvas>`
    + text("s-a", 78, 262, 168, TEAM ? "I had help" : "Hands off", { wght: 900, cls: "mask" })
    + text("s-b", 80, 470, 60, TEAM ? "Claude can call in helpers." : "Claude runs commands", { cls: "mask" }) + text("s-c1", 80, 548, 60, TEAM ? "They are called subagents." : "so I don’t have to.", { cls: "mask" })
    + text("s-k", 80, 262, 62, TEAM ? "I sent out" : "It ran", { cls: "mask" }) + text("s-n", 74, 322, 214, n(SWARM), { wdth: 150, wght: 900, cls: "mask" }) + text("s-u", 80, 552, 146, TEAM ? "subagents" : "commands", { wght: 900, cls: "mask" })
    + text("s-k2", 80, 262, 62, TEAM ? "They used" : "That is", { cls: "mask" }) + text("s-n2", 74, 322, 250, TEAM ? `${S.helpers.sharePercent}%` : n(Math.max(1, Math.round(SWARM / S.activeDays))), { wdth: 150, wght: 900, cls: "mask" }) + text("s-u2", 80, 590, 116, TEAM ? "of the tokens" : "on every day", { wght: 900, cls: "mask" })
    + text("s-note", 80, 1572, 38, TEAM ? `${S.helpers.mostAtOnce} of them worked in the same 5 minutes` : `${S.activeDays} days with Claude Code`, { wght: 700, cls: "mask" }),
  cost: text("c-k", 80, 262, 62, "On the API that would cost", { cls: "mask" })
    + `<div style="position:absolute;left:0;top:0;width:${W}px;height:${SLOT.y + 15}px;overflow:hidden"><div id="c-paper" class="paper">
      ${[["Tokens", `${T.t} ${T.unit}`], ["Read from cache", `${S.cacheReadPercent}%`], [TEAM ? "Subagents" : "Commands", n(SWARM)], ["Biggest day", usd(S.costBiggestDay[1])], [`${n(counts[HOOK])} ${esc(HOOK)}`, "priceless"]].map(([a, b]) => `<p><span>${a}</span><span>${b}</span></p>`).join("")}
      <hr><p class="sum"><span>Total</span></p><div id="c-n">${usd(S.costUSD)}</div><p class="fine"><span>API list price, not my bill</span></p></div></div>`
    + rect(SLOT, "", `background:${C.ink}`),
  words: text("v-g1", 78, 560, 206, "Guess my", { wdth: 80, wght: 900, cls: "mask" }) + text("v-g2", 78, 780, 211, "top word", { wdth: 80, wght: 900, cls: "mask" })
    + text("v-kick", 80, 262, 109, "My top words", { wght: 900, cls: "mask" })
    + rect(topSlab, "", `background:${C.ink}`, "v-slab") + text("v-q", 470, 420, 300, "?", { wdth: 150, wght: 900, extra: `color:${C.white}` })
    + rect(topSlab, "", `background:${C.lime}`, "v-lime") + text("v-top", 112, ...(/[gjpqy]/.test(TOP[0][0]) ? [404, 212] : [402, 262]), TOP[0][0], { wdth: 78, wght: 900, max: 850 }) + text("v-topn", 114, 650, 62, `${n(TOP[0][1])} ${times(TOP[0][1])}`, { wght: 800 })
    + TOP.slice(1).map(([w, c], i) => rect(box(80, 772 + i * 178, 920 * c / TOP[0][1], 156), "", `background:${[C.pink, "#aab0ff", "#ffb9a6", "#dcdce4"][i]}`, `v-b${i}`)
      + text(`v-w${i}`, 104, 802 + i * 178, 92, w, { wght: 900, cls: "mask", max: 640 }) + text(`v-c${i}`, 0, 818 + i * 178, 64, n(c), { wght: 900, cls: "mask right" })).join("")
    + text("v-note", 80, 1500, 38, "counted from a list of chat words", { wght: 700, cls: "mask" }),
  lesgo: Array.from({ length: 8 }, (_, i) => text(`l-${i}`, -500 - (i % 3) * 130, 40 + i * 236, 236, (HYPE.length > 4 ? [3, 6, 4, 9] : [3, 6, 4, 9, 5, 7, 3, 8]).map(shout).map((w, k) => `<b class="${(k + i) % 4 === 1 ? "full" : "line"}">${esc(w)}</b>`).join(" "), { wdth: 80, wght: 900, cls: "raw" })).join("")
    + rect(band, "", `background:${C.ink}`, "l-band") + text("l-n", 76, 1246, 170, `${n(counts[HYPE])} ${times(counts[HYPE])}`, { wdth: 100, wght: 900, extra: `color:${C.lime}` }),
  github: [["a", "My year on GitHub", S.total, "contributions"], ["b", `My best month: ${MONTHS[bestMonth]}`, byMonth[bestMonth]], ["c", `My best day: ${date(bestCell.d, true)}`, bestCell.v]].map(([k, kick, v, unit]) =>
      text(`g-${k}k`, 80, 262, 62, kick, { cls: "mask" }) + text(`g-${k}n`, 76, 330, 228, n(v), { wdth: 110, wght: 900, cls: "mask" }) + (k === "a" ? text("g-au", 80, 566, 114, unit, { wght: 900, cls: "mask" }) : "")).join("")
    + text("g-l0", 80, 846, 42, "January to June", { wght: 700, cls: "mask" }) + text("g-l1", 80, 1176, 42, "July to December", { wght: 700, cls: "mask" })
    + cells.map((c) => rect(c, `gc ${c.month === bestMonth ? "month" : "rest"}`, `background:${GREENS[c.level]}`, c === bestCell ? "g-best" : "")).join(""),
  repos: text("r-kick", 80, 262, 119, "My top repos", { wght: 900, cls: "mask" })
    + repos.map((r, i) => text(`r-r${i}`, 80, r.bar.y + 4, 92, i + 1, { wght: 900, cls: "mask" }) + rect(r.bar, "rd", `background:${C.ink}`, `r-b${i}`)
      + text(`r-c${i}`, 0, r.bar.y - 6, 72, n(r.c), { wght: 900, cls: "mask right", max: 250 }) + text(`r-l${i}`, 0, r.bar.y + 66, 38, r.lang, { wght: 700, cls: "mask right", max: 300 })).join("")
    + text("r-no", 76, 1336, 160, "No telling.", { wdth: 100, wght: 900 })
    + text("r-note", 80, 1548, 42, `Ranked by commits, ${n(S.reposTotal)} ${S.reposTotal === 1 ? "repo" : "repos"} in total`, { wght: 700, cls: "mask" }),
  card: text("k-a", 78, 252, 144, "Code Wrapped", { wdth: 75, wght: 900, cls: "mask", extra: `color:${C.lime}` })
    + [["Tokens", `${T.t} ${T.unit}`], ["API price", usd(S.costUSD)], [TEAM ? "Subagents" : "Commands", n(SWARM)], ["Prompts", n(S.prompts)], ["Contributions", n(S.total)], ["Repos", n(S.reposTotal)], ["Top model", modelName(S.models[0][0])], ["Top word", TOP[0][0]]].map(([a, b], i) =>
      text(`k-l${i}`, 80, 440 + i * 93 + 10, 52, a, { wght: 600, cls: "mask" }) + text(`k-v${i}`, 0, 440 + i * 93, 68, b, { wght: 900, cls: "mask right", max: 520 })).join("")
    + cells.map((c) => rect(box(80 + c.week * 17.4, 1204 + ((new Date(c.d).getUTCDay())) * 17.4, 14.4), "kc", `background:${GREENS[c.level]}`)).join("")
    + text("k-url", 80, 1350, 46, `github.com/${S.login}`, { wght: 700, cls: "mask", max: 740 }) + text("k-year", 0, 1350, 46, S.year, { wght: 700, cls: "mask right" })
    + text("k-you", 78, 1436, 109, "What’s yours?", { wght: 900, cls: "mask", extra: `color:${C.lime}` }),
};

// ---- what is heard: [effect, second, gain]
const at = (id, beats = 0) => SCENES.find((s) => s.id === id).bar * BAR + beats * BAR / 4;
const hits = (id, ...list) => list.map(([name, beats, gain = 1]) => [name, at(id, beats), gain]);
const cues = { length: LENGTH, bar: BAR, effects: [
  ...SCENES.slice(1).map((s) => ["whoosh", s.bar * BAR - 0.1, 1]),
  ...hits("hook", ["pop", 2]), ...hits("wtf", ["pop", 1], ["pop", 2]), ...hits("intro", ["pop", 2]),
  ...hits("what", ["pop", 1], ["pop", 1.5], ["pop", 2], ...[0, 1, 2, 3, 4, 5, 6].map((i) => ["pop", 4 + i * .12, .7]), ["whoosh", 6.4, .8]), ...hits("tokens", ["whoosh", 6], ["pop", 7]),
  ...hits("swarm", ["pop", 2], ["whoosh", 8], ["whoosh", 12, .8]),
  ...hits("cost", ...[0, 1, 2, 3, 4, 5].map((i) => ["pop", i + .1])),
  ...hits("words", ["pop", 4], ["pop", 6], ["pop", 8], ["pop", 10], ["whoosh", 12, .8], ["pop", 12]),
  ...hits("lesgo", ["pop", 1]), ...hits("github", ["whoosh", 4, .7], ["whoosh", 8, .7], ["pop", 8]),
  ...hits("repos", ...[0, 1, 2, 3, 4].map((i) => ["pop", .5 + i * .5, .8])), ...hits("card", ["pop", 6]),
] };

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${W}, height=${H}">
<title>Code Wrapped ${S.year}</title>
<script src="assets/gsap.min.js"></script>
<style>
@font-face{font-family:"Anybody";font-weight:100 900;font-stretch:50% 150%;src:url("assets/anybody.woff2") format("woff2")}
*{box-sizing:border-box;margin:0}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:${C.ink}}
#root{position:relative;width:${W}px;height:${H}px;overflow:hidden;font-family:"Anybody",sans-serif}
.scene,.in{position:absolute;inset:0;overflow:hidden}
.t{position:absolute;white-space:nowrap;letter-spacing:-.015em}
.t>span{display:inline-block;transform-origin:0 70%}
.mask{overflow:hidden;padding:.06em .08em .14em 0;margin:-.06em 0 0}
.right{left:auto!important;right:80px;text-align:right;padding-right:0}
.chip{position:absolute}
.chip span{position:absolute;top:8px;font-size:${CHIP}px;line-height:1;letter-spacing:-.015em;white-space:nowrap;font-variation-settings:'wght' 900,'wdth' 80}
.paper{position:absolute;left:${RECEIPT.x}px;top:${RECEIPT.y}px;width:${RECEIPT.w}px;height:${RECEIPT.h}px;padding:84px 56px 0;background:${C.white};font-size:54px;clip-path:polygon(${Array.from({ length: 21 }, (_, i) => `${i * 5}% ${i % 2 ? 0 : 2}%`).join(",")},100% 100%,0 100%)}
.paper p{display:flex;justify-content:space-between;height:100px;font-variation-settings:'wght' 600,'wdth' 90;white-space:nowrap}
.paper p span+span{font-variation-settings:'wght' 900,'wdth' 100}
.paper hr{border:0;border-top:8px dashed ${C.ink};margin:18px 0 44px}
.paper .sum{height:70px;font-size:62px;font-variation-settings:'wght' 900,'wdth' 100}
.paper .fine{height:50px;margin-top:20px;font-size:40px}
#c-n{font-size:158px;line-height:1.12;letter-spacing:-.015em;white-space:nowrap;transform-origin:0 60%;font-variation-settings:'wght' 900,'wdth' 110}
.cam{position:absolute;inset:0;transform-origin:50% 45%}
b{font-weight:inherit}
.line{color:#b3de1c}
i{position:absolute;display:block}

${SCENES.map((s) => `#${s.id}-in{background:${s.bg};color:${s.fg}}`).join("\n")}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${LENGTH}" data-width="${W}" data-height="${H}" data-fps="30">
${SCENES.map((s, i) => { const start = Math.max(0, s.bar * BAR - (s.cut ? 0 : OPEN)), end = SCENES[i + 1] ? SCENES[i + 1].bar * BAR + 0.05 : LENGTH;
  return `<section id="${s.id}" class="clip scene" data-start="${px(start)}" data-duration="${px(end - start)}" data-track-index="${i % 2 + 1}" style="z-index:${i + 1}"><div id="${s.id}-in" class="in"><div id="${s.id}-cam" class="cam">${inner[s.id]}</div></div></section>`; }).join("\n")}
</div>
<script>
const tl = gsap.timeline({ paused: true }), B = ${BAR / 4}, OPEN = ${OPEN};
const AT = ${JSON.stringify(Object.fromEntries(SCENES.map((s) => [s.id, s.bar * BAR])))};
const comma = (v) => Math.round(v).toLocaleString("en-US");
const fvs = (wdth, wght = 900) => "'wght' " + wght + ",'wdth' " + wdth;
/** A line of text comes up from behind its own edge. */
const rise = (id, at, d = 0.5) => tl.fromTo("#" + id, { yPercent: 118 }, { yPercent: 0, duration: d, ease: "expo.out" }, at);
const fall = (id, at) => tl.to("#" + id, { yPercent: -118, duration: 0.22, ease: "power3.in" }, at);
/** A word is stretched from narrow to its full width. */
const stretch = (id, to, at, d = 0.7, from = 50) => tl.fromTo("#" + id, { fontVariationSettings: fvs(from) }, { fontVariationSettings: fvs(to), duration: d, ease: "expo.out" }, at);
const count = (id, to, at, d, from = 0, digits = 0) => tl.fromTo("#" + id, { textContent: Math.min(from, to) }, { textContent: to, duration: d, ease: "power2.out", modifiers: { textContent: digits ? (v) => (+v).toFixed(digits) : comma } }, at);
const beat = (id, at, s = 1.035) => tl.fromTo("#" + id, { scale: s }, { scale: 1, duration: B * 0.9, ease: "power2.out", immediateRender: false }, at);
/** The next scene is the square of this one, slammed open on the beat. */
const open = (id, x, y, w, h) => tl.fromTo("#" + id + "-in", { clipPath: "inset(" + y + "px " + (${W} - x - w) + "px " + (${H} - y - h) + "px " + x + "px)" }, { clipPath: "inset(0px 0px 0px 0px)", duration: OPEN, ease: "power4.in" }, AT[id] - OPEN);
${SCENES.filter((s) => s.from).map((s) => `open("${s.id}", ${[s.from.x, s.from.y, s.from.w, s.from.h].map(px).join(", ")});`).join("\n")}

/** The picture is hit: it jumps towards us and settles. */
const punch = (id, at, s = 1.05) => tl.fromTo("#" + id + "-cam", { scale: s }, { scale: 1, duration: 0.5, ease: "expo.out", immediateRender: false }, at);
const swap = (olds, at) => olds.forEach((id) => fall(id, at - 0.2));
Object.entries(AT).forEach(([id, at]) => at && punch(id, at));

// Thanks, and the other word
let t = 0;
punch("hook", 0, 1.03); rise("o-n", 0.12); rise("o-t", 0.2); count("o-n", ${counts[HOOK]}, 0.12, 2 * B - 0.1, 100); beat("o-n", 2 * B, 1.06); beat("o-w", 2 * B, 1.05);
t = AT.wtf;
tl.fromTo("#w-w", { rotation: -7, scale: 1.25 }, { rotation: 0, scale: 1, duration: 0.5, ease: "elastic.out(1, 0.45)" }, t); rise("w-n", t + 1 * B); stretch("w-n", 150, t + 1 * B); rise("w-t", t + 1.3 * B);
tl.fromTo("#w-dot", { scale: 0 }, { scale: 1, duration: 0.3, ease: "back.out(2)" }, t + 2 * B);

// The title
t = AT.intro;
["i-code", "i-wrapped", "i-year"].forEach((id, i) => { rise(id, t - 0.12 + i * 0.05, 0.4); tl.fromTo("#" + id, { fontVariationSettings: fvs(130) }, { fontVariationSettings: fvs(80), duration: 0.6, ease: "expo.out" }, t - 0.12 + i * 0.05); });
tl.fromTo("#i-cursor", { scale: 0, rotation: -90 }, { scale: 1, rotation: 0, duration: 0.5, ease: "back.out(1.8)" }, t + 0.05); beat("i-cursor", t + 2 * B, 1.12);

// What a token is: a sentence, its pieces, and every piece a square
t = AT.what;
rise("q-a", t - 0.1); fall("q-a", t + 4 * B - 0.2); rise("q-b", t + 4 * B); rise("q-c", t + 4.4 * B);
${JSON.stringify(chips.map((c) => ({ dx: px(c.space - c.k * (16 + c.pad * 2)), row: c.row, x: px(540 - c.x - c.w / 2), y: 1100 - c.y - c.h / 2, w: px(c.w), h: c.h })))}.forEach((c, i) => {
  const id = "#q-" + i, a = t + (1 + c.row * 0.5) * B;
  tl.fromTo(id, { x: c.dx, y: 60, opacity: 0 }, { x: c.dx, y: 0, opacity: 1, duration: 0.3, ease: "expo.out" }, a);
  tl.fromTo("#q-i" + i, { scale: 0 }, { scale: 1, duration: 0.3, ease: "back.out(1.7)" }, t + 4 * B - 0.05 + i * 0.03);
  tl.to(id, { x: 0, duration: 0.35, ease: "back.out(2)" }, t + 4 * B - 0.05);
  const go = t + 6 * B + i * 0.05, turn = i / 7 * Math.PI * 2;
  tl.to("#q-t" + i, { opacity: 0, duration: 0.12 }, go);
  tl.to(id, { scaleX: 74 / c.w, scaleY: 74 / c.h, x: c.x + Math.cos(turn) * 300, y: c.y + Math.sin(turn) * 300, rotation: 180, duration: 0.42, ease: "power3.inOut" }, go);
  tl.to(id, { x: c.x, y: c.y, rotation: 450, scale: 0, duration: 0.3, ease: "power3.in" }, t + 7.3 * B);
});
tl.fromTo("#q-seed", { scale: 0 }, { scale: 1, duration: 0.22, ease: "back.out(2)" }, t + 7.1 * B); beat("q-a", t + 2 * B, 1.04);

// The mega swarm: the wall of all tokens, then the same squares as books
t = AT.tokens;
rise("t-kick", t - 0.1); rise("t-unit", t + 0.12); rise("t-note", t + B);
count("t-num", ${T.v}, t - 0.05, 4 * B, 0, ${T.d}); stretch("t-num", 150, t - 0.05, 0.9, 90); beat("t-num", t + 5 * B);
swap(["t-kick", "t-unit", "t-note"], t + 6 * B); tl.to("#t-num", { opacity: 0, scale: 0.7, duration: 0.18, ease: "power3.in" }, t + 6 * B - 0.2); punch("tokens", t + 6 * B, 1.05);
rise("t-k2", t + 6 * B); rise("t-n2", t + 6 * B); count("t-n2", ${READS}, t + 6 * B, 0.9); rise("t-u2", t + 6 * B + 0.1); rise("t-m2", t + 7 * B); beat("t-n2", t + 10 * B, 1.04);
{
  const N = ${DOTS}, P = ${px(WALL, 4)}, COLS = ${wallCols}, PAINT = ${JSON.stringify(PAINT)}, BOOKS = ${JSON.stringify(books)}, c = document.getElementById("t-c").getContext("2d"), X = 540, Y = 1100;
  const rnd = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }, clamp = (v) => Math.max(0, Math.min(1, v));
  // where every square stands in the shelf
  let Q = Math.sqrt(${px(shelfArea)} / N), spots = [];
  for (; ; Q *= 0.985) { spots = []; for (const b of BOOKS) { const cols = Math.max(1, Math.floor(b.w / Q)), rows = Math.floor(b.h / Q), w = b.w / cols; for (let i = 0; i < cols * rows; i++) spots.push([b.x + (i % cols + 0.5) * w, b.y - (Math.floor(i / cols) + 0.5) * Q, b.paint, 0, b.x + b.y * 2000]); } if (spots.length >= N) break; }
  // the few places too many are left empty at the top of the books
  for (let left = spots.length - N, k = 0; left > 0; k++) { const last = []; spots.forEach((p, i) => { if (i === spots.length - 1 || spots[i + 1][4] !== p[4]) last.push(i); }); for (const i of last.reverse()) if (left > 0) { spots.splice(i, 1); left--; } }
  const pace = (spots.length - 1) / Math.max(1, N - 1), dots = Array.from({ length: N }, (_, i) => { const to = spots[Math.round(i * pace)];
    return { x: 80 + (i % COLS + 0.5) * (920 / COLS), y: 1548 - (Math.floor(i / COLS) + 0.5) * P, bx: to[0], by: to[1], paint: Math.floor(rnd(i, 1) * PAINT.length), book: to[2], wait: 1.35 * Math.pow(i / N, 1.4) + rnd(i, 2) * 0.25, turn: rnd(i, 3) * Math.PI * 2, far: 240 + rnd(i, 4) * 900, spin: rnd(i, 5) - 0.5, late: rnd(i, 6) * 0.45 }; });
  const draw = (now) => {
    const t = now - AT.tokens; c.clearRect(0, 0, 1080, 1920);
    for (const d of dots) {
      const u = clamp((t + 0.05 - d.wait) / 0.95); if (!u) continue;
      const e = 1 - Math.pow(1 - u, 4), v = clamp((t - 6 * B + 0.1 - d.late) / 0.85), m = v * v * (3 - 2 * v), wild = Math.sin(Math.PI * u) * (1 - u) * d.far * 1.5 + Math.sin(Math.PI * v) * d.far * 0.42, a = d.turn + (1 - u) * 2.6 + v * 2.2;
      const x = (X + (d.x - X) * e) * (1 - m) + d.bx * m + Math.cos(a) * wild, y = (Y + (d.y - Y) * e) * (1 - m) + d.by * m + Math.sin(a) * wild, still = (u === 1 && v === 0) || v === 1, k = still ? 1 : clamp((y - 800) / 90); if (!k) continue;
      const size = ((920 / COLS) * (1 - m) + Q * m) * 0.84 * (1 + (Math.sin(Math.PI * u) + Math.sin(Math.PI * v)) * 0.9) * k;
      c.fillStyle = PAINT[v > 0.45 ? d.book : d.paint];
      if (still) c.fillRect(x - size / 2, y - size / 2, size, size); else { c.save(); c.translate(x, y); c.rotate(((1 - e) + Math.sin(Math.PI * v)) * d.spin * 8); c.fillRect(-size / 2, -size / 2, size, size); c.restore(); }
    }
  };
  const clockwork = { v: 0, get now() { return this.v; }, set now(v) { this.v = v; draw(v); } };
  tl.fromTo(clockwork, { now: AT.tokens - OPEN }, { now: AT.swarm + 0.05, duration: AT.swarm + 0.05 - AT.tokens + OPEN, ease: "none" }, AT.tokens - OPEN);
}

// The swarm: one square, then all of them
t = AT.swarm;
rise("s-a", t - 0.05); stretch("s-a", 100, t - 0.05); rise("s-b", t + 3 * B); rise("s-c1", t + 5 * B);
swap(["s-a", "s-b", "s-c1"], t + 8 * B);
punch("swarm", t + 8 * B, 1.1); rise("s-k", t + 8 * B); rise("s-n", t + 8 * B); stretch("s-n", 150, t + 8 * B); count("s-n", ${SWARM}, t + 8 * B, 1.1, 1); rise("s-u", t + 8 * B + 0.1); rise("s-note", t + 10 * B);
swap(["s-k", "s-n", "s-u"], t + 12 * B);
punch("swarm", t + 12 * B, 1.04); rise("s-k2", t + 12 * B); rise("s-n2", t + 12 * B); stretch("s-n2", 150, t + 12 * B); rise("s-u2", t + 12 * B + 0.1);
{
  const N = ${HELPERS}, COLS = ${COLS}, P = ${PITCH}, GAP = ${GAP}, SHARE = ${TEAM ? S.helpers.sharePercent / 100 : 0}, c = document.getElementById("s-c").getContext("2d"), X = 540, Y = 1080;
  const rnd = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  const out = (u) => 1 - Math.pow(1 - u, 4), clamp = (v) => Math.max(0, Math.min(1, v));
  const draw = (now) => {
    c.clearRect(0, 0, 1080, 1920); const b = (now - AT.swarm) / B;
    if (b < 8) { // one square, more and more excited
      const born = clamp((b - 1.6) / 0.6), s = 250 * out(born) * (1 - 0.45 * clamp((b - 6) / 2) ** 2) * (1 + 0.05 * Math.pow(1 - (b % 1), 3)), shake = 14 * clamp((b - 5) / 3) ** 2;
      c.save(); c.translate(X + Math.sin(now * 61) * shake, Y + Math.cos(now * 53) * shake); c.rotate(clamp((b - 4) / 4) ** 2 * Math.PI / 2); c.fillStyle = "${C.ink}"; c.fillRect(-s / 2, -s / 2, s, s); c.restore(); return;
    }
    const t = (b - 8) * B, filled = clamp((b - 12) / 2.2);
    for (let i = 0; i < N; i++) {
      const u = clamp((t - rnd(i, 1) * 0.35) / (0.9 + rnd(i, 2) * 0.5)), e = out(u), a = rnd(i, 3) * Math.PI * 2 + (1 - u) * 2.4, far = (260 + rnd(i, 4) * 620) * Math.sin(Math.PI * Math.min(1, u * 1.02)) * (1 - u);
      const tx = 80 + (i % COLS) * P + (P - GAP) / 2, ty = 1548 - (Math.floor(i / COLS) + 1) * P + (P - GAP) / 2, s = (P - GAP) * (1 + 2.2 * Math.sin(Math.PI * u) * rnd(i, 5));
      const y = Y + (ty - Y) * e + Math.sin(a) * far * 1.6, k = u === 1 ? 1 : clamp((y - 735) / 110); if (!k) continue;
      c.save(); c.translate(X + (tx - X) * e + Math.cos(a) * far * 1.6, y); c.scale(k, k); c.rotate((1 - e) * (rnd(i, 6) - 0.5) * 9);
      c.fillStyle = i === 0 && b > 14 || i / N < SHARE * filled ? "${C.tomato}" : "${C.ink}"; c.fillRect(-s / 2, -s / 2, s, s); c.restore();
    }
  };
  const clockwork = { v: 0, get now() { return this.v; }, set now(v) { this.v = v; draw(v); } };
  tl.fromTo(clockwork, { now: AT.swarm - OPEN }, { now: AT.cost + 0.05, duration: AT.cost + 0.05 - AT.swarm + OPEN, ease: "none" }, AT.swarm - OPEN);
}

// The receipt is printed line by line, the total comes last
t = AT.cost;
rise("c-k", t - 0.05);
[[0, 184], [1, 284], [2, 384], [3, 484], [4, 584], [5, ${RECEIPT.h}]].forEach(([b, h], i, all) => tl.fromTo("#c-paper", { y: ${RECEIPT.h} - (i ? all[i - 1][1] : 0) }, { y: ${RECEIPT.h} - h, duration: i === 5 ? 0.16 : 0.24, ease: i === 5 ? "power4.in" : "steps(5)", immediateRender: i === 0 }, t + b * B - (i === 5 ? 0.16 : 0)));
punch("cost", t + 5 * B, 1.09); tl.fromTo("#c-n", { scale: 1.35 }, { scale: 1, duration: 0.45, ease: "back.out(1.8)", immediateRender: false }, t + 5 * B - 0.02); beat("c-n", t + 7 * B, 1.05);

// The words, from the fifth to the first
t = AT.words;
rise("v-g1", t - 0.05); rise("v-g2", t + 0.05); stretch("v-g1", 80, t - 0.05); stretch("v-g2", 80, t + 0.05);
[1, 2, 3].forEach((b) => { beat("v-g1", t + b * B, 1.04); beat("v-g2", t + b * B, 1.04); });
swap(["v-g1", "v-g2"], t + 4 * B); rise("v-kick", t + 4 * B - 0.05); rise("v-note", t + 5 * B);
tl.fromTo("#v-slab", { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 0.4, ease: "expo.out" }, t + 4 * B - 0.05); tl.fromTo("#v-q", { scale: 0 }, { scale: 1, duration: 0.4, ease: "back.out(2)" }, t + 4 * B + 0.1);
[7, 9, 11].forEach((b) => beat("v-q", t + b * B, 1.15));
[[3, 4], [2, 6], [1, 8], [0, 10]].forEach(([i, b]) => { rise("v-w" + i, t + b * B - 0.03, 0.4); rise("v-c" + i, t + b * B + 0.05, 0.4); tl.fromTo("#v-b" + i, { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 0.45, ease: "expo.out" }, t + b * B - 0.03); });
tl.fromTo("#v-lime", { scaleY: 0, transformOrigin: "50% 100%" }, { scaleY: 1, duration: 0.2, ease: "power4.in" }, t + 12 * B - 0.2);
punch("words", t + 12 * B, 1.08); tl.fromTo("#v-top", { opacity: 0, scale: 1.5 }, { opacity: 1, scale: 1, duration: 0.22, ease: "power4.in" }, t + 12 * B - 0.2); tl.fromTo("#v-topn", { opacity: 0 }, { opacity: 1, duration: 0.15 }, t + 12 * B + 0.1); beat("v-top", t + 14 * B, 1.05);

// Lesgooo
t = AT.lesgo;
for (let i = 0; i < 8; i++) tl.fromTo("#l-" + i, { x: i % 2 ? 330 : -330 }, { x: i % 2 ? -330 : 330, duration: AT.github - t + 0.3, ease: "power1.out" }, t - 0.25);
tl.fromTo("#l-band", { scaleX: 0 }, { scaleX: 1, duration: 0.3, ease: "expo.out" }, t + B); tl.fromTo("#l-n", { opacity: 0, scale: 1.6 }, { opacity: 1, scale: 1, duration: 0.2, ease: "power4.in" }, t + B);
[1, 2, 3].forEach((b) => punch("lesgo", t + b * B, 1.04));

// GitHub: the year, its best month, its best day
t = AT.github;
rise("g-ak", t - 0.05); rise("g-an", t + 0.03); stretch("g-an", 110, t + 0.03); count("g-an", ${S.total}, t, 1.2); rise("g-au", t + 0.12); rise("g-l0", t + 0.1); rise("g-l1", t + 0.2);
${JSON.stringify(cells.map((c) => c.week))}.forEach((w, i, all) => { const el = document.querySelectorAll(".gc")[i]; tl.fromTo(el, { scale: 0 }, { scale: 1, duration: 0.25, ease: "back.out(1.6)" }, t + w * 0.024); });
["g-ak", "g-an"].forEach((id) => fall(id, t + 4 * B - 0.2));
rise("g-bk", t + 4 * B); rise("g-bn", t + 4 * B + 0.03); stretch("g-bn", 110, t + 4 * B);
tl.to(".rest", { opacity: 0.16, duration: 0.25 }, t + 4 * B - 0.05);
["g-bk", "g-bn"].forEach((id) => fall(id, t + 8 * B - 0.2));
punch("github", t + 8 * B, 1.07); rise("g-ck", t + 8 * B - 0.02); rise("g-cn", t + 8 * B); stretch("g-cn", 110, t + 8 * B); count("g-cn", ${bestCell.v}, t + 8 * B, 0.6);
tl.to(".month:not(#g-best)", { opacity: 0.16, duration: 0.25 }, t + 8 * B - 0.05); tl.to("#g-best", { scale: 1.9, duration: 0.35, ease: "back.out(2.5)" }, t + 8 * B);

// The repos
t = AT.repos;
rise("r-kick", t - 0.05); rise("r-note", t + 2 * B);
${JSON.stringify(repos.map((_, i) => i))}.forEach((i) => { const a = t + (0.5 + i * 0.5) * B; rise("r-r" + i, a - 0.05, 0.35); rise("r-c" + i, a + 0.05, 0.35); rise("r-l" + i, a + 0.1, 0.35);
  tl.fromTo("#r-b" + i, { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 0.3, ease: "power4.out" }, a); });
tl.fromTo("#r-no", { scale: 1.7, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.24, ease: "power4.in" }, t + 4 * B - 0.24); punch("repos", t + 4 * B, 1.06); beat("r-no", t + 6 * B);

// The card, still for the last bars so it can be read
t = AT.card;
rise("k-a", t - 0.02); stretch("k-a", 75, t, 0.8);
for (let i = 0; i < 8; i++) { rise("k-l" + i, t + 0.25 + i * 0.07); rise("k-v" + i, t + 0.3 + i * 0.07); }
${JSON.stringify(cells.map((c) => c.week))}.forEach((w, i) => tl.fromTo(document.querySelectorAll(".kc")[i], { scale: 0 }, { scale: 1, duration: 0.2, ease: "power2.out" }, t + 0.6 + w * 0.015));
rise("k-url", t + 1.2); rise("k-year", t + 1.3);
rise("k-you", t + 6 * B - 0.05); stretch("k-you", 100, t + 6 * B - 0.05); [8, 10].forEach((b) => beat("k-you", t + b * B, 1.04));

window.__timelines = window.__timelines || {};
window.__timelines["main"] = tl;
</script>
</body>
</html>
`;
rmSync("build", { recursive: true, force: true }); mkdirSync("build/assets", { recursive: true });
cpSync("node_modules/gsap/dist/gsap.min.js", "build/assets/gsap.min.js");
cpSync("node_modules/@fontsource-variable/anybody/files/anybody-latin-standard-normal.woff2", "build/assets/anybody.woff2");
writeFileSync("build/index.html", html); writeFileSync("build/cues.json", JSON.stringify(cues) + "\n");
writeFileSync("build/package.json", '{"name":"code-wrapped-film","private":true}\n');
console.log("built", LENGTH, "s");
