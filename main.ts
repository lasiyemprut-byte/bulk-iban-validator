// Fastest bulk IBAN checksum validator (Node 22, stdlib only).
//
// Reads the single /input/<id>.in file (MAKEFUN_INPUT_DIR /
// MAKEFUN_OUTPUT_DIR override the directories) and writes one answer
// line per input line to /output/<id>.out: "CC VALID", "CC INVALID",
// or "XX INVALID" when the first two non-space characters are not both
// ASCII letters. Spaces are stripped and a-z uppercased first; a line
// is valid iff it is 15..34 characters, matches /^[A-Z]{2}\d{2}[A-Z0-9]+$/,
// and its ISO 13616 rotation is 1 mod 97.
//
// One pass over the input bytes. A 256-entry table classifies each byte
// (digit/letter value, space, newline, invalid); the first four
// characters are deferred and applied at end of line to realise the
// rotation; the running remainder accumulates in int32-sized chunks,
// reducing mod 97 whenever it passes 1e7 (measured faster than larger
// double chunks or reducing at every character); a line that is
// certainly invalid is skipped straight to its newline. Answers are
// written as bytes into a preallocated buffer.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// VAL[b]: 0..9 digit value, 10..35 letter value (either case),
// -2 space, -3 newline, -1 anything else. A digit contributes one
// decimal digit (multiplier 10), a letter two (multiplier 100).
const VAL = new Int16Array(256).fill(-1);
for (let d = 0; d <= 9; d++) VAL[48 + d] = d;
for (let c = 0; c < 26; c++) {
  VAL[65 + c] = 10 + c;
  VAL[97 + c] = 10 + c;
}
VAL[32] = -2;
VAL[10] = -3;

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir).find((f) => f.endsWith('.in'));
const buf = readFileSync(inDir + '/' + name);
const n = buf.length;

// Answers are at most 11 bytes per line and lines average far longer,
// so half the input size almost always suffices; the buffer doubles
// if a test of mostly empty lines ever needs more.
let out = Buffer.allocUnsafe(Math.max(1024, n >> 1));
let o = 0;
let i = 0;

while (i < n) {
  // Per line: pos = non-space characters seen, rem = checksum
  // accumulator over characters from position 4 on, head0..3 = the
  // deferred first four values, c1/c2 = country-code bytes.
  // verdict: 0 = decide from pos/rem, 1 = XX INVALID, 2 = CC INVALID.
  let pos = 0;
  let rem = 0;
  let verdict = 0;
  let c1 = 88;
  let c2 = 88;
  let head0 = 0;
  let head1 = 0;
  let head2 = 0;
  let head3 = 0;

  for (;;) {
    if (i >= n) break;
    const b = buf[i++];
    const v = VAL[b];
    if (v >= 0) {
      if (pos >= 4) {
        if (pos < 34) {
          rem = rem * (v < 10 ? 10 : 100) + v;
          if (rem > 1e7) rem %= 97;
          pos++;
          continue;
        }
        verdict = 2; // 35th character: too long whatever follows
        break;
      }
      if (pos < 2) {
        if (v < 10) { verdict = 1; break; } // digit in the country code
        if (pos === 0) { c1 = b >= 97 ? b - 32 : b; head0 = v; }
        else { c2 = b >= 97 ? b - 32 : b; head1 = v; }
      } else {
        if (v >= 10) { verdict = 2; break; } // letter in the check digits
        if (pos === 2) head2 = v; else head3 = v;
      }
      pos++;
    } else if (v === -2) {
      continue; // space: stripped
    } else if (v === -3) {
      break; // newline: line complete, verdict stands
    } else {
      // Punctuation or a non-ASCII byte: never matches the pattern.
      verdict = pos < 2 ? 1 : 2;
      break;
    }
  }

  // If the line ended early (certainly invalid), skip to its newline.
  // A normally-ended line has just consumed its newline or hit EOF;
  // the skip loop is a no-op then only when verdict was forced, so
  // track that with the byte before i.
  if (verdict !== 0 && i > 0 && buf[i - 1] !== 10) {
    while (i < n && buf[i] !== 10) i++;
    if (i < n) i++; // consume the newline
  }

  if (o + 11 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2);
    out.copy(bigger);
    out = bigger;
  }

  let valid = false;
  if (verdict === 0 && pos >= 15) {
    // pos <= 34 is guaranteed: a 35th character forces verdict 2.
    // Apply the deferred head (the rotation), reducing first so the
    // arithmetic stays exact.
    rem %= 97;
    rem = rem * 100 + head0;
    rem = rem * 100 + head1;
    rem = rem * 10 + head2;
    rem = rem * 10 + head3;
    valid = rem % 97 === 1;
  }

  if (verdict === 1 || pos < 2) {
    out[o++] = 88; out[o++] = 88;
  } else {
    out[o++] = c1; out[o++] = c2;
  }
  if (valid) {
    out[o++] = 32; out[o++] = 86; out[o++] = 65; out[o++] = 76;
    out[o++] = 73; out[o++] = 68; out[o++] = 10;
  } else {
    out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
    out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
  }
}

writeFileSync(outDir + '/' + name.replace(/\.in$/, '.out'), out.subarray(0, o));
