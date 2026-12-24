// The folder on this PC that Bulk Download saves into. The browser hands out a key to it,
// which only its own database can keep. Chrome and Edge can do this, Firefox cannot.
export const canPickFolder = () => "showDirectoryPicker" in window;

function database(mode, work) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("rankflow", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("kept");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const change = db.transaction("kept", mode);
      const asked = work(change.objectStore("kept"));
      change.oncomplete = () => { db.close(); resolve(asked.result); };
      change.onabort = () => { db.close(); reject(change.error); };
    };
  });
}

export const keptFolder = () => database("readonly", (kept) => kept.get("folder")).then((f) => f || null).catch(() => null);
const keep = (folder) => database("readwrite", (kept) => (folder ? kept.put(folder, "folder") : kept.delete("folder"))).catch(() => {}); // then it is asked again next time
export const forgetFolder = () => keep(null);

/** Asks for a folder. Null when the window was closed without choosing one. */
export async function pickFolder() {
  try {
    const folder = await window.showDirectoryPicker({ id: "bulk", mode: "readwrite", startIn: "downloads" });
    await keep(folder);
    return folder;
  } catch (err) {
    if (err.name === "AbortError") return null;
    throw new Error("Chrome could not open this folder. Try another one.");
  }
}

/** Throws when nothing can be saved in the folder. Has to run right after a click, because Chrome may ask. */
export async function checkFolder(folder) {
  const how = { mode: "readwrite" };
  if ((await folder.queryPermission(how)) !== "granted" && (await folder.requestPermission(how)) !== "granted") {
    throw new Error(`Chrome may not save in "${folder.name}". Click Download again and allow it, or choose another folder.`);
  }
  try {
    await folder.keys().next();
  } catch {
    throw new Error(`The folder "${folder.name}" is not there anymore. Choose another one.`);
  }
}

// "clip.mp4", or "clip (2).mp4" when that is taken. Nothing is ever replaced.
async function freeName(folder, name) {
  for (let n = 1; ; n++) {
    const tried = n === 1 ? name : name.replace(/(\.\w+)$/, ` (${n})$1`);
    try {
      await folder.getFileHandle(tried);
    } catch (err) {
      if (err.name === "NotFoundError") return tried;
      if (err.name !== "TypeMismatchError") throw err; // that is a folder with this name
    }
  }
}

/** Writes a stream into a new file of the folder. */
export async function saveInto(folder, name, stream) {
  let made = null;
  try {
    const free = await freeName(folder, name);
    const file = await folder.getFileHandle(free, { create: true });
    made = free;
    await stream.pipeTo(await file.createWritable()); // the video is in the file only when all of it arrived
  } catch (err) {
    if (made) await folder.removeEntry(made).catch(() => {});
    if (err.name === "QuotaExceededError") throw new Error("Your PC has no space left for this video.");
    throw new Error(`The video could not be saved in "${folder.name}". Is the folder still there?`);
  }
}
