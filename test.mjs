// Self-contained checks for main.ts: runs it as the grader does
// (input/output directories via env, stdin closed) on crafted cases,
// and optionally on the kit's public examples when KIT_DIR is set.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
let failures = 0;

function runProgram(inputBytes) {
  const dir = mkdtempSync(join(tmpdir(), 'iban-test-'));
  writeFileSync(join(dir, 'case.in'), inputBytes);
  execFileSync(process.execPath, [join(root, 'main.ts')], {
    env: { ...process.env, MAKEFUN_INPUT_DIR: dir, MAKEFUN_OUTPUT_DIR: dir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return readFileSync(join(dir, 'case.out'));
}

function check(name, input, expected) {
  const got = runProgram(Buffer.from(input, 'utf8')).toString('utf8');
  if (got !== expected) {
    failures++;
    console.error(`FAIL ${name}\n  input:    ${JSON.stringify(input)}\n  expected: ${JSON.stringify(expected)}\n  got:      ${JSON.stringify(got)}`);
  } else {
    console.log(`ok   ${name}`);
  }
}

check('brief sample',
  'GB82 WEST 1234 5698 7654 32\nDE89 3704 0044 0532 0130 01\n12345\n',
  'GB VALID\nDE INVALID\nXX INVALID\n');
check('lowercase and spaces',
  '  gb82  west 1234 5698 7654 32  \n',
  'GB VALID\n');
check('empty and spaces-only lines',
  '\n   \nGB82WEST12345698765432\n\n',
  'XX INVALID\nXX INVALID\nGB VALID\nXX INVALID\n');
check('short and pattern breaks',
  'A\nAB\nG1\nGB8A WEST 1234 5698 7654 32\nGB82-WEST-1234-5698-7654-32\n',
  'XX INVALID\nAB INVALID\nXX INVALID\nGB INVALID\nGB INVALID\n');
check('non-ascii and punctuation',
  'MÉ363604407884533003\nGÉ82540050944221304033634906526\ng{b82west12345698765432\nGB82WEST1234569876543@\n',
  'XX INVALID\nXX INVALID\nXX INVALID\nGB INVALID\n');
check('check digits 00 01 99 and XX country',
  'VA005729125735O2340\nRS01W904999B58R535IJ490L756\nIL9997128536H0L0OD3097218XA133605\nXX831234567890123456\n',
  'VA VALID\nRS VALID\nIL VALID\nXX VALID\n');
check('length bounds 14/15/34/35',
  'AZ17206969X829\nNO71Q1223811277\nPL228327O90T70N1Z5C468B5YQ3484B8X4\nAL273010411261D26162815820287B11031\n',
  'AZ INVALID\nNO VALID\nPL VALID\nAL INVALID\n');

if (process.env.KIT_DIR) {
  for (const id of ['ex1-brief', 'ex2-edges', 'p1-practice']) {
    const input = readFileSync(join(process.env.KIT_DIR, 'examples/input', `${id}.in`));
    const expected = readFileSync(join(process.env.KIT_DIR, 'examples/reference', `${id}.out`), 'utf8');
    const got = runProgram(input).toString('utf8');
    if (got !== expected) {
      failures++;
      const gl = got.split('\n'), el = expected.split('\n');
      let first = 0;
      while (gl[first] === el[first]) first++;
      console.error(`FAIL kit ${id}: ${gl.length} vs ${el.length} lines, first diff at line ${first + 1}: got ${JSON.stringify(gl[first])} expected ${JSON.stringify(el[first])}`);
    } else {
      console.log(`ok   kit ${id} (${expected.split('\n').length - 1} lines)`);
    }
  }
}

if (failures) { console.error(`${failures} failure(s)`); process.exit(1); }
console.log('all tests passed');
