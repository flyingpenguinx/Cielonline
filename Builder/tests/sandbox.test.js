import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { findBrowser, sandboxDir } from '../sandbox.mjs';

describe('sandbox launcher', () => {
  test('keeps the browser profile outside the repository, or where it is told to', () => {
    assert.match(sandboxDir({ LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, 'win32'), /Cielonline[\\/]builder-sandbox$/);
    assert.ok(sandboxDir({ LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, 'win32').startsWith('C:\\Users\\me\\AppData\\Local'));
    assert.equal(sandboxDir({ BUILDER_SANDBOX_DIR: 'D:\\scratch' }, 'win32'), 'D:\\scratch');
  });

  test('prefers Chrome over Edge, and says so when neither is installed', () => {
    const both = findBrowser({}, 'win32', () => true);
    assert.equal(both.name, 'Chrome');
    assert.match(both.path, /chrome\.exe$/);
    const edgeOnly = findBrowser({}, 'win32', (p) => p.endsWith('msedge.exe'));
    assert.equal(edgeOnly.name, 'Edge');
    assert.equal(findBrowser({}, 'win32', () => false), null);
    assert.equal(findBrowser({ PATH: '/usr/bin' }, 'linux', () => false), null);
    assert.equal(findBrowser({ PATH: '/usr/bin' }, 'linux', (p) => p.endsWith('chromium')).name, 'Chromium');
  });
});
