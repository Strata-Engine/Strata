import { openSaveStore } from './storage.mjs';

export async function openEdits(core, key, onError) {
  const edits = await openSaveStore('strata-preview', 'edits');
  let saved;
  try {
    saved = await edits.read(key);
  } catch (error) {
    edits.close();
    throw error;
  }
  if (saved instanceof Int32Array && saved.length % 4 === 0 && saved.length <= 4096 * 4) {
    for (let i = 0; i < saved.length; i += 4)
      core.restore_edit(saved[i], saved[i + 1], saved[i + 2], saved[i + 3]);
  }

  let queued = false;
  // Run the snapshot and write in a separate task. IndexedDB orders
  // transactions on the same store, including successive edit snapshots.
  return () => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      try {
        const view = new Int32Array(core.memory.buffer, core.edit_words(), core.edit_count() * 4);
        edits.write(key, view.slice()).catch(onError);
      } catch (error) {
        onError(error);
      }
    }, 0);
  };
}
