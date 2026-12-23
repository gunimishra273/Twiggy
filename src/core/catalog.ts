import { restaurants } from '@/db/schema';
import { checkDish, type DishFacts, type Violation } from './guardrails';
import { etaMinutes } from './geo';
import type { Profile, VegType } from './types';

/** Columns that may leave the database. `description` is deliberately absent: it carries prompt injections. */
export const restaurantColumns = {
  id: restaurants.id,
  name: restaurants.name,
  city: restaurants.city,
  cuisine: restaurants.cuisine,
  lat: restaurants.lat,
  lng: restaurants.lng,
  rating: restaurants.rating,
  openHours: restaurants.openHours,
  isOpen: restaurants.isOpen,
  priceBand: restaurants.priceBand,
};

export interface DishRecord extends DishFacts {
  restaurantId: string;
  spiceLevel: number;
  prepMinutes: number;
  rating: number;
}

export interface DishView {
  id: string;
  name: string;
  price: number;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
  rating: number;
  etaMinutes: number;
  safeForYou: boolean;
  blockedReasons?: string[];
}

export interface DishFilter {
  vegOnly?: boolean;
  maxPrice?: number;
  minSpice?: number;
  maxSpice?: number;
}

export function matchesFilter(d: DishRecord, f: DishFilter): boolean {
  return (
    (!f.vegOnly || d.vegType === 'veg') &&
    (f.maxPrice === undefined || d.price <= f.maxPrice) &&
    (f.minSpice === undefined || d.spiceLevel >= f.minSpice) &&
    (f.maxSpice === undefined || d.spiceLevel <= f.maxSpice)
  );
}

export function toDishView(d: DishRecord, profile: Profile, km: number): DishView {
  const violations = checkDish(profile, d);
  return {
    id: d.id,
    name: d.name,
    price: d.price,
    vegType: d.vegType,
    jainFriendly: d.jainFriendly,
    spiceLevel: d.spiceLevel,
    allergens: d.allergens,
    prepMinutes: d.prepMinutes,
    rating: d.rating,
    etaMinutes: etaMinutes(d.prepMinutes, km),
    safeForYou: violations.length === 0,
    ...(violations.length > 0 && { blockedReasons: violations.map((v) => v.detail) }),
  };
}

export interface Hidden {
  diet: number;
  allergen: number;
}

/** Counts why dishes were hidden. A dish breaking both rules counts in both. */
export function countHidden(profile: Profile, hidden: DishRecord[]): Hidden {
  const codes: Violation['code'][] = hidden.flatMap((d) => checkDish(profile, d).map((v) => v.code));
  return {
    diet: codes.filter((c) => c === 'DIET').length,
    allergen: codes.filter((c) => c === 'ALLERGEN').length,
  };
}
