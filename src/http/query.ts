/** Query strings are text; turn "300" into 300 and "true" into true before validation. */
export function queryObject(req: Request, numbers: string[], booleans: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of new URL(req.url).searchParams) {
    if (value === '') continue;
    if (numbers.includes(key)) out[key] = Number(value); // NaN fails validation
    else if (booleans.includes(key)) out[key] = value === 'true' ? true : value === 'false' ? false : value;
    else out[key] = value;
  }
  return out;
}
