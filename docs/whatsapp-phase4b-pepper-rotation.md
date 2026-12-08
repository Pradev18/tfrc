# WA_BOT_CUSTOMER_PEPPER — generation and rotation

## Generate (never commit the value)

```bash
openssl rand -base64 32
```

Store only in Hostinger / secret manager env vars. Do not put production peppers in git, chat logs, or screenshots.

## Usage

- Database runtime HMAC-SHA256s the normalized recipient digits with this pepper before any session/receipt write.
- Missing or short pepper → automation skips sends (fail closed); no uncontrolled Graph traffic.

## Rotation strategy

1. Introduce `WA_BOT_CUSTOMER_PEPPER_PREVIOUS` (optional dual-read) in a future Phase if live sessions exist.
2. For first production cutover (no prior hashed sessions): set a single new pepper, deploy, then enable `WA_BOT_SESSION_BACKEND=database` only after migration approval.
3. If rotating after sessions exist:
   - Deploy code that accepts **current** or **previous** pepper for lookup.
   - Rewrite session/receipt `customerKey` rows to the new hash offline (authorized maintenance).
   - Remove previous pepper after the rewrite window (≤8 days aligns with receipt/marker retention).
4. Never log either pepper value.

## Retention alignment

| Item | Duration |
|------|----------|
| Session inactivity TTL | 7 days |
| Terminal receipt retention | 8 days |
| Deletion marker retention | 8 days |
| Stale inbound rejection | >7 days old |
