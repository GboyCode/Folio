import test from 'node:test';
import assert from 'node:assert/strict';
import { combineTimings, davInterval, normalizeDavConfig, runWebDav, strongEtag, validateDavBackup, davMetadataEtag, davRedirectTarget, DAV_FOLDER, DAV_FILENAME, type DavConfig, type DavTransport } from '../src/webdav.ts';
import { createEncryption, decryptWallet, mergeWallets, openDavPassword, sealDavPassword } from '../src/storage.ts';
import { blankEntry, type Wallet } from '../src/types.ts';
import { mergeReplicas, synchronize, trackChanges } from '../src/webdav-sync.ts';
import { validateWallet } from '../src/validation.ts';
import { assertPublicDavUrl, boundedText } from '../worker/webdav.ts';
import { MAX_BACKUP_BYTES } from '../src/validation.ts';

const config: DavConfig = { url: 'https://dav.example.com/dav', username: 'tester', password: 'test-only-password' };
const wallet = { version: 1 as const, entries: [], updatedAt: '2026-10-22T00:00:00.000Z' };
const raw = JSON.stringify(wallet);

const desktop='a'.repeat(32), cloud='b'.repeat(32);
function addCard(original:Wallet,name:string,device:string) {
  return trackChanges(original,{...original,entries:[...original.entries,{...blankEntry(),name}]},device);
}

test('simultaneous first uploads converge, including offline edits and deletions', async () => {
  const {transport,files}=provider();
  const sync=async(local:Wallet,device:string)=> (await synchronize({
    local,device,config,request:input=>runWebDav(input,transport),encryption:null,current:()=>true
  }))!;
  const [a,b]=await Promise.all([sync(addCard(wallet,'本地',desktop),desktop),sync(addCard(wallet,'网页',cloud),cloud)]);
  const peerA=(await sync(a.wallet,desktop)).wallet, peerB=(await sync(b.wallet,cloud)).wallet;
  assert.deepEqual(peerA.entries,peerB.entries);
  assert.equal(peerA.entries.length,2);
  const originalVersion=[...files.values()][0].etag;
  assert.equal((await sync(peerA,desktop)).localChanged,false);
  assert.equal([...files.values()][0].etag,originalVersion);
  const edited=trackChanges(peerA,{...peerA,entries:[{...peerA.entries[0],favorite:true}]},desktop);
  await sync(edited,desktop);
  const offline=addCard(peerB,'离线新增',cloud);
  const result=await sync(offline,cloud);
  assert.equal(result.conflicts,0);
  assert.equal(result.wallet.entries.length,2);
  assert.ok(result.wallet.entries.some(x=>x.favorite));
  assert.ok(result.wallet.entries.some(x=>x.name==='离线新增'));
  assert.ok(!result.wallet.entries.some(x=>x.id===peerA.entries[1].id));
  assert.equal((await sync(peerB,cloud)).wallet.entries.length,2);
  assert.deepEqual((await sync(edited,desktop)).wallet.entries,result.wallet.entries);
});

test('concurrent edits retain one conflict copy and converge, including delete vs edit', () => {
  const base=addCard(wallet,'Original',desktop);
  const edit=(device:string,name:string)=>trackChanges(base,{...base,entries:[{...base.entries[0],name}]},device);
  const a=edit(desktop,'A'), b=edit(cloud,'B');
  const first=mergeReplicas(a,b,desktop);
  assert.equal(first.conflicts,1);
  assert.deepEqual(first.wallet.entries.map(e=>e.name),['A（冲突副本）','B']);
  for (const previous of [a,b,base,first.wallet]) {
    const merged=mergeReplicas(previous,first.wallet,desktop);
    assert.equal(merged.conflicts,0);
    assert.equal(merged.remoteChanged,false);
  }
  const removed=trackChanges(base,wallet,desktop);
  const result=mergeReplicas(b,removed,cloud);
  assert.equal(result.conflicts,1);
  assert.deepEqual(result.wallet.entries.map(e=>e.name),['B（冲突副本）']);
  assert.equal(mergeReplicas(b,result.wallet,cloud).remoteChanged,false);
  assert.ok(!JSON.stringify(removed).includes('Original'));
  const restored=trackChanges(removed,base,desktop);
  assert.equal(mergeReplicas(removed,restored,cloud).wallet.entries.length,1);
});

