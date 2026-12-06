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
  { id: 'muzaffarnagar', name: 'Muzaffarnagar', lng: 77.7085, lat: 29.4727, radiusMeters: 6000 },
  { id: 'roorkee', name: 'Roorkee', lng: 77.888, lat: 29.8543, radiusMeters: 6000 },
  { id: 'moradabad', name: 'Moradabad', lng: 78.7733, lat: 28.8386, radiusMeters: 6000 },
  { id: 'rampur', name: 'Rampur', lng: 79.0325, lat: 28.8052, radiusMeters: 5000 },
  { id: 'kashipur', name: 'Kashipur', lng: 78.9619, lat: 29.2104, radiusMeters: 8000 },
  { id: 'haldwani', name: 'Haldwani', lng: 79.513, lat: 29.2183, radiusMeters: 6000 },
  { id: 'modinagar', name: 'Modinagar', lng: 77.5833, lat: 28.8333, radiusMeters: 5000 },
  { id: 'kurukshetra', name: 'Kurukshetra', lng: 76.8783, lat: 29.9695, radiusMeters: 7000 },
  { id: 'vrindavan', name: 'Vrindavan', lng: 77.7006, lat: 27.5806, radiusMeters: 5000 },
  { id: 'jaipur', name: 'Jaipur', lng: 75.7873, lat: 26.9124, radiusMeters: 14000 },
  { id: 'mussoorie', name: 'Mussoorie', lng: 78.0644, lat: 30.4598, radiusMeters: 8000 },
  { id: 'dehradun', name: 'Dehradun', lng: 78.0322, lat: 30.3165, radiusMeters: 10000 },
  { id: 'saharanpur', name: 'Saharanpur', lng: 77.551, lat: 29.968, radiusMeters: 6000 },
  { id: 'deoband', name: 'Deoband', lng: 77.68, lat: 29.69, radiusMeters: 5000 },
  { id: 'lucknow', name: 'Lucknow', lng: 80.9462, lat: 26.8467, radiusMeters: 20000 },
  { id: 'ayodhya', name: 'Ayodhya', lng: 82.1998, lat: 26.7922, radiusMeters: 9000 },
  { id: 'kanpur', name: 'Kanpur', lng: 80.3319, lat: 26.4499, radiusMeters: 8000 },
  { id: 'kannauj', name: 'Kannauj', lng: 79.9139, lat: 27.0514, radiusMeters: 6000 },
  { id: 'etawah', name: 'Etawah', lng: 79.0215, lat: 26.7855, radiusMeters: 8000 },
  { id: 'firozabad', name: 'Firozabad', lng: 78.3957, lat: 27.1591, radiusMeters: 6000 },
  { id: 'bareilly', name: 'Bareilly', lng: 79.4304, lat: 28.367, radiusMeters: 12000 },
  { id: 'shahjahanpur', name: 'Shahjahanpur', lng: 79.91, lat: 27.88, radiusMeters: 6000 },
  { id: 'alwar', name: 'Alwar', lng: 76.6, lat: 27.5666, radiusMeters: 8000 },
  { id: 'shimla', name: 'Shimla', lng: 77.1734, lat: 31.1048, radiusMeters: 7000 },
  { id: 'solan', name: 'Solan', lng: 77.0967, lat: 30.9045, radiusMeters: 5000 },
];

PLACES.sort((a, b) => a.name.localeCompare(b.name));

/** Other spellings people type, so a search still finds the place. */
const ALIASES: Record<string, string[]> = {
  gurugram: ['gurgaon'],
  shimla: ['simla'],
  dehradun: ['dehra dun', 'doon'],
  ayodhya: ['faizabad'],
  haridwar: ['hardwar'],
  mussoorie: ['mussouri', 'mussourie'],
  nainital: ['naini tal'],
  kannauj: ['kanauj'],
  sonipat: ['sonepat'],
  etawah: ['itawa'],
  kurukshetra: ['thanesar'],
};

function normal(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Places that match what the person typed: names that start with it first,
 * then names that contain it, then other spellings. An empty search gives
 * nothing, so the caller decides what to show.
 */
export function searchPlaces(query: string, limit = 12): Place[] {
  const q = normal(query);
  if (!q) return [];
  const starts: Place[] = [];
  const contains: Place[] = [];
  const alias: Place[] = [];
  for (const place of PLACES) {
    const name = normal(place.name);
    if (name.startsWith(q)) starts.push(place);
    else if (name.includes(q)) contains.push(place);
    else if ((ALIASES[place.id] ?? []).some(a => normal(a).includes(q))) alias.push(place);
  }
  return [...starts, ...contains, ...alias].slice(0, limit);
}

export function findPlace(id: string | null | undefined): Place | null {
  return PLACES.find(place => place.id === id) ?? null;
}
