"""Parse the Dutch Wiktionary (nl.wiktionary.org) dump into a compact lexicon, used as the second,
independent source next to the English Wiktionary (see build_dict.py and README.md).

Input:  nld.jsonl.gz       Dutch sections of all main-namespace pages ({t: title, x: wikitext}),
        vervoeging.jsonl.gz  the "<verb>/vervoeging" conjugation pages,
        both made by split_nlwikt.py from nlwiktionary-latest-pages-articles.xml.bz2 (CC BY-SA 4.0).
Output: nlwikt.json.gz  {"nouns": {...}, "verbs": {...}, "adjs": {...}, "forms": {...}}

Only what the pages state is kept; nothing is derived by rule.

Run with: python -I tools/taallab/parse_nlwikt.py <dir with the two jsonl.gz files> <out.json.gz>
"""
import gzip, json, re, sys, collections

LINK = re.compile(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]")


def plain(s):
    """Wikitext cell -> plain text: links resolved, refs and tags dropped."""
    s = re.sub(r"<ref[^>]*/>", "", s)
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s, flags=re.S)
    s = LINK.sub(r"\1", s)
    s = re.sub(r"<[^>]+>", " ", s)
    s = re.sub(r"\{\{[^{}]*\}\}", "", s)
    s = s.replace("'''", "").replace("''", "")
    return re.sub(r"\s+", " ", s).strip()


def split_forms(s):
    """'kunt, kan' / 'wilde, wou' / '[[x]] <br> [[y]]' -> ['kunt', 'kan']"""
    s = re.sub(r"<br\s*/?>", ",", s)
    s = re.sub(r"<ref[^>]*>.*?</ref>|<ref[^>]*/>", "", s, flags=re.S)
    out = []
    for p in re.split(r"[,/]", plain(s)):
        p = p.strip(" .;")
        if p and p != "-" and len(p) < 40:
            out.append(p)
    return out


def template_args(text, name):
    """All calls {{name|...}} in text -> list of (positional list, named dict). Handles nested {{ }} and [[ ]]."""
    res = []
    start = 0
    key = "{{" + name
    while True:
        i = text.find(key, start)
        if i < 0: break
        j = i + len(key)
        if j < len(text) and text[j] not in "|}":
            start = j; continue
        depth, k = 0, i
        while k < len(text) - 1:
            two = text[k:k + 2]
            if two in ("{{", "[["): depth += 1; k += 2; continue
            if two in ("}}", "]]"):
                depth -= 1; k += 2
                if depth == 0: break
                continue
            k += 1
        body = text[i + 2:k - 2]
        parts, buf, d = [], [], 0
        x = 0
        while x < len(body):
            two = body[x:x + 2]
            if two in ("{{", "[["): d += 1; buf.append(two); x += 2; continue
            if two in ("}}", "]]"): d -= 1; buf.append(two); x += 2; continue
            if body[x] == "|" and d == 0: parts.append("".join(buf)); buf = []; x += 1; continue
            buf.append(body[x]); x += 1
        parts.append("".join(buf))
        pos, named = [], {}
        for p in parts[1:]:
            m = re.match(r"^\s*([A-Za-z0-9_-]+)\s*=(.*)$", p, re.S)
            if m and not m.group(1).isdigit(): named[m.group(1)] = m.group(2).strip()
            elif m and m.group(1).isdigit(): named[m.group(1)] = m.group(2).strip()
            else: pos.append(p.strip())
        for k2, v in list(named.items()):
            if k2.isdigit():
                n = int(k2)
                while len(pos) < n: pos.append("")
                pos[n - 1] = v
        res.append((pos, named, i))
        start = k
    return res


def pn(s, title):
    return s.replace("{{pn}}", title).replace("{{PAGENAME}}", title)


GENDER = {"m": "m", "f": "f", "n": "n", "fm": "mf", "mf": "mf", "m/f": "mf", "c": "mf", "mv": "pl", "p": "pl", "z": None}