test('legacy snapshots with different records are merged without treating absence as deletion',()=>{
  const a={...wallet,entries:[{...blankEntry(),name:'A'}]};
  const b={...wallet,entries:[{...blankEntry(),name:'B'}]};
  const result=mergeReplicas(a,b,desktop);
  assert.equal(result.wallet.entries.length,2);
  const changed={...a,entries:[{...a.entries[0],name:'other'}]};
  assert.equal(mergeReplicas(a,changed,desktop).conflicts,1);
  assert.throws(()=>validateWallet({...a,versions:{bad:{[desktop]:-1}}}));
  assert.throws(()=>validateWallet({...a,versions:{bad:{}}}));
});

test('a different offline legacy edit survives, while an unchanged ancestor stays deleted',()=>{
  const legacy=validateWallet({...wallet,entries:[{...blankEntry(),name:'legacy'}]});
  const newer=trackChanges(legacy,{...legacy,entries:[{...legacy.entries[0],name:'online'}]},cloud);
  const offline=validateWallet({...legacy,entries:[{...legacy.entries[0],name:'offline',updatedAt:'2020-01-01T00:00:00Z'}]});
  const result=mergeReplicas(offline,newer,desktop);
  assert.equal(result.conflicts,1);
  assert.equal(result.wallet.entries.length,2);
  assert.equal(mergeReplicas(offline,result.wallet,desktop).conflicts,0);
  const deleted=trackChanges(newer,wallet,cloud);
  assert.equal(mergeReplicas(legacy,deleted,desktop).wallet.entries.length,0);
  assert.equal(mergeReplicas(offline,deleted,desktop).conflicts,1);
});

test('import into an empty wallet keeps history and survives newer same-device deletions',()=>{
  const snapshot=addCard(wallet,'recover me',desktop);
  const id=snapshot.entries[0].id;
  let newer=snapshot;
  for (let n=0;n<4;n++) newer=trackChanges(newer,{...newer,entries:[{...newer.entries[0],notes:String(n)}]},desktop);
  const deleted=trackChanges(newer,wallet,desktop);
  for (const source of [snapshot,mergeWallets(wallet,snapshot)]) {
    const restored=trackChanges(wallet,source,'c'.repeat(32));
    assert.equal(restored.versions![id][desktop],snapshot.versions![id][desktop]);
    const result=mergeReplicas(restored,deleted,desktop);
    assert.equal(result.conflicts,1);
    assert.ok(result.wallet.entries[0].name.startsWith('recover me'));
    const known=trackChanges(deleted,mergeWallets(deleted,source),'d'.repeat(32));
    assert.equal(mergeReplicas(known,deleted,desktop).wallet.entries[0].id,id);
  }
});

test('deleting remote entries saves a recoverable snapshot and blocks the delete on backup failure', async()=>{
  const {transport}=provider();
  const original=addCard(wallet,'Keep safe',desktop);
  const removed=trackChanges(original,wallet,desktop);
  const request=(input:Parameters<typeof runWebDav>[0])=>runWebDav(input,transport);
  const options={config,device:desktop,encryption:null,current:()=>true,request};
  await synchronize({...options,local:original});
  await assert.rejects(synchronize({...options,local:removed,request:async input=>{
    if(input.action==='writeRecovery') throw new Error('quota');
    return request(input);
  }}),/quota/);
  const read=async(action:'read'|'readRecovery')=>JSON.parse((await request({config,action})).raw!);
  assert.deepEqual((await read('read')).entries,original.entries);
  await synchronize({...options,local:removed});
  const backup=await read('readRecovery');
  assert.deepEqual(backup.entries,original.entries);
  assert.equal((await read('read')).entries.length,0);
  await synchronize({...options,local:trackChanges(removed,backup,desktop)});
  assert.deepEqual((await read('read')).entries,original.entries);
});

test('encrypted peers with different salts share a password without downgrading or exposing credentials',async()=>{
  const {transport,files}=provider();
  const pass='test-wallet-passphrase';
  const a=addCard(wallet,'Local secret',desktop), b=addCard(wallet,'Web secret',cloud);
  const first=await createEncryption(a,pass), second=await createEncryption(b,pass);
  const secret=await sealDavPassword(first.key,config.url,config.password);
  assert.ok(!JSON.stringify(secret).includes(config.password));
  assert.equal(await openDavPassword(first.key,config.url,secret),config.password);
  await assert.rejects(openDavPassword(first.key,'different endpoint',secret));
  const sync=(local:Wallet,keys:typeof first|null)=>synchronize({local,device:cloud,config,
    request:input=>runWebDav(input,transport),current:()=>true,
    encryption:keys && {...keys,salt:keys.envelope.salt}});
  await sync(a,first);
  assert.notEqual(first.envelope.salt,second.envelope.salt);
  assert.equal((await sync(b,second))?.wallet.entries.length,2);
  const stored=[...files.values()][0].raw;
  assert.ok(!stored.includes('secret') && !stored.includes(config.password));
  assert.equal((await decryptWallet(JSON.parse(stored),pass)).wallet.entries.length,2);
  await assert.rejects(sync(b,null),/加密设置不同/);
  await assert.rejects(sync(b,await createEncryption(b,'incorrect-password')),/密码不正确/);
  assert.equal([...files.values()][0].raw,stored);
});

