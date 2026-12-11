# PayHere — card payments (M6)

PayHere is the Sri Lankan gateway chosen in [technology.md](technology.md): it takes local cards,
it settles to a Sri Lankan bank account, and it needs no merchant account with an international
acquirer. This document is both the design and the write-up of M6's *PayHere account research*
task.

Everything below about PayHere's own behaviour was read from
`https://support.payhere.lk/api-&-mobile-sdk/checkout-api` on **2026-12-06**. Where the
documentation is silent, this says so rather than guessing.

## Two halves, and they are not equal

| | Checkout | Notification |
|---|---|---|
| Who starts it | The customer's browser | PayHere's servers |
| What it is | A form we build and they POST | The only report that money moved |
| If it goes wrong | The customer sees an error and retries | The business never learns about a payment |
| Authorised by | Nothing — it is public by design | `md5sig`, keyed by the merchant secret |

The asymmetry drives the whole design. A checkout form is advisory and cheap to get wrong. A
notification arrives **once**, over a connection we did not open, from a party we cannot
re-interrogate. So the callback path writes down what it was told *before* it decides anything,
believes nothing that is not signed, and refuses to guess when the message and our own record
disagree.

## The flow

```
customer  ──POST /api/payments/payhere/checkout {token}──▶  API
          ◀──{ actionUrl, fields: { ..., hash } }──────────
          ──POST (form) ─────────────────────────────────▶  sandbox.payhere.lk/pay/checkout
                                                               │
          ◀──redirect to return_url (NO status params)──────────┤
                                                               │
                        PayHere servers ──POST notify_url──────┘
                                   │
                                   ▼
                 verify md5sig → write payhere_notification → move web_order.payment_status
```

Two consequences of that diagram are easy to get wrong:

1. **`return_url` carries no payment status.** PayHere documents this explicitly. The page the
   customer lands on must read the order from our own database, which may not have heard from
   PayHere yet. A thank-you page therefore shows "we are confirming your payment", not "paid".
2. **`notify_url` must be reachable from the public internet**, and localhost cannot work. Testing
   callbacks locally needs a tunnel.

## The signatures

Both are MD5 over a concatenation with the uppercase MD5 of the merchant secret on the end:

```
hash   = to_upper_case(md5(merchant_id + order_id + amount + currency + UPPER_MD5_SECRET))
md5sig = to_upper_case(md5(merchant_id + order_id + payhere_amount + payhere_currency
                           + status_code + UPPER_MD5_SECRET))
```

MD5 is not our choice; it is what the gateway specifies, and both sides must compute the same
thing. It is used only to prove a message came from someone holding the shared secret, and the
secret never travels. Nothing of ours uses it: passwords are bcrypt (M1), tokens are random bytes
(M8).

Three things that matter more than they look:

- **`hash` is built on the server.** PayHere's documentation says so, and the reason is that
  generating it in the browser would ship the merchant secret to the browser. The checkout form is
  public — the customer can edit the amount before posting it — and `hash` covering the amount is
  exactly what makes editing it pointless.
- **`md5sig` covers `status_code`.** So a `failed` notification cannot be re-posted as a success:
  change the code and the signature stops matching. There is a test for precisely that.
- **The strings are the contract.** `md5sig` is MD5 over the *text* PayHere sent. So
  `PayHereNotificationSchema` keeps every signed field as the raw string it arrived as and never
  coerces it to a number. Parsing `"1000.00"` and formatting it again happens to produce the same
  text today, and would produce different text the first time PayHere sends a currency with no
  decimals — and the failure would look exactly like a forged signature. Numbers are derived only
  after the signature has been checked.

## What a status code means here

| `status_code` | PayHere | `web_order.payment_status` |
|---|---|---|
| `2` | success | **`authorised`** |
| `0` | pending | `pending` (no change) |
| `-1` | canceled | `failed` |
| `-2` | failed | `failed` |
| `-3` | chargedback | **nothing — see below** |

`2` becomes **authorised, not settled.** The gateway taking a customer's money and that money
reaching Jogy's bank account are days apart, and `PAYMENT_STATUSES` already separates them
("A card payment is not cash in the bank until it is settled"). Marking it settled on the
notification would overstate the bank balance by every unsettled card order — which is problem P1,
working capital, reported wrongly.

`-3` has **no payment status at all**, and the integration says so instead of choosing one. A
chargeback is the bank taking money back after a dispute. `refunded` would say Jogy chose to give
it back; `refund_pending` would say Jogy had started doing so. Both misstate what happened, in the
direction that makes the business look better. So the notification is recorded with outcome
`no_payment_status`, flagged on the reconciliation screen, and the order's status is left alone.
**Adding a `chargedback` status is an open question for M8**, who own that column.

## Exactly once

The same mechanism as the sync endpoint and the credit ledger, for the same reason: the message may
arrive more than once and must only count once.

`payhere_notification` has a unique index on `(order_id, payment_id, status_code)`. The handler
inserts with `ON CONFLICT DO NOTHING` and acts **only if a row comes back**. A resend inserts
nothing, so it changes nothing — there is no separate "have I seen this?" query to race against.

A notification can only move an order **out of `pending`**. Everything after that belongs to
someone else: `settled` is the bank, `refunded` is the owner. So a late message cannot walk an
authorised order backwards, and a second success cannot re-apply itself. Those are recorded as
`stale`.

## When the gateway and our own record disagree

`md5sig` proves a notification was not tampered with in flight. It does **not** prove the amount is
right. The handler compares `payhere_amount` against the order's own total and, if they differ,
records `amount_mismatch` and **leaves the payment status alone**.

