"""The real counts the masker's token count is held to: services/masker/src/ner/testing/tokens.recorded.json.

For each text given (JSONL on standard input, one {"text": ...} a line, in the order of services/masker/src/ner/testing/tokenTexts.ts's
tokenTexts()), what the runtime's library makes of it with the manifest's labels as the runtime asks them: the tokens of its text
(gliner2 2.1.0's record, the subword tokens after [SEP_TEXT]; none for a text of spaces alone, which the runtime does not read), and
the sha256 of the words its splitter reads the text in, joined by NUL, as written (the text ended with the period the library adds),
the first 16 hex digits. Run with the runtime's own interpreter, its environment made from this folder's lock:

  python -I tokens_record.py <weights dir> <model.json> < texts.jsonl > tokens.recorded.json
"""
import hashlib
import json
import sys

sys.dont_write_bytecode = True


def main():
    weights, manifest_path = sys.argv[1:3]
    manifest = json.load(open(manifest_path, encoding="utf-8"))
    pinned = next(f["sha256"] for f in manifest["files"] if f["path"] == "tokenizer.json")
    if hashlib.sha256(open(f"{weights}/tokenizer.json", "rb").read()).hexdigest() != pinned:
        sys.exit("tokenizer.json is not the manifest's")
    from importlib.metadata import version
    from gliner2 import GLiNER2

    model = GLiNER2.from_pretrained(weights)
    proc = model.processor
    proc.change_mode(is_training=False)
    schema = proc._resolve_schema(model.create_schema().entities([label for label, _, _ in manifest["labels"]]))
    counts, words = [], []
    texts = [json.loads(line)["text"] for line in sys.stdin if line.strip()]
    for text in texts:
        read = proc._normalize_text(text)
        surfaces = [w for w, _, _ in proc.word_splitter(read, lower=False)]
        words.append(hashlib.sha256("\x00".join(surfaces).encode("utf-8")).hexdigest()[:16])
        if not text.strip():
            counts.append(0)
            continue
        record = proc._transform_record({"text": read, "schema": json.loads(json.dumps(schema))}, max_len=None, build_targets=False)
        counts.append(sum(1 for m in record.mapped_indices if m[0] == "text"))
    every = hashlib.sha256("\x00".join(texts).encode("utf-8")).hexdigest()
    out = {
        "recorded": "the runtime's pinned environment: gliner2 %s, tokenizers %s, transformers %s, Python %s" % (
            version("gliner2"), version("tokenizers"), version("transformers"), sys.version.split()[0]),
        "tokenizer": pinned,
        "texts": len(texts),
        "textsSha256": every,
        "tokens": counts,
        "words": words,
    }
    json.dump(out, sys.stdout, separators=(",", ":"))
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
