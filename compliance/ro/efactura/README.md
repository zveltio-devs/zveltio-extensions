# e-Factura RO

Makes the XML of an invoice, sends it to ANAF, follows the answer and brings the
invoices your suppliers sent you.

## Connecting to ANAF

You need a digital certificate registered in SPV for your firm, and an application
registered with ANAF for its API.

1. On the extension's card in **Marketplace**, approve what it asks for, ANAF's
   addresses included.
2. **e-Factura → ANAF connection**: fill in the firm, the client ID and secret from
   ANAF, and the callback URL exactly as you registered it, for example
   `https://<your site>/admin/anaf/callback`.
3. Leave the target on ANAF's test system for the first tries.
4. **Connect to ANAF**, on the computer that holds the certificate. Then **Test
   connection**.
5. When a test invoice has passed, change the target to the real system and connect
   again.

## Sending an invoice

- **From an issued invoice** or **From a credit note** takes one of **Invoicing** by
  its number. Each issued one is also drafted here by itself, every hour.
- **New Invoice** is for one typed by hand.

Then **Generate XML** and **Send**. The answer comes in minutes or hours and is
looked for every hour, or at once with **Check ANAF state**. An invoice is filed
only when ANAF accepted it: a refused one shows the reason and **was not
delivered** to the buyer. **ANAF archive** is the signed answer; keep it.

A filed invoice is not edited or deleted. **Storno** reverses it whole; a credit note
gives back a part. One invoice takes one of the two, or it would be given back twice.

## The deadline

An invoice must reach ANAF within five working days of its date. **To send** lists
those that did not, with the last day of each. In the settings:

- **Warn at this e-mail address**: a message each working morning about the ones
  close to their deadline or past it;
- **Send invoices to ANAF by itself**: off until you turn it on. It sends an issued
  invoice the chosen number of days after its date, only on the real system. One
  with something missing waits for a person.

**Do not file from here** is for an invoice already filed another way.

## Invoices from suppliers

**ANAF messages** lists them, and they are fetched every hour. To record, approve and
pay them, use **Supplier invoices**.
