---
"@cosyte/fhir": patch
---

`FhirDecimal.toBigInt()` now throws a `FhirValueError` for a decimal with a huge exponent, where it threw a native `RangeError`: `FHIR_DECIMAL_NOT_INTEGER` when a negative exponent leaves a fraction, and the new code `FHIR_DECIMAL_TOO_LARGE` when a positive exponent asks for an integer too large for the runtime to hold.

A fraction is now found by counting the coefficient's trailing zeros, so a value such as `1e-99999999999` is refused at once and no power of ten is built for it.
