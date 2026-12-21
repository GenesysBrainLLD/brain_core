"""The pieces of the pinned tokenizer that the masker counts a word's tokens with: services/masker/src/ner/pieces.txt.

The model reads a text in words, each lowercased and tokenized alone (gliner2 2.1.0, processor.py), and its tokenizer is a unigram
model (tokenizer.json: the normalizer NFC, the word start U+2581 written before every word, no byte fallback). A word that is ASCII
once lowercased can be read only in the pieces whose every character is ASCII but a capital, or U+2581: no other piece matches a
part of it, so its tokens over these pieces are its tokens over the whole vocabulary. The masker counts such a word exactly, and any
other word by a bound that never counts fewer (services/masker/src/ner/tokens.ts). The vocabulary's lowest score is written in
pieces.txt's header: an unknown character's score is it less 10 (the library's Unigram, its unknown penalty).
  python -I pieces.py <weights dir> <model.json> <out pieces.txt>
"""
import hashlib
import json
import sys

sys.dont_write_bytecode = True


def main():
    weights, manifest_path, out = sys.argv[1:4]
    manifest = json.load(open(manifest_path, encoding="utf-8"))
    pinned = next(f["sha256"] for f in manifest["files"] if f["path"] == "tokenizer.json")
    raw = open(f"{weights}/tokenizer.json", "rb").read()
    if hashlib.sha256(raw).hexdigest() != pinned:
        sys.exit("tokenizer.json is not the manifest's")
    tokenizer = json.loads(raw.decode("utf-8"))
    model = tokenizer["model"]
    if model["type"] != "Unigram" or model.get("byte_fallback") is not False:
        sys.exit("not the unigram model without byte fallback the count reads")
    vocab = model["vocab"]
    lowest = min(score for _, score in vocab)

    def readable(piece):
        return piece != "" and all(c == "\u2581" or (ord(c) < 0x80 and not "A" <= c <= "Z") for c in piece)

    kept = [(piece, score) for piece, score in vocab if readable(piece)]
    for piece, _ in kept:
        if any(ord(c) < 0x20 or ord(c) == 0x7F for c in piece):
            sys.exit("a piece holds a control character, which this file's form cannot carry")
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write("// The pieces of fastino/gliner2-privacy-filter-PII-multi's tokenizer (revision e40819b10177c9b9cdea62a3ece5cfdebd921e01,\n")
        f.write(f"// tokenizer.json sha256 {pinned}), the model's licence, Apache-2.0: those whose every character is ASCII but a capital,\n")
        f.write("// or U+2581, the word start. Written by services/masker/ner-runtime/pieces.py; read by services/masker/src/ner/tokens.ts.\n")
        f.write("// Changed by GenesysBrain, LLC: only these pieces of that tokenizer's vocabulary, with their scores, are kept; see NOTICE.\n")
        f.write(f"// The vocabulary's lowest score: {lowest!r}. Pieces: {len(kept)} of {len(vocab)}.\n")
        for piece, score in kept:
            f.write(f"{score!r}\t{piece}\n")


if __name__ == "__main__":
    main()
