# Connecting to ANAF for e-Factura

This guide is for the Zveltio instance administrator. It takes about an hour, and
most of that is waiting on ANAF.

**You need none of this in order to issue invoices.** The invoice, the official
PDF and the check that the document is valid all work without any connection. You
only need ANAF in order to **submit** electronically.

---

## What you need before you start

**A qualified digital certificate**, from an authorised provider (certSIGN,
DigiSign, Trans Sped, Alfasign and others). It is the same certificate used to
sign tax declarations.

**SPV rights for the company** — legal representative, designated representative
or authorised agent. If you already file declarations for the company, you have
them.

If you are not yet in SPV:
<https://www.anaf.ro/InregPersFizicePublic/#tabs-2>

---

## Step 1 — Choose the callback address

This is the first decision and the easiest to get wrong, because it is **fixed at
registration** and is not comfortably changed afterwards.

The address is:

```
https://YOUR-DOMAIN/ext/compliance/ro/efactura/oauth/callback
```

replacing `YOUR-DOMAIN` with the address you reach Zveltio at. It must be the
**public, exact** address, the same one you type into the browser. If you go to
`https://erp.company.ro`, that is the one; not `http://`, not the server's IP, not
`localhost`.

Write it down. You use it twice — once at ANAF, once in Zveltio — and **they must
be identical character for character**.

---

## Step 2 — Register the application with ANAF

Go to <https://www.anaf.ro/anaf/internet/ANAF/servicii_online/inreg_api> and
authenticate with the certificate.

Fill in the application registration form. For the callback, enter exactly the
address from Step 1.

You receive two values: **client ID** and **client secret**.

The secret is usually shown only once. Save it immediately, somewhere safe.

---

## Step 3 — Fill it in inside Zveltio

Open **e-Factura RO: ANAF** from the menu (the **ANAF connection** page), fill in the form and press **Save**.

| Field | What to enter |
|---|---|
| Environment | **Test** to begin with. Documents sent there have no fiscal effect. |
| Filer tax id | The tax id of the company you file for, without "RO". |
| Callback URL | Exactly the address from Step 1. |
| Client ID | What you received from ANAF. |
| Client secret | What you received from ANAF. |

Press **Save**.

The secret is never displayed again after saving — not even to you, nor to the
instance administrator. It is encrypted in the database and only the e-Factura
extension reads it back. If you leave it empty on a re-save, the previous one is
kept; you type it again only if you want to change it.

The instance needs `FIELD_ENCRYPTION_KEY` set: without it the secret is refused.

---

## Step 3b — Let Zveltio reach ANAF

Zveltio's extensions reach no address on the internet until an administrator
approves it. e-Factura asks for three ANAF hosts: `logincert.anaf.ro` (sign-in),
`api.anaf.ro` (submission, state, messages) and `webservicesp.anaf.ro` (the
official PDF). The instance administrator approves them once, under
**Extensions → e-Factura RO → Approve capabilities** (`POST
/api/marketplace/compliance/ro/efactura/approve-capabilities`). Until then every
ANAF action fails with "egress not approved".

---

## Step 4 — Connect

Press **Connect to ANAF**. You are sent to their portal, where you sign with the
certificate — **which has to be physically attached to the computer you are
pressing from**, not to the server. Your browser makes the signature, not Zveltio.

After signing, ANAF brings you back to the **ANAF connection** page. Press
**Finish connecting**: the connection row then shows when the token expires, and
**Last error** says what went wrong if it did not work. A sign-in must be finished
within ten minutes of pressing the button, by the **same person** who pressed
**Connect to ANAF**: a sign-in someone else started, or a link to ANAF's answer
someone sends you, connects nothing.

A front end other than Studio registers its own page with ANAF as the callback
address instead; that page hands ANAF's `code` and `state` to the
`finishSignIn` action.

---

## Step 5 — Check

Press **Test connection**. Zveltio calls ANAF's "Hello" service.

It is worth doing, and here is why: ANAF gives you a token if **you** have the
rights, but access to e-Factura also depends on whether the **application** was
enrolled for that service. The two fail just as badly and for completely different
reasons.

