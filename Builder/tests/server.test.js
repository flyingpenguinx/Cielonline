import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { server } from '../server.js';
import { LIMITS, addNote, emptyNotebook, pushTrail } from '../core/notes.js';

let port;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'builder-notes-'));
  process.env.BUILDER_FEEDBACK_DIR = dir;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(async () => {
  delete process.env.BUILDER_FEEDBACK_DIR;
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

function send({ method = 'POST', path = '/__feedback', headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

const goodHeaders = () => ({ 'Content-Type': 'application/json', 'X-Builder-Notes': '1', Host: `127.0.0.1:${port}` });
const notebook = () => {
  const nb = emptyNotebook('Test site', Date.UTC(2026, 11, 1), () => 0.5);
  addNote(nb, { text: 'The picker jumps', category: 'bug', context: { tab: 'Looks', page: 'Home' } });
  pushTrail(nb, 'Add Heading');
  return nb;
};
const post = (nb, extra = {}) => send({ headers: { ...goodHeaders(), ...extra.headers }, body: typeof nb === 'string' ? nb : JSON.stringify(nb) });
const files = () => readdir(dir);

describe('POST /__feedback', () => {
  test('writes the notebook as JSON and as Markdown named after its id', async () => {
    const nb = notebook();
    const res = await post(nb);
    assert.equal(res.status, 200);
    const reply = JSON.parse(res.text);
    assert.deepEqual([reply.ok, reply.id, reply.file], [true, nb.id, `${nb.id}.md`]);
    assert.deepEqual((await files()).sort(), [`${nb.id}.json`, `${nb.id}.md`]);
    assert.deepEqual(JSON.parse(await readFile(join(dir, `${nb.id}.json`), 'utf8')).notes[0].text, 'The picker jumps');
    assert.match(await readFile(join(dir, `${nb.id}.md`), 'utf8'), /### Broken \(1\)[\s\S]*The picker jumps/);
  });

  test('saving the same notebook again replaces the files instead of adding more', async () => {
    const nb = notebook();
    await post(nb);
    addNote(nb, { text: 'A second thing', category: 'idea' });
    assert.equal((await post(nb)).status, 200);
    const names = (await files()).filter((f) => f.startsWith(nb.id));
    assert.equal(names.length, 2);
    assert.match(await readFile(join(dir, `${nb.id}.md`), 'utf8'), /A second thing/);
  });

  test('rejects a page on another origin, another host name, or without the custom header', async () => {
    const before = (await files()).length;
    const nb = { ...notebook(), id: 'origin-check-0001' };
    assert.equal((await post(nb, { headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await post(nb, { headers: { Host: 'evil.example' } })).status, 403, 'a rebound DNS name');
    assert.equal((await send({ headers: { 'Content-Type': 'application/json', Host: `127.0.0.1:${port}` }, body: JSON.stringify(nb) })).status, 403);
    assert.equal((await post(nb, { headers: { Origin: `http://127.0.0.1:${port}` } })).status, 200, 'the editor’s own origin is fine');
    assert.equal((await files()).length, before + 2);
  });

  test('rejects the wrong content type, broken JSON and things that are not notebooks', async () => {
    const before = (await files()).length;
    assert.equal((await post(notebook(), { headers: { 'Content-Type': 'text/plain' } })).status, 415);
    assert.equal((await post('{not json')).status, 400);
    assert.equal((await post({ id: 'ok-id-123456', notes: 5, trail: 'x' })).status, 200, 'a valid id with junk fields is cleaned rather than trusted');
    assert.equal((await post([1, 2])).status, 400);
    assert.equal((await post({ id: 12 })).status, 400);
    assert.equal((await files()).length, before + 2);
  });

  test('never lets the id choose where a file goes', async () => {
    const before = await files();
    for (const id of ['../escape-here', '..\\escape-here', 'a/b/c-d-e-f', '/etc/passwd-abc', 'C:\\Windows\\x-y-z', 'x'.repeat(80)]) {
      assert.equal((await post({ ...notebook(), id })).status, 400, id);
    }
    assert.deepEqual(await files(), before);
  });

  test('refuses a body that is too large, however it is sent', async () => {
    const huge = JSON.stringify({ ...notebook(), pad: 'x'.repeat(LIMITS.body + 10) });
    const res = await post(huge);
    assert.equal(res.status, 413);
  });

  test('is the only thing besides GET and HEAD that the server answers', async () => {
    const options = await send({ method: 'OPTIONS', headers: { Host: `127.0.0.1:${port}`, Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
    assert.equal(options.status, 405);
    assert.equal(options.headers['access-control-allow-origin'], undefined, 'a foreign page never gets a preflight yes');
    assert.equal((await send({ method: 'PUT', headers: goodHeaders(), body: '{}' })).status, 405);
    assert.equal((await send({ method: 'POST', path: '/anything-else', headers: goodHeaders(), body: '{}' })).status, 405);
    assert.equal((await send({ method: 'GET', path: '/__feedback' })).status, 404);
  });

  test('the saved notes are not served back, and the editor still loads', async () => {
    const nb = notebook();
    await post(nb);
    assert.equal((await send({ method: 'GET', path: `/feedback/${nb.id}.md` })).status, 404);
    assert.equal((await send({ method: 'GET', path: `/${nb.id}.md` })).status, 404);
    const shell = await send({ method: 'GET', path: '/' });
    assert.equal(shell.status, 200);
    assert.match(shell.headers['content-security-policy'], /connect-src 'self'/);
  });
});
