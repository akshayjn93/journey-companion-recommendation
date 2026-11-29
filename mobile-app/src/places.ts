/**
 * Places a listener can say they are heading to. These are places we have
 * stories for. A story belongs to a place when it sits within that place's
 * radius, so no extra label on the stories is needed. This file has no
 * phone-specific code, so it is easy to test.
 */

export type Place = {
  id: string;
  name: string;
  lng: number;
  lat: number;
  /** Stories this close to the centre count as stories of the place. */
  radiusMeters: number;
};

export const PLACES: Place[] = [
  { id: 'tijara', name: 'Tijara', lng: 76.8555, lat: 27.9335, radiusMeters: 5000 },
  { id: 'agra', name: 'Agra', lng: 78.0081, lat: 27.1767, radiusMeters: 8000 },
  { id: 'mathura', name: 'Mathura', lng: 77.6737, lat: 27.4924, radiusMeters: 6000 },
  { id: 'chandigarh', name: 'Chandigarh', lng: 76.7794, lat: 30.7333, radiusMeters: 8000 },
  { id: 'ambala', name: 'Ambala', lng: 76.7767, lat: 30.3782, radiusMeters: 6000 },
  { id: 'karnal', name: 'Karnal', lng: 76.9905, lat: 29.6857, radiusMeters: 6000 },
  { id: 'panipat', name: 'Panipat', lng: 76.9635, lat: 29.3909, radiusMeters: 6000 },
  { id: 'sonipat', name: 'Sonipat', lng: 77.0151, lat: 28.9931, radiusMeters: 6000 },
  { id: 'meerut', name: 'Meerut', lng: 77.7064, lat: 28.9845, radiusMeters: 7000 },
  { id: 'noida', name: 'Noida', lng: 77.391, lat: 28.5355, radiusMeters: 8000 },
  { id: 'gurugram', name: 'Gurugram', lng: 77.0266, lat: 28.4595, radiusMeters: 8000 },
  { id: 'haridwar', name: 'Haridwar', lng: 78.1642, lat: 29.9457, radiusMeters: 6000 },
  { id: 'rishikesh', name: 'Rishikesh', lng: 78.2676, lat: 30.0869, radiusMeters: 6000 },
  { id: 'nainital', name: 'Nainital', lng: 79.4542, lat: 29.3919, radiusMeters: 6000 },
];

export function findPlace(id: string | null | undefined): Place | null {
  return PLACES.find(place => place.id === id) ?? null;
}
