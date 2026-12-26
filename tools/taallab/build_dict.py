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

# ---- reference data transcribed from the ANS (e-ans.ivdnt.org), with the section it comes from -----------

ANS = "https://e-ans.ivdnt.org/topics/pid/"

# Verbs that take hebben or zijn depending on use. Only verbs the ANS names, with its own explanation.
ANS_BOTH_AUX = {}
for _v in ("dalen dansen glijden hinkelen huppelen klimmen kruipen lopen reizen rennen rijden rollen schrijden springen "
           "stappen stijgen stromen strompelen varen vliegen wandelen zeilen").split():
    ANS_BOTH_AUX[_v] = ("Beweging: is als het gaat om de verandering van plaats (Ik ben in een uur naar de stad gelopen), "
                        "heeft als de activiteit zelf centraal staat (Ik heb in de stad gelopen).", "ans02030208040302lingtopic", "2.3.2.8.iv.c.2")
for _v in "bedaren eindigen genezen minderen smelten stoppen trouwen veranderen verbranden vermeerderen verminderen verteren".split():
    ANS_BOTH_AUX[_v] = ("Met een lijdend voorwerp: heeft (De dokter heeft hem genezen). Zonder: is (Hij is genezen).",
                        "ans02030208040301lingtopic", "2.3.2.8.iv.c.1")
ANS_BOTH_AUX["vergeten"] = ("is vergeten = uit het geheugen kwijt (Hij is de naam van die beroemde taalkundige vergeten). "
                            "heeft vergeten = niet aan gedacht; daar komt ook is voor, vooral in gesproken taal (Ik heb/ben mijn paraplu vergeten).", "ans02030208040402lingtopic", "2.3.2.8.iv.d.2")
ANS_BOTH_AUX["verliezen"] = ("Meestal heeft (Waar heb je je horloge verloren?). Ook is, vooral in gesproken taal. "
                             "Altijd: uit het oog verloren met is.", "ans02030208040403lingtopic", "2.3.2.8.iv.d.3")
ANS_BOTH_AUX["volgen"] = ("Achter iemand aan: is of heeft (Ik ben hem tot de voordeur van zijn huis gevolgd). Luisteren naar / nadoen: altijd heeft "
                          "(Ik heb het nieuws de laatste tijd slecht gevolgd).", "ans02030208040404lingtopic", "2.3.2.8.iv.d.4")
ANS_BOTH_AUX["oversteken"] = ("Meestal is (Het kind was plotseling de weg overgestoken); heeft is niet uitgesloten.", "ans020302080402lingtopic", "2.3.2.8.iv.b")
ANS_BOTH_AUX["ophouden"] = ("Meestal is, ook nogal eens heeft (Het was/had eindelijk opgehouden met regenen).", "ans020302080401lingtopic", "2.3.2.8.iv.a")
# verbs the ANS says take only zijn although a learner might expect hebben
ANS_ZIJN_ONLY = {v: ("ans020302080402lingtopic", "2.3.2.8.iv.b") for v in ("beginnen", "kwijtraken", "naderen", "tegenkomen")}

# Verbs the ANS names in its lists of verbs with zijn (2.3.2.8.iv.a) or hebben (2.3.2.8.iv.b, iv.e).
ANS_AUX = {}
for _v in ("aankomen bevriezen gaan groeien komen ontsnappen opstaan rijzen schrikken sterven stijgen stikken vallen verdorren "
           "vergrijzen verouderen verschijnen verstommen vertrekken vluchten worden blijken blijven gebeuren geschieden lukken "
           "gelukken mislukken slagen zijn").split():
    ANS_AUX[_v] = ("z", "ans020302080401lingtopic", "2.3.2.8.iv.a")
for _v in ("aaien aanvaarden achten achtervolgen afbeelden bedanken bedoelen begeren begrijpen bekleden beleven besluipen besparen "
           "besteden betimmeren denken drukken haten hebben horen keuren maken ruiken sturen willen aarzelen ademen babbelen geuren "
           "gloeien hangen klinken leven lichten liggen piepen schijnen slapen smaken staan turen waaien zitten zweven eten roken").split():
    ANS_AUX[_v] = ("h", "ans020302080402lingtopic", "2.3.2.8.iv.b")
for _v in "durven kunnen moeten hoeven mogen proberen trachten weten".split():
    ANS_AUX[_v] = ("h", "ans020302080405lingtopic", "2.3.2.8.iv.e")

