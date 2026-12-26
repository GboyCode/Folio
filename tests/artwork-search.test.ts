import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { searchArtworks } from '../src/artwork-search.ts';
import type { Artwork } from '../src/types.ts';

const catalog = JSON.parse(readFileSync(new URL('../src/catalog.json', import.meta.url), 'utf8')) as Artwork[];

test('new SAVO artwork is searchable across the full catalog', () => {
  assert.equal(searchArtworks(catalog, '').length, catalog.length);
  assert.deepEqual(searchArtworks(catalog, '  ＳＡＶＯ  ').map(art => art.id), ['savo', 'savo-platinum-purple', 'savo-nova-ii-green']);
  assert.equal(searchArtworks(catalog, 'savo')[0].type, 'crypto');
});

test('one-character brand typos fall back to SAVO without broad fuzzy matches', () => {
  assert.deepEqual(searchArtworks(catalog, 'savoi').map(art => art.id), ['savo', 'savo-platinum-purple', 'savo-nova-ii-green']);
  assert.equal(searchArtworks(catalog, 'savooi').length, 0);
  assert.equal(searchArtworks(catalog, 'unrelated-brand').length, 0);
});

test('direct matches take precedence and explicit category filtering stays respected', () => {
  const exact = { ...catalog.find(art => art.id === 'savo')!, id: 'exact-search-test', name: 'Savoi', issuer: 'Savoi' };
  assert.deepEqual(searchArtworks([...catalog, exact], 'savoi').map(art => art.id), ['exact-search-test']);
  assert.equal(searchArtworks(catalog.filter(art => art.type === 'bank'), 'savo').length, 0);
});

test('each catalog item has a distinct local image and traceable sources', () => {
  assert.equal(new Set(catalog.map(art => art.id)).size, catalog.length);
  assert.equal(new Set(catalog.map(art => art.image)).size, catalog.length);
  for (const art of catalog) {
    assert.match(art.image, /^\/cards\/[^/]+\.[a-z0-9]+$/i, art.id);
    const file = statSync(new URL(`../public${art.image}`, import.meta.url));
    assert.ok(file.isFile() && file.size > 0, art.id);
    for (const url of [art.source, art.providerSource]) {
      assert.equal(new URL(url).protocol, 'https:', art.id);
    }
  }
});

test('Maya Bank has both Philippine credit cards and supports Chinese search', () => {
  for (const query of ['Maya Bank', 'maya银行', 'MAYA']) {
    const cards = searchArtworks(catalog,query);
    assert.deepEqual(cards.map(art=>art.id),['maya-black','maya-landers']);
    assert.ok(cards.every(art=>art.type==='bank' && art.network==='Visa' && art.region==='ph'));
  }
});

test('U card artwork can be found by brand, edition and Chinese name', () => {
  const cards = catalog.filter(art => art.type === 'crypto');
  for (const [query, id, network] of [
    ['cashi', 'cashi', 'Visa'],
    ['ＭＰＣＨＡＴ', 'mpchat', 'Visa'],
    ['氧气卡', 'dpt-oxygen', 'Visa'],
    ['KAST Pengu Black', 'kast-pengu-black', 'Visa'],
    ['Infini Lite Plus', 'infini-lite-plus', 'Visa'],
    ['TopNod', 'topnod', 'Mastercard'],
    ['SolCard', 'solcard', 'Mastercard'],
  ]) {
    assert.equal(searchArtworks(cards, query).find(art => art.id === id)?.network, network, query);
  }
  assert.equal(searchArtworks(catalog.filter(art => art.type === 'bank'), 'Cashi').length, 0);
});
