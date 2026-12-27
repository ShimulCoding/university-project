import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";

// Resolve through the real consumer, preserving the legacy minimatch used by
// other lint packages. No application, dotenv loader or ORM is imported.
const require = createRequire(import.meta.url);
const consumer = require.resolve("@typescript-eslint/typescript-estree/package.json");
const fromConsumer = createRequire(consumer);
const entry = fromConsumer.resolve("minimatch");
const fixtureRoot = path.resolve(".cache");
mkdirSync(fixtureRoot, { recursive: true });
const fixture = mkdtempSync(path.join(fixtureRoot, "dev-glob-project-"));
for (const filename of ["included.ts", "allowed.ts", "denied.ts"])
  writeFileSync(path.join(fixture, filename), "export const fixture: number = 1;\n");
writeFileSync(path.join(fixture, "tsconfig.json"), JSON.stringify({
  compilerOptions: { noEmit: true, skipLibCheck: true }, files: ["included.ts"],
}));
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  ["PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP", "PATHEXT"].includes(key.toUpperCase())));
const code = String.raw`
const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const parser = require(process.argv[1]);
const metadata = require(process.argv[2]);
let checks = 0;
const check = (value, message) => { assert(value, message); checks++; };
const observations = [];
const original = parser.Minimatch.prototype.firstPhasePreProcess;
assert.equal(typeof original, "function", "Preprocessing observation seam changed");
parser.Minimatch.prototype.firstPhasePreProcess = function (parts) {
  const output = Reflect.apply(original, this, [parts]);
  observations.push(output.length);
  return output;
};
const cap = 8;
const pattern = "a/**/../".repeat(7) + "target.ts";
const started = performance.now();
// Two safe outcomes: the expansion stays inside the cap, or (minimatch 11.0.2x)
// the parser refuses the pattern with its own explicit limit error.
let refused = false;
try {
  const compiled = new parser.Minimatch(pattern, { optimizationLevel: 2, braceExpandMax: cap });
  check(typeof compiled.match("a/target.ts") === "boolean", "Compiler did not return a matcher");
} catch (error) {
  refused = error instanceof RangeError && /too many patterns|too complex/.test(error.message);
  if (!refused) throw error;
  checks++;
} finally {
  parser.Minimatch.prototype.firstPhasePreProcess = original;
}
check(refused || observations.length > 0, "Actual preprocessing was not observed");
const peak = observations.length > 0 ? Math.max(...observations) : 0;
console.log(JSON.stringify({ phase: "amplification", version: metadata.version,
  patternBytes: Buffer.byteLength(pattern), cap, peak, refused, elapsedMs: performance.now() - started }));

// These include positive and negative allowDefaultProject cases. The actual
// typescript-estree caller uses only minimatch(path, pattern, { dot: true }).
const cases = [
  ["file.ts", "*.ts", true], ["file.js", "*.ts", false],
  [".config.ts", "*.ts", true], ["nested/file.ts", "*.ts", false],
  ["src/file.ts", "src/*.ts", true], ["src/nested/file.ts", "src/*.ts", false],
  ["file.tsx", "*.{ts,tsx}", true], ["file.jsx", "*.{ts,tsx}", false],
  ["test1.ts", "test[0-9].ts", true], ["testa.ts", "test[0-9].ts", false],
  ["config.ts", "@(config|setup).ts", true], ["other.ts", "@(config|setup).ts", false],
  ["a.ts", "?.ts", true], ["ab.ts", "?.ts", false],
  ["বাংলা.ts", "*.ts", true], ["src/.config.ts", "src/*.ts", true],
];
for (const [file, glob, expected] of cases)
  check(parser.minimatch(file, glob, { dot: true }) === expected, "Consumer matching behavior changed");

const path = require("node:path");
const { createRequire } = require("node:module");
// Observe the class: newer releases load as an ES module, whose exports cannot be replaced.
const realMatch = parser.Minimatch.prototype.match;
const consumerCalls = [];
parser.Minimatch.prototype.match = function (...args) {
  consumerCalls.push({ file: args[0], dot: this.options.dot });
  return Reflect.apply(realMatch, this, args);
};
try {
  const fromConsumer = createRequire(process.argv[3]);
  const consumer = fromConsumer("@typescript-eslint/typescript-estree");
  const fixture = process.argv[4];
  const options = { tsconfigRootDir: fixture,
    projectService: { allowDefaultProject: ["allowed.ts"], defaultProject: "tsconfig.json" } };
  const allowed = consumer.parseAndGenerateServices("export const fixture: number = 1;", {
    ...options, filePath: path.join(fixture, "allowed.ts"),
  });
  const program = allowed.services.program;
  const sourceFile = program?.getSourceFile(path.join(fixture, "allowed.ts"));
  const declaration = sourceFile?.statements[0]?.declarationList?.declarations[0];
  const inferredType = declaration && program
    ? program.getTypeChecker().typeToString(program.getTypeChecker().getTypeAtLocation(declaration.name))
    : undefined;
  check(inferredType === "number", "Allowed default-project file lost type information");
  let denied = false;
  try {
    consumer.parseAndGenerateServices("export const fixture: number = 1;", {
      ...options, filePath: path.join(fixture, "denied.ts"),
    });
  } catch (error) {
    denied = error instanceof Error && error.message.includes("denied.ts") &&
      /not found by the project service|allowDefaultProject/i.test(error.message);
  }
  check(denied, "Non-allowlisted default-project file was accepted or failed for an unrelated reason");
  check(consumerCalls.some(call => call.file === "allowed.ts" && call.dot === true),
    "Actual consumer did not use the selected parser for its allowed file");
  check(consumerCalls.some(call => call.file === "denied.ts" && call.dot === true),
    "Actual consumer did not use the selected parser for its denied file");
  consumer.clearCaches();
} finally {
  parser.Minimatch.prototype.match = realMatch;
}
console.log(JSON.stringify({ phase: "consumer", consumerCases: cases.length,
  actualProjectServiceChecks: 4, checks }));
check(peak <= cap, "Glob preprocessing exceeded its configured expansion bound");
console.log(JSON.stringify({ passed: true, checks, version: metadata.version, consumerCases: cases.length,
  peak, cap, refused, scope: "Real development parser only; bounded input, no application or database operation" }));
`;
const result = spawnSync(process.execPath, ["--input-type=commonjs", "--eval", code,
  entry, fromConsumer.resolve("minimatch/package.json"), consumer, fixture], {
  cwd: process.cwd(), env: environment, windowsHide: true, encoding: "utf8",
  timeout: 10000, maxBuffer: 1024 * 1024,
});
process.stdout.write(result.stdout ?? "");
assert.equal(result.error, undefined, "Bounded parser child could not complete");
assert.equal(result.signal, null, "Parser child was terminated");
if (result.status !== 0) {
  // The child handles only public library metadata and synthetic fixture data.
  process.stderr.write(result.stderr ?? "");
}
assert.equal(result.status, 0, "Development glob parser regression failed");