def label_set(lab):
    """'1. en 2.' -> {'1','2'}; '[A]' -> {'A'}; 'A] + [B' -> {'A','B'}"""
    return set(re.findall(r"\b(\d+|[A-Z])\b", lab or ""))


def nouns_of(title, x):
    """One record per meaning group with its own gender: {g, pl?, dim?, s: [definitions], etym?}."""
    out = []
    blocks = [m.start() for m in re.finditer(r"\{\{-noun-\|nld\}\}", x)]
    heads = template_args(x, "-nlnoun-")
    prev = 0
    for bi, b in enumerate(blocks):
        end = blocks[bi + 1] if bi + 1 < len(blocks) else len(x)
        my_heads = [(pos, named) for pos, named, i in heads if prev <= i < b] or \
                   [(pos, named) for pos, named, i in heads if i < b][-1:]
        prev = b
        body = x[b:end]
        nxt = re.search(r"\n\{\{-(?!l-)[a-z]+-(\|[^}]*)?\}\}", body[20:])
        body = body[: 20 + nxt.start()] if nxt else body
        g_block = set()
        etym = None
        headline = body.split("\n#", 1)[0]
        for pos, named, _ in template_args(headline, "-l-"):
            for p in (pos[0] if pos else "").split(","):
                gg = GENDER.get(p.strip())
                if gg: g_block.add(gg)
            etym = named.get("etym") or etym
        if not g_block:
            for m in re.finditer(r"\{\{(m|f|n|c|mf|fm|p|mv)\}\}", headline):
                if GENDER[m.group(1)]: g_block.add(GENDER[m.group(1)])
        senses = []  # (index, genders, text, examples)
        k = 0
        sense_iter = list(re.finditer(r"\n#(?![:*#])\s*(.+)", body))
        for si, m in enumerate(sense_iter):
            k += 1
            t = m.group(1)
            seg = body[m.end(): sense_iter[si + 1].start() if si + 1 < len(sense_iter) else len(body)]
            exs = []
            for pos_, _, _ in template_args(seg, "bijv-1"):
                if pos_ and pos_[0]:
                    ex = plain(pn(pos_[0], title))
                    if 3 <= len(ex.split()) <= 16 and not re.search(r"[\[\]{}|=]", ex): exs.append(ex)
            gs = set()
            mm = re.match(r"\s*((?:\{\{(?:m|f|n|c|mf|fm)\}\}\s*(?:/|of|,|en)?\s*)+):?", t)
            if mm:
                for g in re.findall(r"\{\{(m|f|n|c|mf|fm)\}\}", mm.group(1)): gs.add(GENDER[g])
                t = t[mm.end():]
            txt = plain(re.sub(r"\{\{(?!pn)[^{}|]*\|nld\}\}", "", t)).strip(" :,/")
            senses.append((k, gs or set(g_block), txt[:140], exs[:2]))
        # plurals per head; a head label with sense numbers or etym letters says which senses it covers
        hrecs = []
        for pos, named in my_heads:
            pos = [pn(p, title) for p in pos]
            pl = [p for p in (split_forms(pos[1]) if len(pos) > 1 else []) if not p.startswith("(")]
            dim = split_forms(re.sub(r"[()]", "", pos[2])) if len(pos) > 2 else []
            if title in dim and len(pos) > 3:  # the word is itself a diminutive (meisje): its plural is in column 4
                pl = pl or [p for p in split_forms(pos[3]) if not p.startswith("(")]
            lab = label_set(plain(pos[4])) if len(pos) > 4 else set()
            hrecs.append((lab, pl, dim))
        groups = collections.OrderedDict()
        for idx, gs, txt, exs in senses:
            key = tuple(sorted(gs))
            groups.setdefault(key, []).append((idx, txt, exs))
        for key, ss in groups.items():
            rec = {"g": list(key), "s": [t for _, t, _ in ss if t][:3]}
            xs = [x for _, _, ex in ss for x in ex][:3]
            if xs: rec["x"] = xs
            if etym: rec["etym"] = etym
            idxs = {str(i) for i, _, _ in ss}
            pls, dims, sure = [], [], True
            if len(hrecs) == 1:
                pls, dims = hrecs[0][1], hrecs[0][2]
            elif hrecs:
                hit = [h for h in hrecs if h[0] and ((h[0] & idxs) or (etym and etym in h[0]))]
                if hit and all((h[0] & idxs) == idxs or (etym and etym in h[0]) for h in hit[:1]):
                    for h in hit: pls += h[1]; dims += h[2]
                else:
                    sure = False
            if pls and sure: rec["pl"] = list(dict.fromkeys(pls))
            if dims and sure: rec["dim"] = list(dict.fromkeys(dims))
            out.append(rec)
    return out


