import { useLayoutEffect, useRef, useState } from 'react';
import { synchronize } from './webdav-sync';
import { combineTimings, normalizeDavConfig, type DavConfig, type DavTimings } from './webdav';
import type { Wallet } from './types';

type Options = Omit<Parameters<typeof synchronize>[0], 'local'|'config'|'current'> & {
  wallet: Wallet | null;
  settings: DavConfig & {automatic:boolean; enabled:boolean; interval:number};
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
  const [timing,setTiming]=useState<{total:number; phases:DavTimings}>();
  const runningRef = useRef(false), queued = useRef(false);
  const start = useRef<(()=>void) | null>(null);
  const latest = useRef(options);
  const complete = useRef<Wallet | null>(null);
  const etag = useRef<string|null>(null);
  useLayoutEffect(()=>{ latest.current=options; });
  const encryptionSalt = options.encryption?.salt;
  useLayoutEffect(()=>{
    complete.current=null; etag.current=null; setLast(''); setError(''); setConflicts(0); setTiming(undefined);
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
        const started=performance.now();
        let phases:DavTimings={};
        const result = await synchronize({
          config:normalizeDavConfig(settings),device,encryption,local:wallet,current,
          knownEtag:etag.current,baseline:complete.current,
          request:async input=>{
            const response=await request(input);
            phases=combineTimings(phases,response.timings);
            return response;
          },
        });
        if (!result || !current()) return;
        const saved = result.localChanged ? await latest.current.apply(result.wallet) : wallet;
        if (latest.current.settings !== settings) return;
        complete.current=saved;
        etag.current=result.etag ?? null;
        setTiming({total:performance.now()-started,phases});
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
    // Returning to a tab can fire both events. A check already in flight is sufficient.
    const onFocus = () => { if (!runningRef.current) visible(); };
    start.current=visible;
    const timer=window.setTimeout(()=>{ if (complete.current!==wallet) visible(); },700);
    const interval=window.setInterval(onFocus,settings.interval*1000);
    window.addEventListener('focus',onFocus);
    document.addEventListener('visibilitychange',onFocus);
    return ()=>{
      active=false; start.current=null;
      window.clearInterval(interval); window.clearTimeout(timer);
      window.removeEventListener('focus',onFocus);
      document.removeEventListener('visibilitychange',onFocus);
    };
  },[enabled,settings,wallet,paused,online,encryptionSalt]);
  const status = !enabled ? '' : !settings.password ? '待输入密码' : !online ? '离线待同步'
    : running ? '正在同步…' : error ? '同步未完成' : wallet===complete.current ? '已同步' : '待同步';
  return {running,error,last,status,conflicts,online,timing,run:()=>start.current?.()};
}
