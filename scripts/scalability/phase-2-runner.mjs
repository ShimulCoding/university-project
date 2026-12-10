import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { publicSummary, validateRunnerCommand } from './phase-2-contracts.mjs';

// Task 1 exposes the full command surface but executes only pure contracts. prepare/run/summarize/cleanup
// validate argument shape and then refuse: their path argument is never resolved, opened, stat-ed or echoed.
// Later tasks must add independent physical/ownership checks before any of them becomes available.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let command;
  try { command = validateRunnerCommand(process.argv.slice(2)); } catch {
    console.log(JSON.stringify(publicSummary({ status: 'failed', code: 'usage' })));
    process.exitCode = 1;
  }
  if (command?.action === 'contracts') await import('./verify-phase-2-contracts.mjs');
  else if (command) {
    console.log(JSON.stringify(publicSummary({ status: 'refused', action: command.action, code: 'not-available' })));
    process.exitCode = 2;
  }
}