- **The test works, e-Factura does not** → good token, the application has no
  access to the service. Resolved at ANAF, not in Zveltio.
- **The test does not work either** → the problem is with the token: client ID,
  secret or callback.

---

## From here on

With `finance/invoicing` installed, **From an issued invoice** on the **Invoices** tab asks for the invoice's number and
drafts its e-Factura (the `fromInvoice` action, by `number` or `invoice_id`). **From a credit note** does the same for an
issued credit note, whole or partial, and names the invoice it corrects. Otherwise **New invoice** takes it by
hand; a seller left empty there is the one saved on the ANAF connection page. So is the
VAT regime: a firm that is not registered for VAT, or applies VAT on collection, chooses it once there. An invoice without
VAT names its legal basis, and one in another currency its exchange rate, because ANAF asks for the VAT in lei too. While an e-Factura is a draft, has its XML
generated or was refused, **Edit** on its page changes its header and its lines, and saving computes the sums again.

**Type of buyer** says whether the buyer is a firm or a private person. A firm needs its tax code, written with `RO` when it
is registered for VAT. A person's code may stay empty: the XML then carries the thirteen zeros the law asks for. An export,
an intra-Community supply and a service taxed abroad are not filed in e-Factura.

You open the draft, generate
the XML, check it — the check is done by ANAF itself and costs nothing — and then
you submit it.

After submission you receive an **upload index**. Processing takes from seconds to
minutes. The state is asked for every hour, and the new messages with it; you can also query it yourself:

- **ok** — the invoice was validated and reached the buyer. You can download the
  receipt signed by the Ministry of Finance.
- **nok** — errors were found and **the invoice did NOT reach the buyer**. You
  download the response to see what they were.
- **in processing** — wait a little longer.

The difference between `ok` and `nok` is the one that matters. A `nok` invoice was
not submitted, however much it may look as though it was.

### The deadline, and sending by itself

An invoice has to reach ANAF within five working days of its date. Once connected, Zveltio looks every hour at the
invoices and credit notes issued in `finance/invoicing`, drafts the e-Factura of each, and lists on the **To send** tab
every one not filed yet, with its last day. **Deadline and sending**, on the ANAF connection page, has four settings:

| Field | What it does |
|---|---|
| Follow invoices issued from | Older ones are left alone. Filled with the day of the first run; move it back to catch up. |
| Warn at this e-mail address | Each working morning, one message with the invoices close to their deadline or past it. |
| Send invoices to ANAF by itself | Off until you turn it on. Works only with **Environment** on Live. |
| Days after issue until it sends | 0 to 5 calendar days. The days are your time to correct or cancel an invoice. |

It sends what was issued in invoicing, a storno made here, and what has its XML generated. A draft typed by hand waits
until you generate its XML, and one ANAF refused waits for you. When something is missing, the invoice says what under
**What holds it back**. **Do not file from here** is for an invoice you filed in another way.

---

## When you move to production

Change **Environment** from Test to Production and save. The credentials stay.

From that moment every submission has fiscal effect.

---

## If something does not work

**"Set the ANAF client_id first"** — you have not saved the credentials yet.

**"Set the callback URL"** — you have not filled in the callback address.

**ANAF refuses the token request** — almost always the callback differs from the
registered one. Compare them character for character, including `https://` and any
trailing `/`.

**"The ANAF token has expired"** — Zveltio renews the token by itself while the
refresh token is valid. If it says there is no refresh token, reconnect from
Step 4.

**XML validation says `nok`** — the problem is in the invoice data, not the
connection. ANAF's messages name the missing field. The most frequent: the county
or the locality is missing for one of the parties, or the buyer's tax id. For
Bucharest, the locality has to be the sector.

---

## What Zveltio does not do

It does not hold your certificate. It stays with you; the server never sees it.

It does not submit anything by itself unless you turn that on, on the ANAF connection page.

It cannot repair a wrong registration at ANAF. If the application is not enrolled
for e-Factura, that is resolved with them.
