// Writes cases.json for the SwiftUI and Compose examples from packages/test-cases (torph's test cases).
// Usage: bun scripts/cases-json.ts (scripts/sync-cases.sh runs it)
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { CASES, NUMBER_CASES } from "../packages/test-cases/src";

type Case = {
  label: string;
  description: string;
  values: (string | number)[];
  align?: string;
  locale?: string;
  decimals?: number;
};

// A raw number is formatted as TextMorph formats it: with the case's locale and decimals.
const format = (c: Case, v: string | number) =>
  typeof v === "number"
    ? v.toLocaleString(c.locale ?? "en", { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals })
    : v;

const pick = (c: Case) => ({
  label: c.label,
  description: c.description,
  values: c.values.map((v) => format(c, v)),
  ...(c.align && { align: c.align }),
  ...(c.locale && { locale: c.locale }),
  ...(c.decimals !== undefined && { decimals: c.decimals }),
});

const out = { text: (CASES as Case[]).map(pick), numbers: (NUMBER_CASES as Case[]).map(pick) };
const json = JSON.stringify(out, null, 2) + "\n";
for (const file of ["apps/swiftui-example/TorphExample/cases.json", "apps/compose-example/app/src/main/assets/cases.json"]) {
  writeFileSync(join(import.meta.dir, "..", file), json);
  console.log(`${out.text.length} text cases, ${out.numbers.length} number cases -> ${file}`);
}
