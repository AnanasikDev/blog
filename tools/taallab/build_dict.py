"""Build Taallab's dictionary files from open data.

Inputs (download them yourself; see tools/taallab/README.md):
  --wikt    Dutch entries from the wiktextract dump of English Wiktionary (jsonl.gz, lang_code nl only)
  --en2nl   English entries' Dutch translations (jsonl.gz, made by split_wiktextract.py)
  --freq    FrequencyWords nl_50k.txt (OpenSubtitles 2018 counts)
  --tatoeba folder with nld_sentences_detailed.tsv, nld-eng_links.tsv, eng_sentences.tsv,
            user_languages.csv, sentences_with_audio.csv
Output: static/taallab/dict/ (meta.json, core.json, e/*.json, f/*.json, en/*.json)

Run with: python -I tools/taallab/build_dict.py --wikt ... --out static/taallab/dict
"""
import argparse, collections, csv, gzip, json, math, os, re, shutil, sys, time, unicodedata

csv.field_size_limit(10_000_000)

# ---- helpers ------------------------------------------------------------------------------------

def fold(s):
    s = unicodedata.normalize("NFD", s.lower())
    return "".join(c for c in s if unicodedata.category(c) != "Mn")

# Windows cannot have files named con, prn, aux, nul (any extension): those shards get a "_" (dict.js does the same).
RESERVED = {"con", "prn", "aux", "nul"}

def file_name(key):
    return (key + "_" if key in RESERVED else key) + ".json"

def shard_key(word, n):
    f = re.sub(r"[^a-z]", "", fold(word))
    k = f[:n]
    return k if len(k) == n else (k + "_" * (n - len(k)) if k else "_")

WORD_RE = re.compile(r"(?<![\w])['\u2019][stnk](?!\w)|[\w]+(?:['\u2019-][\w]+)*", re.U)

def words(text):
    return [m.group(0) for m in WORD_RE.finditer(text)]

SKIP_POS = {"name", "character", "punct", "symbol", "suffix", "prefix", "interfix", "circumfix", "circumpos"}
BAD_FORM_TAGS = {"table-tags", "inflection-template", "class", "archaic", "majestic", "subjunctive", "obsolete",
                 "dated", "rare", "romanization", "Flanders", "colloquial", "gerund", "partitive", "main-clause",
                 "formal", "Belgium", "nonstandard", "misspelling"}
SENSE_LABELS = {"informal": "inf.", "colloquial": "coll.", "slang": "slang", "vulgar": "vulg.", "derogatory": "derog.",
                "Belgium": "BE", "Flanders": "BE", "Netherlands": "NL", "formal": "form.", "dated": "dated",
                "archaic": "arch.", "figuratively": "fig.", "humorous": "hum."}

# Verbs that take both hebben and zijn (meaning decides). Wiktionary has no value for "both";
# this list is ours. The app shows it as "is/heeft" with a short reason.
BOTH_AUX = {
    "vergeten": "is vergeten (iets uit je hoofd) / heeft vergeten (iets niet gedaan, of: niet meegenomen)",
    "lopen": "is gelopen (naar een plek) / heeft gelopen (de activiteit)",
    "fietsen": "is gefietst (naar een plek) / heeft gefietst (de activiteit)",
    "rijden": "is gereden (naar een plek) / heeft gereden (de activiteit)",
    "zwemmen": "is gezwommen (naar een plek) / heeft gezwommen (de activiteit)",
    "rennen": "is gerend (naar een plek) / heeft gerend (de activiteit)",
    "wandelen": "is gewandeld (naar een plek) / heeft gewandeld (de activiteit)",
    "vliegen": "is gevlogen (naar een plek) / heeft gevlogen (de activiteit)",
    "varen": "is gevaren (naar een plek) / heeft gevaren (de activiteit)",
    "springen": "is gesprongen (ergens heen) / heeft gesprongen (de activiteit)",
    "klimmen": "is geklommen (ergens heen) / heeft geklommen (de activiteit)",
    "roeien": "is geroeid (naar een plek) / heeft geroeid (de activiteit)",
    "zeilen": "is gezeild (naar een plek) / heeft gezeild (de activiteit)",
    "schaatsen": "is geschaatst (naar een plek) / heeft geschaatst (de activiteit)",
    "kruipen": "is gekropen (ergens heen) / heeft gekropen (de activiteit)",
    "veranderen": "is veranderd (zelf anders geworden) / heeft veranderd (iets anders gemaakt)",
    "stoppen": "is gestopt (opgehouden) / heeft gestopt (iets stilgezet, of: iets ergens in gedaan)",
    "verhuizen": "is verhuisd (zelf) / heeft verhuisd (spullen)",
    "trouwen": "is getrouwd (met iemand) / heeft getrouwd (een stel getrouwd, als ambtenaar)",
    "breken": "is gebroken (vanzelf) / heeft gebroken (iets kapotgemaakt)",
    "smelten": "is gesmolten (vanzelf) / heeft gesmolten (iets laten smelten)",
    "verbeteren": "is verbeterd (beter geworden) / heeft verbeterd (iets beter gemaakt)",
    "genezen": "is genezen (beter geworden) / heeft genezen (iemand beter gemaakt)",
    "draaien": "is gedraaid (van richting) / heeft gedraaid (aan iets)",
    "keren": "is gekeerd (teruggegaan) / heeft gekeerd (iets omgedraaid)",
    "groeien": "is gegroeid (meestal)",
    "volgen": "is gevolgd (achter iemand aan) / heeft gevolgd (een cursus, het nieuws)",
    "vertrekken": "is vertrokken",
    "oversteken": "is overgestoken / heeft overgestoken (de straat)",
}

