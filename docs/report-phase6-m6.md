# Phase 6 — M6: Offline architecture and payment processing

**Module M6 · JogyLink** — the report section for offline sync, the credit ledger and card
payments. It records what was built, the decisions that shaped it, the alternatives rejected and
why, and what is still open. Cross-references point at the design documents that carry the detail:
`docs/sync.md`, `docs/credit-ledger.md`, `docs/payhere.md` and `docs/m6-code-reuse.md`.

---

## 1. The problem this phase answers

Jogy Products delivers sweets to retail shops and supermarket outlets by lorry. A worker runs a
route, bills each shop on a handheld, takes part of the money in cash and leaves the rest on
credit. Two facts about that
setting decide the whole architecture:

1. **There is frequently no network.** Not slow — absent, for hours.
2. **A sale is money that has already changed hands.** By the time a device could tell the worker
   "that did not save", the sweets are on the shelf and the cash is in the bag.

A system that treats a sale as a request to the server, to be confirmed or refused, is therefore
the wrong shape. The sale has already happened. The only honest question is how the record of it
reaches the server, and what happens when it arrives late, twice, or out of order.

The second half of the phase, card payments, has the mirror-image problem. A payment gateway is a
third party that tells us about money we did not watch move, over a channel we do not control,
possibly more than once, possibly for an order we do not recognise.

Both halves are the same engineering problem in the end: **accepting facts from an unreliable
source without ever double-counting money.**

---

## 2. Offline architecture

### 2.1 The founding principle: a sale is an immutable fact

The device does not hold "pending requests". It holds facts that have happened, each with an
identity it generated itself — a uuid, assigned on the lorry, before any server has seen it.

That single decision removes most of the usual distributed-systems difficulty. Because the device
names the fact, the same fact can be offered to the server any number of times and still be one
fact. There is no window in which the device does not know what it just did.

### 2.2 The outbox pattern

A sale is written to the device's SQLite database **and** queued in an `outbox` table in one
transaction (`docs/sync.md`, "The outbox pattern"). All or nothing: a bill cannot exist without
its outbox row, and a queued event cannot refer to a bill that was never stored.

This matters more than it sounds. The common alternative — write the sale, then enqueue it — has a
failure window of a few milliseconds in which a crash or a dying battery produces a sale that will
never be uploaded. On a device carried on a lorry all day, "a few milliseconds, rarely" becomes
"some shop's money, eventually".

### 2.3 Exactly-once, enforced by the database rather than by code

Every event carries the device's uuid, and every insert on the server is
`INSERT … ON CONFLICT DO NOTHING` against a unique key. The insert *is* the idempotency check: if
it inserts nothing, this event has been seen, and the server says so without doing any work twice.

This is deliberately not implemented as "check whether it exists, then insert". That pattern has a
race between the check and the insert, and two retries arriving together — exactly what a flaky
link produces — can pass the check simultaneously. Pushing the guarantee into a unique index means
the database, which serialises writes anyway, is the thing enforcing it.

The same shape appears three times in M6: `outbox.uuid` on the device, `credit_entry.source_uuid`
in the ledger, and the `(order_id, payment_id, status_code)` index on `payhere_notification`. One
idea, applied consistently, is easier to reason about than three mechanisms.

### 2.4 Three outcomes, not two

A naive sync endpoint answers "accepted" or "rejected". `/sync` answers three ways
(`docs/sync.md`, "Three outcomes, not two"):

| Outcome | Meaning | Device behaviour |
|---|---|---|
| **Accepted** | Stored | Mark synced, stop sending |
| **Deferred** | We cannot store this *yet*, and that is our fault | Keep queued, retry |
| **Rejected** | This event is wrong and will never be storable | Stop retrying, show a person |

