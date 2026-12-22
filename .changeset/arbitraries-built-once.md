---
"@cosyte/fhir": patch
---

The generators at `@cosyte/fhir/arbitraries` draw a resource in about half the time or less. `resource()`, `resourceJson()`, `resourceXml()`, `bundle()` and `hostileInput()` built the whole generator of a resource type again for every document, and now build it once, the first time the type is drawn.

What they draw is the same: a seed gives the same documents, and a failure's seed and path replay the same case and shrink to the same counterexample.
