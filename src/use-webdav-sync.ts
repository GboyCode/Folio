import { useLayoutEffect, useRef, useState } from 'react';
import { synchronize } from './webdav-sync';
import { normalizeDavConfig, type DavConfig } from './webdav';
import type { Wallet } from './types';

type Options = Omit<Parameters<typeof synchronize>[0], 'local'|'config'|'current'> & {
  wallet: Wallet | null;
  settings: DavConfig & {automatic:boolean; enabled:boolean};
  paused: boolean;
  online: boolean;
  canSave: () => boolean;
  apply: (merged:Wallet) => Promise<Wallet>;
  notify: (message:string)=>void;
};

// This hook stays mounted across navigation. Network waits never lock the local editor.
export function useWebDavSync(options: Options) {
  const {settings, wallet, paused, online} = options;
  const [running,setRunning] = useState(false);
  const [error,setError] = useState('');
  const [last,setLast] = useState('');
  const [conflicts,setConflicts] = useState(0);
  const runningRef = useRef(false), queued = useRef(false);
  const start = useRef<(()=>void) | null>(null);
  const latest = useRef(options);
  const complete = useRef<Wallet | null>(null);
  const etag = useRef<string|null>(null);
  useLayoutEffect(()=>{ latest.current=options; });
  const encryptionSalt = options.encryption?.salt;
  useLayoutEffect(()=>{
    complete.current=null; setLast(''); setError(''); setConflicts(0);
  },[settings,encryptionSalt]);
  const enabled = settings.automatic && settings.enabled;
  useLayoutEffect(()=>{
    if (!online) complete.current=null;
    if (!enabled || !settings.password || !wallet || paused || !online) return;
    let active = true;
    const current = () => active && latest.current.canSave();
    const run = async () => {
      if (!current()) return;
      if (runningRef.current) { queued.current=true; return; }
      runningRef.current=true; setRunning(true);
      try {
        const {device,request,encryption} = latest.current;
        const knownEtag = complete.current===wallet ? etag.current : null;
        const result = await synchronize({config:normalizeDavConfig(settings),device,request,encryption,local:wallet,current,knownEtag});
        if (!result || !current()) return;
        const saved = result.localChanged ? await latest.current.apply(result.wallet) : wallet;
        if (latest.current.settings !== settings) return;
        complete.current=saved;
        etag.current=result.etag ?? null;
        setLast(new Date().toLocaleTimeString('zh-CN',{hour12:false}));
        setError('');
        if (result.conflicts) {
          setConflicts(count=>count+result.conflicts);
          latest.current.notify('同一条记录有不同修改，已保留冲突副本。');
        }
      } catch (err) {
        if (latest.current.settings===settings) {
          complete.current=null;
          setError(err instanceof Error ? err.message : '同步未完成，请稍后重试。');
        }
      } finally {
        runningRef.current=false; setRunning(false);
        if (queued.current) { queued.current=false; start.current?.(); }
      }
    };
    const visible = () => { if (!document.hidden) void run(); };
    start.current=visible;
    const timer=window.setTimeout(()=>{ if (complete.current!==wallet) visible(); },700);
    const interval=window.setInterval(visible,60000);
    window.addEventListener('focus',visible);
    document.addEventListener('visibilitychange',visible);
    return ()=>{
      active=false; start.current=null;
      window.clearInterval(interval); window.clearTimeout(timer);
      window.removeEventListener('focus',visible);
      document.removeEventListener('visibilitychange',visible);
    };
  },[enabled,settings,wallet,paused,online,encryptionSalt]);
  const status = !enabled ? '' : !settings.password ? '待输入密码' : !online ? '离线待同步'
    : running ? '正在同步…' : error ? '同步未完成' : wallet===complete.current ? '已同步' : '待同步';
  return {running,error,last,status,conflicts,online,run:()=>start.current?.()};
}