def adj_of(title, x):
    res = []
    for pos, named, _ in template_args(x, "adjcomp"):
        pos = [pn(p, title) for p in pos]
        get = lambda k: (split_forms(pos[k]) if len(pos) > k and pos[k] else [])
        r = {"base": get(0), "decl": get(1), "comp": get(2), "compD": get(3), "sup": get(4), "supD": get(5)}
        for k in ("stof", "pred", "nocomp"):
            if named.get(k): r[k] = 1
        res.append({k: v for k, v in r.items() if v})
    return res


def stam_of(title, x):
    res = []
    for pos, named, _ in template_args(x, "-nlstam-"):
        pos = [pn(p, title) for p in pos]
        r = {"inf": plain(pos[0]) if pos else title}
        if len(pos) > 1: r["ps"] = split_forms(re.sub(r"\((?:enkelv|meerv)[^)]*\)", "", pos[1]))
        if len(pos) > 2: r["pp"] = split_forms(pos[2])
        if named.get("scheid"): r["scheid"] = named["scheid"]
        if named.get("k"): r["k"] = named["k"]
        res.append(r)
    return res


def verb_tables(title, x):
    """-nlverb- templates and hand-made wikitables on <verb>/vervoeging."""
    inf = title.rsplit("/", 1)[0]
    res = []
    nld = x
    m = re.search(r"==\s*\{\{(?!nld)[a-z]{3}\}\}\s*==", x)
    if m: nld = x[: m.start()]
    calls = [(p, n, 0) for p, n, _ in template_args(nld, "-nlverb-")] + [(p, n, 1) for p, n, _ in template_args(nld, "-nlverb-reflex-")]
    for pos, named, refl in calls:
        pos = [pn(p, inf) for p in pos] + [""] * 20
        f = lambda k: split_forms(re.sub(r"\{\{bijzin\}\}.*", "", pos[k]))
        r = {"inf": plain(pos[0]), "p1": f(1), "p3": f(2), "pl": f(3), "ps": f(4), "ppl": f(5),
             "aux": [a for a in split_forms(pos[6]) if a in ("hebben", "zijn")], "pp": f(7)}
        if any(pos[11:16]):
            r["sub"] = {"p1": f(11), "p3": f(12), "pl": f(13), "ps": f(14), "ppl": f(15)}
        for k in ("omschr", "overg", "inerg", "onerg", "ditr"):
            if named.get(k): r[k] = plain(named[k]) if k == "omschr" else 1
        if refl: r["refl"] = 1
        res.append({k: v for k, v in r.items() if v})
    if res: return res
    # wikitable: rows "| <small>ik</small> || form" (present, past, future side by side)
    if "infoboxlinks" not in nld: return res
    nld = re.sub(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", "", nld, flags=re.S)
    nld = re.sub(r'(rowspan|colspan|class|style)="[^"]*"\s*\|(?!\|)', "", nld)
    cells = collections.defaultdict(list)
    for m in re.finditer(r"<small>([^<]+)</small>\s*\|\|([^\n|]*(?:<ref[^>]*>.*?</ref>)?[^\n|]*)", nld, re.S):
        who = re.sub(r"\s+", " ", m.group(1)).strip().rstrip(",")
        cells[who].append(split_forms(m.group(2)))
    def col(who, n):
        for w, lst in cells.items():
            names = [p.strip() for p in w.split(",")]
            if who in names and len(lst) > n: return lst[n]
        return []
    r = {"inf": inf, "table": 1,
         "p1": col("ik", 0), "p2": col("jij", 0) or col("je", 0), "pu": col("u", 0), "p3": col("hij", 0),
         "pl": col("wij", 0), "pjullie": col("jullie", 0),
         "ps": col("ik", 1), "ppl": col("wij", 1)}
    # the participle cell mixes notes ("niet-standaardtaal: gekunnen"); the -nlstam- line on the lemma page gives the
    # participle. The cell does say which auxiliary: "hebben gekund", "zijn geweest".
    m = re.search(r"voltooid deelwoord.*?\n\|-\s*\n(.*?)\n\|", nld, re.S)
    if m:
        cellrow = plain(m.group(1))
        auxes = re.findall(r"\b(hebben|zijn)\s+ge\w+", cellrow)
        if auxes: r["aux"] = sorted(set(auxes))
    res.append({k: v for k, v in r.items() if v})
    return res


FORM_TPL = {
    "1ps": "p1", "2ps": "p23", "tps": "p123", "ovt-enk": "ps", "ovt-mv": "ppl", "volt-d": "pp", "ott-mv": "pl",
    "1ps-bijz": "p1sub", "2ps-bijz": "p23sub", "tps-bijz": "p123sub", "ovt-enk-bijz": "pssub", "ovt-mv-bijz": "pplsub",
    "noun-pl": "npl", "noun-dim": "dim", "noun-dim-pl": "dimpl", "nl-adjc-form": "adj", "onv-d": "prp",
    "1ps-ij": "p1", "2ps-ij": "p23",
}


def forms_of(title, x):
    res = []
    for name, code in FORM_TPL.items():
        for pos, named, _ in template_args(x, name):
            if not pos or not pos[0]: continue
            lemma = plain(pos[0])
            c = code
            if name == "nl-adjc-form":
                c = "adj:" + (pos[1] if len(pos) > 1 else "") + ":" + (pos[2] if len(pos) > 2 else "")
            if name in ("1ps",) and named.get("derde"): c = "p1|p3"
            res.append([lemma, c])
    return res


def main():
    src, out = sys.argv[1], sys.argv[2]
    nouns, verbs, adjs, stams, forms = {}, {}, {}, {}, collections.defaultdict(list)
    for line in gzip.open(src + "/nld.jsonl.gz", "rt", encoding="utf-8"):
        d = json.loads(line)
        t, x = d["t"], d["x"]
        if "{{-noun-|nld}}" in x:
            n = nouns_of(t, x)
            if n: nouns[t] = n
        if "{{adjcomp" in x:
            a = adj_of(t, x)
            if a: adjs[t] = a
        if "{{-nlstam-" in x:
            s = stam_of(t, x)
            if s:
                if "{{wederk|nld}}" in x or "{{refl|nld}}" in x: s[0]["refl"] = 1
                if "{{modl|nld}}" in x: s[0]["modl"] = 1
                stams[t] = s
        if "|0}}" in x:
            for f in forms_of(t, x):
                if f not in forms[t]: forms[t].append(f)
    for line in gzip.open(src + "/vervoeging.jsonl.gz", "rt", encoding="utf-8"):
        d = json.loads(line)
        v = verb_tables(d["t"], d["x"])
        if v:
            verbs[d["t"].rsplit("/", 1)[0]] = v
    data = {"nouns": nouns, "verbs": verbs, "stams": stams, "adjs": adjs, "forms": forms}
    with gzip.open(out, "wt", encoding="utf-8") as fo:
        json.dump(data, fo, ensure_ascii=False, separators=(",", ":"))
    print({k: len(v) for k, v in data.items()})


if __name__ == "__main__":
    main()