That catches a customer charged the wrong amount, and a valid notification replayed against a
different order. Marking such an order paid would make a shortfall invisible — nobody looks at an
order that says paid.

Likewise a notification naming an `order_id` we do not have is recorded as `unmatched_order` with
a null `web_order_id`, never dropped. Money with no order is the single most important row on that
table to be able to find.

### The outcomes

| Outcome | Meaning | Needs a person |
|---|---|---|
| `applied` | The order's payment status moved | no |
| `duplicate` | PayHere repeated an event we already have | no |
| `stale` | True but too late, or already the case | no |
| `unmatched_order` | A payment for an order that is not in this system | **yes** |
| `amount_mismatch` | Charged something other than the order total, or in another currency | **yes** |
| `no_payment_status` | A chargeback | **yes** |

`GET /api/payments/payhere/reconciliation` returns the three that need a person by default, with a
count, so the owner sees them on purpose rather than by accident.

## Only verified notifications are stored

A notification that fails the signature check is **not** written to `payhere_notification`. It did
not come from PayHere, and storing it would let anyone who can reach a public URL write rows into
the reconciliation table. It is logged with the order id alone — not the body, which is not ours to
keep — and answered `403`.

A failed check is either a forgery or a merchant-secret mismatch after a deployment, and from the
server's position the two are indistinguishable. Hence the group validation on the five `PAYHERE_*`
environment values: a half-configured gateway fails at start-up instead of on a customer's payment.

## What is deliberately not stored

PayHere sends `card_holder_name` and `card_expiry` for card payments. Neither is kept: nothing here
needs them, and the less card data the system holds the better. `card_no` **is** kept, because
PayHere has already masked it to the last four digits and that is what a customer quotes when they
telephone about a payment.

The raw request body is not kept either. The named columns cover reconciliation, and keeping the
whole body would mean keeping the two fields just excluded.

## Account research — what setting this up actually requires

- **Sandbox and live are separate accounts.** Sign up at `sandbox.payhere.lk/merchant/sign-up`;
  nothing carries across.
- **The merchant secret is issued per domain.** Portal > Integrations > *Add Domain/App*, enter the
  top-level domain, *Request to Allow*, then **wait up to 24 hours for approval**. Staging and
  production are different domains and so need different secrets. This lead time belongs in the
  stage-3 plan in [rollout.md](rollout.md).
- **Live checkout must POST to `https://www.payhere.lk/pay/checkout`** — with the `www`. Without
  it, error `PH-0022`.
- **Sandbox test cards** (only these succeed; any other card fails): Visa `4916217501611292`,
  MasterCard `5307732125531191`, Amex `346781005510225`. There are separate cards for insufficient
  funds, limit exceeded, do-not-honor and network error. No money moves in sandbox.
- **"Unauthorized payment request"** means a wrong hash, an unregistered domain, a wrong secret, or
  a missing `Referer` header.

## Not stated in PayHere's documentation

Recorded because these are assumptions, not knowledge, and should be settled in sandbox before
launch:

- **Whether notifications are retried**, and how often. The design does not depend on a retry —
  nothing is lost if a notification is the only one — but a reconciliation job that fetches status
  from PayHere would be the safety net, and it needs their Payment Retrieval API.
- **Whether `order_id` may be reused.** This integration sends `web_order.order_number`, which is
  unique per order but would be *reused* if a customer retried after a failed payment. Untested
  against the real gateway.
- Whether `custom_1` / `custom_2` are always present on the callback.

## The customer's path through it

| Page | What it does |
| --- | --- |
| `/checkout` | Offers **Cash on delivery** or **Card payment**. A card order needs an email, because PayHere sends the receipt there and the API refuses a card order without one — so the form stops it before the order exists rather than after. |
| `/checkout/pay/[token]` | Asks the API for the form fields and posts them to PayHere. Submitted automatically, with a real button that works without JavaScript. Says plainly when it is the sandbox. |
| `/checkout/payment-complete` | `PAYHERE_RETURN_URL`. Says the payment was **submitted**, never that it succeeded: PayHere passes no status here and the signed callback is the only word that counts. |
| `/checkout/payment-cancelled` | `PAYHERE_CANCEL_URL`. Nothing charged, order kept, and a way back to pay. |
| `/track/[token]` | Shows the payment status from our own database, and offers the card payment again while the order is in a status `PAYHERE_PAYABLE_FROM` allows. |

The order is placed **before** the customer is sent to the gateway. A payment that is cancelled,
declined, or abandoned with the tab therefore leaves an order that can be paid on a second
attempt, and that the owner can see waiting — rather than a basket that vanished.

The tracking token is held in `sessionStorage` while the customer is away (`lib/order-token.ts`),
because the return URL is one fixed address with no order in it. Session, not local: the token is
the order's only secret and these computers get shared.

## Recording a shop payment in the van

Once PayHere confirms the collection, the rider selects **In full** or **In part** on the POS
Payment screen, chooses **Card (PayHere)** and records the amount on the PayHere receipt. The
device saves the sale and payment together offline. Sync applies the payment to the shop balance.
**All credit** saves only the sale.

## Still to come

- **Settlement.** `settled` is still only reachable by hand. Confirming it automatically needs
  PayHere's Business / Payment Retrieval API and a live merchant account.
- **Refunds**, which are a portal action today.
- **Starting a card charge on the POS** requires a separate provider integration.
- A `chargedback` payment status, if M8 agree to add one.
