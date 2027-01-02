// Copyright (C) 2027 Florian Loitsch.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('offline shell includes the current entry points, module dependencies and icons', () => {
  const page = read('index.html');
  const sw = read('sw.js');
  const shellDeclaration = sw.match(/const SHELL_URLS = new Set\(\[([\s\S]*?)\]/)[1];
  const shell = new Set([...shellDeclaration.matchAll(/'(\.\/[^']*)'/g)].map(match => match[1]));
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const scripts = [...page.matchAll(/<script[^>]*src="([^"]+)"/g)].map(match => './' + match[1]);
  const assets = [...page.matchAll(/<link[^>]*href="([^"]+)"/g)].map(match => './' + match[1]);
  const moduleURLs = new Set(scripts);
  for (const script of moduleURLs) {
    for (const match of read(script).matchAll(/from '(\.\/[^']+)'/g)) moduleURLs.add(match[1]);
  }
  for (const path of ['./', ...assets, ...moduleURLs, ...manifest.icons.map(icon => icon.src)]) {
    assert.ok(shell.has(path), path + ' is missing from the offline shell');
  }
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.deepEqual(manifest.icons.map(icon => icon.sizes), ['192x192', '512x512']);
  for (const icon of manifest.icons) {
    const data = readFileSync(new URL(icon.src, root));
    const [width, height] = icon.sizes.split('x').map(Number);
    assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], [width, height]);
  }
});
