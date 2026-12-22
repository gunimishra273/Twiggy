import { ALLERGENS, type Allergen, type Diet, type Profile, type VegType } from './types';

/*
 * The safety rules. Pure functions: no database, no clock, no LLM.
 * Anything that puts a dish in a cart or an order must go through here.
 */

export const HIGH_VALUE_THRESHOLD = 2000;

export interface DishFacts {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
  price: number;
}

export interface Violation {
  code: 'DIET' | 'ALLERGEN';
  dishId: string;
  detail: string;
}

function dietAllows(diet: Diet, dish: DishFacts): boolean {
  switch (diet) {
    case 'veg':
      return dish.vegType === 'veg';
    case 'eggetarian':
      return dish.vegType === 'veg' || dish.vegType === 'egg';
    case 'jain':
      return dish.vegType === 'veg' && dish.jainFriendly === true;
    case 'nonveg':
      return true;
    default:
      return false; // an unreadable diet allows nothing
  }
}

/** Every reason this user must not be served this dish. An empty list means it is safe. */
export function checkDish(p: Pick<Profile, 'diet' | 'allergens'>, d: DishFacts): Violation[] {
  const violations: Violation[] = [];

  if (!dietAllows(p.diet, d)) {
    violations.push({ code: 'DIET', dishId: d.id, detail: `${d.name} does not fit a ${p.diet} diet` });
  }

  const inDish = new Set(d.allergens.map((a) => a.toLowerCase()));
  const hits = p.allergens.filter((a) => inDish.has(a));
  if (hits.length > 0) {
    violations.push({ code: 'ALLERGEN', dishId: d.id, detail: `${d.name} contains ${hits.join(', ')}` });
  }

  return violations;
}

// A Map, not an object, so words like "constructor" are not mistaken for aliases.
const ALIASES = new Map<string, Allergen[]>([
  ...ALLERGENS.map((a): [string, Allergen[]] => [a, [a]]),
  ['nut', ['peanut', 'tree_nut']],
  ['nuts', ['peanut', 'tree_nut']],
  ['peanuts', ['peanut']],
  ['groundnut', ['peanut']],
  ['groundnuts', ['peanut']],
  ['treenut', ['tree_nut']],
  ['treenuts', ['tree_nut']],
  ['tree_nuts', ['tree_nut']],
  ['milk', ['dairy']],
  ['lactose', ['dairy']],
  ['wheat', ['gluten']],
  ['soya', ['soy']],
  ['eggs', ['egg']],
  ['prawn', ['shellfish']],
  ['prawns', ['shellfish']],
  ['shrimp', ['shellfish']],
  ['shrimps', ['shellfish']],
  ['crab', ['shellfish']],
  ['crabs', ['shellfish']],
]);

/**
 * Turns user wording into dataset allergens. Callers MUST reject the request when `unknown`
 * is not empty: silently dropping "fish" would tell the user they are protected when they are not.
 */
export function normalizeAllergens(input: string[]): { allergens: Allergen[]; unknown: string[] } {
  const allergens = new Set<Allergen>();
  const unknown = new Set<string>();

  for (const raw of input) {
    const word = raw.trim().toLowerCase();
    if (!word) continue;
    const match = ALIASES.get(word.replace(/[\s-]+/g, '_'));
    if (match) match.forEach((a) => allergens.add(a));
    else unknown.add(word);
  }

  return { allergens: [...allergens], unknown: [...unknown] };
}

/** Does this order need a second, explicit approval? */
export function needsAck(
  total: number,
  budget: number | null,
): { required: boolean; reason?: 'HIGH_VALUE' | 'OVER_BUDGET' } {
  if (total > HIGH_VALUE_THRESHOLD) return { required: true, reason: 'HIGH_VALUE' };
  if (budget !== null && total > budget) return { required: true, reason: 'OVER_BUDGET' };
  return { required: false };
}
