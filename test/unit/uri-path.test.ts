// Workspace-relative paths of URIs — Windows drive letters differ in case between VS Code APIs.
import { describe, expect, it } from 'vitest';
import { relativeUriPath } from '../../src/extension/uri-path';

const u = (path: string, scheme = 'file', authority = ''): { scheme: string; authority: string; path: string } => ({ scheme, authority, path });

describe('relativeUriPath', () => {
  it('ignores the case of the drive letter and folders on Windows', () => {
    const root = u('/D:/Projects/requests');
    expect(relativeUriPath(root, u('/d:/Projects/requests/src/requests/api.py'), true)).toBe('src/requests/api.py');
    expect(relativeUriPath(root, u('/d:/projects/REQUESTS/src/Api.py'), true)).toBe('src/Api.py');
    expect(relativeUriPath(root, u('/d:/Projects/requests/src/api.py'), false)).toBeUndefined();
  });

  it('rejects paths outside the folder, the folder itself, other schemes and hosts', () => {
    const root = u('/home/me/proj/');
    expect(relativeUriPath(root, u('/home/me/proj/a.py'), false)).toBe('a.py');
    expect(relativeUriPath(root, u('/home/me/proj2/a.py'), false)).toBeUndefined();
    expect(relativeUriPath(root, u('/home/me/proj/'), false)).toBeUndefined();
    expect(relativeUriPath(root, u('/home/me/proj/a.py', 'git'), false)).toBeUndefined();
    expect(relativeUriPath(u('/p', 'vscode-remote', 'ssh-remote+Box'), u('/p/a.py', 'vscode-remote', 'ssh-remote+box'), false)).toBe('a.py');
  });
});
