import { decryptWallet, encryptWallet } from './storage.ts';
import { newId, type Entry, type EntryClock, type Wallet } from './types.ts';
import { isEncrypted, validateWallet } from './validation.ts';
import { DavConflict, strongEtag, validateDavBackup, type DavConfig, type DavRequest, type DavResult } from './webdav.ts';

const byId = (wallet: Wallet) => new Map(wallet.entries.map(entry => [entry.id, entry]));
const versions = (wallet: Wallet) => new Map(Object.entries(wallet.versions ?? {}));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const advance = (clock: EntryClock, device: string) => ({...clock, [device]:(clock[device] ?? 0) + 1});
const ahead = (a: EntryClock, b: EntryClock) => Object.keys(a).some(k => a[k] > (b[k] ?? 0));
function join(a:EntryClock, b:EntryClock) {
  const result={...a};
  for (const [key,n] of Object.entries(b)) result[key]=Math.max(result[key] ?? 0,n);
  return result;
}

// An old backup has no version vector. Treat its modification date as an identity,
// never as a wall-clock ordering. A different legacy edit must survive the first sync.
function legacyClock(entry?: Entry): EntryClock {
  return entry ? {['legacy:'+Date.parse(entry.updatedAt)]:1} : {};
}

// Stamp only actual local edits. A downloaded merge must never become a fresh edit.
export function trackChanges(previous: Wallet, next: Wallet, device: string): Wallet {
  const before = byId(previous), after = byId(next), clocks = versions(previous);
  const incoming = versions(next);
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    if (same(before.get(id), after.get(id))) continue;
    const base = clocks.get(id) ?? legacyClock(before.get(id));
    clocks.set(id, advance(join(base, incoming.get(id) ?? {}), device));
  }
  return validateWallet({...next, versions:Object.fromEntries(clocks)});
}

// Compare per-record version vectors instead of comparing the two machines' wall clocks.
// Missing IDs without a version are unknown to that peer, never an implicit deletion.
export function mergeReplicas(local: Wallet, remote: Wallet, device: string) {
  const left = byId(local), right = byId(remote), a = versions(local), b = versions(remote);
  const entries: Entry[] = [], clocks = new Map<string, EntryClock>();
  let conflicts = 0;
  for (const id of new Set([...right.keys(), ...left.keys(), ...b.keys(), ...a.keys()])) {
    const l = left.get(id), r = right.get(id);
    const x = a.get(id) ?? legacyClock(l), y = b.get(id) ?? legacyClock(r);
    const localAhead = ahead(x,y), remoteAhead = ahead(y,x);
    const joined = join(x,y);
    let winner: Entry | undefined;
    if (!l && !a.has(id)) winner = r;
    else if (!r && !b.has(id)) winner = l;
    else if (localAhead !== remoteAhead) winner = localAhead ? l : r;
    else if (same(l,r)) winner = r;
    else {
      // Two edits, or an edit against a deletion. Preserve the edit under a new ID.
      winner = l && r ? r : undefined;
      const source = (l ?? r)!;
      const copy = {...source, id:newId(), name:source.name.slice(0,285) + '（冲突副本）'};
      entries.push(copy);
      clocks.set(copy.id, advance({},device));
      clocks.set(id, advance(joined,device));
      conflicts++;
    }
    if (winner) entries.push(winner);
    if (!clocks.has(id) && (a.has(id) || b.has(id))) clocks.set(id, joined);
  }
  const wallet = validateWallet({version:1, entries, versions:Object.fromEntries(clocks), updatedAt:new Date().toISOString()});
  const differs = (peer: Wallet) => !same(wallet.entries,peer.entries) || !same(wallet.versions,peer.versions ?? {});
  return {wallet, conflicts, localChanged:differs(local), remoteChanged:differs(remote)};
}

type SyncOptions = {
  local: Wallet;
  device: string;
  config: DavConfig;
  request: (request:DavRequest)=>Promise<DavResult>;
  encryption: {key:CryptoKey; material:CryptoKey; salt:string} | null;
  current: ()=>boolean;
  knownEtag?:string | null;
  baseline?:Wallet|null;
};

export async function synchronize({local,device,config,request,encryption,current,knownEtag,baseline}: SyncOptions) {
  for (let attempt=0; current(); attempt++) {
    try {
      // Once both copies agree, If-Match checks the previous version at write time.
      // Deletions still need the exact remote bytes for the recovery snapshot.
      if (!attempt && baseline && baseline!==local && strongEtag(knownEtag)) {
        const retained=byId(local);
        if (baseline.entries.every(entry=>retained.has(entry.id))) {
          const raw=JSON.stringify(encryption ? await encryptWallet(local,encryption.key,encryption.salt) : local);
          validateDavBackup(raw);
          if (!current()) return;
          const stored=await request({config,action:'write',raw,etag:knownEtag});
          return current() ? {wallet:local,conflicts:0,localChanged:false,remoteChanged:true,etag:stored.etag} : undefined;
        }
      }
      const file = await request({config,action:'read',etag:!attempt && baseline===local ? knownEtag : null});
      if (!current()) return;
      if (!attempt && baseline===local && file.unchanged && knownEtag && file.etag===knownEtag) {
        return {wallet:local, conflicts:0, localChanged:false, remoteChanged:false, etag:knownEtag};
      }
      if (file.exists !== false && (!file.exists || !file.raw)) throw new Error('未能确认网盘备份状态，请稍后重试。');
      const value = file.exists ? validateDavBackup(file.raw!) : null;
      if (value && isEncrypted(value) !== !!encryption) {
        throw new Error('两端加密设置不同，已暂停同步。请先统一卡包加密设置，再手动更新网盘备份。');
      }
      let remote: Wallet, outputKey = encryption;
      if (value && isEncrypted(value)) {
        const opened = await decryptWallet(value, encryption!.material);
        remote = opened.wallet;
        outputKey = {...encryption!,key:opened.key,salt:value.salt};
      } else remote = value ?? {version:1, entries:[], updatedAt:local.updatedAt};
      const result = mergeReplicas(local,remote,device);
      let etag = file.etag;
      if (result.remoteChanged || !file.exists) {
        if (file.exists && !strongEtag(file.etag)) throw new Error('网盘不提供强 ETag，无法安全更新已有备份。');
        const raw = JSON.stringify(outputKey ? await encryptWallet(result.wallet,outputKey.key,outputKey.salt) : result.wallet);
        validateDavBackup(raw);
        if (!current()) return;
        const retained = byId(result.wallet);
        if (file.raw && remote.entries.some(e=>!retained.has(e.id))) {
          // Keep the last pre-deletion version at a fixed, independently protected path.
          const previous = await request({config,action:'readRecovery'});
          if (!current()) return;
          if (previous.exists !== false && (!previous.raw || !strongEtag(previous.etag))) throw new Error('无法安全保存删除前的备份，已暂停同步。');
          if (previous.raw && isEncrypted(validateDavBackup(previous.raw)) && !encryption) throw new Error('删除前的备份已加密，禁止用明文替换。');
          if (previous.raw !== file.raw) await request({config,action:'writeRecovery',raw:file.raw,etag:previous.etag ?? null});
          if (!current()) return;
        }
        etag = (await request({config,action:'write',raw,etag:file.etag ?? null})).etag;
      }
      return current() ? {...result,etag} : undefined;
    } catch (error) {
      // Another device won the conditional write. Re-read and recompute from the original local state.
      if (!(error instanceof DavConflict) || attempt >= 2) throw error;
    }
  }
}
