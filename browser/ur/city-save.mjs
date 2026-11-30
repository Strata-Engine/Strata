import { openSaveStore } from '../storage.mjs';

// Keep the original single-save key as slot 1.
const slotKeys = ['current', 'slot-2', 'slot-3'];

function slotKey(slot) {
  const key = slotKeys[slot - 1];
  if (key === undefined) throw new RangeError('Invalid save slot.');
  return key;
}

async function withCities(action) {
  const cities = await openSaveStore('ur-browser', 'cities');
  try {
    return await action(cities);
  } finally {
    cities.close();
  }
}

export function listSavedCities() {
  return withCities(cities => Promise.all(slotKeys.map(key => cities.has(key))));
}

export function readSavedCity(slot) {
  const key = slotKey(slot);
  return withCities(cities => cities.read(key));
}

export function writeSavedCity(slot, bytes, overwrite) {
  const key = slotKey(slot);
  return withCities(cities => overwrite ? cities.write(key, bytes) : cities.add(key, bytes));
}
