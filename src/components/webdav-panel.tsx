import { useEffect, useRef, useState } from 'react';
import { Cloud, Download, RefreshCw, Upload } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Modal } from '../components';
import { desktopMode, nativeCommand } from '../runtime';
import { DavConflict, combineTimings, davInterval, davIntervals, normalizeDavConfig, runWebDav, validateDavBackup, DAV_FOLDER, DAV_FILENAME, DAV_RECOVERY_FILENAME, type DavConfig, type DavRequest, type DavResponse, type DavResult, type DavTimings } from '../webdav';
import { openDavPassword, sealDavPassword, type SavedSecret } from '../storage';
import { newId } from '../types';
import type { useWebDavSync } from '../use-webdav-sync';

type Settings = DavConfig & { enabled: boolean; automatic:boolean; direct:boolean; interval:number; secret?:SavedSecret };
const defaults: Settings = { enabled: false, automatic:false, direct:false, interval:60, url: '', username: '', password: '' };
const duration=(ms:number)=>ms<1000 ? Math.round(ms)+' ms' : (ms/1000).toFixed(2)+' 秒';
const labels={check:'检查',download:'下载',upload:'上传',verify:'校验'};
function Timing({value}:{value:{total:number;phases:DavTimings}}) {
  return <p className="webdav-status tiny muted dav-timing">
    <span>总耗时 {duration(value.total)}</span>
    {(Object.keys(labels) as (keyof DavTimings)[]).map(key=>value.phases[key]!==undefined &&
      <span key={key}>{labels[key]} {duration(value.phases[key]!)}</span>)}
  </p>;
}

export function useWebDavSettings(scope: string, persistent: boolean, walletKey:CryptoKey|null) {
  const key = `folio.webdav.v1:${scope}`;
  // Preserve the binding for existing relayed credentials. A direct-only password
  // must never be unlocked for the relay by a change in stored preferences.
  const binding = (config:DavConfig,direct:boolean) => JSON.stringify([key,config.url,config.username,...(direct?['direct']:[])]);
  const [configuring,setConfiguring]=useState(false);
  const [device] = useState(()=>{
    const id=newId();
    if (persistent) try {
      const previous=localStorage.getItem('folio.replica.v1');
      if (previous && /^[a-f0-9-]{32,36}$/.test(previous)) return previous;
      localStorage.setItem('folio.replica.v1',id);
    } catch { /* A new replica is safe if browser storage is unavailable. */ }
    return id;
  });
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      const saved = JSON.parse((persistent && localStorage.getItem(key)) || '{}');
      return { ...defaults, enabled: saved.enabled === true, automatic:saved.enabled===true && saved.automatic===true,
        direct:!desktopMode && saved.direct===true, interval:davInterval(saved.interval),
        secret:saved.secret, ...Object.fromEntries(['url', 'username'].filter(field => typeof saved[field] === 'string').map(field => [field, saved[field]])) };
    } catch { return { ...defaults }; }
  });
  useEffect(()=>{
    if (!settings.secret || !walletKey || settings.password) return;
    let active=true;
    void openDavPassword(walletKey,binding(settings,settings.direct),settings.secret).then(password=>{
      if (active) setSettings(current=>current===settings ? {...current,password} : current);
    }).catch(()=>{ /* A changed key or connection requires the user to re-enter the password. */ });
    return ()=>{active=false;};
  },[settings,walletKey]);
  const save = async (input: DavConfig, automatic:boolean, remember:boolean, direct:boolean, interval:number) => {
    const config=normalizeDavConfig(input);
    const secret = remember && walletKey ? await sealDavPassword(walletKey,binding(config,direct),config.password) : undefined;
    const clean = { ...config, enabled: true, automatic, direct, interval:davInterval(interval), secret };
    const { password: _password, ...persisted } = clean;
    if (persistent) localStorage.setItem(key, JSON.stringify(persisted));
    setSettings(clean);
  };
  const forget = () => { if (persistent) localStorage.removeItem(key); setSettings({ ...defaults }); };
  const clearPassword = () => setSettings(current => ({ ...current, password: '' }));
  const request=(input:DavRequest)=>davRequest(input,settings.direct);
  return { settings, device, save, forget, clearPassword, request, configuring, setConfiguring };
}

