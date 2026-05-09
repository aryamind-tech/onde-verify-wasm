# Execution notes — prompt 09.02.1 WASM verifier cross-compatibility completion

Author: autonomous run, 2026-05-09 (operator override: skip Phase 8 push;
no human review gates).

## Phase 0 reconnaissance findings

### Fixture corpus location

Found in `/home/othman/projects/onde-verify-python/tests/corpus/`, NOT
`tests/fixtures/` as the prompt's draft wrapper assumed. Layout:

- `corpus/valid/`     — 9 `.owp` files (`V01..V09`)
- `corpus/tampered/`  — 19 `.owp` files (`T01..T20`, no `T10`)
- `corpus/expected.json` — single canonical expected-result dictionary keyed by basename
- `corpus/cross_impl_report.json` — last-run Java↔Python harness output (28/28 full agreement)

`tests/fixtures/canonical-vectors.json` is unrelated (canonical preimage
test vectors used by `test_canonical_preimage.py`).

### .expected JSON shape (per fixture, in expected.json)

```json
{
  "T06-payload-byte-flip.owp": {
    "verdict": "FAIL",                             // "PASS" or "FAIL"
    "first_failure_step": "05_PAYLOAD_HASH",       // Python-side 16-step ID, OR null on PASS
    "attribution": "header.h",                     // field locator, or null on PASS
    "description": "..."                           // human prose only
  },
  "V01-vector-a-genesis-single-leaf.owp": {
    "verdict": "PASS",
    "first_failure_step": null,
    "attribution": null,
    "description": "..."
  }
}
```

The Python-side step IDs (`01_MAGIC_BYTES` … `16_SIGNATURE_VERIFY`) are
finer-grained than the Java-side axes (`file_format`, `producer_identity`,
`schema_references`, `chain_integrity`, `merkle_inclusion`, `signature`).
The cross-impl harness mediates via `PY_STEP_TO_JAVA_AXIS` in
`tools/run_cross_impl.py`.

### WASM verifier current output shape

The Rust `verify(parsed)` returns a `VerificationReport` (per
`src/report.rs`). The WASM-bridged JS object (`as_simple_map`) carries:

```js
{
  result: "VERIFIED" | "FAILED" | "ERROR",      // Rust side; "VERIFIED" maps to PASS
  checks: { signature: "PASS", ... },
  subject: { log, producer_id, event_count, from_hlc, to_hlc },
  events_verified: <int>,
  warnings: [string],
  failure: { check, reason, attribution }       // only present on FAILED
}
```

Important: `parse(bytes)` (file framing) is a SEPARATE call from
`verify(parsed)`. Some fixtures (T01..T05, T16..T20 — file-format
tampering) cause `parse` to FAIL; the conformance wrapper has to handle
both call sites. The existing browser bridge `verify_owp(bytes)` handles
this internally by catching parse errors and producing a synthetic
`file_format` failure record.

The WASM conformance wrapper invokes the public `verify_owp(bytes)` JS
entry point, which already contains the parse + verify orchestration
plus the parse-error → failure-report adapter. No serde rework needed
in Rust (D-CC2 below — adaptation lives in the JS wrapper).

### Existing WASM cross-compat tests

`tests/cross_compat.rs` exists and asserts three fixtures (vector_a,
vector_b_signature_tampered, vector_b_payload_tampered) sourced from
the Java side via `ONDE_GENERATE_WASM_FIXTURES=1 mvn test`. These are
Rust unit tests, NOT Node.js conformance against the shared 28-fixture
corpus. The new conformance wrapper is additive, NOT a replacement.

### Existing CI workflows

- `onde/.github/workflows/ci.yml`           — meta-repo CI
- `onde-verify/.github/workflows/ci.yml`    — Java verifier unit tests
- `onde-verify/.github/workflows/release.yml` — Maven Central release
- `onde-verify-python/.github/workflows/cross-impl-harness.yml`
  — runs Python unit tests + corpus harness + Java↔Python cross-impl
- `onde-verify-wasm/.github/workflows/deploy-verify-site.yml`
  — Cloudflare Pages deploy

