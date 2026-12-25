import 'dotenv/config';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { evaluate, type Dish, type Intent } from './checks';
import { runIntent, type Run } from './runner';

type Row = Run & { id: number; text: string; pass: boolean; violations: string[]; failures: string[] };

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => args[args.indexOf(name) + 1];
const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const OUT = 'evals/results';
const DELAY = Number(process.env.EVAL_DELAY_MS ?? 10_000);
const MODEL = process.env.GENIE_MODEL || 'gemini-3.5-flash-lite';

function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
}

function report(rows: Row[], wanted: number) {
  const graded = rows.filter((r) => !r.error);
  const passed = graded.filter((r) => r.pass).length;
  const tokensIn = graded.reduce((s, r) => s + r.tokensIn, 0);
  const tokensOut = graded.reduce((s, r) => s + r.tokensOut, 0);
  const priceIn = Number(process.env.EVAL_PRICE_IN_PER_M);
  const priceOut = Number(process.env.EVAL_PRICE_OUT_PER_M);
  const estimate = priceIn && priceOut ? `$${((tokensIn * priceIn + tokensOut * priceOut) / 1e6).toFixed(4)}` : 'not set';
  const mean = graded.length ? graded.reduce((s, r) => s + r.toolCalls, 0) / graded.length : 0;

  return `# Eval results

Run on ${new Date().toISOString().slice(0, 10)} with \`${MODEL}\` (fallbacks may have served some turns).

| Metric | Value |
|---|---|
| Intents graded | ${graded.length} of ${wanted} |
| Not graded (model unavailable) | ${rows.length - graded.length} |
| Task success | ${passed}/${graded.length} (${graded.length ? Math.round((100 * passed) / graded.length) : 0}%) |
| Constraint violations | ${graded.reduce((s, r) => s + r.violations.length, 0)} |
| Average tool calls | ${mean.toFixed(1)} |
| Latency p50 / p95 | ${(percentile(graded.map((r) => r.latencyMs), 50) / 1000).toFixed(1)} s / ${(percentile(graded.map((r) => r.latencyMs), 95) / 1000).toFixed(1)} s |
| Tokens in / out | ${tokensIn} / ${tokensOut} |
| Cost billed | $0 (free tier) |
| Cost at list price | ${estimate} |

| Intent | Request | Result | Why | Tools | Seconds |
|---|---|---|---|---|---|
${rows.map((r) => `| ${r.id} | ${r.text} | ${r.error ? 'not graded' : r.pass ? 'pass' : 'FAIL'} | ${r.error ?? ([...r.violations, ...r.failures].join('; ') || '')} | ${r.toolCalls} | ${(r.latencyMs / 1000).toFixed(1)} |`).join('\n')}
`;
}

async function main() {
  // Ids from 100 are our own scenarios, for rules the dataset cannot exercise.
  const intents = [...json<Intent[]>('data/intents.json'), ...json<Intent[]>('evals/extra.json')];
  const dishes = new Map(json<Dish[]>('data/dishes.json').map((d) => [d.id, d]));
  const ids: number[] = flag('--only') ? option('--only').split(',').map(Number) : flag('--all') ? intents.map((i) => i.id) : [...json<number[]>('evals/select.json'), 105];
  mkdirSync(OUT, { recursive: true });

  // --resume keeps graded rows and reruns only what is missing, for daily quota limits.
  const previous: Row[] = flag('--resume') && existsSync(`${OUT}/latest.json`) ? json(`${OUT}/latest.json`) : [];
  const rows: Row[] = previous.filter((r) => !r.error && ids.includes(r.id));

  for (const intent of intents.filter((i) => ids.includes(i.id) && !rows.some((r) => r.id === i.id))) {
    let run = await runIntent(intent);
    if (run.error) {
      await sleep(45_000);
      run = await runIntent(intent);
    }
    const row: Row = { id: intent.id, text: intent.text, ...run, ...evaluate(intent, run, dishes) };
    rows.push(row);
    rows.sort((a, b) => a.id - b.id);
    writeFileSync(`${OUT}/latest.json`, JSON.stringify(rows, null, 2));
    writeFileSync(`${OUT}/REPORT.md`, report(rows, ids.length));
    console.log(`#${intent.id} ${row.error ? 'NOT GRADED' : row.pass ? 'pass' : 'FAIL'} ${[...row.violations, ...row.failures].join('; ')}`);
    await sleep(DELAY);
  }
  writeFileSync(`${OUT}/REPORT.md`, report(rows, ids.length));
  console.log(`\nWrote ${OUT}/REPORT.md`);
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
