import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assertEncryptedRecord, decryptPost, validateEnvelope, validatePayload } from '../src/lib/encrypted-post.mjs';
import { createEncryptedFixture, encryptFixturePayload, secretMarker, secretImage, secretPdf, publicCover } from './encryption-fixture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// A large protected body must not delay parsing the password form.
const fixture = await createEncryptedFixture({ paddingBytes: 1_500_000 });
const file = path.join(root, 'src/content/blog', `${fixture.id}.md`);
const coverFile = path.join(root, 'public', publicCover.replace(/^\/blog\//, ''));
const build = () => spawnSync(process.execPath, [path.join(root, 'node_modules/astro/bin/astro.mjs'), 'build'], { cwd: root, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' }, encoding: 'utf8' });
const requireBuild = () => { const result = build(); assert.equal(result.status, 0, result.stdout + result.stderr); };
const walk = (directory) => fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(path.join(directory, entry.name)) : [path.join(directory, entry.name)]);
const read = (name) => fs.readFileSync(path.join(root, 'dist', name), 'utf8');

const decrypted = await decryptPost(fixture.encryption, fixture.password, fixture.id);
assert.deepEqual(decrypted, fixture.payload, 'Node AES-GCM/PBKDF2 output must decrypt using browser WebCrypto code');
assert(decrypted.html.includes('katex'), 'Encrypted payload must retain rendered KaTeX');
await assert.rejects(decryptPost(fixture.encryption, 'wrong synthetic password', fixture.id));
await assert.rejects(decryptPost(fixture.encryption, fixture.password, 'different-post-id'));
const tampered = Buffer.from(fixture.encryption.ciphertext, 'base64'); tampered[0] ^= 1;
await assert.rejects(decryptPost({ ...fixture.encryption, ciphertext: tampered.toString('base64') }, fixture.password, fixture.id));
for (const mutation of [{ version: 2 }, { iterations: 1 }, { kdf: 'none' }, { key: 'not-allowed' }, { iv: 'AA==' }]) assert.throws(() => validateEnvelope({ ...fixture.encryption, ...mutation }));
assert.throws(() => validatePayload({ html: '', assets: [{ ...fixture.payload.assets[0], mime: 'image/svg+xml' }] }));
assert.throws(() => validatePayload({ html: '', assets: [{ ...fixture.payload.assets[0], data: Buffer.from('<html>not an image</html>').toString('base64') }] }));
for (const key of ['password', 'key', 'secret', 'source', 'html']) assert.throws(() => assertEncryptedRecord({ ...fixture.metadata, [key]: 'private' }, '', fixture.id));
for (const heroImage of [undefined, '', publicCover, 'https://example.com/public-cover.png']) assert.doesNotThrow(() => assertEncryptedRecord({ ...fixture.metadata, heroImage }, '', fixture.id));
for (const heroImage of [123, null, [], {}, 'javascript:alert(1)', 'data:image/png;base64,AAAA', '/images/../private.png']) assert.throws(() => assertEncryptedRecord({ ...fixture.metadata, heroImage }, '', fixture.id), 'Unsafe or non-string public covers must be rejected');
assert.throws(() => assertEncryptedRecord(fixture.metadata, 'PRIVATE_BODY', fixture.id));
const unicodePassword = ' 保留空格与中文密碼 ';
assert.deepEqual(await decryptPost(encryptFixturePayload(fixture.payload, fixture.id, unicodePassword), unicodePassword, fixture.id), fixture.payload, 'Password bytes must not be trimmed or normalized');

assert(!fs.existsSync(file), 'Temporary encryption fixture must not replace an existing article');
assert(!fs.existsSync(coverFile), 'Temporary public cover must not replace an existing image');
let failure;
try {
  fs.writeFileSync(file, fixture.markdown);
  fs.mkdirSync(path.dirname(coverFile), { recursive: true });
  fs.writeFileSync(coverFile, Buffer.from(fixture.payload.assets[0].data, 'base64'), { flag: 'wx' });
  requireBuild();
  const html = read(`posts/${fixture.id}/index.html`);
  const envelopePath = `locked/${fixture.id}.json`;
  const payloadUrl = html.match(/data-encryption-url="([^"]+)"/)?.[1];
  assert(html.includes('unlock-form') && html.includes('重新锁定') && payloadUrl, 'Encrypted route must render the unlock reader with its payload URL');
  const payloadLocation = new URL(payloadUrl, 'https://xlqs23.github.io');
  assert.equal(payloadLocation.pathname, `/blog/${envelopePath}`, 'Reader must point to its own protected payload');
  assert.equal(payloadLocation.searchParams.get('v'), fixture.encryption.iv, 'Reader must invalidate old payload caches when the article changes');
  assert(html.includes('type="password"'), 'The initial HTML must contain an actual password input');
  assert(!html.includes(fixture.encryption.ciphertext) && !/<script\b[^>]*\bdata-encryption(?:\s|=|>)/.test(html), 'The protected payload must not block HTML parsing in an inline script');
  assert(Buffer.byteLength(html) < 128 * 1024, 'Large protected bodies must not produce a large reader page');
  assert.deepEqual(JSON.parse(read(envelopePath)), fixture.encryption, 'The payload endpoint must preserve the encryption envelope exactly');
  assert(!/<aside\b[^>]*class="[^"]*\barticle-toc\b/.test(html), 'Locked article must not render private headings');
  const articleCover = html.match(/<img\b[^>]*class="[^"]*\barticle-cover\b[^>]*>/)?.[0];
  assert(articleCover?.includes(`src="${publicCover}"`), 'The public cover must be visible before unlocking the article');
  assert(html.includes(`property="og:image" content="https://xlqs23.github.io${publicCover}"`) && html.includes('summary_large_image'), 'Article sharing metadata must include its public cover');
  assert(fs.existsSync(path.join(root, 'dist', publicCover.replace(/^\/blog\//, ''))), 'The public cover must be published as a static asset');
  for (const page of ['all/index.html', 'technical/index.html', 'tags/公开标签/index.html', 'search/index.html']) {
    const listing = read(page);
    const card = listing.match(new RegExp(`<article\\b[^>]*\\bdata-post="${fixture.id}"[^>]*>[\\s\\S]*?<\\/article>`))?.[0];
    assert(card, `The encrypted article must appear in ${page}`);
    assert(card.includes('encrypted-label'), `The article must be marked encrypted in ${page}`);
    assert(card.includes('with-cover') && card.includes('card-cover') && card.includes(`src="${publicCover}"`), `The encrypted card must show its public cover in ${page}`);
  }
  const files = walk(path.join(root, 'dist'));
  for (const target of files.filter((name) => /\.(?:html|xml|json|js|css|map)$/.test(name))) {
    const output = fs.readFileSync(target, 'utf8');
    if (path.relative(path.join(root, 'dist'), target).replaceAll(path.sep, '/') !== envelopePath) assert(!output.includes(fixture.encryption.ciphertext), `Protected payload unexpectedly embedded in ${path.relative(root, target)}`);
    for (const secret of [secretMarker, fixture.password, secretImage, secretPdf, '私密标题', '私密图片']) assert(!output.includes(secret), `Private content leaked into ${path.relative(root, target)}`);
  }
  const search = JSON.parse(read('search-index.json')).find((item) => item.id === fixture.id);
  assert(search.text.includes('公开标题') && search.text.includes('公开标签'), 'Encrypted metadata must remain searchable');
  assert(!search.text.includes(fixture.encryption.ciphertext) && !search.text.includes(secretMarker), 'Encrypted payload must not enter search index');
  assert(read('all/index.html').includes('🔒 加密'), 'Archives must identify encrypted posts');
  for (const [source, reason] of [
    [fixture.markdown + '\nPLAINTEXT_SHOULD_FAIL\n', 'plaintext body'],
    [fixture.markdown.replace('\n---\n', '\npassword: SHOULD_FAIL\n---\n'), 'password metadata'],
    [fixture.markdown.replace(/^heroImage:.*$/m, 'heroImage: 123'), 'non-string public cover'],
    [fixture.markdown.replace(/^heroImage:.*$/m, 'heroImage: "javascript:alert(1)"'), 'unsafe public cover URL'],
  ]) {
    fs.writeFileSync(file, source);
    assert.notEqual(build().status, 0, `Build must reject ${reason}`);
  }
} catch (error) { failure = error; }
finally { fs.unlinkSync(file); if (fs.existsSync(coverFile)) fs.unlinkSync(coverFile); requireBuild(); }
if (failure) throw failure;
assert(!fs.existsSync(path.join(root, 'dist/posts', fixture.id)), 'Final build must remove temporary encrypted fixture');
assert(!fs.existsSync(path.join(root, 'dist/locked', `${fixture.id}.json`)), 'Final build must remove the temporary protected payload');
assert(!fs.existsSync(path.join(root, 'dist', publicCover.replace(/^\/blog\//, ''))), 'Final build must remove the temporary public cover');
console.log('PASS: public covers on locked articles and listings, safe cover paths, large-body reader stays small, external encrypted payload, visible password input, cross-platform crypto, exact password bytes, wrong-password/id/tampering rejection, envelope/assets validation, no private-body leaks, metadata-only search, fail-closed builds, clean final output.');