### Toolchain availability

- `cargo` / `rustc` 1.95.0 in `~/.cargo/bin/` (PATH override required)
- `node` v22.22.2 (in PATH)
- `wasm-pack` NOT installed
- The committed `pkg/` directory contains a previously-built `--target web` artefact

## Architectural decisions (logged to onde meta SPEC_DECISIONS.md)

D-CC1 — three-way conformance (Java + Python + WASM) on shared 28-file corpus.
D-CC2 — corpus stays in onde-verify-python; consumers resolve via env var.
D-CC3 — WASM runs via Node.js target (not browser).
D-CC4 — onde-verify README declares the byte-identical guarantee.

## Phase 4 CI workflow — placement decision

Per pragmatic guidance: write the YAML, do not run it. Placed in
`onde-verify-wasm/.github/workflows/wasm-conformance.yml` (additive,
job runs alongside the existing Cloudflare deploy). The existing
Java↔Python harness in `onde-verify-python/.github/workflows/cross-impl-harness.yml`
is left in place — the additive approach minimises blast radius on
the working setup. The new wasm workflow checks out
`onde-verify-python` for fixtures.

A separate "three-way agreement" tracker workflow in the onde meta-repo
would require cross-repo workflow_run triggers; deferred as
out-of-scope for this prompt — both jobs running green on every push
to their own repos is the equivalent invariant for v0.1.0.

## Phase 2 build outcome

See "Build attempt" entry below. The Node.js conformance wrapper +
package.json are committed unconditionally. If `wasm-pack build` works
in this environment, conformance results are appended below.

## Build attempt — outcome

`wasm-pack build --target nodejs --out-dir tests/conformance/pkg-node
-- --features wasm` SUCCEEDED on this machine (rustc 1.95.0, cargo 1.95.0,
wasm-pack 0.14.0 — already cached in ~/.cargo/bin).

Important: the existing DEPLOYMENT.md command `wasm-pack build --release
--target web --out-dir pkg` works because `wasm-pack` defaults to
auto-enabling the `wasm` feature when present in `[features]`. With an
explicit `--out-dir` outside the default `pkg/`, however, the `pkg/`
package.json that wasm-pack reads to discover the feature flag is
absent, so `--features wasm` MUST be passed explicitly via the
trailing `-- --features wasm`. The package.json `build` script reflects
this.

### Conformance run — Phase 1 (pre-Phase-3 fix)

First run of `node tests/conformance/conformance.js` produced 25/28 passes:

- 25 OK: V01..V06 (single-segment valid), T01..T20 (all tampered)
- 3 FAIL: V07, V08, V09 (multi-segment valid, D43.8 leaf-prefix encoding)

Disagreement attribution: `merkle_inclusion / ChainProof.merkle_paths[0]`.

Root cause: WASM verifier `src/verifier.rs:199` seeded the Merkle walk
with `chain.anchors[i-1]`. Per OWP §5.2 + D43.8 (OWP_SPECIFICATION
v1.0.2), a non-empty `merkle_paths[i-1]` carries its own 32-byte leaf
prefix followed by the 33-byte sibling steps. The Java verifier
(`OwpVerifier.java:200..266`) parses the leaf prefix; the WASM
verifier did not — it predates D43.8 / 09.06.5.

Fix: ported the Java leaf-prefix logic into `src/verifier.rs`. Phase 3
is therefore non-trivial — substantive verifier patch, not a no-op.

### Conformance run — Phase 2 (post-fix)

`wasm-pack build` + `node tests/conformance/conformance.js` after the
verifier patch:

```
======================================================================
  passed:  28
  failed:  0
  TOTAL:   28

All WASM conformance tests passed.
```

`cargo test --lib` continues to pass: 11/11 (frame + merkle unit tests
unchanged). No regression in the existing in-repo Rust test suite.

The three-way conformance invariant (D-CC1) is now PROVEN against the
shared 28-fixture corpus on this machine: WASM agrees byte-identically
with the Java↔Python harness's `expected.json` on every fixture.
