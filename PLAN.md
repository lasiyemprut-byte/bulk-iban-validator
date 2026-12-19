# Plan — Fastest Bulk IBAN Checksum Validator in Node

Metric: least CPU time net of null entry, lower better. ~95k–110k lines per
hidden test, 10 tests, 1.9 s wall cap per test (Node start included).
Program: `main.ts` at repo root, Node 22 stdlib only, reads the single
`/input/<id>.in` (env `MAKEFUN_INPUT_DIR`/`MAKEFUN_OUTPUT_DIR` override the
directories), writes `/output/<id>.out`, stdin closed.

## Contract per line
- Remove every space (U+0020 only), uppercase a–z.
- If the first two remaining characters are not both ASCII letters A–Z,
  answer `XX INVALID` (empty / spaces-only lines included).
- Else CC = those two letters; valid iff length 15..34, pattern
  `^[A-Z]{2}\d{2}[A-Z0-9]+$`, and the ISO 13616 rotation (first 4 chars to
  the end, A–Z -> 10..35) is 1 mod 97. Answer `CC VALID` / `CC INVALID`.
- Non-ASCII letters and punctuation never match; check digits 00/01/99 are
  allowed when the checksum passes; no country list is checked.
- One answer line per input line, LF-terminated, deterministic bytes.

## Approach (brainstormed, to be measured)
Reference-style baseline: one pass over bytes, skip spaces, uppercase a–z,
defer the first 4 chars, reduce mod 97 whenever the accumulator passes 1e7.
Candidate wins, each measured as its own experiment:
1. 256-entry byte classification table (value + digit-count multiplier).
2. Larger accumulation chunks before `% 97` (exact below 2^53).
3. Early skip to the newline once a line is certainly invalid
   (bad character, letter in check digits, length > 34).
4. Preallocated output Buffer, manual byte writes for the answer suffix.
5. Arithmetic classification vs table; latin1 string vs Buffer bytes.

## Acceptance
- Public examples (brief, edges, 95k practice) line-identical.
- Fuzz vs an independent oracle: constructed-valid IBANs, single mutations,
  lengths 14/15/34/35, check digits 00/01/99, random spaces, lowercase,
  non-ASCII, punctuation, empty/spaces-only lines.
- Deterministic: two runs byte-identical.
- Timing: interleaved median vs the reference-style baseline on the practice
  file and synthetic mixes (layouts, long lines, odd characters, XX-heavy).
- Experiments logged to `~/.makefun/hunter/experiments/<slug>.jsonl`,
  at most 10; stop when material gains are exhausted.


## Rev2 (2026-12-20, studi ranking 1)
- Hipotesis: biaya load modul (type-strip + ESM import) > biaya validasi.
  Terukur lokal: incumbent ESM main.ts CPU median ~262ms proses-utuh pada
  practice (95.189 baris); trampoline require ~214ms; symlink main.ts ->
  main.cjs ~149ms; CJS langsung di main.ts ~223ms.
- Loop: head ter-peel + digit-run + tabel Int8 + skip indexOf; chunk besar
  (1e12) dan pair-digit terukur lebih lambat, ditolak.
- Fuzz oracle independen 60.000 baris 0 mismatch; contoh kit identik;
  deterministik 2 run. Detail eksperimen di log hunter rev2.
