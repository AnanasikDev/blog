"""Cut the Dutch Wiktionary dump down to what parse_nlwikt.py reads.

Input:  nlwiktionary-latest-pages-articles.xml.bz2 (https://dumps.wikimedia.org/nlwiktionary/latest/)
Output: <out>/nld.jsonl.gz         Dutch sections ({{=nld=}}) of main-namespace pages
        <out>/vervoeging.jsonl.gz  conjugation subpages ("lopen/vervoeging")

Run with: python -I tools/taallab/split_nlwikt.py <dump.xml.bz2> <out dir>
"""
import bz2, gzip, html, json, re, sys


def main():
    src, out = sys.argv[1], sys.argv[2]
    fo = gzip.open(out + "/nld.jsonl.gz", "wt", encoding="utf-8")
    fv = gzip.open(out + "/vervoeging.jsonl.gz", "wt", encoding="utf-8")
    n = v = 0
    title = ns = None
    buf = None
    with bz2.open(src, "rt", encoding="utf-8") as f:
        for line in f:
            if buf is None:
                if "<title>" in line:
                    title = html.unescape(re.search(r"<title>(.*)</title>", line).group(1)); continue
                if "<ns>" in line:
                    ns = int(re.search(r"<ns>(\d+)</ns>", line).group(1)); continue
                if "<text" not in line or ns != 0: continue
                head, rest = line.split(">", 1) if ">" in line else (line, "")
                if head.rstrip().endswith("/"): continue
                if "</text>" in rest:
                    text = rest[: rest.index("</text>")]
                else:
                    buf = [rest]; continue
            else:
                if "</text>" not in line:
                    buf.append(line); continue
                buf.append(line[: line.index("</text>")])
                text = "".join(buf); buf = None
            t = html.unescape(text)
            if title.endswith("/vervoeging"):
                fv.write(json.dumps({"t": title, "x": t}, ensure_ascii=False) + "\n"); v += 1
                continue
            i = t.find("{{=nld=}}")
            if i < 0: continue
            m = re.search(r"\n\{\{=[a-z-]+=\}\}", t[i + 9:])
            fo.write(json.dumps({"t": title, "x": t[i: i + 9 + m.start()] if m else t[i:]}, ensure_ascii=False) + "\n"); n += 1
    fo.close(); fv.close()
    print(f"dutch pages {n}, conjugation pages {v}")


if __name__ == "__main__":
    main()
