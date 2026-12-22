---
"@cosyte/fhir": patch
---

`parseResource`, `parseResourceXml` and the NDJSON readers allocate less memory to deep-freeze the model they return: about a fifth less for one read of a small resource.

The walk that freezes the model made an iterator for every list in it, and no longer does. What is frozen is the same: every node, property, list and value object under the root, the warnings and the deprecated `issues`.
