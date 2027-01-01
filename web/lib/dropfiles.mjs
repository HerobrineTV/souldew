// What a drop on the Library carries. A drop from inside a zip window (Windows Explorer, macOS Archive Utility's
// preview) or from Discord or a browser has no files in it – only a name or a link – and said "Nothing added" without a
// reason; a dropped folder came as one file the server couldn't read. Now an empty drop is told apart (the page says
// what helps), and a folder's game and patch files are taken from inside it (webkitGetAsEntry), as "Add files" would.

/** The file types "Add files" offers (the same list as its file dialog). */
export const ADD_EXTS = ['gb', 'gbc', 'sgb', 'gba', 'nds', '3ds', 'cci', 'cxi', 'cia', '3dsx', 'zcci', 'zcxi', 'z3dsx', 'zip', 'xdelta', 'vcdiff', 'bps', 'ups', 'ips'];
/** At most this many files are taken from dropped folders, this deep. */
export const FOLDER_MAX_FILES = 300;
export const FOLDER_MAX_DEPTH = 4;

const extOf = (name) => String(name || '').split('.').pop().toLowerCase();
export const addable = (name) => String(name || '').includes('.') && ADD_EXTS.includes(extOf(name));

/**
 * Read in the drop event itself (a DataTransfer is empty once the handler awaits): its files and, for dropped
 * folders, their entries. → { files: File[], folders: FileSystemDirectoryEntry[] }
 */
export function takeDrop(dt) {
  const items = [...(dt?.items || [])].filter((i) => i.kind === 'file');
  if (!items.length) return { files: [...(dt?.files || [])], folders: [] };
  const files = [];
  const folders = [];
  for (const i of items) {
    const entry = typeof i.webkitGetAsEntry === 'function' ? i.webkitGetAsEntry() : null;
    if (entry?.isDirectory) folders.push(entry);
    else {
      const f = i.getAsFile();
      if (f) files.push(f);
    }
  }
  return { files, folders };
}

/** Nothing to add at all: no file and no folder (a drag out of a zip window, from Discord or a browser). */
export const emptyDrop = ({ files, folders }) => !files.length && !folders.length;

/** The game and patch files inside the dropped folders (depth-first, sorted by name; limits as above). */
export async function folderFiles(folders, { maxFiles = FOLDER_MAX_FILES, maxDepth = FOLDER_MAX_DEPTH } = {}) {
  const out = [];
  const readAll = (dir) => new Promise((resolve) => {
    const reader = dir.createReader();
    const all = [];
    const more = () => reader.readEntries((batch) => {
      if (!batch.length) return resolve(all);
      all.push(...batch);
      more();
    }, () => resolve(all));
    more();
  });
  const fileOf = (entry) => new Promise((resolve) => entry.file(resolve, () => resolve(null)));
  async function walk(dir, depth) {
    const entries = (await readAll(dir)).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (out.length >= maxFiles) return;
      if (e.name.startsWith('.') || e.name === '__MACOSX') continue;
      if (e.isDirectory) {
        if (depth < maxDepth) await walk(e, depth + 1);
      } else if (e.isFile && addable(e.name)) {
        const f = await fileOf(e);
        if (f) out.push(f);
      }
    }
  }
  for (const f of folders) await walk(f, 1);
  return out;
}