test('read failures, missing ETags, a locked session and corrupt files never trigger an unsafe PUT',async()=>{
  const local=addCard(wallet,'A',desktop);
  let writes=0;
  for (const file of [{exists:true,raw,etag:null},{exists:true,raw:'{',etag:'"1"'},{}]) {
    await assert.rejects(synchronize({local,device:desktop,config,current:()=>true,encryption:null,
      request:async input=>{if (input.action==='write') writes++; return file;}}));
  }
  let active=true;
  assert.equal(await synchronize({local,device:desktop,config,current:()=>active,encryption:null,
    request:async input=>{active=false;if (input.action==='write') writes++; return {exists:false};}}),undefined);
  assert.equal(writes,0);
});

function provider() {
  const files = new Map<string, { raw: string; etag: string }>();
  const folders = new Set([normalizeDavConfig(config).url]);
  let revision = 0;
  const transport: DavTransport = async request => {
    const file = files.get(request.url);
    if (request.method === 'PROPFIND') return { status: file || folders.has(request.url) ? 207 : 404, body: '', etag: null };
    if (request.method === 'MKCOL') {
      const status = folders.has(request.url) ? 405 : 201;
      folders.add(request.url);
      return { status, body: '', etag: null };
    }
    if (request.method === 'GET') return { status: file ? 200 : 404, body: file?.raw ?? '', etag: file?.etag ?? null };
    if ((file && file.etag !== request.etag) || (!file && request.etag !== null)) return { status: 412, body: '', etag: null };
    const etag = `"${++revision}"`;
    files.set(request.url, { raw: request.body, etag });
    return { status: 201, body: '', etag };
  };
  return { files, folders, transport };
}

test('a known version saves in two requests and a competing update forces a fresh merge',async()=>{
  const {transport,files}=provider();
  const methods:string[]=[];
  const sync=async(local:Wallet,baseline?:Wallet,knownEtag?:string|null)=>(await synchronize({
    local,baseline,knownEtag,config,device:cloud,encryption:null,current:()=>true,
    request:input=>runWebDav(input,request=>{ methods.push(request.method);return transport(request); }),
  }))!;
  const base=addCard(wallet,'first',desktop);
  const first=await sync(base);
  const edited=addCard(base,'second',cloud);
  methods.length=0;
  const next=await sync(edited,base,first.etag);
  assert.deepEqual(methods,['PUT','GET']);
  assert.equal([...files.values()][0].raw,JSON.stringify(edited));
  assert.notEqual(first.etag,next.etag);
  methods.length=0;
  const other=addCard(base,'third',desktop);
  const merged=await sync(other,base,first.etag);
  assert.deepEqual(methods,['PUT','PROPFIND','GET','PUT','GET']);
  assert.deepEqual(merged.wallet.entries.map(e=>e.name).sort(),['first','second','third']);
  const removed=trackChanges(merged.wallet,{...merged.wallet,entries:merged.wallet.entries.slice(1)},cloud);
  methods.length=0;
  await sync(removed,merged.wallet,merged.etag);
  assert.equal(methods[0],'PROPFIND');
  const recovery=await runWebDav({config,action:'readRecovery'},transport);
  assert.deepEqual(JSON.parse(recovery.raw!).entries,merged.wallet.entries);
});

test('polling is bounded and phase totals contain durations only',()=>{
  for(const seconds of [15,30,60,120,300]) assert.equal(davInterval(seconds),seconds);
  for(const value of ['15',0,-1,{},undefined,Infinity]) assert.equal(davInterval(value),60);
  assert.deepEqual(combineTimings({check:4},undefined,{check:2,verify:9}),{check:6,verify:9});
});