The middle case is the one that earns its place. Two kinds of event are deferred today. **Returns at
`v: 1`**, which is what the app on the lorry
still writes: `v: 2` returns are now accepted and stored by M7 together with the shop’s credit
in one transaction (#79), so only the device half of this remains. And **sales by weight**,
because M5's `sale_line` has an integer `qty` and no unit of measure, so 250 g priced per
kilogram would land as a bill a thousand times too big.

Both are gaps on **our** side of a contract between modules. Calling them rejections would tell a
worker their sale was invalid, and would discard it. Calling them accepted would store a wrong
number. Deferring keeps the event safe on the device until the contract catches up, and nothing on
the device changes when it does. An endpoint that can only accept or reject has to choose between
lying and losing data.

### 2.5 Money is integer cents on the wire

Every amount crossing the sync boundary is an integer number of cents. Floating-point rupees
accumulate representation error across a day of arithmetic, and a ledger that is a few cents out
is a ledger nobody trusts — which in practice means a ledger nobody uses.

### 2.6 Days are Colombo days

"Today's sales" and the credit ageing buckets are computed against Asia/Colombo midnight, not UTC
and not the device clock. A UTC day boundary falls at 05:30 local, which would split a single
round across two days; and a device whose clock is wrong should not be able to reclassify debt.
The POS route list (#86, in review at the time of writing) applies the same rule to decide
whether a shop has been billed "today".

### 2.7 Alternatives considered and rejected

**CRDTs** (`docs/sync.md`, "Why not CRDTs"). CRDTs resolve concurrent *edits* to shared state. The
device never edits shared state: it appends facts it alone authored. Nothing in the domain
converges — two workers cannot bill the same shop for the same sale — so a CRDT would add a large
amount of machinery to solve a conflict that cannot occur.

**An off-the-shelf sync library.** The libraries that fit this shape assume either a document
store or a schema the server also owns. The hard part here is not moving rows; it is the
module-boundary semantics of §2.4 — knowing that a return is deferrable but a malformed sale is
not. That logic cannot be delegated.

**Reusing the OneShopPOS implementation** (`docs/m6-code-reuse.md`). A reference project was
available with a superficially similar feature set. Its storage layer could not be adapted — it
assumed a different database and carried no outbox — and its `syncManager.ts` was treated as an
anti-pattern: it resolved conflicts by last-write-wins on whole records, which for financial rows
means silently overwriting one shop's sale with another's. The project also carries **no licence**,
so copying its code would have been an infringement regardless of quality. Patterns were studied;
no code was taken.

---

## 3. The credit ledger

The ledger is **a list of movements, not a balance** (`docs/credit-ledger.md`). A sale on credit,
a payment and a return credit are each appended as rows; a balance is derived by summing them.

A stored balance column would be faster to read and is what a first draft usually does. It is also
a number that can disagree with the movements that produced it, and once it does there is no way
to tell which is right. An append-only ledger can be audited: every rupee of a balance can be
traced to the event that created it. For a system whose purpose is telling a shop owner what they
owe, being able to show the working is the feature.

Payments are applied to the **oldest debt first**, which matches both how the business already
works and how the ageing report must read to be meaningful.

---

## 4. Payment processing

### 4.1 The two halves are not equal

The customer-facing half of a card payment — a form, a redirect, a thank-you page — is the visible
part and the easy part. The half that matters is the server-to-server callback, because that is the
only statement about the money that can be trusted. The browser's return from PayHere carries no
reliable status at all: a customer can close the tab, lose signal, or arrive at the success page
having paid nothing.

Accordingly the return page **never claims a payment succeeded**. It gets the customer to their
order page, which reads our own database, which was written from the signed callback.

### 4.2 Signature verification

Both directions are signed with MD5, because the gateway mandates it. This is worth stating
plainly in a report: MD5 is not a secure hash, and it is used here **only** because PayHere's
protocol specifies it. Nothing else in the system does — passwords are bcrypt, tokens are random
bytes. The checkout hash is computed server-side, because it is keyed by the merchant secret and
that secret must never reach a browser.

Signature comparison uses a constant-time comparison rather than string equality, and the signed
fields are kept as **raw strings** rather than parsed values, so the digest is computed over
exactly the bytes PayHere sent. Parsing first — turning `"1350.00"` into a number and back — is a
subtle way to make a valid signature fail, or an invalid one pass.

### 4.3 Status codes, and the one that maps to nothing

PayHere reports five status codes. Four map onto a payment status: success becomes `authorised`,
pending stays `pending`, and both cancelled and failed become `failed`.

The fifth, **chargeback (`-3`), maps to no status at all.** There is no `chargedback` payment
status in the schema, and rather than squeeze a chargeback into `failed` — which would make a
reversal of settled money look like a card that was declined, two very different things for the
owner — the notification is recorded, flagged as needing a person, and the order is left untouched.
Adding the status properly is a schema change raised with M8.

`authorised` is also kept distinct from `settled`. A gateway authorising a payment is not the same
event as money arriving in the business's account, and collapsing them would make reconciliation
against a bank statement impossible.

### 4.4 When the gateway and our record disagree

Every verified notification is recorded, and each is classified:

| Outcome | Meaning | Needs a person |
|---|---|---|
| `applied` | The order's payment status moved | no |
| `duplicate` | PayHere repeated an event we already have | no |
| `stale` | True, but too late, or already the case | no |
| `unmatched_order` | A payment for an order not in this system | **yes** |
| `amount_mismatch` | Charged something other than the order total, or another currency | **yes** |
| `no_payment_status` | A chargeback | **yes** |

The three that need a person are surfaced through a reconciliation endpoint with a count, so the
owner sees them deliberately rather than by chance.

An `amount_mismatch` specifically does **not** mark the order paid. A notification whose amount
does not match the order is either a bug or an attack, and in both cases marking the order paid is
the one irreversible wrong action available.

### 4.5 What is deliberately not stored

The notification table keeps the already-masked card number PayHere sends and **not** the card
holder's name or expiry date. Nothing in the business needs them, and storing them would mean
holding cardholder data with no purpose and real obligations. The cheapest way to secure data is
not to have it.

### 4.6 The order exists before the payment

An order is created first, then the customer is sent to PayHere. A customer who abandons the
gateway page therefore still has an order, and the owner can see it waiting. The retry button on
the customer’s own tracking page is added in #80, in review at the time of writing.

Holding the order until payment succeeded would lose it on every dropped connection — common on
mobile data here, and the failure would be invisible to everyone.

---

## 5. How it is verified

The sync and payment code is tested against a **real PostgreSQL engine** (PGlite), built from the
real migration files, rather than against mocks. This is load-bearing rather than fastidious: the
guarantees in §2.3 live in unique indexes and `ON CONFLICT` clauses, and a mocked database would
assert that the code calls the right functions while proving nothing about whether the constraints
actually hold.

The tests cover, among other cases: the same sale uploaded twice, a batch partly accepted, a reply
replayed after the device already applied it, a notification repeated by the gateway, a
notification whose amount does not match, a chargeback, and a sale whose lines do not add up to its
total.

Approximate counts across the module's areas at the time of writing: ~366 API tests, ~116 POS
tests, ~299 web tests, ~121 shared-component tests.

---

## 6. Known gaps and limitations

Stating these is part of the report rather than an admission against interest: each is a bounded,
documented divergence rather than an unknown.

1. **`SaleLineInputSchema` carries no unit price** (issue **#57**). An offline bill uploaded days
   later is stored by `SalesService` at *today's* price, not the price it was sold at — the one
   thing §2.5 was meant to prevent. It is confined rather than fixed: the credit ledger is posted
   from the device's own total, so **the shop owes what its receipt says**, and only M5's snapshot
   columns disagree. Tests pin both halves down. The fix is a field on another module's contract.
2. **`v: 1` returns are deferred**, pending the app on the lorry moving to M7’s `v: 2` payload.
   `v: 2` returns are accepted and stored with the shop’s credit in one transaction (#79). The
   remaining half is M6’s work.
3. **Sales by weight are deferred**, pending a unit on `SaleLineInputSchema`.
4. **No `chargedback` payment status** (§4.3), pending a schema change with M8.
5. **No route name on the device.** The sync payload carries `routeId` and no label, so the POS
   route list (#86) identifies a round by a short form of its id. Showing an invented "Route 1" to a
   worker whose owner calls it "Route C" would be worse than showing something ugly.
6. **Unpaid card orders have no timeout** and stay `pending` indefinitely. M8's to decide; the
   notification table means any decision can be reconciled against recorded evidence rather than
   guessed.

---

## 7. Reflection

The single most useful decision was §2.1 — treating a sale as a fact the device names, not a
request the server grants. Nearly every other difficulty either dissolved or became a
database constraint.

The decision I expect to be questioned is deferral (§2.4). It adds a third outcome, a state on the
device and a class of event that sits queued indefinitely without being an error. The alternative
was choosing, twice, between discarding a real sale and storing a wrong number, and a system that
handles money should be allowed to say "not yet" rather than being forced to lie in one direction
or the other.

What I would do differently is raise cross-module contract gaps earlier. Both deferral cases and
issue #57 are the same underlying thing: the device knew something the server's schema had no
field for. Those gaps were found while implementing, which is late. Writing the device's payloads
and the server's schemas against each other at the start of the phase — rather than discovering
the mismatch when the first weighed sale refused to upload — would have cost a day and saved more.
