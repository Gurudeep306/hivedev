# Keys and cost

## Your AIs (Keyring)

**Your AIs** (the Keyring) holds your memberships (Claude Max, ChatGPT Plus, Copilot…) and API keys. Runs use them top to bottom,
skipping any that are off, failing or over a cap. Keys are sealed per person on the server. You can lock a key behind
your passkey, so it opens only after you confirm.

Memberships are used through the Bridge, by the agents signed in on your laptop. API keys (free tiers such as Groq,
Cerebras, NVIDIA Build, or OpenRouter) are used by Hive itself. Each source has a **terms card** summarising what its
provider allows; the owner sees them all in **Admin panel → Terms cards**.

## Fuel

**Fuel** shows how much of each source you've used and what's left, in one gauge, with the routing order and a ledger
of every call. Plans you already pay for come first. Numbers marked **~** are Hive's own count rather than the
provider's.

## The ₹0 guard

On by default: **nothing that costs money runs.** Subscriptions you already pay for and free models are never affected.

If the owner allows paid sources (**Admin panel → Server → ₹0 guard**, which asks for a fresh check), each paid source
still needs its own **monthly cap**, set by the person who owns the key, and stops there. Every Work Order's budget
has a money limit too, ₹0 unless you change it. The owner sees every paid source and its spend in the guard's table.
