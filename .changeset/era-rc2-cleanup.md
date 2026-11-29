---
'@cherrystudio/ai-core': patch
---

Keep the provider factory buildable after CherryIN was removed: the aggregator endpoint mapper may return `undefined`, and the leftover CherryIN imports in the web-search helper and provider tests are gone.
