// Lets `node --test test/unit/` work on Node ≥ 21, which no longer expands a directory argument:
// the runner loads this file as the directory's entry point and it imports every *.test.mjs here.
import { readdirSync } from 'node:fs';

const dir = new URL('./', import.meta.url);
for (const name of readdirSync(dir).filter((n) => n.endsWith('.test.mjs')).sort()) {
  await import(new URL(name, dir));
}
