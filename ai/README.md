# AI

A chat with an AI model, prompt templates and a log of what was used. The
assistant sees and does only what the person asking may.

## First steps

1. **Marketplace**, the card of this extension, **Egress slots**: bind the host of
   your provider to `provider`, for example `api.openai.com`. For a server inside
   your own network, tick **Private network** too. Without this no answer comes.
2. **AI → Providers**: add one with its kind (OpenAI, Anthropic, Ollama or any
   server that speaks OpenAI's format), its default model and its API key. Mark
   one as the default.
3. Open **AI Chat** and write a message.

A saved key is never shown again. Leave the field empty to keep it.

## Templates and usage

A template is a system prompt under a name, with its model and temperature if it
needs its own. The **Usage** tab lists every answer: the model, the tokens and how
long it took. The cost is on the provider's bill.

While a message is being answered, the same conversation takes no other.