test('validates HTTPS settings and public relay targets', () => {
  assert.equal(normalizeDavConfig(config).url, 'https://dav.example.com/dav/');
  for (const url of ['http://dav.example.com/', 'file:///wallet.json', 'https://user:pass@dav.example.com/', 'https://dav.example.com/?secret=x']) assert.throws(() => normalizeDavConfig({ ...config, url }));
  for (const url of ['https://127.0.0.1/', 'https://2130706433/', 'https://[::1]/', 'https://server.local/', 'https://localhost./']) assert.throws(() => assertPublicDavUrl(url));
  assert.doesNotThrow(() => assertPublicDavUrl(config.url));
  assert.equal(strongEtag('W/"x"'), false);
  assert.equal(strongEtag('"x"\r\nInjected: y'), false);
});

test('upload creates the fixed backup folder and read automatically uses the same path', async () => {
  const { transport, files, folders } = provider();
  await runWebDav({ config, action: 'test' }, transport);
  assert.equal(files.size, 0);
  assert.equal((await runWebDav({ config, action: 'read' }, transport)).exists, false);
  assert.equal(folders.size, 1, 'connection test and pull do not create folders');
  await runWebDav({ config, action: 'write', raw, etag: null }, transport);
  assert.ok(folders.has(`https://dav.example.com/dav/${DAV_FOLDER}/`));
  assert.ok(files.has(`https://dav.example.com/dav/${DAV_FOLDER}/${DAV_FILENAME}`));
  assert.equal((await runWebDav({ config, action: 'read' }, transport)).raw, raw);
  const separate = { ...config, url: 'https://dav.example.com/other/' };
  assert.equal((await runWebDav({ config: separate, action: 'read' }, transport)).exists, false);
  assert.equal(files.size, 1);
});

test('folder creation errors stop upload; 405 only proceeds for a verified existing collection', async () => {
  for (const creationStatus of [403, 409, 405]) {
    const methods: string[] = [];
    const transport: DavTransport = async request => {
      methods.push(request.method);
      return { status: request.method === 'MKCOL' ? creationStatus : 404, body: '', etag: null };
    };
    await assert.rejects(runWebDav({ config, action: 'write', raw, etag: null }, transport));
    assert.ok(!methods.includes('PUT'));
  }
});

test('stale overwrites and concurrent creation preserve the newer remote file', async () => {
  const { transport } = provider();
  await runWebDav({ config, action: 'write', raw, etag: null }, transport);
  const before = await runWebDav({ config, action: 'read' }, transport);
  const newer = JSON.stringify({ ...wallet, updatedAt: '2026-10-22T01:00:00.000Z' });
  await runWebDav({ config, action: 'write', raw: newer, etag: before.etag }, transport);
  await assert.rejects(runWebDav({ config, action: 'write', raw, etag: before.etag }, transport), /其他设备/);
  await assert.rejects(runWebDav({ config, action: 'write', raw, etag: null }, transport), /其他设备/);
  assert.equal((await runWebDav({ config, action: 'read' }, transport)).raw, newer);
});

test('encrypted envelopes remain opaque and decrypt on another client', async () => {
  const { transport } = provider();
  const { envelope } = await createEncryption(wallet, 'a-test-encryption-password');
  const encrypted = JSON.stringify(envelope);
  await runWebDav({ config, action: 'write', raw: encrypted, etag: null }, transport);
  const pulled = await runWebDav({ config, action: 'read' }, transport);
  assert.equal(pulled.raw, encrypted);
  assert.deepEqual((await decryptWallet(JSON.parse(pulled.raw!), 'a-test-encryption-password')).wallet, wallet);
  assert.ok(!pulled.raw!.includes(config.password));
});

test('invalid backups and unsupported versions never reach PUT', async () => {
  let calls = 0;
  const transport: DavTransport = async () => { calls++; return { status: 200, etag: null, body: raw }; };
  for (const invalid of ['<html>login</html>', '{}', JSON.stringify({ ...wallet, version: 9 }), JSON.stringify({ format: 'mrgcard-encrypted' })]) {
    await assert.rejects(runWebDav({ config, action: 'write', raw: invalid, etag: null }, transport));
  }
  await assert.rejects(runWebDav({ config, action: 'write', raw }, transport), /缺少远程文件版本/);
  assert.equal(calls, 0);
  assert.throws(() => validateDavBackup(' '.repeat(MAX_BACKUP_BYTES + 1)), /12 MB/);
});

test('readback detects a provider that did not persist the uploaded bytes', async () => {
  const transport: DavTransport = async request => ({ status: request.method === 'PUT' ? 201 : 200, etag: '"x"', body: JSON.stringify({ ...wallet, updatedAt: '2026-01-01T00:00:00Z' }) });
  await assert.rejects(runWebDav({ config, action: 'write', raw, etag: null }, transport), /校验不一致/);
});

