import type { City, LatLng } from './types';

/** Mean of the dataset's restaurant coordinates per city. Used as the default delivery address. */
export const CITY_CENTRES: Record<City, LatLng> = {
  Bengaluru: { lat: 12.968, lng: 77.5871 },
  Mumbai: { lat: 19.059, lng: 72.8782 },
  Delhi: { lat: 28.6225, lng: 77.2146 },
  Hyderabad: { lat: 17.3892, lng: 78.4804 },
  Pune: { lat: 18.5116, lng: 73.8745 },
  Chennai: { lat: 13.0689, lng: 80.2747 },
};

const EARTH_RADIUS_KM = 6371.0088;
/** 3 minutes per straight-line km, about 20 km/h through city traffic. */
const MINUTES_PER_KM = 3;

const toRadians = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle (haversine) distance. */
export function distanceKm(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Rounded up, so we never promise a faster delivery than the model predicts. */
export function travelMinutes(km: number): number {
  return Math.ceil(km * MINUTES_PER_KM);
}

export function etaMinutes(prepMinutes: number, km: number): number {
  return prepMinutes + travelMinutes(km);
}
