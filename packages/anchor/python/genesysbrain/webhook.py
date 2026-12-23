"""Whether a message an account service posted to a program's address is the service's own: the check of its `gb-signature` header,
`t=<unix seconds>,v1=<hex>`, an HMAC-SHA256 keyed with the endpoint's whole secret over the time as written, a dot and the body's bytes.
While a secret is rotated the header carries a `v1` of each, and any one that matches proves the message. The time is signed, so an old
message sent again is refused past the tolerance. The twin of packages/sdk/src/webhook.ts; both answer the webhooks of
packages/sdk/account-vectors.json."""

import hashlib
import hmac
import re
import time

from .secret import Secret

_PART = re.compile(r" *(t|v1) *= *([0-9A-Fa-f]+) *")


def verify_account_webhook(secret, header, body, *, tolerance_seconds=300, now=None):
    """Whether `body`, the bytes or the text exactly as the request carried them, was signed with the endpoint's secret, and lately: the
    signed time within `tolerance_seconds` of `now`, epoch milliseconds, the machine's clock unless given. Asked before the body is parsed:
    JSON written again has other bytes. A header that is None or malformed, and an empty secret, prove nothing."""
    parts = [part.groups() for part in map(_PART.fullmatch, (header or "").split(",")) if part is not None]
    signed_at = next((value for name, value in reversed(parts) if name == "t"), "")
    key = secret.reveal() if isinstance(secret, Secret) else secret
    clock = time.time() if now is None else now / 1000
    # Written so that a clock or a tolerance that is no number refuses too.
    if key == "" or re.fullmatch("[0-9]{1,12}", signed_at) is None or not abs(clock - int(signed_at)) <= tolerance_seconds:
        return False
    sent = body.encode() if isinstance(body, str) else body
    signed = hmac.new(key.encode(), f"{signed_at}.".encode() + sent, hashlib.sha256).digest()
    return any(name == "v1" and len(value) == 64 and hmac.compare_digest(bytes.fromhex(value), signed) for name, value in parts)
