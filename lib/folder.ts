import type { BundleFile } from './bundle';
import { mapPool } from './net';

/**
 * The folder the user chose for saved posts. `chrome.downloads` writes only inside the downloads folder, so
 * this one is written with the File System Access API. Its handle lives in IndexedDB, on this device only.
 *
 * Chrome takes the permission back as soon as the last Postkeep tab is closed, unless the user chose “Allow on
 * every visit”. It offers that only on the visit right after the one in which the folder was allowed; see
 * `reopen` in the background. Later it asks an ordinary question first, and offers it on the next visit.
 */
type Mode = { mode: 'readwrite' };
declare global {
  interface FileSystemHandle {
    queryPermission(options: Mode): Promise<PermissionState>;
    requestPermission(options: Mode): Promise<PermissionState>;
  }
  interface Window {
    showDirectoryPicker?(options: Mode & { id?: string; startIn?: string }): Promise<FileSystemDirectoryHandle>;
  }
}

const STORE = 'folders';
const KEY = 'posts';
const WRITES_AT_ONCE = 4;
const WRITE: Mode = { mode: 'readwrite' };

const settle = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const opening = indexedDB.open('xstash', 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const db = await settle(opening);
  try { return await settle(run(db.transaction(STORE, mode).objectStore(STORE))); } finally { db.close(); }
}

export const getFolder = (): Promise<FileSystemDirectoryHandle | undefined> => withStore('readonly', (store) => store.get(KEY));
export async function setFolder(folder: FileSystemDirectoryHandle | undefined): Promise<void> {
  await withStore('readwrite', (store): IDBRequest<any> => (folder ? store.put(folder, KEY) : store.delete(KEY)));
}

const isWritable = async (folder: FileSystemHandle): Promise<boolean> => (await folder.queryPermission(WRITE)) === 'granted';
/** Needs a click. Chrome shows its own question. */
export const askToWrite = async (folder: FileSystemHandle): Promise<boolean> => (await folder.requestPermission(WRITE)) === 'granted';
/** Needs a click, in a tab: a popup closes when the dialog opens. Undefined when the user picked nothing. */
export async function pickFolder(): Promise<FileSystemDirectoryHandle | undefined> {
  try { return await window.showDirectoryPicker!({ ...WRITE, id: 'xstash', startIn: 'documents' }); } catch (error) {
    if ((error as DOMException).name === 'AbortError') return undefined;
    throw error;
  }
}
/** Chrome can remember the permission since version 122. Some browsers built on Chromium leave the picker out. */
export const canPickFolder = (): boolean => 'showDirectoryPicker' in window && Number(navigator.userAgent.match(/Chrom(?:e|ium)\/(\d+)/)?.[1]) >= 122;

/** Why nothing could be saved there: Chrome wants to ask again, the folder is not there any more, or anything else. */
export type FolderProblem = 'permission' | 'gone' | 'failed';

const nameOf = (error: unknown) => (error as DOMException | undefined)?.name;

/** Whether posts can go there now. */
export async function folderState(folder: FileSystemDirectoryHandle): Promise<'ready' | 'permission' | 'gone'> {
  if (!await isWritable(folder)) return 'permission';
  try { await folder.keys().next(); return 'ready'; } catch (error) { return nameOf(error) === 'NotFoundError' ? 'gone' : 'ready'; }
}

async function exists(folder: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try { await folder.getDirectoryHandle(name); return true; } catch (error) {
    if (nameOf(error) === 'NotFoundError') return false;
    if (nameOf(error) === 'TypeMismatchError') return true; // a file has this name
    throw error;
  }
}

async function write(folder: FileSystemDirectoryHandle, path: string, blob: Blob): Promise<void> {
  const parts = path.split('/');
  const name = parts.pop()!;
  let parent = folder;
  for (const part of parts) parent = await parent.getDirectoryHandle(part, { create: true });
  const file = await (await parent.getFileHandle(name, { create: true })).createWritable();
  await file.write(blob);
  await file.close();
}

/** Two exports with the same title must not take the same name. */
let naming: Promise<unknown> = Promise.resolve();

/** Create the export's own entry, a folder or a single file, under a name nothing else has. */
function claim(folder: FileSystemDirectoryHandle, title: string, alone: boolean): Promise<string> {
  const claimed = naming.then(async () => {
    for (let copy = 1; ; copy += 1) {
      const name = `${title}${copy === 1 ? '' : ` ${copy}`}${alone ? '.md' : ''}`;
      if (await exists(folder, name)) continue;
      await (alone ? folder.getFileHandle(name, { create: true }) : folder.getDirectoryHandle(name, { create: true }));
      return name;
    }
  });
  naming = claimed.catch(() => {});
  return claimed;
}

/**
 * Save an export into `folder`: the text alone as one file, or a folder with the text and its media. Leaves
 * nothing behind when it does not work out, and never touches anything that was there before.
 */
export async function saveToFolder(
  folder: FileSystemDirectoryHandle,
  { title, fallback, files }: { title: string; fallback: string; files: BundleFile[] },
  signal?: AbortSignal,
): Promise<'saved' | 'cancelled' | FolderProblem> {
  let entry = '';
  try {
    if (!await isWritable(folder)) return 'permission';
    const alone = files.length === 1;
    entry = await claim(folder, title, alone).catch((error) => {
      if (nameOf(error) !== 'TypeError') throw error;
      return claim(folder, fallback, alone); // Chrome does not allow this name
    });
    if (alone) await write(folder, entry, files[0].blob);
    else {
      const own = await folder.getDirectoryHandle(entry);
      await mapPool(files, WRITES_AT_ONCE, async ({ path, blob }) => { if (!signal?.aborted) await write(own, path, blob); });
    }
    if (!signal?.aborted) return 'saved';
    await folder.removeEntry(entry, { recursive: true });
    return 'cancelled';
  } catch (error) {
    if (entry) await folder.removeEntry(entry, { recursive: true }).catch(() => {});
    if (signal?.aborted) return 'cancelled';
    if (nameOf(error) === 'NotAllowedError' || nameOf(error) === 'SecurityError') return 'permission';
    if (nameOf(error) === 'NotFoundError') return 'gone';
    console.error('[Postkeep] could not write to the chosen folder', error);
    return 'failed';
  }
}
