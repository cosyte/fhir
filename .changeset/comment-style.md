---
"@cosyte/fhir": patch
---

Doc comments use US spelling, name the error class in every `@throws` tag (`@throws {FhirProfileError}`), and no longer use a double hyphen as a pause. Six internal functions lost examples that imported them from `@cosyte/fhir`, which does not export them. No code, type, or behavior changes.
