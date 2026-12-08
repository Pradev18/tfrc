# TFRC WhatsApp assistant — owner guide

## How the shopping assistant works

Customers message the WhatsApp Cloud number, browse **approved** catalogues, search products (including SKU / item code), manage a cart, and submit a **sales inquiry**.  
This is **not** payment capture, stock reservation, or delivery booking. Sales must confirm every inquiry manually.

## Customer journey (summary)

Hi → Welcome → Explore / Search / Quick paths → Product → Quantity → Cart → Checkout details → Confirm → Inquiry reference.  
Also: Past inquiries → rebuild cart → new inquiry; Support → human takeover; STOP / إلغاء for marketing opt-out.

## How staff approve or restrict products

1. Admin → **WhatsApp review** (`/admin/whatsapp-eligibility`).
2. Search / filter products.
3. Approve only items that may appear on WhatsApp.
4. Restrict items that must never appear.
5. After catalogue content changes, products may need **re-review** (content hash).

Do **not** bulk-approve the entire inventory. Missing review = hidden (UNREVIEWED).

## How inquiries appear

WhatsApp checkouts create rows in the existing admin inquiry list. Handle them like website inquiries.

## Support and human takeover

Customers can request support. Automation pauses until staff **Resume bot** in Admin → **WhatsApp customers**, or the customer returns via Menu.  
Live staff replies still use the normal WhatsApp Business workflow. Dashboard “staff reply” is **draft/mocked** until separately enabled — it is **not** a live inbox replacement.

## Repeat ordering

Past inquiries can rebuild a cart from **that customer’s** history using **current** eligibility and prices. Nothing auto-resubmits.

## Analytics and marketing

Analytics are privacy-minimised counters (hashed customer keys).  
Marketing is **preparation only** (consent, drafts, CTWA helpers). No campaign sends until you approve templates, opt-ins, and activation. STOP / إلغاء opts out of marketing without blocking shopping/support.

## Emergency disable

Ask the operator to set `WA_BOT_ENABLED=false` on Hostinger and restart. Shopping automation stops; the website and PDF WhatsApp sender (`WHATSAPP_*`) are separate.

## Outstanding business decisions (owner)

- Final registered business details on WhatsApp profile  
- Who approves products for WhatsApp  
- Delivery, payment, and refund policies (must match privacy/terms)  
- Customer data retention periods  
- Who owns human support coverage  
- Marketing template / campaign approval  
- Final launch approval and original-number onboarding timing  

Do not invent these rules in software without owner input.

## Costs

Meta conversation charges change over time — check Meta Billing. Hostinger and Neon usage also apply. No fixed prices are hardcoded in this guide.