test('provider errors and redirects become actionable errors without exposing response bodies', async () => {
  for (const status of [301, 401, 403, 409, 412, 423, 429, 500, 507]) {
    await assert.rejects(runWebDav({ config, action: 'write', raw, etag: null }, async () => ({ status, etag: null, body: 'private upstream diagnostic' })), error => error instanceof Error && !error.message.includes('private upstream'));
  }
  await assert.rejects(runWebDav({ config, action: 'test' }, async () => ({ status: 200, etag: null, body: '<html>login</html>' })), /WebDAV 响应/);
  const result = await runWebDav({ config, action: 'read' }, async request => ({ status: request.method === 'PROPFIND' ? 207 : 200, etag: 'W/"weak"', body: request.method === 'PROPFIND' ? '' : raw }));
  assert.equal(result.etag, null);
});

const fileUrl = 'https://dav.example.com/dav/Folio_Backup/folio-wallet.json';
function metadata(etag = '&quot;dav-v1&quot;', status = 'HTTP/1.1 200 OK', href = '/dav/Folio_Backup/folio-wallet.json') {
  return `<d:multistatus xmlns:d="DAV:"><d:response><d:href>${href}</d:href><d:propstat><d:prop><d:getetag>${etag}</d:getetag></d:prop><d:status>${status}</d:status></d:propstat></d:response></d:multistatus>`;
}

test('WebDAV metadata selects the original file and ignores weak, failed, or unsafe XML properties', () => {
  assert.equal(davMetadataEtag(metadata(), fileUrl), '"dav-v1"');
  assert.equal(davMetadataEtag(metadata('&#34;v1&#34;'), fileUrl), '"v1"');
  for (const xml of [metadata('W/&quot;weak&quot;'), metadata(undefined, 'HTTP/1.1 404 Not Found'), metadata(undefined, undefined, '/other.json'), '<bad>', '<!DOCTYPE a [<!ENTITY e "value">]>' + metadata(), metadata().repeat(1000)]) {
    assert.equal(davMetadataEtag(xml, fileUrl), null);
  }
});

test('redirected reads keep the WebDAV ETag, detect concurrent changes and do not treat missing download links as absent backups', async () => {
  let metadataReads = 0;
  const transport: DavTransport = async request => request.method === 'PROPFIND'
    ? (metadataReads++, {status:207, etag:null, body:metadata()})
    : {status:200, body:raw, etag:'"storage-etag"', redirected:true};
  const result = await runWebDav({config,action:'read'},transport);
  assert.equal(result.etag,'"dav-v1"');
  assert.equal(metadataReads,2);
  let reads = 0;
  await assert.rejects(runWebDav({config,action:'read'},async request => request.method === 'PROPFIND'
    ? {status:207, etag:null, body:metadata(`&quot;v${reads++}&quot;`)}
    : {status:200, body:raw, etag:'"storage-etag"', redirected:true}), /已改变/);
  await assert.rejects(runWebDav({config,action:'read'},async request => request.method === 'PROPFIND'
    ? {status:207, etag:null, body:metadata()}
    : {status:404, body:'', etag:null, redirected:true}), /不存在/);
});

test('redirect policy allows signed HTTPS downloads but rejects cross-site writes and unsafe targets', () => {
  assert.equal(davRedirectTarget(fileUrl,'https://download.example.com/file?sign=test','GET',302).hostname,'download.example.com');
  assert.equal(davRedirectTarget(fileUrl,'../canonical/','PROPFIND',301).pathname,'/dav/canonical/');
  for (const method of ['PUT','MKCOL','PROPFIND'] as const) {
    assert.throws(()=>davRedirectTarget(fileUrl,'https://download.example.com/file',method,307),/重定向/);
    assert.throws(()=>davRedirectTarget(fileUrl,'/other',method,303),/重定向/);
  }
  for (const target of ['http://download.example.com/file','https://user:pass@download.example.com/file','', '#fragment']) {
    assert.throws(()=>davRedirectTarget(fileUrl,target,'GET',302));
  }
});

test('bounded reads reject oversized Content-Length and chunked bodies', async () => {
  assert.equal(await boundedText(new Response(raw), 1000), raw);
  await assert.rejects(boundedText(new Response('x', { headers: { 'Content-Length': '1001' } }), 1000), /大小限制/);
  let cancelled = false;
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(1001)); }, cancel() { cancelled = true; } });
  await assert.rejects(boundedText(new Response(stream), 1000), /大小限制/);
  assert.equal(cancelled, true);
});
