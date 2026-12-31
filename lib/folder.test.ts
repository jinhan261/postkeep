import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveToFolder } from './folder';

const fail = (name: string) => Object.assign(new Error(name), { name });

/** A folder as the File System Access API shows it. `limits` stands for what Chrome or the disk refuses. */
class Folder {
  kind = 'directory' as const;
  entries = new Map<string, Folder | string>();
  constructor(readonly name: string, readonly limits: { permission: string; gone?: boolean; refuses?: (name: string) => string | undefined; onWrite?: () => void }) {}
  async queryPermission() { return this.limits.permission; }
  private check(name: string, create?: boolean) {
    const refused = this.limits.refuses?.(name);
    if (refused) throw fail(refused);
    if (this.limits.gone || (!create && !this.entries.has(name))) throw fail('NotFoundError');
  }
  async getDirectoryHandle(name: string, { create = false } = {}) {
    this.check(name, create);
    if (!this.entries.has(name)) this.entries.set(name, new Folder(name, this.limits));
    const found = this.entries.get(name)!;
    if (typeof found === 'string') throw fail('TypeMismatchError');
    return found;
  }
  async getFileHandle(name: string, { create = false } = {}) {
    this.check(name, create);
    if (!this.entries.has(name)) this.entries.set(name, '');
    return { createWritable: async () => ({
      write: async (blob: Blob) => { this.limits.onWrite?.(); this.entries.set(name, await blob.text()); },
      close: async () => {},
    }) };
  }
  async removeEntry(name: string) { this.entries.delete(name); }
  /** Everything in it, as paths. */
  list(): string[] { return [...this.entries].flatMap(([name, entry]) => (typeof entry === 'string' ? [name] : [`${name}/`, ...entry.list().map((path) => `${name}/${path}`)])); }
}

const file = (path: string) => ({ path, blob: new Blob([path]) });
const post = { title: 'Title', fallback: 'tweet-1', files: [file('Title.md'), file('images/A.jpg'), file('videos/B.mp4')] };
const note = { ...post, files: [file('Title.md')] };

describe('saveToFolder', () => {
  let limits: ConstructorParameters<typeof Folder>[1];
  let folder: Folder;
  const save = (what = post, signal?: AbortSignal) => saveToFolder(folder as unknown as FileSystemDirectoryHandle, what, signal);
  beforeEach(() => { limits = { permission: 'granted' }; folder = new Folder('Notes', limits); });

  it('saves a post with media as a folder, and a text alone as one file', async () => {
    expect(await save()).toBe('saved');
    expect(folder.list().sort()).toEqual(['Title/', 'Title/Title.md', 'Title/images/', 'Title/images/A.jpg', 'Title/videos/', 'Title/videos/B.mp4']);
    expect(await save(note)).toBe('saved');
    expect(folder.entries.get('Title.md')).toBe('Title.md');
  });
  it('never replaces or mixes with what is there, also when two exports run at once', async () => {
    folder.entries.set('Title', 'a file of the user');
    expect(await Promise.all([save(), save(), save(note), save(note)])).toEqual(['saved', 'saved', 'saved', 'saved']);
    expect([...folder.entries.keys()].sort()).toEqual(['Title', 'Title 2', 'Title 2.md', 'Title 3', 'Title.md']);
    expect(folder.entries.get('Title')).toBe('a file of the user');
  });
  it('takes another name when Chrome does not allow the title', async () => {
    limits.refuses = (name) => (name.startsWith('Title') && !name.endsWith('.md') ? 'TypeError' : undefined);
    expect(await save()).toBe('saved');
    expect([...folder.entries.keys()]).toEqual(['tweet-1']);
  });
  it('says why nothing could be saved, and leaves nothing behind', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    limits.permission = 'prompt';
    expect(await save()).toBe('permission');
    limits.permission = 'granted'; limits.gone = true;
    expect(await save()).toBe('gone');
    limits.gone = false; limits.refuses = (name) => (name === 'B.mp4' ? 'QuotaExceededError' : undefined);
    expect(await save()).toBe('failed');
    expect(folder.list()).toEqual([]);
  });
  it('takes everything back when it is cancelled', async () => {
    const job = new AbortController();
    limits.onWrite = () => job.abort();
    folder.entries.set('Mine.md', 'mine');
    expect(await save(post, job.signal)).toBe('cancelled');
    expect(folder.list()).toEqual(['Mine.md']);
  });
});
