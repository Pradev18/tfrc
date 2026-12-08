# Phase 4B — Database-backed WhatsApp runtime

## Runtime flow

```
Signed webhook POST (awaited end-to-end)
  → signature verify
  → WA_BOT_ENABLED + test recipient gates
  → [database backend]
       hashCustomerKey(HMAC-SHA256, WA_BOT_CUSTOMER_PEPPER)
       reject stale timestamp (>7d)
       claimMessageReceipt (atomic)
       acquireCustomerProcessingLease
       load/save session (versioned)
       handle conversation (discovery/eligibility)
       markReceiptSending
       Graph API (outside DB txn)  ← acceptance ≠ delivery/read
       markReceiptSent | UNCERTAIN | RETRYABLE | FAILED
       releaseCustomerProcessingLease
  → HTTP 200 or 500(retry)
```

File backend (`WA_BOT_SESSION_BACKEND=file`) remains the **unchanged production default**.

## Hostinger

All automation is awaited inside the webhook handler. No background queues.
For future production scale (without Redis): durable inbox table + separate worker process on the same Hostinger plan, or Meta-paced retries via HTTP 500 — design only until approved.

## Retention

| Item | Value |
|------|-------|
| Session TTL | 7 days |
| Receipt retention | 8 days |
| Deletion marker | 8 days |
| Stale inbound reject | >7 days |