def clean_gloss(g):
    g = re.sub(r"\s+", " ", g).strip().rstrip(":").strip()
    return g

def best_ipa(sounds):
    ipa = None
    for s in sounds or []:
        if "ipa" in s:
            tags = s.get("tags") or []
            if not tags:
                return s["ipa"]
            if "Netherlands" in tags and ipa is None:
                ipa = s["ipa"]
    if ipa: return ipa
    for s in sounds or []:
        if "ipa" in s: return s["ipa"]
    return None

def audio_paths(sounds):
    out = []
    for s in sounds or []:
        u = s.get("ogg_url") or ""
        m = re.search(r"/wikipedia/commons/(.+\.ogg)$", u)
        if m:
            tags = s.get("tags") or []
            p = m.group(1)
            if "Belgium" in tags: p = "BE|" + p
            out.append(p)
    # Netherlands first
    out.sort(key=lambda p: p.startswith("BE|"))
    return out[:2]

def article_from_gender(g):
    if not g: return None
    g = re.sub(r"<[^>]*>", "", g)
    parts = set(re.split(r"[,\s]+", g.strip()))
    parts.discard("")
    if parts & {"?"}: return None
    de = bool(parts & {"m", "f", "c", "mf", "mfbysense", "p"})
    het = "n" in parts
    if de and het: return "de/het"
    if het: return "het"
    if de: return "de"
    return None

def form_code(tags):
    t = set(tags)
    if "participle" in t and "past" in t: return "pp"
    if "participle" in t and "present" in t: return "prp"
    if "imperative" in t: return "imp"
    if "infinitive" in t: return "inf"
    if "past" in t and "plural" in t: return "pastPl"
    if "past" in t: return "past"
    if "present" in t and "third-person" in t: return "pres3"
    if "present" in t and "second-person" in t: return "pres2"
    if "present" in t and "first-person" in t: return "pres1"
    if "present" in t and "plural" in t: return "presPl"
    if "diminutive" in t and "plural" in t: return "dimPl"
    if "diminutive" in t: return "dim"
    if "plural" in t and ("definite" in t or "indefinite" in t): return "adjE"
    if "comparative" in t and ("definite" in t or "indefinite" in t or "plural" in t): return "compE"
    if "superlative" in t and ("definite" in t or "indefinite" in t or "plural" in t): return "supE"
    if "comparative" in t: return "comp"
    if "superlative" in t: return "sup"
    if "definite" in t or ("indefinite" in t and "singular" in t and "neuter" not in t): return "adjE"
    if "plural" in t: return "pl"
    if "alternative" in t: return "alt"
    return "form"

# Subtitles love crime; a starter list for daily life does not need these first.
STARTER_SKIP = {"vermoorden", "doden", "dood", "moord", "moordenaar", "pistool", "wapen", "schieten", "god", "hel", "verdomd", "neuken", "lijk", "wijten", "gelden", "danken", "sterven", "redden"}

