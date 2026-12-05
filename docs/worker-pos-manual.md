# Worker guide: taking returns on the POS

For the van worker. Keep this guide in the van. Once M6 offline storage and the phone camera
adapter are connected in the POS app, every step below works without mobile signal: the phone
saves the return locally and sends it when signal comes back.

## Before you start

- You are signed in and have selected a shop on your active route.
- The phone camera has permission (tap **Allow** when asked).
- The sealed return crate (the **VAN-QUARANTINE** crate) is in the van.

## Which screen do I use?

| What the shop hands back | Screen |
|---|---|
| Whole, unopened packs | **Add whole return** (`/returns/add`) |
| An opened pack with loose pieces left, or loose sweets sold by weight | **Partial / loose return** (`/returns/partial`) |

Each screen has a button at the top to switch to the other one.

## Taking a whole return

1. Tap the product being returned. (If you change the product later, any photo you already took is
   cleared automatically so the wrong photo is never attached.)
2. Set **Whole packs returned** with the `+` and `-` buttons (or type the number).
3. Pick the **reason**: Expired, Damaged, Quality issue, or Other. If you pick **Other**, type a
   short note — the app will not save without it.
4. Check **Shop credit (wholesale)**. The app calculates this from the wholesale pack price.
5. Tap **Take evidence photo**. Show the batch code, expiry date, or damage clearly in the frame.
   Tap **Retake photo** if it is blurry. A photo is required.
6. When the receipt/slip is printed (via the M5 billing printer flow), ask the shop owner or staff
   member to **sign it with a pen**, then **type the name of the person who signed** into
   **Signed by**. The box starts blank on purpose so you always record who signed.
   - If they refuse to sign, tap **Shop refused to sign** and type the reason (for example,
     `Owner not in the shop`).
7. Tap **Confirm pen signature**. Once saved, the photo and signature fields reset automatically
   for the next return.
8. **Put the returned packs into the sealed VAN-QUARANTINE crate immediately.** Never mix returned
   items back into sellable van stock.

## Taking a partial or loose return

1. Tap the product.
2. For an **opened pack**: check the packet label and type **Total pieces in one full pack** (for
   example `12`), then set **Loose pieces returned**. The app never guesses the pack size — you
   must enter it, and loose pieces must be fewer than a full pack.
3. For a **weight** item: enter the **grams** returned.
4. Check **Pro-rata shop credit** — worked out automatically in proportion to the pack or kilogram
   wholesale price.
5. Continue from step 3 of the whole return (reason, photo, pen signature, sealed crate).

## What happens after you save

- **Shop balance:** When the phone syncs, the server recalculates the credit and posts it to the
  shop's credit ledger (M6). Balance SMS updates to shops are handled by M8's SMS service, and
  paper receipt printing is handled by M5's billing module.
- **No signal:** Returns wait safely in the phone's outbox (`M6`). Evidence photos upload
  automatically after `/sync` confirms the return record on the server.
- **End of route:** Leave the `VAN-QUARANTINE` crate sealed until end-of-route reconciliation at
  the store (`M4`), where returns move onto the store `QUARANTINE` shelf.
