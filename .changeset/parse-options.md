---
"@cosyte/fhir": patch
---

`parseResource` and `parseResourceXml` take `options` as a second argument: `strict: true` throws `FhirCodecError` at the first warning the read reports, with that warning's code and location, and `limits.maxDepth` lowers the depth bound below its default of 256 (`DEFAULT_MAX_DEPTH`).

A limit only tightens: a `maxDepth` that is not a whole number from 1 to 256 is refused with the new fatal code `INVALID_OPTIONS` before any input is read. An `information` issue, such as `DECIMAL_PRECISION_AT_RISK`, is not a warning and is still returned in strict mode. With no options, both readers behave as before. `ParseOptions` and `ParseLimits` are exported as types.

What a caller must change: `FhirCodecError.code` is now `FatalCode | IssueCode`, since a strict read throws with a warning's code, and `FATAL_CODES` gains `INVALID_OPTIONS`. Code that switches exhaustively over `FhirCodecError.code` or `FatalCode` must handle the added values.