def rude(es):
    return any(g.startswith(("(vulg", "(derog", "(slang")) or "(vulg" in g or "derog" in g for e in es for g in e.get("g", [])[:2])

# ---- main ---------------------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wikt", required=True)
    ap.add_argument("--en2nl", required=True)
    ap.add_argument("--freq", required=True)
    ap.add_argument("--tatoeba", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--shard-bytes", type=int, default=90_000)
    a = ap.parse_args()
    t0 = time.time()

    # -- 1. Wiktionary entries
    entries = collections.defaultdict(list)    # lemma -> [entry]
    forms = collections.defaultdict(set)       # form (lowercase) -> {(lemma, code)}
    sep_verbs = {}                             # lemma -> particle
    raw_examples = collections.defaultdict(list)
    n = 0
    with gzip.open(a.wikt, "rt", encoding="utf-8") as fi:
        for line in fi:
            d = json.loads(line)
            if d.get("lang_code") != "nl": continue
            pos = d.get("pos")
            if pos in SKIP_POS: continue
            word = d["word"]
            senses = d.get("senses") or []
            form_of = [s for s in senses if s.get("form_of") or "form-of" in (s.get("tags") or [])]
            if senses and len(form_of) == len(senses):
                for s in form_of:
                    for fo in s.get("form_of") or []:
                        lemma = fo.get("word")
                        if lemma and lemma != word:
                            forms[word.lower()].add((lemma, form_code(s.get("tags") or [])))
                continue
            n += 1
            e = {"w": word, "p": pos}
            gl = []
            for s in senses:
                if s.get("form_of"): continue
                gs = [clean_gloss(x) for x in (s.get("glosses") or []) if x]
                if not gs: continue
                tags = s.get("tags") or []
                if {"archaic", "obsolete"} & set(tags) and gl: continue
                label = ", ".join(sorted({SENSE_LABELS[t] for t in tags if t in SENSE_LABELS}))
                g = gs[-1][:110]
                if label: g = f"({label}) {g}"
                if g not in gl: gl.append(g)
                for ex in s.get("examples") or []:
                    tx, tr = ex.get("text"), ex.get("translation") or ex.get("english")
                    if tx and tr and ex.get("type", "example") == "example" and 3 <= len(words(tx)) <= 14:
                        raw_examples[word].append((tx.strip(), tr.strip()))
            if not gl: continue
            e["g"] = gl[:6]
            ipa = best_ipa(d.get("sounds"))
            if ipa: e["ipa"] = ipa
            au = audio_paths(d.get("sounds"))
            if au: e["au"] = au
            hy = d.get("hyphenations") or []
            if hy and hy[0].get("parts") and len(hy[0]["parts"]) > 1: e["hy"] = "-".join(hy[0]["parts"])

            heads = d.get("head_templates") or []
            infl = d.get("inflection_templates") or []
            fl = [{"form": f["form"], "tags": f.get("tags") or []} for f in (d.get("forms") or []) if f.get("form") and not (set(f.get("tags") or []) & BAD_FORM_TAGS)]

            if pos == "noun":
                for h in heads:
                    if h["name"] in ("nl-noun", "nl-noun-adj"):
                        art = article_from_gender(h["args"].get("1"))
                        g2 = article_from_gender(h["args"].get("g2"))
                        if art and g2 and g2 != art: art = "de/het"
                        if art: e["a"] = art
                        if (h["args"].get("1") or "").strip() == "p": e["po"] = 1  # plural only
                    elif h["name"].startswith("nl-noun-dim"):
                        e["a"] = "het"; e["di"] = 1
                pl = [f["form"] for f in fl if "plural" in f["tags"] and "diminutive" not in f["tags"]]
                dim = [f["form"] for f in fl if "diminutive" in f["tags"] and "plural" not in f["tags"]]
                if pl: e["pl"] = list(dict.fromkeys(pl))[:3]
                if dim: e["dim"] = list(dict.fromkeys(dim))[:2]
                for f in pl: forms[f.lower()].add((word, "pl"))
                for f in dim: forms[f.lower()].add((word, "dim"))
            elif pos == "verb":
                v = {}
                for t in infl:
                    if t["name"].startswith("nl-conj"):
                        v["t"] = "wk" if t["name"] == "nl-conj-wk" else "st" if t["name"] == "nl-conj-st" else "irr"
                        args = t["args"]
                        if args.get("sep"): v["sep"] = args["sep"]; sep_verbs[word] = args["sep"]
                        aux = args.get("aux")
                        if word in BOTH_AUX: v["aux"] = "hz"; v["auxN"] = BOTH_AUX[word]
                        elif aux == "zijn": v["aux"] = "z"
                        elif aux == "hebben": v["aux"] = "h"
                        else: v["aux"] = "h"; v["auxD"] = 1   # template default: not checked by a person
                        break
                if v:
                    by = collections.defaultdict(list)
                    for f in d.get("forms") or []:
                        tags = set(f.get("tags") or [])
                        if not f.get("form") or tags & (BAD_FORM_TAGS - {"main-clause"}): continue
                        by[form_code(tags) + ("M" if "main-clause" in tags else "")].append(f["form"])
                    def first(*codes):
                        for c in codes:
                            if by.get(c): return by[c][0]
                        return None
                    sep = v.get("sep")
                    v["p1"] = first("pres1M", "pres1") if sep else first("pres1")
                    v["p3"] = first("pres3M", "pres3") if sep else first("pres3")
                    pst = (by.get("pastM") or by.get("past") or []) if sep else by.get("past") or []
                    ppl = (by.get("pastPlM") or by.get("pastPl") or []) if sep else by.get("pastPl") or []
                    if pst: v["ps"] = pst[0]
                    if ppl: v["pp_"] = ppl[0]
                    pp = by.get("pp") or by.get("ppM") or []
                    if pp: v["pp"] = pp[0]
                    v = {k: x for k, x in v.items() if x}
                    if "pp_" in v: v["pl"] = v.pop("pp_")
                    e["v"] = v
                    for f in d.get("forms") or []:
                        tags = set(f.get("tags") or [])
                        fw = f.get("form") or ""
                        if not fw or " " in fw or tags & (BAD_FORM_TAGS - {"main-clause"}) or fw == word: continue
                        forms[fw.lower()].add((word, form_code(tags)))
            elif pos == "adj":
                comp = [f["form"] for f in fl if f["tags"] == ["comparative"]]
                sup = [f["form"] for f in fl if f["tags"] == ["superlative"]]
                if comp or sup: e["c"] = [comp[0] if comp else None, sup[0] if sup else None]
                for f in fl:
                    fw = f["form"]
                    if " " in fw or fw == word or fw == "-": continue
                    forms[fw.lower()].add((word, form_code(f["tags"])))
            else:
                for f in fl:
                    if "alternative" in f["tags"] and f["form"] != word:
                        forms[f["form"].lower()].add((word, "alt"))

            syn = [x["word"] for x in (d.get("synonyms") or []) if x.get("word")][:6]
            ant = [x["word"] for x in (d.get("antonyms") or []) if x.get("word")][:4]
            der = [x["word"] for x in (d.get("derived") or []) if x.get("word") and " " not in x["word"]][:16]
            if syn: e["syn"] = syn
            if ant: e["ant"] = ant
            if der: e["der"] = der
            entries[word].append(e)
    print(f"wiktionary: {n} lemma entries, {len(entries)} words, {len(forms)} forms, {time.time()-t0:.0f}s", flush=True)

    # merge entries with the same word and pos (different etymologies): keep separate, they differ in meaning
    lemma_set = set(entries)
    for f in list(forms):
        forms[f] = {(l, c) for (l, c) in forms[f] if l in lemma_set}
        if not forms[f]: del forms[f]

    # -- 2. frequency
    counts = {}
    with open(a.freq, encoding="utf-8") as fi:
        for i, line in enumerate(fi):
            p = line.split()
            if len(p) == 2: counts[p[0]] = int(p[1])
    # A form can belong to several lemmas ("was": zijn, wassen, de was). Share its count in proportion to
    # how often each lemma occurs through its other forms, a few rounds (so "niet" does not make "nieten" common).
    cands = {}
    for w in counts:
        lems = set()
        if w in lemma_set: lems.add(w)
        for (l, _) in forms.get(w, ()): lems.add(l)
        if not lems and w.capitalize() in lemma_set: lems.add(w.capitalize())
        if lems: cands[w] = sorted(lems)
    weight = {w: {l: 1 / len(ls) for l in ls} for w, ls in cands.items()}
    CLOSED = {"pron", "det", "article", "conj", "prep", "adv", "intj", "num", "particle", "contraction"}
    closed = {w for w in cands if w in lemma_set and any(e["p"] in CLOSED for e in entries[w])}
    for _ in range(6):
        lemma_count = collections.Counter()
        for w, ws in weight.items():
            for l, x in ws.items(): lemma_count[l] += counts[w] * x
        for w, ls in cands.items():
            if w in closed and len(ls) > 1:
                # a closed-class word keeps its own count unless a rival lemma is more common through its other forms
                rival = max(lemma_count[l] - counts[w] * weight[w].get(l, 0) for l in ls if l != w)
                if rival < counts[w]:
                    weight[w] = {l: (1.0 if l == w else 0.0) for l in ls}
                    continue
            tot = sum(lemma_count[l] for l in ls) or 1
            weight[w] = {l: lemma_count[l] / tot for l in ls}
    rank = {l: i + 1 for i, (l, _) in enumerate(lemma_count.most_common())}
    form_rank = {w: i + 1 for i, (w, _) in enumerate(sorted(counts.items(), key=lambda x: -x[1]))}
    for w, es in entries.items():
        if w in rank:
            for e in es: e["fr"] = rank[w]
    print(f"frequency: {len(rank)} lemmas ranked", flush=True)

    # -- 3. Tatoeba sentences: native owners, with an English translation, short
    tdir = a.tatoeba
    level = {}
    with open(os.path.join(tdir, "user_languages.csv"), encoding="utf-8") as fi:
        for row in csv.reader(fi, delimiter="\t", quoting=csv.QUOTE_NONE):
            if len(row) >= 3 and row[0] == "nld": level[row[2]] = row[1]
    nl_sent = {}
    with open(os.path.join(tdir, "nld_sentences_detailed.tsv"), encoding="utf-8") as fi:
        for row in csv.reader(fi, delimiter="\t", quoting=csv.QUOTE_NONE):
            if len(row) >= 4 and level.get(row[3]) == "5":
                nl_sent[row[0]] = (row[2], row[3])
    links = collections.defaultdict(list)
    with open(os.path.join(tdir, "nld-eng_links.tsv"), encoding="utf-8") as fi:
        for row in csv.reader(fi, delimiter="\t"):
            if row[0] in nl_sent: links[row[1]].append(row[0])
    eng = {}
    with open(os.path.join(tdir, "eng_sentences.tsv"), encoding="utf-8") as fi:
        for row in csv.reader(fi, delimiter="\t", quoting=csv.QUOTE_NONE):
            if row[0] in links: eng[row[0]] = row[2]
    trans = {}
    for eid, nids in links.items():
        if eid in eng:
            for nid in nids:
                if nid not in trans or len(eng[eid]) < len(trans[nid]): trans[nid] = eng[eid]
    audio = {}
    with open(os.path.join(tdir, "sentences_with_audio.csv"), encoding="utf-8") as fi:
        for row in csv.reader(fi, delimiter="\t", quoting=csv.QUOTE_NONE):
            if row[0] in nl_sent and len(row) >= 4 and row[3] in ("CC BY-NC 4.0", "CC BY 4.0", "CC BY-SA 4.0", "CC0 1.0"):
                audio[row[0]] = (row[1], row[2], row[3])
    print(f"tatoeba: {len(nl_sent)} native sentences, {len(trans)} with English, {len(audio)} with free audio", flush=True)

    # sentence index by lemma
    by_lemma = collections.defaultdict(list)
    users = {}
    for sid, (text, user) in nl_sent.items():
        if sid not in trans: continue
        ws = words(text)
        if not (3 <= len(ws) <= 12) or len(text) > 90: continue
        lems = set()
        ranks = []
        for w in ws:
            lw = w.lower()
            ranks.append(form_rank.get(lw, 60000))
            if lw in lemma_set: lems.add(lw)
            for (l, _) in forms.get(lw, ()): lems.add(l)
        if not ranks: continue
        # everyday-ness: mean log rank of the words; short and common sentences win; audio is a bonus
        score = sum(math.log(r) for r in ranks) / len(ranks) + 0.08 * len(ws) - (0.6 if sid in audio else 0)
        for l in lems:
            by_lemma[l].append((score, sid))
    # each sentence: [dutch, english, tatoeba id, author index, audio id or 0]
    tat_used = set()
    def sent(sid):
        text, user = nl_sent[sid]
        users.setdefault(user, len(users))
        s = [text, trans[sid], int(sid), users[user]]
        if sid in audio: s.append(int(audio[sid][0]))
        return s
    for l, lst in by_lemma.items():
        if l not in entries: continue
        lst.sort()
        picked = [sid for _, sid in lst[:5]]
        tat_used.update(picked)
        entries[l][0]["tx"] = [sent(sid) for sid in picked]
    sentences = tat_used
    print(f"tatoeba: {len(sentences)} sentences used for {len(by_lemma)} lemmas", flush=True)

    # wiktionary examples (after Tatoeba so we can skip duplicates)
    for w, exs in raw_examples.items():
        if w in entries:
            seen = set()
            out = []
            for tx, tr in sorted(exs, key=lambda x: len(x[0])):
                if tx in seen: continue
                seen.add(tx); out.append([tx, tr])
                if len(out) >= 3: break
            entries[w][0]["x"] = out

    # all forms of each lemma (for finding the word in a sentence and for checking answers)
    by_lemma_forms = collections.defaultdict(dict)
    for f, s in forms.items():
        for (l, c) in s:
            by_lemma_forms[l].setdefault(f, c)
    for l, fm in by_lemma_forms.items():
        if l in entries:
            entries[l][0]["fm"] = "|".join(f"{f}:{c}" for f, c in sorted(fm.items()))

    # -- 4. write shards
    out = a.out
    if os.path.isdir(out): shutil.rmtree(out)
    for sub in ("e", "f", "en"): os.makedirs(os.path.join(out, sub))

    def write_sharded(sub, data, size_of):
        groups = collections.defaultdict(dict)
        for k, v in data.items(): groups[shard_key(k, 2)][k] = v
        final = {}
        for g, items in groups.items():
            total = sum(size_of(k, v) for k, v in items.items())
            if total > a.shard_bytes and not g.endswith("_"):
                sub3 = collections.defaultdict(dict)
                for k, v in items.items(): sub3[shard_key(k, 3)][k] = v
                for g3, it3 in sub3.items(): final[g3] = it3
            else:
                final[g] = items
        for key, items in final.items():
            with open(os.path.join(out, sub, file_name(key)), "w", encoding="utf-8") as fo:
                json.dump(items, fo, ensure_ascii=False, separators=(",", ":"))
        return sorted(final)

    jsz = lambda k, v: len(k) + len(json.dumps(v, ensure_ascii=False, separators=(",", ":")))
    e_keys = write_sharded("e", entries, jsz)
    f_data = {f: sorted([[l, c] for (l, c) in s], key=lambda x: rank.get(x[0], 10**7)) for f, s in forms.items()}
    f_keys = write_sharded("f", f_data, jsz)

    # -- 5. English -> Dutch
    en = collections.defaultdict(dict)  # english -> {dutch: sense}
    with gzip.open(a.en2nl, "rt", encoding="utf-8") as fi:
        for line in fi:
            d = json.loads(line)
            ew = d["w"].lower()
            for t in d["t"]:
                nw = t["word"]
                base = nw[4:] if nw.startswith(("de ", "het ")) and nw.split(" ", 1)[1] in lemma_set else nw
                if base not in lemma_set: continue
                en[ew].setdefault(base, (t.get("sense") or "")[:60])
    for w, es in entries.items():
        for e in es:
            for g in e.get("g", [])[:3]:
                g = re.sub(r"\([^)]*\)", "", g)
                for part in re.split(r"[;,]", g):
                    p = part.strip().lower()
                    if p.startswith("to "): p = p[3:]
                    if p.startswith(("a ", "an ", "the ")): p = p.split(" ", 1)[1]
                    if 1 < len(p) <= 30 and len(p.split()) <= 3:
                        en[p].setdefault(w, "")
    en_data = {}
    for ew, d in en.items():
        lst = sorted(d.items(), key=lambda x: rank.get(x[0], 10**7))[:10]
        en_data[ew] = [[nw, s] if s else nw for nw, s in lst]
    en_keys = write_sharded("en", en_data, jsz)

    # -- 6. core: the most frequent forms with their likely lemma, part of speech and article
    core = {}
    for w, _ in sorted(counts.items(), key=lambda x: -x[1]):
        if len(core) >= 20000: break
        an = []
        share = weight.get(w, {})
        if w in lemma_set:
            for e in entries[w][:2]: an.append((share.get(w, 0), w, e["p"], e.get("a", "")))
        for (l, c) in forms.get(w, ()):
            e0 = entries[l][0]
            an.append((share.get(l, 0), l, e0["p"] + ":" + c, e0.get("a", "") if c == "dim" else ("" if c in ("pl", "dimPl") else e0.get("a", ""))))
        an.sort(key=lambda x: -x[0])
        seen = set(); parts = []
        for (_, l, p, art) in an:
            if (l, p) in seen: continue
            seen.add((l, p)); parts.append(f"{l}:{p}:{art}")
        if parts:
            core[w] = "|".join(parts[:3])
    with open(os.path.join(out, "core.json"), "w", encoding="utf-8") as fo:
        json.dump(core, fo, ensure_ascii=False, separators=(",", ":"))

    # -- 7. starter list: frequent content words with articles/forms, for visitors with an empty bank
    starter = []
    for l, _ in lemma_count.most_common(6000):
        if l not in entries: continue
        e = entries[l][0]
        if e["p"] not in ("noun", "verb", "adj"): continue
        if e["p"] == "noun" and not e.get("a"): continue
        if e["p"] == "verb" and not e.get("v", {}).get("pp"): continue
        if len(l) < 3 or l[0].isupper() or l in STARTER_SKIP: continue
        if weight.get(l, {}).get(l, 0) < 0.5: continue  # the spelling is mostly another word's form (weet → weten)
        if rude(entries[l]): continue
        starter.append(l)
        if len(starter) >= 600: break

    # frequent nouns with a single article, for de/het rounds (balanced in the app)
    nouns = []
    for l, _ in lemma_count.most_common(20000):
        if l not in entries or len(l) < 3 or l[0].isupper() or l in STARTER_SKIP: continue
        e = next((x for x in entries[l] if x["p"] == "noun"), None)
        if not e or e.get("a") not in ("de", "het") or e.get("di") or e.get("po"): continue
        if any(x["p"] not in ("noun",) for x in entries[l]): continue  # "voor", "goed", "leven": not mainly nouns
        if rude(entries[l]): continue
        if weight.get(l, {}).get(l, 0) < 0.5: continue
        nouns.append([l, e["a"], (e.get("pl") or [""])[0]])
        if len(nouns) >= 1500: break

    meta = {
        "version": time.strftime("%Y-%m-%d"),
        "counts": {"lemmas": len(entries), "forms": len(forms), "sentences": len(sentences), "core": len(core)},
        "shards": {"e": e_keys, "f": f_keys, "en": en_keys},
        "tatoebaUsers": [u for u, _ in sorted(users.items(), key=lambda x: x[1])],
        "starter": starter,
        "nouns": nouns,
        "sources": [
            {"name": "Wiktionary (English edition), via wiktextract / kaikki.org", "license": "CC BY-SA 4.0",
             "url": "https://en.wiktionary.org/", "what": "entries, glosses, articles, forms, IPA, audio links"},
            {"name": "Tatoeba", "license": "CC BY 2.0 FR (sentences), CC BY-NC 4.0 (audio)",
             "url": "https://tatoeba.org/", "what": "example sentences with translations; recordings"},
            {"name": "FrequencyWords (OpenSubtitles 2018) by Hermit Dave", "license": "CC BY-SA 4.0",
             "url": "https://github.com/hermitdave/FrequencyWords", "what": "word frequency"},
        ],
    }
    with open(os.path.join(out, "meta.json"), "w", encoding="utf-8") as fo:
        json.dump(meta, fo, ensure_ascii=False, separators=(",", ":"))

    total = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(out) for f in fs)
    print(f"written: e {len(e_keys)}, f {len(f_keys)}, en {len(en_keys)} shards; {total/1e6:.1f} MB; {time.time()-t0:.0f}s")

if __name__ == "__main__":
    main()
