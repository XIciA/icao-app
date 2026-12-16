import { mkdirSync, writeFileSync } from 'node:fs';
import { cases } from './cases.mjs';
import { extractDomain } from './domain.mjs';
import { rules } from './rules.mjs';

const output = new URL('../../.generated/ai-review/', import.meta.url);
const domain = extractDomain();
mkdirSync(output, { recursive: true });
for (const [name, value] of Object.entries({ rules, cases, domain })) {
  writeFileSync(new URL(name + '.json', output), JSON.stringify(value, null, 2) + '\n');
}
console.log('Offline only. Wrote .generated/ai-review/{rules,cases,domain}.json');
console.table({ cases: cases.length, ...Object.fromEntries(Object.entries(domain).map(([name, items]) => [name, items.length])) });