function browserRequest(input:DavRequest):Promise<DavResult> {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('../dav-direct.ts',import.meta.url),{type:'module'});
    const stop=()=>{clearTimeout(timer);worker.terminate();};
    const timer=setTimeout(()=>{stop();reject(new Error('直连超时，请检查网盘文件状态。'));},135000);
    worker.onerror=()=>{stop();reject(new Error('无法启动浏览器直连，请检查站点安全策略或刷新重试。'));};
    worker.onmessage=({data})=>{
      stop();
      if (data.error) reject(data.conflict ? new DavConflict(data.error) : new Error(data.error));
      else resolve(data.result);
    };
    worker.postMessage(input);
  });
}

async function davRequest(input: DavRequest,direct:boolean): Promise<DavResult> {
  if (import.meta.env.MODE === 'demo') throw new Error('演示模式不连接网盘，请使用自部署网页版或桌面版。');
  if (desktopMode) return runWebDav(input, request => nativeCommand<DavResponse>('webdav_request', { request }));
  if (direct) return browserRequest(input);
  let response: Response;
  const writing = input.action==='write' || input.action==='writeRecovery';
  try {
    response = await fetch('/api/webdav', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.timeout(writing ? 130_000 : input.action === 'test' ? 35_000 : 95_000) });
  } catch { throw new Error(writing ? '连接中断，上传结果尚未确认。请先检查网盘文件。' : '无法连接同步服务，请检查网络后重试。'); }
  if (response.status === 401) window.dispatchEvent(new Event('mrgcard-session-expired'));
  const result = await response.json().catch(() => ({ error: '同步服务返回异常，请确认网页服务已更新。' }));
  if (result.conflict) throw new DavConflict(result.error);
  if (!response.ok || result.error) throw new Error(result.error || 'WebDAV 请求失败。');
  return result;
}

