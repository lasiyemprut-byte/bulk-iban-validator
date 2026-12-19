// Fastest bulk IBAN checksum validator (Node 22, stdlib only).
//
// Entry point is main.ts, a symlink to this file: `node main.ts` then
// resolves the real path and loads it as CommonJS, skipping both the
// TypeScript type-stripping loader and the ESM loader, which together
// cost more CPU than the validation itself at this input size. If a
// checkout ever dereferences the symlink, main.ts holds this same
// CommonJS code and still runs (require is available there too), just
// with the loader cost back.
//
// Reads the single /input/<id>.in file (MAKEFUN_INPUT_DIR /
// MAKEFUN_OUTPUT_DIR override the directories) and writes one answer
// line per input line to /output/<id>.out: "CC VALID", "CC INVALID",
// or "XX INVALID" when the first two non-space characters are not both
// ASCII letters. Spaces are stripped and a-z uppercased first; a line
// is valid iff it is 15..34 characters, matches /^[A-Z]{2}\d{2}[A-Z0-9]+$/,
// and its ISO 13616 rotation is 1 mod 97.
//
// One pass over the input bytes. The first four characters are peeled
// into a combined head value applied at end of line to realise the
// rotation with a single multiply. The body loop has a digit-run fast
// path (digits are ~68% of practice bytes) and a 256-entry Int8
// classification table for letters/spaces/newlines/invalid bytes. The
// remainder accumulates in int32-sized chunks, reducing mod 97
// whenever it passes 1e7 (measured faster than larger double chunks,
// which make the modulo expensive, or reducing at every character).
// A line that is certainly invalid is skipped with a native indexOf
// scan to its newline. Answers are written as bytes into a
// preallocated buffer.
const { readFileSync, writeFileSync, readdirSync } = require('node:fs');

// VAL[b]: 0..9 digit value, 10..35 letter value (either case),
// -2 space, -3 newline, -1 anything else. A digit contributes one
// decimal digit (multiplier 10), a letter two (multiplier 100).
const VAL = new Int8Array(256).fill(-1);
for (let d = 0; d <= 9; d++) VAL[48 + d] = d;
for (let c = 0; c < 26; c++) {
  VAL[65 + c] = 10 + c;
  VAL[97 + c] = 10 + c;
}
VAL[32] = -2;
VAL[10] = -3;

function main() {
  const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const name = readdirSync(inDir).find((f) => f.endsWith('.in'));
  const buf = readFileSync(inDir + '/' + name);
  const n = buf.length;

  // Answers are at most 11 bytes per line and lines average far
  // longer, so half the input size almost always suffices; the buffer
  // doubles if a test of mostly empty lines ever needs more.
  let out = Buffer.allocUnsafe(Math.max(1024, n >> 1));
  let o = 0;
  let i = 0;

  while (i < n) {
    // Per line: pos = non-space characters seen, rem = checksum
    // accumulator over characters from position 4 on, head = the
    // deferred first four values combined (((h0*100+h1)*10+h2)*10+h3),
    // c1/c2 = country-code bytes.
    // verdict: 0 = decide from pos/rem, 1 = XX INVALID,
    // 2 = CC INVALID, 3 = line ended before 4 characters.
    let pos = 0;
    let rem = 0;
    let verdict = 0;
    let c1 = 88;
    let c2 = 88;
    let head = 0;

    // Peeled head: two letters, then two check digits.
    while (pos < 4) {
      if (i >= n) break;
      const b = buf[i++];
      const v = VAL[b];
      if (v >= 0) {
        if (pos < 2) {
          if (v < 10) { verdict = 1; break; } // digit in country code
          if (pos === 0) c1 = b >= 97 ? b - 32 : b;
          else c2 = b >= 97 ? b - 32 : b;
        } else if (v >= 10) { verdict = 2; break; } // letter in check digits
        head = head * (v < 10 ? 10 : 100) + v;
        pos++;
      } else if (v === -2) {
        continue; // space: stripped
      } else if (v === -3) {
        verdict = 3; // newline before 4 characters
        break;
      } else {
        // Punctuation or a non-ASCII byte: never matches the pattern.
        verdict = pos < 2 ? 1 : 2;
        break;
      }
    }

    // Body: digit runs first, table for everything else. Length is
    // judged at end of line; rem stays bounded by the reductions
    // however long the line is.
    if (verdict === 0 && pos === 4) {
      for (;;) {
        if (i >= n) break;
        const b = buf[i];
        const d = b - 48;
        if (d >= 0 && d <= 9) {
          let dd = d;
          for (;;) {
            rem = rem * 10 + dd;
            if (rem > 1e7) rem %= 97;
            pos++;
            i++;
            if (i >= n) break;
            dd = buf[i] - 48;
            if (dd < 0 || dd > 9) break;
          }
          continue;
        }
        const v = VAL[b];
        if (v >= 10) {
          rem = rem * 100 + v;
          if (rem > 1e7) rem %= 97;
          pos++;
          i++;
        } else if (v === -2) {
          i++; // space: stripped
        } else if (v === -3) {
          i++; // newline: line complete
          break;
        } else {
          verdict = 2; // punctuation or non-ASCII byte
          break;
        }
      }
    }

    // Certainly-invalid lines skip natively to their newline.
    if (verdict === 1 || verdict === 2) {
      const nl = buf.indexOf(10, i);
      i = nl < 0 ? n : nl + 1;
    }

    if (o + 11 > out.length) {
      const bigger = Buffer.allocUnsafe(out.length * 2);
      out.copy(bigger);
      out = bigger;
    }

    // Apply the deferred head (the rotation): rem followed by the
    // six head digits is rem * 10^6 + head.
    const valid = verdict === 0 && pos >= 15 && pos <= 34 &&
      ((rem % 97) * 1000000 + head) % 97 === 1;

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
      out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68;
      out[o++] = 10;
    }
  }

  writeFileSync(outDir + '/' + name.replace(/\.in$/, '.out'), out.subarray(0, o));
}

main();
