# 004: Free, with a key

The API is free and needs a key. A key starts with 60 requests a minute and 5,000 a day.

- One key works for all modules that are open to it. The platform checks the key, the module and the limit before a module is asked.
- A key is shown once and stored only as a hash. It is sent in the `Authorization` header and never in an address.
- Over the limit the answer is 429 with `Retry-After`.
- Limits are settings, not numbers in the code.
- The limits are there to keep the cost of running the service low. There is no paid plan.
- The 429 answer, the page with the keys and the documentation all say: "Need higher limits? Get in touch."