export function WebDavPanel({ controller, auto, local, encrypted, saving, getRaw, onDownload }: {
  auto: ReturnType<typeof useWebDavSync>;
  controller: ReturnType<typeof useWebDavSettings>; local: boolean; encrypted: boolean; saving: boolean;
  getRaw: () => string; onDownload: (source: { raw: string; name: string }) => void;
}) {
  const { settings } = controller;
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [draft, setDraft] = useState<DavConfig | null>(null);
  const [direct,setDirect]=useState(false), [interval,setIntervalSeconds]=useState(60);
  const [changing,setChanging]=useState(false);
  const [timing,setTiming]=useState<{total:number;phases:DavTimings}>();
  const {setConfiguring}=controller;
  useEffect(()=>{setConfiguring(!!draft);return ()=>setConfiguring(false);},[!!draft,setConfiguring]);
  const [automatic,setAutomatic]=useState(false), [remember,setRemember]=useState(false);
  const [upload, setUpload] = useState<{ raw: string; etag: string | null; exists: boolean; config: DavConfig } | null>(null);
  const active = useRef(true), pending = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const run = async (action: () => Promise<void> | void) => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(''); setMessage('');
    try { await action(); } catch (err) { if (active.current) setError(err instanceof Error ? err.message : 'WebDAV 操作失败。'); }
    finally { pending.current = false; if (active.current) setBusy(false); }
  };
  const disabled = busy || saving;
  const openConfig = () => {
    setDraft({url:settings.url,username:settings.username,password:''});
    setDirect(!local && (!settings.enabled || settings.direct));
    setIntervalSeconds(settings.interval); setChanging(false);
    setAutomatic(settings.automatic); setRemember(!!settings.secret); setError(''); setMessage(''); setTiming(undefined);
  };
  const reusable = !!settings.password && draft?.url===settings.url && draft.username===settings.username && (direct || !settings.direct);
  const reusePassword = reusable && !changing;
  const closeConfig = () => { if (!busy) { setDraft(null); setError(''); } };
  const update = (field: keyof DavConfig, value: string) => setDraft(current => current && ({ ...current, password:'', [field]: value }));
  const timedRequest=async(input:DavRequest,append=false)=>{
    const start=performance.now();
    const result=await controller.request(input);
    const elapsed=performance.now()-start;
    if (active.current) setTiming(previous=>({total:elapsed+(append?previous?.total ?? 0:0),
      phases:combineTimings(append?previous?.phases:undefined,result.timings)}));
    return result;
  };
  const sync = (action: 'upload' | 'read' | 'readRecovery') => {
    if (!settings.password) { openConfig(); return; }
    void run(async () => {
      const config = normalizeDavConfig(settings);
      if (action !== 'upload') {
        const remote = await timedRequest({ config, action });
        if (!remote.exists || !remote.raw) throw new Error(action==='readRecovery'?'尚无删除前的备份。':'网盘中还没有 Folio 备份，请先在另一端上传。');
        validateDavBackup(remote.raw);
        if (active.current) onDownload({ raw: remote.raw, name: action==='readRecovery'?DAV_RECOVERY_FILENAME:DAV_FILENAME });
      } else {
        const raw = getRaw(); validateDavBackup(raw);
        const remote = await timedRequest({ config, action: 'read' });
        if (remote.exists && !remote.etag) throw new Error('该网盘不支持安全覆盖备份，请使用支持文件版本校验的 WebDAV 服务。');
        if (active.current) setUpload({ raw, etag: remote.etag ?? null, exists: !!remote.exists, config });
      }
    });
  };
  return <section className="settings-panel webdav-panel">
    <div className="settings-row webdav-row">
      <div className="settings-icon"><Cloud size={21}/></div>
      <div><h3>WebDAV 同步</h3><p>{settings.enabled ? (local?'本机直连':settings.direct?'浏览器直连':'站点中转')+' · '+(settings.automatic ? auto.status+(auto.last?' · 上次成功 '+auto.last:'') : '手动同步') : '连接同一网盘，自动合并网页与本地的记录。'}</p></div>
      <div className="webdav-actions">
        <Button variant="ghost" disabled={disabled || auto.running} onClick={openConfig}>配置</Button>
        {settings.automatic ? <>
        {settings.password && <Button variant="ghost" disabled={disabled || auto.running || !auto.online} onClick={()=>sync('readRecovery')}>删除前备份</Button>}
        <Button variant="outline" disabled={disabled || auto.running || !auto.online} onClick={settings.password ? auto.run : openConfig}><RefreshCw size={15}/>{!settings.password?'恢复同步':auto.running?'正在同步…':'立即同步'}</Button></> : <>
        <Button variant="outline" disabled={disabled || !settings.enabled} onClick={() => sync('upload')}><Upload size={15}/>上传</Button>
        <Button variant="outline" disabled={disabled || !settings.enabled} onClick={() => sync('read')}><Download size={15}/>拉取</Button>
        </>}
      </div>
    </div>
    {settings.automatic && auto.timing && <Timing value={auto.timing}/>}
    {!settings.automatic && timing && <Timing value={timing}/>}
    {settings.automatic && auto.error && <p className="webdav-status error-message" role="alert">{auto.error}</p>}
    {settings.automatic && auto.conflicts>0 && <p className="webdav-status tiny" role="status">已保留 {auto.conflicts} 条冲突副本。可在卡包中搜索“冲突副本”核对。</p>}
    {busy && !upload && !draft && <p className="webdav-status tiny muted" role="status">正在连接…</p>}
    {message && <p className="webdav-status tiny muted" role="status">{message}</p>}
    {error && !upload && !draft && <p className="webdav-status error-message" role="alert">{error}</p>}
    {draft && <Modal title="连接 WebDAV" className="dav-config" onClose={closeConfig}>
      <form onSubmit={event => { event.preventDefault(); void run(async () => {
        const config = normalizeDavConfig({...draft,password:reusePassword ? settings.password : draft.password});
        if (!reusePassword || direct!==settings.direct) await davRequest({ config, action: 'test' },direct);
        if (active.current) { await controller.save(config,automatic,remember,direct,interval); setDraft(null); setMessage(automatic?'':'连接配置已保存'); }
      }); }}>
        <div className="webdav-form-body"><fieldset className="webdav-fields" disabled={busy}>
          {!local && <div className="dav-route">
            <label>连接方式<select value={direct?'direct':'relay'} onChange={e=>{setDirect(e.target.value==='direct');update('password','');setChanging(false);setError('');}}>
              <option value="direct">浏览器直连</option><option value="relay">站点中转</option>
            </select></label>
            <p className="tiny muted">{direct?'浏览器直接访问网盘，需网盘允许本站跨域访问。失败时不会自动中转。':'网盘账号、密码和备份将通过本站服务器转发。'}</p>
          </div>}
          <label className="webdav-address">WebDAV 地址<Input type="url" autoFocus autoComplete="off" required value={draft.url} maxLength={2048} placeholder="https://dav.example.com/dav/" onChange={e => update('url', e.target.value)}/></label>
          <label>用户名<Input autoComplete="off" required value={draft.username} maxLength={300} onChange={e => update('username', e.target.value)}/></label>
          <div className="dav-password">
            <label htmlFor="dav-password">密码 / 应用密码</label>
            {reusePassword ? <div className="dav-masked">
              <span id="dav-password" aria-label={settings.secret?'密码已加密保存':'本次会话已有密码'}>••••••••</span>
              <button type="button" onClick={()=>setChanging(true)}>修改密码</button>
            </div> : <>
              {reusable && <button type="button" onClick={()=>{setChanging(false);update('password','');}}>保留原密码</button>}
              <Input id="dav-password" type="password" autoFocus={changing} autoComplete="off" required value={draft.password}
                placeholder={changing?'输入新密码':'输入密码或应用密码'} maxLength={1000} onChange={e => update('password', e.target.value)}/>
            </>}
          </div>
          <label className="dav-toggle"><input type="checkbox" checked={automatic} onChange={e=>setAutomatic(e.target.checked)}/>自动双向同步</label>
          {automatic && <label className="dav-frequency">前台检查间隔<select value={interval} onChange={e=>setIntervalSeconds(Number(e.target.value))}>
            {davIntervals.map(n=><option key={n} value={n}>{n<60?n+' 秒':n/60+' 分钟'}</option>)}
          </select></label>}
          {automatic && <p className="dav-hint tiny muted">保存后立即同步。冲突时保留副本，删除前保留最近一次网盘快照。</p>}
          {automatic && !encrypted && <p className="dav-hint tiny notice">当前卡包未加密，网盘将保存明文资料。建议先在两端用同一密码开启卡包加密。</p>}
          {encrypted && <label className="dav-toggle"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>在此设备加密记住 WebDAV 密码</label>}
        </fieldset>
        <p className="tiny muted">使用 {DAV_FOLDER} 文件夹。{remember && encrypted ? '解锁卡包后自动恢复连接。' : '密码仅本次会话有效，重启或刷新后需重新输入。'}</p>
        </div>
        {error && <p className="error-message" role="alert">{error}</p>}
        <div className="modal-actions">
          {settings.enabled && <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(() => { controller.forget(); setDraft(null); setMessage('已断开，网盘备份保留'); })}>断开</Button>}
          <Button type="button" variant="outline" disabled={busy} onClick={closeConfig}>取消</Button>
          <Button disabled={busy}>{busy ? '正在连接…' : automatic ? '连接并同步' : '连接并保存'}</Button>
        </div>
      </form>
    </Modal>}
    {upload && <Modal title={upload.exists ? '更新网盘备份？' : '上传到网盘？'} onClose={() => { if (!busy) { setUpload(null); setError(''); } }}>
      <p className="modal-message">{upload.exists ? '将替换网盘中的 Folio 备份，启用自动同步的其他设备会读取这份备份。' : '自动创建 ' + DAV_FOLDER + ' 文件夹并保存当前卡包。'}</p>
      {!encrypted && <p className="notice">当前卡包未加密，备份中包含明文个人资料。</p>}
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="modal-actions"><Button variant="outline" disabled={busy} onClick={() => { setUpload(null); setError(''); }}>取消</Button><Button disabled={disabled} onClick={() => void run(async () => {
        if (getRaw() !== upload.raw) throw new Error('当前卡包已变化，请取消并重新发起上传。');
        await timedRequest({ config: upload.config, action: 'write', raw: upload.raw, etag: upload.etag },true);
        if (active.current) { setUpload(null); setMessage('备份已上传并校验'); }
      })}>{busy ? '正在上传…' : '确认上传'}</Button></div>
    </Modal>}
  </section>;
}
