# SCIM Provisioning

Your identity provider (Microsoft Entra, Okta or another that speaks SCIM 2.0)
creates the accounts here and turns them off when somebody leaves.

It has no page in Studio. The steps, from the capability to approve to the address
and the key to give the provider, are in [SETUP.md](SETUP.md).

In short:

1. approve the capability `identity:provision` on the extension's card in
   **Marketplace**;
2. make an API key for it, with only the scope that the guide names;
3. give the provider `https://<your site>/ext/auth/scim/v2` and the key.

It handles accounts, not groups: who may do what is still set here.
