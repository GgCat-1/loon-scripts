"""Sanitize captured JSON responses into repo-safe fixtures.
Removes tokens/account ids/location/contact fields, truncates long strings,
keeps structure + keys that ad-filter rules match on."""
import json, re, sys
SENSITIVE_KEY = re.compile(r"(token|session|cookie|uid|user_?id|account|phone|mobile|email|imei|imsi|device|mac|idfa|idfv|oaid|longitude|latitude|lng|lat|location|address|name|avatar|openid|unionid|auth|sign|secret|password|ticket|ip|flow_id)", re.I)
KEEP_KEYS = {"card_id","dataKey","id","type","biz","module","key"}
LONG_STR = re.compile(r"^[A-Za-z0-9+/=_-]{40,}$")
def sanitize(v, key=""):
    if isinstance(v, dict):
        return {k: sanitize(val, k) for k, val in v.items()}
    if isinstance(v, list):
        return [sanitize(x, key) for x in v[:20]]
    if isinstance(v, str):
        if key in KEEP_KEYS and len(v) <= 60:
            return v
        if SENSITIVE_KEY.search(key):
            return "<redacted>"
        if LONG_STR.match(v):
            return "<redacted-long>"
        if re.search(r"1[3-9]\d{9}", v):
            return "<redacted-phone>"
        if len(v) > 120:
            return v[:60] + "<truncated>"
        return v
    if isinstance(v, (int, float)) and SENSITIVE_KEY.search(key):
        return 0
    return v
if __name__ == "__main__":
    data = json.load(open(sys.argv[1]))
    json.dump(sanitize(data), open(sys.argv[2], "w"), ensure_ascii=False, indent=1)
    print("sanitized", sys.argv[2])
