// A name or a value larger than 1,024 bytes of UTF-8 is redacted, never truncated nor left in clear, and counted: its
// canonical is the registry's, which the codec holds in 1,024 bytes and refuses past them. A Tier 3 value has no canonical:
// its tag stands whatever its length, the codec holding it past its family's cap as too_long. A truncated canonical would
// be another identity; a value in clear would leave the masker. The detectors bound their own spans (an e-mail at 254
// characters); the spans that can be large are a model's, or a name's grown by the extension. The masking checks a value's
// surface and its canonical, which NFKC can make longer than the surface (pipeline/mask.ts, pipeline/derived.ts); the bound
// is a canonical's width (codec/content.ts, CANONICAL_BYTES).

export function utf8Length(text: string): number {
    return Buffer.byteLength(text, 'utf8');
}
