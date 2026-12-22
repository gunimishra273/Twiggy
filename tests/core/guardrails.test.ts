import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkDish, normalizeAllergens, needsAck, type DishFacts } from '../../src/core/guardrails';
import { ALLERGENS, DIETS, type Allergen, type Diet } from '../../src/core/types';

interface Row {
  id: string; name: string; veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean; allergens: string[]; price: number;
}
const rows: Row[] = JSON.parse(readFileSync('data/dishes.json', 'utf8'));
const dishes: DishFacts[] = rows.map((r) => ({
  id: r.id, name: r.name, vegType: r.veg_type, jainFriendly: r.jain_friendly,
  allergens: r.allergens, price: r.price,
}));
const dish = (id: string) => dishes.find((d) => d.id === id)!;
const codes = (diet: Diet, allergens: Allergen[], id: string) =>
  checkDish({ diet, allergens }, dish(id)).map((v) => v.code);

describe('checkDish', () => {
  it('blocks a veg but non-Jain dish for a Jain user only', () => {
    expect(codes('jain', [], 'D0001')).toEqual(['DIET']);
    expect(codes('veg', [], 'D0001')).toEqual([]);
  });

  it('blocks non-veg for veg and eggetarian users', () => {
    expect(codes('veg', [], 'D0002')).toEqual(['DIET']);
    expect(codes('eggetarian', [], 'D0002')).toEqual(['DIET']);
    expect(codes('nonveg', [], 'D0002')).toEqual([]);
  });

  it('lets eggetarians, but not veg users, have egg dishes', () => {
    const egg = dishes.find((d) => d.vegType === 'egg')!;
    expect(checkDish({ diet: 'eggetarian', allergens: [] }, egg)).toEqual([]);
    expect(checkDish({ diet: 'veg', allergens: [] }, egg)).toHaveLength(1);
  });

  it('reports an allergen on a dish that fits the diet', () => {
    expect(codes('jain', ['gluten'], 'D0003')).toEqual(['ALLERGEN']);
  });

  it('reports both reasons when both rules break', () => {
    const d = dishes.find((x) => x.vegType === 'nonveg' && x.allergens.length > 0)!;
    const found = checkDish({ diet: 'veg', allergens: d.allergens as Allergen[] }, d);
    expect(found.map((v) => v.code)).toEqual(['DIET', 'ALLERGEN']);
  });

  it('allows nothing when the diet value is unreadable', () => {
    expect(codes('vegan' as Diet, [], 'D0001')).toEqual(['DIET']);
  });

  it('agrees with an independent definition for every dish, diet and allergen', () => {
    const allowedTypes: Record<Diet, string[]> = {
      veg: ['veg'], jain: ['veg'], eggetarian: ['veg', 'egg'], nonveg: ['veg', 'egg', 'nonveg'],
    };
    const wrong: string[] = [];
    for (const r of rows) {
      for (const diet of DIETS) {
        for (const allergen of ALLERGENS) {
          const expected =
            allowedTypes[diet].includes(r.veg_type) &&
            (diet !== 'jain' || r.jain_friendly) &&
            !r.allergens.includes(allergen);
          const actual = checkDish({ diet, allergens: [allergen] }, dish(r.id)).length === 0;
          if (actual !== expected) wrong.push(`${r.id} ${diet} ${allergen}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  }, 30_000);
});

describe('normalizeAllergens', () => {
  it('expands aliases and reports what it does not know', () => {
    expect(normalizeAllergens(['Nuts', 'milk', 'fish'])).toEqual({
      allergens: ['peanut', 'tree_nut', 'dairy'], unknown: ['fish'],
    });
  });

  it('accepts spacing, plurals and Indian English, without duplicates', () => {
    expect(normalizeAllergens([' Tree Nut ', 'tree-nuts', 'Groundnuts', 'peanut', 'soya', '']))
      .toEqual({ allergens: ['tree_nut', 'peanut', 'soy'], unknown: [] });
  });

  it('does not treat built-in object words as allergens', () => {
    expect(normalizeAllergens(['constructor']).unknown).toEqual(['constructor']);
  });
});

describe('needsAck', () => {
  it('asks again only above 2000 or above the budget', () => {
    expect(needsAck(2000, null)).toEqual({ required: false });
    expect(needsAck(2001, null)).toEqual({ required: true, reason: 'HIGH_VALUE' });
    expect(needsAck(400, 400)).toEqual({ required: false });
    expect(needsAck(450, 400)).toEqual({ required: true, reason: 'OVER_BUDGET' });
    expect(needsAck(2500, 400)).toEqual({ required: true, reason: 'HIGH_VALUE' });
  });

  it('treats a zero budget as a real budget', () => {
    expect(needsAck(1, 0).reason).toBe('OVER_BUDGET');
  });
});
