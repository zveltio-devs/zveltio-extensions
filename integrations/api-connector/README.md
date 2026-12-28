# API Connector

Calls other programs' APIs without writing code, and receives their webhooks.

## Calling

1. On the extension's card in **Marketplace**, **Egress slots**: bind the hosts you
   want to call to `api`. Nothing else can be reached.
2. **Connections**: the base URL and how to sign in (an API key, a token, a user and
   password, or OAuth 2.0). A saved secret is not shown again.
3. **Endpoints**: the method and the path, such as `/users/{id}`.
4. **Run** it with its values. The answer is in the **Call log**, with its status and
   how long it took.

An answer with an error of the server (5xx) is tried again, up to the number set on
the connection.

## Receiving

**Incoming webhooks**: add one with a signing secret. Give the sender the secret and
the address
`https://<your site>/ext/integrations/api-connector/webhooks/receive?id=<the webhook's id>`.
They sign the body with HMAC-SHA256 and put the result in the header
`x-hub-signature-256` or `x-webhook-signature`. What arrives is listed under **Webhook
events**; an unsigned one is refused.

On an engine newer than 3.0.0-beta.155, first let what arrives link its webhook. An
administrator opens **Collections**, `connector_webhook_events`, the **Schema** tab, and
presses **Links to records the writer cannot see**, then **Permit**, on `webhook_id`. Until then nothing that
arrives is recorded.

To do something when an answer or an event arrives, make a flow on those lists.
