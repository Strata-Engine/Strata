import assert from 'node:assert/strict';
import { describeSavedCity, localSaveTime, maxSaveBytes, normalizeCityName, savePayload, withSavePreview } from './city-save.mjs';

const encoder = new TextEncoder();
const snapshot = '{"version":2,"game":{"city":{"world_seed":777,"cash":12345,"month":2,"calendar_day":5}}}';
const bytes = encoder.encode(snapshot);
const captured = 'data:image/jpeg;base64,AAAA';
const savedAt = localSaveTime(new Date(2026, 10, 29, 19, 4));
assert.equal(savedAt, '2026-11-29 19:04');
assert.equal(savePayload(bytes), bytes);
assert.deepEqual(describeSavedCity(bytes), { name: '', seed: 777, cash: 12345, month: 2, day: 6, savedAt: '', thumbnail: '' });

const name = 'Éclair "Quay"';
const saved = withSavePreview(bytes, savedAt, captured, name);
assert.deepEqual(describeSavedCity(saved), { name, seed: 777, cash: 12345, month: 2, day: 6, savedAt, thumbnail: captured });
assert.equal(normalizeCityName('  ' + name + ' \n'), name);
assert.equal(normalizeCityName('🐦'.repeat(33)), '🐦'.repeat(32));
assert.deepEqual(savePayload(saved), bytes);
assert.deepEqual(describeSavedCity(encoder.encode('invalid')), {});

// The last valid payload byte can still fit in the WASM save buffer.
const padding = '{"version":2,"padding":""}'.length;
const full = encoder.encode('{"version":2,"padding":"' + 'x'.repeat(maxSaveBytes - padding) + '"}');
assert.equal(full.byteLength, maxSaveBytes);
const decorated = withSavePreview(full, savedAt, captured);
assert.ok(decorated.byteLength > maxSaveBytes);
assert.deepEqual(savePayload(decorated), full);

console.log('Save previews preserve legacy data and the full WASM save capacity.');
