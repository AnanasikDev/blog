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
| Frequency | FrequencyWords `nl_50k.txt` (OpenSubtitles 2018) | CC BY-SA 4.0 | word ranks, "level" hints, starter words |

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
python -I tools/taallab/build_dict.py --wikt nl.jsonl.gz --en2nl en2nl.jsonl.gz --freq nl_50k.txt \
    --tatoeba tatoeba/ --out static/taallab/dict                                                # ~5 min
```

The output is ~30 MB in ~2,500 small files (≈ 7.5 MB gzipped). A new build gets a new `meta.json` version, so the
service worker drops its cached copy of the old dictionary.

## Tests

```sh
node --test tools/taallab/test/
```

They run the core logic (checking answers, word order, FSRS, import/validate/export, backup format, queue) in Node,
and check facts in the built data (huis → het/huizen, opbellen is separable, vergeten takes is/heeft, …).
