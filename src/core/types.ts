export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;
export type City = (typeof CITIES)[number];

export const ALLERGENS = ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish'] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export type Diet = (typeof DIETS)[number];

export type VegType = 'veg' | 'egg' | 'nonveg';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Profile {
  diet: Diet;
  allergens: Allergen[];
  city: City;
  lat: number;
  lng: number;
  budget: number | null;
}