# Present and past of the six verbs the ANS lists as irregular-b (2.3.6), with its usage notes. A third source next to
# the two Wiktionaries. note: (form, Dutch note) pairs shown when that form is given or accepted.
ANS_IRR = {
    "hebben": {"sec": ("ans02030601lingtopic", "2.3.6.1"), "ik": ["heb"], "jij": ["hebt"], "jijInv": ["heb"], "u": ["hebt", "heeft"],
               "hij": ["heeft"], "pl": ["hebben"], "ps": ["had"], "ppl": ["hadden"], "pp": ["gehad"],
               "note": {"u:heeft": "u heeft is iets formeler dan u hebt.", "jullie:hebt": "jullie hebt: weinig gebruikelijk."}},
    "kunnen": {"sec": ("ans02030602lingtopic", "2.3.6.2"), "ik": ["kan"], "jij": ["kunt", "kan"], "jijInv": ["kun"], "u": ["kunt", "kan"],
               "hij": ["kan"], "pl": ["kunnen"], "ps": ["kon"], "ppl": ["konden"], "pp": ["gekund"],
               "note": {"jij:kan": "je kan geldt in Nederland doorgaans als informeel (in België niet).",
                        "u:kan": "u kan geldt in Nederland als informeel (in België niet).", "jullie:kunt": "jullie kunt: weinig gebruikelijk."}},
    "mogen": {"sec": ("ans02030603lingtopic", "2.3.6.3"), "ik": ["mag"], "jij": ["mag"], "jijInv": ["mag"], "u": ["mag"],
              "hij": ["mag"], "pl": ["mogen"], "ps": ["mocht"], "ppl": ["mochten"], "pp": ["gemogen"],
              "note": {"pp:gemoogd": "gemoogd en gemocht: weinig gebruikelijk.", "pp:gemocht": "gemoogd en gemocht: weinig gebruikelijk."}},
    "willen": {"sec": ("ans02030604lingtopic", "2.3.6.4"), "ik": ["wil"], "jij": ["wilt", "wil"], "jijInv": ["wil"], "u": ["wilt", "wil"],
               "hij": ["wil"], "pl": ["willen"], "ps": ["wilde", "wou"], "ppl": ["wilden"], "pp": ["gewild"],
               "note": {"jij:wil": "je wil geldt in Nederland doorgaans als informeel (in België niet).",
                        "u:wil": "u wil geldt in Nederland als informeel (in België niet).", "jullie:wilt": "jullie wilt: weinig gebruikelijk."}},
    "zijn": {"sec": ("ans02030605lingtopic", "2.3.6.5"), "ik": ["ben"], "jij": ["bent"], "jijInv": ["ben"], "u": ["bent"],
             "hij": ["is"], "pl": ["zijn"], "ps": ["was"], "ppl": ["waren"], "pp": ["geweest"],
             "note": {"u:is": "u is: weinig gebruikelijk.", "jullie:bent": "jullie bent: weinig gebruikelijk."}},
    "zullen": {"sec": ("ans02030606lingtopic", "2.3.6.6"), "ik": ["zal"], "jij": ["zult", "zal"], "jijInv": ["zul"], "u": ["zult", "zal"],
               "hij": ["zal"], "pl": ["zullen"], "ps": ["zou"], "ppl": ["zouden"],
               "note": {"jij:zal": "je zal geldt in Nederland als informeel (in België niet).",
                        "u:zal": "u zal geldt in Nederland als informeel (in België niet).", "jullie:zult": "jullie zult: weinig gebruikelijk."}},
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

# ---- second source (Dutch Wiktionary), third source for a few verbs (ANS), spelling (OpenTaal) ----------------

SKIP_EN_TAGS = {"archaic", "obsolete", "Flanders", "colloquial", "majestic", "subjunctive", "dated", "rare", "nonstandard",
                "misspelling", "alternative", "table-tags", "inflection-template", "class", "gerund", "imperative", "Belgium"}


def en_paradigm(forms):
    """English Wiktionary verb forms -> {cell: [forms]}. Cells: ik jij2 u hij pl ps ppl pp, and sub_* for subordinate clauses."""
    cells = collections.defaultdict(list)
    for f in forms:
        w = f.get("form"); tags = set(f.get("tags") or [])
        if not w or w == "-" or tags & SKIP_EN_TAGS: continue
        pre = "sub_" if "subordinate-clause" in tags else ""
        if "participle" in tags:
            if "past" not in tags: continue
            c = "pp"; pre = ""
        elif "infinitive" in tags: continue
        elif "present" in tags and "first-person" in tags: c = "ik"
        elif "present" in tags and "second-person" in tags and "formal" in tags: c = "u"
        elif "present" in tags and "second-person" in tags: c = "jij2"
        elif "present" in tags and "third-person" in tags: c = "hij"
        elif "present" in tags and "plural" in tags: c = "pl"
        elif "past" in tags and "plural" in tags: c = "ppl"
        elif "past" in tags and "formal" in tags: continue
        elif "past" in tags: c = "ps"
        else: continue
        if w not in cells[pre + c]: cells[pre + c].append(w)
    # ANS 2.3.2.8.ii: the stem when jij/je follows the verb, stem + t otherwise. The English Wiktionary lists both
    # under "second person"; split them with that rule, using only forms it lists.
    for pre in ("", "sub_"):
        j2 = cells.pop(pre + "jij2", [])
        ik, hij = cells.get(pre + "ik", []), cells.get(pre + "hij", [])
        head = lambda x: x.split(" ")[0]
        cells[pre + "jij"] = [x for x in j2 if head(x).endswith("t") or x in hij]
        if not pre:
            cells["jijInv"] = [x for x in j2 if x in ik or not head(x).endswith("t")]
    return {k: v for k, v in cells.items() if v}


def en_adj(forms, word):
    """English Wiktionary adjective forms -> {e: [declined], base, comp, compE, sup, supE, noE}."""
    r = collections.defaultdict(list)
    for f in forms:
        w = f.get("form"); tags = set(f.get("tags") or [])
        if not w or tags & SKIP_EN_TAGS or "partitive" in tags or "adverbial" in tags or "predicative" in tags: continue
        deg = "comp" if "comparative" in tags else "sup" if "superlative" in tags else "pos"
        if "definite" in tags or "plural" in tags or ("indefinite" in tags and "neuter" not in tags):
            k = {"pos": "e", "comp": "compE", "sup": "supE"}[deg]
        elif "neuter" in tags and "indefinite" in tags:
            k = {"pos": "base", "comp": "comp", "sup": "supN"}[deg]
        else: continue
        if w != "-" and w not in r[k]: r[k].append(w)
    for f in forms:
        tags = set(f.get("tags") or [])
        if f.get("form") and "predicative" in tags and "positive" in tags and f["form"] == "-": r["noPred"] = [1]
    return dict(r)


def nl_verb(nlw, inf):
    """Dutch Wiktionary conjugation of a verb -> ({cell: [forms]}, aux set, flags)."""
    cells = collections.defaultdict(list)
    aux, flags = set(), set()
    def add(c, xs):
        for x in xs or []:
            if x and x not in cells[c]: cells[c].append(x)
    for r in nlw["verbs"].get(inf, []):
        if r.get("table"):
            add("ik", r.get("p1")); add("jij", r.get("p2")); add("u", r.get("pu")); add("hij", r.get("p3"))
            add("pl", r.get("pl")); add("ps", r.get("ps")); add("ppl", r.get("ppl"))
            add("jijInv", r.get("p1"))
        else:
            add("ik", r.get("p1")); add("jij", r.get("p3")); add("u", r.get("p3")); add("hij", r.get("p3"))
            add("pl", r.get("pl")); add("ps", r.get("ps")); add("ppl", r.get("ppl")); add("pp", r.get("pp"))
            add("jijInv", r.get("p1"))
            sub = r.get("sub") or {}
            add("sub_ik", sub.get("p1")); add("sub_jij", sub.get("p3")); add("sub_hij", sub.get("p3"))
            add("sub_pl", sub.get("pl")); add("sub_ps", sub.get("ps")); add("sub_ppl", sub.get("ppl"))
        aux |= set(r.get("aux") or [])
        for k in ("overg", "inerg", "refl"):
            if r.get(k): flags.add(k)
    for st in nlw["stams"].get(inf, []):
        add("pp", [x for x in st.get("pp", []) if not re.search(r"[*()]", x)])
        if st.get("refl"): flags.add("refl")
        if st.get("modl"): flags.add("modl")
        k = st.get("k") or ""
        flags.add("st" if k[:1].isdigit() else "wk" if k in ("d", "t", "d,t", "cht") else "irr" if k else "")
        if st.get("scheid") == "s": flags.add("sep")
        if st.get("scheid") in ("n", "o", "no"): flags.add("nosep")
    return dict(cells), aux, flags


def spelled(ot, form):
    return all(t in ot or t.lower() in ot for t in form.split(" "))


VERB_CELLS = ["ik", "jij", "jijInv", "u", "hij", "pl", "ps", "ppl", "pp", "sub_ik", "sub_jij", "sub_hij", "sub_pl", "sub_ps", "sub_ppl"]


def check_verb(e, nlw, ot):
    """Adds e["v"]["f"] (forms two sources agree on), e["v"]["x"] (forms one source gives: accepted, not taught),
    e["v"]["n"] (usage notes with source) and e["v"]["k"] (check status of aux/sep/type)."""
    inf = e["w"]
    en = e.pop("_en", {})
    nl, nl_aux, flags = nl_verb(nlw, inf)
    ans = ANS_IRR.get(inf)
    f, x, notes = {}, {}, {}
    for c in VERB_CELLS:
        votes = collections.OrderedDict()
        for src, data in (("en", en), ("nl", nl), ("ans", ans or {})):
            for w in data.get(c, []) if isinstance(data, dict) else []:
                votes.setdefault(w, set()).add(src)
        two = [w for w, ss in votes.items() if len(ss) >= 2 and spelled(ot, w)]
        one = [w for w, ss in votes.items() if w not in two and spelled(ot, w)]
        if two: f[c] = two
        if one: x[c] = one
    if ans:
        for key, txt in ans["note"].items():
            notes[key] = [txt, "ANS " + ans["sec"][1], ANS + ans["sec"][0]]
    v = e["v"]
    v["f"] = f
    if x: v["x"] = x
    k = {}
    # auxiliary: English template value, Dutch table value(s), ANS lists
    en_aux = None if v.get("auxD") else v.get("aux")
    nl_a = "hz" if nl_aux == {"hebben", "zijn"} else "z" if nl_aux == {"zijn"} else "h" if nl_aux == {"hebben"} else None
    if inf in ANS_BOTH_AUX:
        txt, pid, sec = ANS_BOTH_AUX[inf]
        v["aux"] = "hz"; v["auxN"] = txt; v["auxR"] = ["ANS " + sec, ANS + pid]
        k["aux"] = 2 if nl_a in ("hz",) or en_aux in ("hz",) or nl_a or en_aux else 1
    elif inf in ANS_ZIJN_ONLY:
        v["aux"] = "z"; v["auxR"] = ["ANS " + ANS_ZIJN_ONLY[inf][1], ANS + ANS_ZIJN_ONLY[inf][0]]
        k["aux"] = 2 if "z" in (nl_a, en_aux) else 1
    elif inf in ANS_AUX:
        val, pid, sec = ANS_AUX[inf]
        v["aux"] = val; v["auxR"] = ["ANS " + sec, ANS + pid]
        k["aux"] = 2 if val in (nl_a, en_aux) else 0 if (nl_a and nl_a != val) else 1
    elif en_aux and nl_a:
        k["aux"] = 2 if en_aux == nl_a else 0
        if nl_a == "hz" and en_aux != "hz": k["aux"] = 0
    elif nl_a == "h" and ({"overg", "inerg", "refl"} & flags):
        # ANS 2.3.2.8.iv.b: transitive verbs, and intransitive ones without change of state, take hebben
        v["aux"] = "h"; v.pop("auxD", None); k["aux"] = 2; v["auxR"] = ["ANS 2.3.2.8.iv.b", ANS + "ans020302080402lingtopic"]
    elif nl_a:
        v["aux"] = nl_a if nl_a != "hz" else v.get("aux", "h"); k["aux"] = 1
    else:
        k["aux"] = 1 if en_aux else 0
    if k["aux"] == 2: v.pop("auxD", None)
    en_sep = bool(v.get("sep"))
    k["sep"] = 2 if (en_sep and "sep" in flags) or (not en_sep and "nosep" in flags) else 1
    nl_t = "st" if "st" in flags else "wk" if "wk" in flags else "irr" if "irr" in flags else None
    k["t"] = 2 if nl_t and (nl_t == v.get("t") or (nl_t != "wk" and v.get("t") != "wk")) else 1
    if "refl" in flags and e.pop("_refl", None): v["refl"] = 1
    else: e.pop("_refl", None)
    if "modl" in flags and e.pop("_modal", None): v["modal"] = 1
    else: e.pop("_modal", None)
    v["k"] = k
    if notes: v["n"] = notes


def check_adj(e, nlw, ot):
    ea = e.pop("_ea", {})
    nls = nlw["adjs"].get(e["w"], [])
    nla = collections.defaultdict(list)
    for r in nls:
        for kk in ("decl", "comp", "compD", "sup", "supD"):
            for w in r.get(kk, []):
                if w not in nla[kk]: nla[kk].append(w)
        if r.get("stof"): nla["stof"] = [1]
        if r.get("pred"): nla["pred"] = [1]
    j = {}
    agree = lambda a, b: [w for w in a if w in b and spelled(ot, w)]
    e_forms = agree(ea.get("e", []), nla.get("decl", []))
    base = e["w"]
    no_e = ea.get("e") == [base] and (nla.get("stof") or (nls and not nla.get("decl")))
    if no_e: j["noE"] = 1
    elif e_forms: j["e"] = e_forms
    for a_k, n_k, out in (("comp", "comp", "c"), ("compE", "compD", "ce"), ("supN", "sup", "s"), ("supE", "supD", "se")):
        ag = agree(ea.get(a_k, []), nla.get(n_k, []))
        if ag: j[out] = ag
    if j: e["j"] = j


def check_noun(word, es, nlw, ot):
    """Per word: article check over all its entries. Sets e["ak"] (2 = both sources agree on the article of this entry),
    e["pl2"] (plurals both sources give) and returns a summary used for de/het lists and meaning pairs."""
    groups = nlw["nouns"].get(word, [])
    def art(gs):
        gs = set(gs) - {"pl"}
        de, het = bool(gs & {"m", "f", "mf"}), "n" in gs
        return "de/het" if de and het else "het" if het else "de" if de else None
    nl_arts = [(art(g["g"]), g) for g in groups if art(g["g"])]
    nouns = [e for e in es if e["p"] == "noun" and e.get("a")]
    for e in nouns:
        same = [g for a, g in nl_arts if a == e["a"]]
        e["ak"] = 2 if same else (0 if nl_arts else 1)
        if same:
            nl_pl = [p for g in same for p in g.get("pl", [])]
            pl2 = [p for p in e.get("pl", []) if p in nl_pl and spelled(ot, p)]
            if pl2: e["pl2"] = pl2
            defs = [d for g in same for d in g.get("s", [])]
            if defs: e["dnl"] = defs[:2]
    en_set = {e["a"] for e in nouns}
    nl_set = {a for a, _ in nl_arts}
    return en_set, nl_set


# ---- main ---------------------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wikt", required=True)
    ap.add_argument("--en2nl", required=True)
    ap.add_argument("--freq", required=True)
    ap.add_argument("--tatoeba", required=True)
    ap.add_argument("--nlwikt", required=True, help="nlwikt.json.gz from parse_nlwikt.py")
    ap.add_argument("--opentaal", required=True, help="folder with OpenTaal wordlist.txt, basiswoorden-gekeurd.txt, flexies-ongekeurd.txt")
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
                        if aux == "zijn": v["aux"] = "z"
                        elif aux == "hebben": v["aux"] = "h"
                        elif aux and "zijn" in aux and "hebben" in aux: v["aux"] = "hz"
                        else: v["aux"] = "h"; v["auxD"] = 1   # template default: the page states nothing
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
                    e["_en"] = en_paradigm(d.get("forms") or [])
                    if any("reflexive" in (x.get("tags") or []) for x in senses): e["_refl"] = 1
                    if any("modal" in (x.get("tags") or []) or "auxiliary" in (x.get("tags") or []) for x in senses): e["_modal"] = 1
                    for f in d.get("forms") or []:
                        tags = set(f.get("tags") or [])
                        fw = f.get("form") or ""
                        if not fw or " " in fw or tags & (BAD_FORM_TAGS - {"main-clause"}) or fw == word: continue
                        forms[fw.lower()].add((word, form_code(tags)))
            elif pos == "adj":
                comp = [f["form"] for f in fl if f["tags"] == ["comparative"]]
                sup = [f["form"] for f in fl if f["tags"] == ["superlative"]]
                if comp or sup: e["c"] = [comp[0] if comp else None, sup[0] if sup else None]
                e["_ea"] = en_adj(d.get("forms") or [], word)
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

    # -- 1b. second source and spelling
    nlw = json.load(gzip.open(a.nlwikt, "rt", encoding="utf-8"))
    ot = set()
    for fn in ("wordlist.txt", "basiswoorden-gekeurd.txt", "flexies-ongekeurd.txt"):
        with open(os.path.join(a.opentaal, fn), encoding="utf-8") as fi:
            ot.update(line.strip() for line in fi if line.strip())
    noun_sets = {}
    for w, es in entries.items():
        for e in es:
            if e["p"] == "verb" and "v" in e: check_verb(e, nlw, ot)
            elif e["p"] == "adj": check_adj(e, nlw, ot)
            for k in ("_en", "_ea", "_refl", "_modal"): e.pop(k, None)
        if any(e["p"] == "noun" for e in es): noun_sets[w] = check_noun(w, es, nlw, ot)
    stat = collections.Counter()
    for w, es in entries.items():
        for e in es:
            if e["p"] == "noun" and e.get("a"): stat["noun_a_" + str(e["ak"])] += 1
            if e["p"] == "verb" and "v" in e: stat["verb_pp_" + ("2" if e["v"]["f"].get("pp") else "1")] += 1
            if e["p"] == "adj": stat["adj_e_" + ("2" if e.get("j") else "1")] += 1
    print("cross-check:", dict(sorted(stat.items())), f"opentaal {len(ot)} words", flush=True)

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
    # tags other users put on sentences: drop the ones that say "not standard" or "check this"
    stags = collections.defaultdict(set)
    tag_file = os.path.join(tdir, "nld_tags.tsv")
    if os.path.exists(tag_file):
        with open(tag_file, encoding="utf-8") as fi:
            for row in csv.reader(fi, delimiter="\t", quoting=csv.QUOTE_NONE):
                if len(row) >= 2: stags[row[0]].add(row[1].strip())
    BAD_TAGS = {"@check", "@check translation", "@needs native check", "@change", "@delete", "@fixme", "@not native",
                "archaic", "old-fashioned", "Vlaamse tussentaal", "not a sentence", "vulgar", "literal translation",
                "colloquial", "informal", "dialect", "regional", "slang", "nonsense", "@change flag"}
    dropped = collections.Counter()
    for sid in list(nl_sent):
        bad = stags.get(sid, set()) & BAD_TAGS
        if bad:
            dropped["tag"] += 1; del nl_sent[sid]; continue
        toks = [t for t in words(nl_sent[sid][0]) if not t.isdigit()]
        if not toks or not all(t in ot or t.lower() in ot or t.replace("’", "'") in ot for t in toks):
            dropped["spelling"] += 1; del nl_sent[sid]
    print(f"tatoeba: dropped {dict(dropped)} native sentences (tags / a word not in OpenTaal)", flush=True)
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
        s = [text, trans[sid], int(sid), users[user], int(audio[sid][0]) if sid in audio else 0]
        if "Dutch - Belgium" in stags.get(sid, ()): s.append("BE")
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

    # -- 7. starter list: frequent content words whose article / forms two sources agree on
    def verified(e):
        if e["p"] == "noun": return e.get("ak") == 2 and bool(e.get("pl2") or e.get("po"))
        if e["p"] == "verb":
            v = e.get("v", {})
            return bool(v.get("f", {}).get("pp") and v.get("f", {}).get("ps") and v.get("k", {}).get("aux") == 2)
        if e["p"] == "adj": return True
        return False
    starter = []
    for l, _ in lemma_count.most_common(6000):
        if l not in entries: continue
        e = entries[l][0]
        if e["p"] not in ("noun", "verb", "adj"): continue
        if e["p"] == "noun" and not e.get("a"): continue
        if not verified(e): continue
        if e["p"] == "noun" and noun_sets.get(l, (0, 0))[0] != noun_sets.get(l, (1, 1))[1]: continue
        if len(l) < 3 or l[0].isupper() or l in STARTER_SKIP: continue
        if weight.get(l, {}).get(l, 0) < 0.5: continue  # the spelling is mostly another word's form (weet → weten)
        if rude(entries[l]): continue
        starter.append(l)
        if len(starter) >= 600: break

    # frequent nouns with one article, the same in both sources for every meaning (de/het rounds, balanced in the app)
    nouns, excluded_nouns = [], []
    for l, _ in lemma_count.most_common(20000):
        if l not in entries or len(l) < 3 or l[0].isupper() or l in STARTER_SKIP: continue
        e = next((x for x in entries[l] if x["p"] == "noun"), None)
        if not e or e.get("a") not in ("de", "het") or e.get("di") or e.get("po"): continue
        if any(x["p"] not in ("noun",) for x in entries[l]): continue  # "voor", "goed", "leven": not mainly nouns
        if rude(entries[l]): continue
        if weight.get(l, {}).get(l, 0) < 0.5: continue
        en_set, nl_set = noun_sets.get(l, (set(), set()))
        if en_set != nl_set or len(en_set) != 1:
            if len(excluded_nouns) < 400: excluded_nouns.append([l, "/".join(sorted(en_set)), "/".join(sorted(nl_set)) or "-"])
            continue
        nouns.append([l, e["a"], (e.get("pl2") or [""])[0]])
        if len(nouns) >= 1500: break

    # -- 8. de/het in meaning and use: meaning pairs, words with two articles, adjectives
    def tx_with(phrases, limit=2):
        out = []
        for sid, (text, user) in nl_sent.items():
            if sid not in trans: continue
            low = " " + re.sub(r"[^\w' ]", " ", text.lower()) + " "
            if any(" " + p + " " in low for p in phrases):
                out.append(sent(sid))
                if len(out) >= limit: break
        return out
    ans_dh = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "ans_dehet.json"), encoding="utf-8"))
    ans_pairs, ans_both = set(ans_dh["pairs"]), {w for w, _ in ans_dh["both"]}
    pairs, both = [], []
    for l, _ in lemma_count.most_common(60000):
        if l not in entries or l not in noun_sets or l[0].isupper(): continue
        en_set, nl_set = noun_sets[l]
        es = [e for e in entries[l] if e["p"] == "noun" and e.get("a")]
        groups = nlw["nouns"].get(l, [])
        # a meaning pair: separate de- and het-meanings in at least two of: English Wiktionary, Dutch Wiktionary, ANS list
        en_pair = any(e["a"] == "de" for e in es) and any(e["a"] == "het" for e in es)
        nl_pair = any(set(g["g"]) & {"m", "f", "mf"} and "n" not in g["g"] for g in groups) and any(g["g"] == ["n"] for g in groups)
        srcs = [n for n, ok in (("en.wiktionary", en_pair), ("nl.wiktionary", nl_pair), ("ANS 3.3.2.4.i", l in ans_pairs)) if ok]
        if en_pair and len(srcs) >= 2 and l.isalpha() and len(l) >= 2:
            side = {"src": srcs}
            for art in ("de", "het"):
                ee = [e for e in es if e["a"] == art]
                if not ee: break
                gl = [g for e in ee for g in e.get("g", [])][:2]
                ng = [g for g in groups if (("n" in g["g"]) if art == "het" else bool(set(g["g"]) & {"m", "f", "mf"})) and
                      not (("n" in g["g"]) and set(g["g"]) & {"m", "f", "mf"})]
                pl = [p for e in ee for p in e.get("pl2", [])]
                side[art] = {"en": gl, "nl": [d for g in ng for d in g.get("s", [])][:2], "pl": list(dict.fromkeys(pl)),
                             "wx": [x for g in ng for x in g.get("x", [])][:2],
                             "tx": tx_with([art + " " + l] + [x + " " + l for x in (("deze", "die") if art == "de" else ("dit", "dat"))])}
            if len(side) == 3 and side["de"]["en"] and side["het"]["en"]:
                pairs.append({"w": l, **side})
            continue
        en_both = any(e["a"] == "de/het" for e in es)
        nl_both = any({"n"} < set(g["g"]) | {"n"} and "n" in g["g"] and set(g["g"]) & {"m", "f", "mf"} for g in groups)
        srcs = [n for n, ok in (("en.wiktionary", en_both), ("nl.wiktionary", nl_both), ("ANS 3.3.2.4.ii", l in ans_both)) if ok]
        if len(srcs) >= 2 and not (en_set - {"de/het"}) and en_both:
            both.append([l, (es[0].get("pl2") or es[0].get("pl") or [""])[0], es[0].get("g", [""])[0], srcs])
        if len(both) >= 150 and lemma_count.get(l, 0) < 2: break
    pairs = sorted((p for p in pairs if len(p["w"]) >= 2 and p["w"].isalpha()), key=lambda p: (-len(p["src"]), rank.get(p["w"], 10 ** 6)))[:120]
    both = both[:120]

    adjs = []
    for l, _ in lemma_count.most_common(20000):
        if l not in entries or l[0].isupper() or rude(entries[l]): continue
        e = next((x for x in entries[l] if x["p"] == "adj" and x.get("j")), None)
        if not e or weight.get(l, {}).get(l, 0) < 0.5: continue
        j = e["j"]
        if not (j.get("e") or j.get("noE")): continue
        adjs.append({"w": l, **j, "g": e.get("g", [""])[0]})
        if len(adjs) >= 500: break

    # -- 8b. phrases from native sentences: article word (+ adjective) + noun, and "noun is adjective"
    DETS = {"de", "het", "een", "geen", "mijn", "jouw", "zijn", "haar", "ons", "onze", "hun", "uw", "deze", "dit", "die",
            "dat", "elk", "elke", "ieder", "iedere", "welk", "welke"}
    COPULA = {"is", "zijn", "was", "waren", "wordt", "worden", "lijkt", "blijft"}
    noun_form = {}
    for l, art, _pl in nouns:
        noun_form[l] = (l, art, "sg")
        e = next((x for x in entries[l] if x["p"] == "noun"), None)
        for p_ in (e.get("pl2") or []) if e else []: noun_form.setdefault(p_.lower(), (l, art, "pl"))
    adj_form, adj_noE = {}, {aj["w"]: bool(aj.get("noE")) for aj in adjs}
    for aj in adjs:
        adj_form.setdefault(aj["w"], (aj["w"], "base"))
        for x in aj.get("e", []): adj_form.setdefault(x, (aj["w"], "e"))
    phr, bucket = [], collections.Counter()
    for sid, (text, user) in nl_sent.items():
        if sid not in trans or len(text) > 70: continue
        toks = [(m.group(0), m.start()) for m in WORD_RE.finditer(text)]
        low = [t.lower() for t, _ in toks]
        span = lambda k: [toks[k][1], toks[k][1] + len(toks[k][0])]
        for i in range(len(low)):
            rec = None
            # det + adj + noun / det + noun / (no det) + adj + noun
            if low[i] in noun_form:
                l, art, num = noun_form[low[i]]
                j = i - 1
                adj = None
                if j >= 0 and low[j] in adj_form and low[j] not in DETS:
                    adj = adj_form[low[j]]; j -= 1
                det = low[j] if j >= 0 and low[j] in DETS else ""
                if not det and not adj: continue
                if not det and j >= 0 and (low[j] in adj_form or low[j] in noun_form): continue
                # the determiner must agree as the ANS describes (5.5.5.1, 5.6.2, 5.7.3.1, 5.9.2.3.i); anything else is
                # a different structure (dat = conjunction) or an exception we do not teach (ieder mens)
                need = { "het": ("het", "sg"), "een": ("*", "sg"), "dit": ("het", "sg"), "dat": ("het", "sg"),
                        "elk": ("het", "sg"), "ieder": ("het", "sg"), "welk": ("het", "sg"), "ons": ("het", "sg"),
                        "elke": ("de", "sg"), "iedere": ("de", "sg")}
                if det in need:
                    wa, wn = need[det]
                    if wn != num or (wa != "*" and wa != art): continue
                if det in ("deze", "die", "onze", "welke") and num == "sg" and art != "de": continue
                if det == "de" and num == "sg" and art != "de": continue
                if det == "zijn" and j >= 1 and low[j - 1] in ("wij", "we", "zij", "ze", "jullie"): continue
                # "zijn" before a plural is as often the verb ("Er zijn enkele boten"); not used
                if det == "zijn" and num == "pl": continue
                # no determiner and the "adjective" is also an infinitive: "willen leren spelen" is two verbs
                if not det and adj and any(x["p"] == "verb" for x in entries.get(low[i - 1], [])): continue
                # the adjective must agree too (ANS 6.2.1.1): no -e only after een/geen/elk/ieder/welk/zulk or no
                # determiner, with a singular het-word; otherwise -e. A mismatch is another structure ("dat vorig jaar")
                # or a variation we do not teach (ANS 6.2.1.3: een groot schilder).
                if adj and not adj_noE.get(adj[0]):
                    bare = num == "sg" and art == "het" and det in ("", "een", "geen", "elk", "ieder", "welk", "zulk")
                    if (adj[1] == "e") == bare: continue
                gap = ([span(j)] if det else []) + ([span(i - 1)] if adj else []) + [span(i)]
                rec = {"det": det, "n": l, "a": art, "num": num, "gap": gap}
                if adj: rec.update({"adj": adj[0], "e": adj[1] == "e"})
                # a relative pronoun right after the noun: het huis dat / de boom die
                # kept only when the word agrees with the noun (ANS 5.8.3.1: die after de-words and plurals, dat after
                # singular het-words): "de tijd dat", "de conclusie dat" are a conjunction or adverb, not a die/dat item
                if i + 1 < len(low) and low[i + 1] in ("die", "dat") and det in ("de", "het") and not adj:
                    if low[i + 1] == ("dat" if art == "het" and num == "sg" else "die"):
                        rec["rel"] = low[i + 1]; rec["gap"] = [span(j), span(i), span(i + 1)]
            # predicative: de/het + noun + is/zijn + adjective at the end
            # only when the noun group starts the sentence, so it is the subject ("De keuken in dit huis is mooi" is not)
            if low[i] in COPULA and 1 <= i and low[i - 1] in noun_form and i + 1 < len(low) and (
                    i == 1 or (i == 2 and low[0] in DETS)):
                k = i + 1
                while k < len(low) - 1 and low[k] in ("heel", "erg", "zo", "te", "nogal", "best", "echt", "niet"): k += 1
                if low[k] in adj_form and adj_form[low[k]][1] == "base" and re.match(r"^\s*[.!?]", text[toks[k][1] + len(toks[k][0]):][:2] or "."):
                    l, art, num = noun_form[low[i - 1]]
                    det = low[i - 2] if i >= 2 and low[i - 2] in DETS else ""
                    rec = {"det": det, "n": l, "a": art, "num": num, "adj": adj_form[low[k]][0], "e": False, "pred": 1,
                           "gap": ([span(i - 2)] if det else []) + [span(i - 1), span(k)]}
            if not rec: continue
            key = (rec["det"], rec["a"], rec["num"], "adj" in rec, rec.get("pred", 0), "rel" in rec)
            if bucket[key] >= 40: continue
            bucket[key] += 1
            rec["s"] = sent(sid)
            phr.append(rec)
            break
    print(f"phrases: {len(phr)} in {len(bucket)} kinds", flush=True)

    # -- 9. verbs for the conjugation mode: forms both sources agree on, ranked by whole-verb frequency,
    # with native Tatoeba sentences in which that form stands next to a subject pronoun
    PRON = {"ik": "ik", "jij": "jij", "je": "jij", "u": "u", "hij": "hij", "zij": "zij", "ze": "zij", "het": "hij",
            "wij": "pl", "we": "pl", "jullie": "pl"}
    form_owners = collections.defaultdict(set)
    for f, ss in forms.items():
        for (l, c) in ss:
            if any(x["p"] == "verb" for x in entries.get(l, [])): form_owners[f].add(l)
    verbs_out = []
    vsent = collections.defaultdict(list)
    cand = []
    for l, _ in lemma_count.most_common(30000):
        e = next((x for x in entries.get(l, []) if x["p"] == "verb" and x.get("v", {}).get("f")), None)
        if not e or " " in l or l[0].isupper(): continue
        f = e["v"]["f"]
        if not all(f.get(c) for c in ("ik", "hij", "pl", "ps", "ppl")): continue
        cand.append((l, e))
        if len(cand) >= 2500: break
    cand_set = {l for l, _ in cand}
    # index of finite forms -> (lemma, cell); only forms that belong to one verb
    finite = {}
    for l, e in cand:
        for c, fs in e["v"]["f"].items():
            if c.startswith("sub_") or c == "pp": continue
            for w in fs:
                head = w.split(" ")[0].lower()
                if len(form_owners.get(head, {l}) | {l}) == 1 or form_owners.get(head, {l}) == {l}:
                    finite.setdefault(head, set()).add((l, c, w))
    sub_finite = {}
    for l, e in cand:
        f = e["v"]["f"]
        for c in ("ik", "jij", "hij", "pl", "ps", "ppl"):
            for w in f.get("sub_" + c) or ([] if e["v"].get("sep") else f.get(c, [])):
                head = w.lower()
                if " " in head: continue
                if form_owners.get(head, {l}) <= {l}: sub_finite.setdefault(head, set()).add((l, "sub_" + c if e["v"].get("sep") else c, w))
    SUBCONJ = {"dat", "omdat", "als", "of", "wanneer", "toen", "terwijl", "hoewel", "zodat", "voordat", "nadat", "zodra", "totdat"}
    # auxiliaries for perfect (h/z) and future (g = gaan, s = zullen), with the person cell; forms from the dictionary
    AUX_PERS = {}
    for aux_l, kind in (("hebben", "h"), ("zijn", "z"), ("gaan", "g"), ("zullen", "s")):
        ae = next((x for x in entries.get(aux_l, []) if x["p"] == "verb" and x.get("v", {}).get("f")), None)
        if not ae: continue
        for c in ("ik", "jij", "hij", "pl"):
            for w in ae["v"]["f"].get(c, []):
                AUX_PERS.setdefault(w, (kind, c))
    pp_index, inf_index, cand_aux = collections.defaultdict(set), collections.defaultdict(set), {}
    for l, e in cand:
        cand_aux[l] = e["v"].get("aux") if e["v"].get("k", {}).get("aux") == 2 else None
        for w in e["v"]["f"].get("pp", []):
            if " " not in w and form_owners.get(w.lower(), {l}) <= {l}: pp_index[w.lower()].add(l)
        inf_index[l].add(l)
    def aux_person(pron, cell):
        if pron == "u": return "u" if cell in ("jij", "hij") else None
        if pron == "zij": return "zij" if cell == "pl" else "hij" if cell == "hij" else None
        return pron if pron == cell else None
    vs_count = collections.Counter()
    def add_vs(l, rec):
        key = (l, rec["t"], rec["o"])
        if vs_count[key] >= 3 or any(x["s"][2] == rec["s"][2] for x in vsent[l]): return
        vs_count[key] += 1
        vsent[l].append(rec)
    TENSE = {"ik": "pres", "jij": "pres", "jijInv": "pres", "u": "pres", "hij": "pres", "pl": "pres", "ps": "past", "ppl": "past"}
    top_verbs = {l for l, _ in cand[:300]}
    any_verb_form = {f for f, xs in finite.items() if any(l in top_verbs for l, _, _ in xs)} | set(AUX_PERS)
    def sep_elsewhere(l, low, i):
        """a later word + this verb is a separable verb (ging ... door → doorgaan): the sentence is about that verb"""
        return any((p + l) in sep_verbs for p in low[i + 1:])
    for sid, (text, user) in nl_sent.items():
        if sid not in trans or len(text) > 80: continue
        toks = [(m.group(0), m.start()) for m in WORD_RE.finditer(text)]
        low = [t.lower() for t, _ in toks]
        for i, w in enumerate(low):
            for (l, c, full) in finite.get(w, ()):
                if " " not in full and sep_elsewhere(l, low, i): continue
                parts = full.split(" ")
                particle = parts[1] if len(parts) > 1 else None
                # subject right before (statement) or right after (question / inversion)
                order = None
                if i > 0 and low[i - 1] in PRON and (i - 1 == 0 or low[i - 2] in ("en", "maar", "want", "dus")):
                    who = PRON[low[i - 1]]; order = "stat"
                elif i + 1 < len(low) and low[i + 1] in PRON:
                    who = PRON[low[i + 1]]
                    order = "q" if i == 0 and text.rstrip().endswith("?") else "inv" if i > 0 else None
                if not order: continue
                cell_ok = {"ik": "ik", "jij": "jij", "u": "u", "hij": "hij", "zij": None, "pl": "pl"}
                want = c
                if who == "jij": want_cells = ("jijInv",) if order != "stat" else ("jij",)
                elif who == "zij": want_cells = ("hij", "pl", "ps", "ppl")
                elif who == "hij": want_cells = ("hij", "ps")
                elif who == "ik": want_cells = ("ik", "ps")
                elif who == "u": want_cells = ("u", "ps")
                else: want_cells = ("pl", "ppl")
                if who == "jij": want_cells = want_cells + ("ps",)
                if c not in want_cells: continue
                gaps = [[toks[i][1], toks[i][1] + len(toks[i][0])]]
                if particle:
                    # the particle must be the last word of the clause
                    k = next((k for k in range(len(low) - 1, i, -1) if low[k] == particle), None)
                    if k is None or not re.match(r"^\s*[.?!,]?\s*$", text[toks[k][1] + len(toks[k][0]):][:2]): continue
                    gaps.append([toks[k][1], toks[k][1] + len(toks[k][0])])
                person = {"ik": "ik", "jij": "jij", "u": "u", "hij": "hij", "zij": "hij" if c in ("hij", "ps") else "zij", "pl": "pl"}[who]
                add_vs(l, {"s": sent(sid), "c": c, "t": TENSE[c], "o": order, "p": person, "pr": low[i - 1] if order == "stat" else low[i + 1], "gap": gaps})
        # subordinate clause: conjunction + subject ... verb at the end of the clause (dat ik opbel, omdat hij werkt)
        for ci, cw in enumerate(low[:-2]):
            if cw not in SUBCONJ or low[ci + 1] not in PRON: continue
            who = PRON[low[ci + 1]]
            for k in range(ci + 2, min(len(low), ci + 9)):
                after = text[toks[k][1] + len(toks[k][0]):][:2]
                if not re.match(r"^\s*[.?!,]", after) and k != len(low) - 1: continue
                if any(low[m] in any_verb_form and low[m] not in PRON for m in range(ci + 2, k)): break
                for (l, c, full) in sub_finite.get(low[k], ()):
                    base = c.replace("sub_", "")
                    okc = {"ik": ("ik", "ps"), "jij": ("jij", "ps"), "u": ("u", "jij", "ps"), "hij": ("hij", "ps"), "zij": ("hij", "pl", "ps", "ppl"), "pl": ("pl", "ppl")}[who]
                    if base not in okc: continue
                    person = "zij" if who == "zij" and base in ("pl", "ppl") else ("hij" if who == "zij" else who)
                    add_vs(l, {"s": sent(sid), "c": c, "t": "past" if base in ("ps", "ppl") else "pres", "o": "sub", "p": person,
                               "pr": low[ci + 1], "cj": cw, "gap": [[toks[k][1], toks[k][1] + len(toks[k][0])]]})
                break
        # perfect and future: subject + auxiliary (heb/ben/ga/zal) ... participle / infinitive at the end of the clause
        for i, w in enumerate(low[1:-1], start=1):
            if low[i - 1] not in PRON or (i - 1 != 0 and low[i - 2] not in ("en", "maar", "want")) or w not in AUX_PERS: continue
            kind, aux_cell = AUX_PERS[w]
            if aux_person(PRON[low[i - 1]], aux_cell) is None: continue
            for k in range(i + 1, min(len(low), i + 9)):
                after = text[toks[k][1] + len(toks[k][0]):][:2]
                if not re.match(r"^\s*[.?!,]", after) and k != len(low) - 1: continue
                hits = pp_index.get(low[k], ()) if kind in ("h", "z") else inf_index.get(low[k], ())
                for l in hits:
                    if kind in ("h", "z") and cand_aux.get(l) not in (kind, "hz"): continue
                    add_vs(l, {"s": sent(sid), "c": aux_cell, "t": "perf" if kind in ("h", "z") else "fut_" + kind, "o": "stat",
                               "p": aux_person(PRON[low[i - 1]], aux_cell),
                               "pr": low[i - 1], "aux": w,
                               "gap": [[toks[i][1], toks[i][1] + len(w)], [toks[k][1], toks[k][1] + len(toks[k][0])]]})
                break
    for rank_i, (l, e) in enumerate(cand):
        v = e["v"]
        rec = {"w": l, "r": rank_i + 1, "t": v.get("t"), "f": v["f"], "aux": v.get("aux"), "k": v.get("k", {})}
        for k2 in ("x", "n", "sep", "refl", "modal", "auxN", "auxR"):
            if v.get(k2): rec[k2] = v[k2]
        gl = e.get("g", [""])[0]
        if gl: rec["g"] = gl
        if vsent.get(l): rec["tx"] = vsent[l]
        verbs_out.append(rec)
    with open(os.path.join(out, "verbs.json"), "w", encoding="utf-8") as fo:
        json.dump({"verbs": verbs_out}, fo, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out, "dehet.json"), "w", encoding="utf-8") as fo:
        json.dump({"pairs": pairs, "both": both, "adjs": adjs, "phr": phr}, fo, ensure_ascii=False, separators=(",", ":"))
    print(f"verbs {len(verbs_out)} ({sum(1 for v in verbs_out if v.get('tx'))} with sentences), pairs {len(pairs)}, both {len(both)}, adjs {len(adjs)}", flush=True)

    meta = {
        "version": time.strftime("%Y-%m-%d"),
        "counts": {"lemmas": len(entries), "forms": len(forms), "sentences": len(sentences), "core": len(core)},
        "shards": {"e": e_keys, "f": f_keys, "en": en_keys},
        "tatoebaUsers": [u for u, _ in sorted(users.items(), key=lambda x: x[1])],
        "starter": starter,
        "nouns": nouns,
        "check": {"stats": dict(sorted(stat.items())), "tatoebaDropped": dict(dropped), "nounsExcluded": excluded_nouns[:200]},
        "sources": [
            {"name": "Wiktionary (English edition), via wiktextract / kaikki.org", "license": "CC BY-SA 4.0",
             "url": "https://en.wiktionary.org/", "what": "entries, glosses, articles, forms, IPA, audio links"},
            {"name": "Tatoeba", "license": "CC BY 2.0 FR (sentences), CC BY-NC 4.0 (audio)",
             "url": "https://tatoeba.org/", "what": "example sentences with translations; recordings"},
            {"name": "FrequencyWords (OpenSubtitles 2018) by Hermit Dave", "license": "CC BY-SA 4.0",
             "url": "https://github.com/hermitdave/FrequencyWords", "what": "word frequency"},
            {"name": "WikiWoordenboek (Dutch Wiktionary), database dump", "license": "CC BY-SA 4.0",
             "url": "https://nl.wiktionary.org/", "what": "second source for articles, plurals, verb and adjective forms; Dutch definitions"},
            {"name": "OpenTaal Nederlandse woordenlijst", "license": "Revised BSD and/or CC BY 3.0",
             "url": "https://github.com/OpenTaal/opentaal-wordlist", "what": "spelling check of every form and sentence word"},
            {"name": "Algemene Nederlandse Spraakkunst (e-ANS, Instituut voor de Nederlandse Taal)", "license": "linked, not copied",
             "url": "https://e-ans.ivdnt.org/", "what": "source of every rule; third source for six irregular verbs, auxiliaries and de/het lists (word lists only)"},
        ],
        "linkOnly": [
            {"name": "Woordenlijst Nederlandse Taal (Taalunie)", "url": "https://woordenlijst.org/",
             "why": "the terms of use do not allow copying its content; the app links to it per word"},
        ],
    }
    with open(os.path.join(out, "meta.json"), "w", encoding="utf-8") as fo:
        json.dump(meta, fo, ensure_ascii=False, separators=(",", ":"))

    total = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(out) for f in fs)
    print(f"written: e {len(e_keys)}, f {len(f_keys)}, en {len(en_keys)} shards; {total/1e6:.1f} MB; {time.time()-t0:.0f}s")

if __name__ == "__main__":
    main()
