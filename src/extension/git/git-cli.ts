// C-08 / FR-B6.2 — git CLI via execFile/spawn (no shell, arguments as an array):
// `ls-tree` for the file list and one `cat-file --batch` process for all file texts.
import { execFile, spawn } from 'node:child_process';

const MAX_BUFFER = 256 * 1024 * 1024;

function run(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, maxBuffer: MAX_BUFFER, windowsHide: true, encoding: 'utf8' }, (err, stdout) => {
      if (err) reject(new Error(err.message, { cause: err }));
      else resolve(stdout);
    });
  });
}

/** Absolute path of the repository top level containing `cwd` ("/" separators). */
export async function gitTopLevel(cwd: string): Promise<string> {
  return (await run(cwd, ['rev-parse', '--show-toplevel'])).trim();
}

/** Full SHA of a revision (`HEAD`, a tag, a branch, `HEAD~1`). */
export async function revParse(cwd: string, rev: string): Promise<string> {
  return (await run(cwd, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`])).trim();
}

/** Paths of all files of a commit, relative to the repository root. */
export async function lsTree(cwd: string, sha: string): Promise<string[]> {
  const out = await run(cwd, ['ls-tree', '-r', '--name-only', '-z', sha]);
  return out.split('\0').filter((p) => p !== '');
}

/** Texts of `<sha>:<path>` objects in one `git cat-file --batch` process (missing → absent). */
export function catFileBatch(cwd: string, sha: string, paths: readonly string[]): Promise<Map<string, string>> {
  return new Promise((resolve, reject) => {
    const result = new Map<string, string>();
    if (paths.length === 0) {
      resolve(result);
      return;
    }
    const child = spawn('git', ['cat-file', '--batch'], { cwd, windowsHide: true });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`git cat-file exited with ${code}`));
        return;
      }
      const buf = Buffer.concat(chunks);
      let pos = 0;
      for (const path of paths) {
        const nl = buf.indexOf(0x0a, pos);
        if (nl < 0) break;
        const header = buf.toString('utf8', pos, nl);
        pos = nl + 1;
        if (header.endsWith(' missing') || header.endsWith(' ambiguous')) continue;
        const size = Number(header.split(' ')[2]);
        if (!Number.isFinite(size)) break;
        let text = buf.toString('utf8', pos, pos + size);
        if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
        result.set(path, text);
        pos += size + 1; // content + "\n"
      }
      resolve(result);
    });
    for (const p of paths) child.stdin.write(`${sha}:${p}\n`);
    child.stdin.end();
  });
}
