# Taallab — data and tests

Taallab (`{{< taallab >}}`, code in `assets/js/taallab/`) is a static app. Its dictionary is plain JSON in
`static/taallab/dict/`, built by `build_dict.py` from open data. Nothing personal is in the repo: words a visitor
saves, imports and backups stay in their browser (IndexedDB `taallab`).

## Sources and licences

| What | Source | Licence | Used for |
|---|---|---|---|
| Dutch entries | English Wiktionary, via wiktextract (mirror: `huggingface.co/datasets/DataDock/wiktextract`, file `2026-10-01.jsonl.gz`, ~3 GB; kaikki.org has the same data) | CC BY-SA 4.0 | lemmas, glosses, de/het, plurals, verb forms, is/heeft, IPA, audio file names, synonyms |
| Sentences | Tatoeba exports (`downloads.tatoeba.org/exports/`) | CC BY 2.0 FR | example sentences with English translations and authors |
| Audio (links only) | Tatoeba (`sentences_with_audio`), Wikimedia Commons | CC BY-NC 4.0 / per file | played from those sites, only after the visitor allows it |
| Frequency | FrequencyWords `nl_50k.txt` (OpenSubtitles 2018) | CC BY-SA 4.0 | word ranks, frequency bands, starter words |
| Second source | Dutch Wiktionary dump (`dumps.wikimedia.org/nlwiktionary/latest/`) | CC BY-SA 4.0 | de/het, plurals, verb forms checked against English Wiktionary |
| Spelling | OpenTaal word list (`github.com/OpenTaal/opentaal-wordlist`) | BSD / CC BY 3.0 | every expected form and every Tatoeba sentence word must be in it |
| Grammar | ANS, Algemene Nederlandse Spraakkunst (`e-ans.ivdnt.org`) | links only; short word lists transcribed with section number | rules, tendencies, both-auxiliary notes; every rule in the app links its section |
| Texts | nl.wikipedia (API in the browser, after consent; offline list `dict/texts.json`) | CC BY-SA 4.0 | "Zoek een tekst"; each text keeps title, permanent link, authors link, licence |
| Link only | Woordenlijst (woordenlijst.org), news sites, WikiKids | not copied | links in the dictionary panel and in "Zoek een tekst" |

**What counts as verified.** A form is the expected answer only when English and Dutch Wiktionary agree and
OpenTaal has it (`v.f` in `verbs.json`, `k` = how many sources agreed per fact). A form found in one source and in OpenTaal is
accepted but never asked (`v.x`). Where the sources disagree the item is left out (e.g. `meta.json` lists no noun
whose article differs). Sentences come from Tatoeba members who list Dutch as their native language, without
problem tags, with every word in OpenTaal. Each exercise item carries `src` and `check` (`core/items.js`).

The derived files in `static/taallab/dict/` are under CC BY-SA 4.0 (Wiktionary, FrequencyWords); every Tatoeba
sentence keeps its id and author. `meta.json` lists the sources; the app's "Over & bronnen" page shows them.

Vendored code: `assets/js/taallab/vendor/fflate.js` (MIT), `static/taallab/vendor/sql-wasm.*` (sql.js 1.13, MIT),
`static/taallab/vendor/fzstd.js` (0.1.1, MIT). The last two load only when an `.apkg` file is imported.

## Rebuilding the dictionary

Downloads (put them outside the repo):

```sh
curl -LO https://huggingface.co/datasets/DataDock/wiktextract/resolve/main/2026-10-01.jsonl.gz
curl -LO https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/nl/nl_50k.txt
# Tatoeba: nld_sentences_detailed.tsv, eng_sentences.tsv (per_language/…), links (nld-eng), user_languages.csv,
# sentences_with_audio.csv — from https://downloads.tatoeba.org/exports/ ; unpack the .bz2 files into one folder
```

Then:

```sh
python -I tools/taallab/split_wiktextract.py 2026-10-01.jsonl.gz nl.jsonl.gz en2nl.jsonl.gz   # ~15 min
python -I tools/taallab/split_nlwikt.py nlwiktionary-latest-pages-articles.xml.bz2 nlwikt/        # ~10 min
python -I tools/taallab/parse_nlwikt.py nlwikt/ nlwikt.json.gz
python -I tools/taallab/build_dict.py --wikt nl.jsonl.gz --en2nl en2nl.jsonl.gz --freq nl_50k.txt \
    --tatoeba tatoeba/ --nlwikt nlwikt.json.gz --opentaal opentaal/ --out static/taallab/dict    # ~5 min
node tools/taallab/fetch_texts.mjs        # offline texts → static/taallab/dict/texts.json (slow on purpose)
```

`opentaal/` holds `wordlist.txt`, `basiswoorden-gekeurd.txt` and `flexies-ongekeurd.txt` from the OpenTaal
repository. Besides the dictionary the build writes `verbs.json` (~2 MB: 2,500 verbs, forms, native example
sentences per tense/person) and `dehet.json` (~0.7 MB: meaning pairs, same-meaning words, adjectives, phrases);
the app asks before loading either.

The output is ~30 MB in ~2,500 small files (≈ 7.5 MB gzipped). A new build gets a new `meta.json` version, so the
service worker drops its cached copy of the old dictionary.

## Tests

```sh
node --test tools/taallab/test/
```

They run the core logic (checking answers, word order, FSRS, import/validate/export, backup format, queue) in Node,
and check facts in the built data (huis → het/huizen, opbellen is separable, vergeten takes is/heeft, …).
`items.test.js` blocks unverified items: every example sentence is a native Tatoeba sentence whose gaps hold real
forms, every noun used for de/het has one article the dictionary agrees with, every phrase agrees with the ANS rule
(die/dat, adjective -e), every pair has two sources, every offline text has its attribution; plus the finish checks
(loopt jij / jij kan / een grote huis / an all-het round / the log export / listening categories).
