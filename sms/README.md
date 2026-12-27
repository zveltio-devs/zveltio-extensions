# SMS

Sends text messages through Twilio or Vonage and shows what became of each.

## First steps

1. **SMS → Settings**: fill in the account of the provider you use (Twilio: account
   SID, auth token and sender number; Vonage: API key, secret and sender).
2. On the extension's card in **Marketplace**, approve what it asks for. Without
   the address of the provider nothing is sent.
3. **Messages → New**: write the number with its country code (`+40…`) and the text.

For Twilio to report the delivery, fill in **Status callback URL** with
`https://<your site>/ext/sms/webhook/twilio`.

## Templates

A template is a text with places to fill in, such as
`Your order {{number}} is on its way`. Choose it when you send and give the values
as JSON: `{"number": "1024"}`.

A message is sent in the background: it goes from pending to sent, then to
delivered or failed with the provider's reason. Each message costs what your
provider charges.
