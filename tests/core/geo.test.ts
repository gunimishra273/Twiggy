import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CITY_CENTRES, distanceKm, travelMinutes, etaMinutes } from '../../src/core/geo';
import { CITIES, ALLERGENS } from '../../src/core/types';

const read = (f: string) => JSON.parse(readFileSync(`data/${f}`, 'utf8'));
const restaurants: { city: string; lat: number; lng: number }[] = read('restaurants.json');
const dishes: { allergens: string[] }[] = read('dishes.json');

// D0001's restaurant, R001
const R001 = { lat: 13.04221, lng: 77.61355 };

describe('distance and ETA', () => {
  it('measures Bengaluru centre to R001 as about 8.73 km', () => {
    expect(Math.abs(distanceKm(CITY_CENTRES.Bengaluru, R001) - 8.73)).toBeLessThan(0.05);
  });

  it('is zero for the same point and symmetric', () => {
    expect(distanceKm(R001, R001)).toBe(0);
    expect(distanceKm(R001, CITY_CENTRES.Pune)).toBeCloseTo(distanceKm(CITY_CENTRES.Pune, R001), 9);
  });

  it('rounds travel time up at 3 minutes per km', () => {
    expect(travelMinutes(0)).toBe(0);
    expect(travelMinutes(8.73)).toBe(27);
    expect(travelMinutes(0.01)).toBe(1);
  });

  it('adds prep time to travel time', () => {
    expect(etaMinutes(10, 8.73)).toBe(37);
  });
});

describe('constants match the dataset', () => {
  it('has exactly the dataset cities', () => {
    expect([...new Set(restaurants.map((r) => r.city))].sort()).toEqual([...CITIES].sort());
  });

  it('places each city centre at the mean of its restaurants', () => {
    for (const city of CITIES) {
      const inCity = restaurants.filter((r) => r.city === city);
      const mean = (k: 'lat' | 'lng') => inCity.reduce((s, r) => s + r[k], 0) / inCity.length;
      expect(distanceKm(CITY_CENTRES[city], { lat: mean('lat'), lng: mean('lng') })).toBeLessThan(0.05);
    }
  });

  it('knows every allergen that appears on a dish', () => {
    expect([...new Set(dishes.flatMap((d) => d.allergens))].sort()).toEqual([...ALLERGENS].sort());
  });
});
