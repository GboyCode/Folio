import test from 'node:test';
import assert from 'node:assert/strict';
import { applyArtwork } from '../src/artwork-entry.ts';
import { entryError, prepareEntry } from '../src/entry-draft.ts';
import { blankEntry, type Artwork } from '../src/types.ts';

const sim: Artwork = { id: 'sim-test', name: 'SIM sample', issuer: 'Carrier', type: 'sim', subtype: '实体 SIM', network: '', region: 'uk', image: '/cards/sim-test.png', color: '#123456', source: 'https://example.com/image', providerSource: 'https://example.com', collectedAt: '2026-10-17' };

test('quick entry keeps leading zeros and validates optional card numbers', () => {
  const card = prepareEntry({...blankEntry('crypto'), country:' 美国 ', name:' Test ', number:'09-87'});
  assert.equal(card.number,'0987');
  assert.equal(card.country,'美国');
  assert.equal(entryError(card), undefined);
  assert.equal(entryError({...card, number:'098'})?.field,'number');
  assert.equal(entryError({...card, number:''}),undefined);
  assert.equal(card.subtype,'虚拟卡');
});

test('SIMs and addresses default to readable names while respecting user labels', () => {
  const phone = prepareEntry({...blankEntry('sim'), issuer:'Example', country:'英国', phone:'+44 7700 900123'});
  assert.equal(phone.name,'Example · eSIM');
  assert.equal(entryError(phone),undefined);
  assert.equal(entryError({...phone, phone:'      '})?.field,'phone');
  const address = prepareEntry({...blankEntry('address'), country:'中国大陆', city:'深圳', line1:'测试路'});
  assert.equal(address.name,'深圳收件地址');
  assert.equal(entryError(address),undefined);
  assert.equal(prepareEntry({...address,name:' 家 '}).name,'家');
  assert.equal(entryError({...address,mapUrl:'invalid'})?.field,'mapUrl');
});

test('selecting physical SIM artwork fills SIM type and carrier instead of payment fields', () => {
  const result = applyArtwork(blankEntry(), sim);
  assert.equal(result.type, 'sim');
  assert.equal(result.simType, '实体 SIM');
  assert.equal(result.issuer, 'Carrier');
  assert.equal(result.network, '');
  assert.equal(result.country, '英国');
});

test('changing SIM artwork preserves personal fields and replaces custom artwork', () => {
  const entry = { ...blankEntry('sim'), name: 'My number', phone: '+447700900123', country: '中国香港', plan: 'My plan', customImage: 'data:image/png;base64,AA' };
  const result = applyArtwork(entry, { ...sim, subtype: 'eSIM' });
  assert.equal(result.name, entry.name);
  assert.equal(result.phone, entry.phone);
  assert.equal(result.country, entry.country);
  assert.equal(result.plan, entry.plan);
  assert.equal(result.artId, sim.id);
  assert.equal(result.customImage, '');
  assert.equal(result.simType, 'eSIM');
});

test('payment artwork still switches category and fills the card network', () => {
  const result = applyArtwork(blankEntry(), { ...sim, type: 'crypto', subtype: '虚拟卡', network: 'Visa' });
  assert.equal(result.type, 'crypto');
  assert.equal(result.network, 'Visa');
  assert.equal(result.subtype, '虚拟卡');
});
