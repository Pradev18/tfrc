# WhatsApp production rollback runbook

**Default rollback does not drop tables or customer inquiries.**

1. Set `WA_BOT_ENABLED=false` immediately (emergency disable) and restart the Node app.
2. Set `WA_BOT_STAFF_MESSAGING_ENABLED=false` if it was enabled.
3. Confirm marketing drafts remain non-sending (no campaign dispatcher to disable beyond env flags).
4. Preserve `CustomerInquiry`, carts, eligibility reviews, consent rows, receipts.
5. Redeploy last known-good application commit from `samtfrc-projects/tfrc` `main` via Hostinger.
6. Verify storefront catalogues, admin login (including login-approval email if used), PDF report module (`WHATSAPP_*` path).
7. Confirm original business WhatsApp number still works for staff (outside Cloud API bot).
8. Investigate logs (`UNCERTAIN` receipts, inquiry failures, lease errors) without exposing secrets or raw phones.
9. If a dependency override caused runtime issues, roll back that application commit; do not `npm audit fix --force` on Hostinger.
10. Database rollback is last resort and requires separate approval — prefer forward fixes; never `migrate reset` / drop WhatsApp tables during incident response.
