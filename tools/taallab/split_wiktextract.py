# Split the wiktextract dump (all languages, jsonl.gz) into Dutch entries and English entries with Dutch translations.
# Usage: python -I tools/taallab/split_wiktextract.py raw-wiktextract-data.jsonl.gz nl.jsonl.gz en2nl.jsonl.gz
import gzip, json, sys, time
src, out_nl, out_en = sys.argv[1:4]
t0 = time.time(); n = a = b = 0
with gzip.open(src, "rb") as fi, gzip.open(out_nl, "wb") as fn, gzip.open(out_en, "wt", encoding="utf-8") as fe:
    for raw in fi:
        n += 1
        if b'"lang_code": "nl"' not in raw: continue
        d = json.loads(raw)
        lc = d.get("lang_code")
        if lc == "nl":
            fn.write(raw); a += 1
        elif lc == "en":
            tr = []
            for t in d.get("translations") or []:
                if t.get("lang_code") == "nl" and t.get("word"):
                    tr.append({k: t[k] for k in ("word", "sense", "tags") if k in t})
            if tr:
                fe.write(json.dumps({"w": d["word"], "p": d.get("pos"), "t": tr}, ensure_ascii=False) + "\n"); b += 1
        if n % 1000000 == 0: print(n, a, b, int(time.time()-t0), flush=True)
print("done", n, a, b, int(time.time()-t0))
