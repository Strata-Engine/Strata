import { openSaveStore } from '../storage.mjs';

async function withCities(action) {
  const cities = await openSaveStore('ur-browser', 'cities');
  try {
    return await action(cities);
  } finally {
    cities.close();
  }
}

export async function readSavedCity() {
  return withCities(cities => cities.read('current'));
}

export async function writeSavedCity(bytes) {
  await withCities(cities => cities.write('current', bytes));
}
