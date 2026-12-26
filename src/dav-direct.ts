import { boundedText, davHeaders } from './dav-http';
import { MAX_BACKUP_BYTES } from './validation';
import { DavConflict, MAX_DAV_METADATA_BYTES, runWebDav, type DavRequest, type DavTransport } from './webdav';

// Dedicated browser worker. Only this asset can connect to external HTTPS servers.
const direct: DavTransport = async request => {
  const {method,url} = request;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),30000);
  try {
    const response=await fetch(url,{
      method, headers:davHeaders(request), body:method==='PUT' ? request.body : undefined,
      signal:controller.signal, cache:'no-store', credentials:'omit', mode:'cors',
      redirect:method==='GET'?'follow':'error', referrerPolicy:'no-referrer',
    });
    if (response.redirected && !response.url.startsWith('https:')) throw new Error('直连只允许下载 HTTPS 文件。');
    const limit = method==='GET' && response.status===200 ? MAX_BACKUP_BYTES
      : method==='PROPFIND' && response.status===207 ? MAX_DAV_METADATA_BYTES : 0;
    const body=limit ? await boundedText(response,limit) : '';
    if (!limit) await response.body?.cancel();
    return {status:response.status,etag:response.headers.get('ETag'),redirected:response.redirected,body};
  } catch (error) {
    if (controller.signal.aborted) throw new Error('网盘直连超时，请检查网络后再试。');
    if (error instanceof TypeError) {
      const warning=method==='PUT'?'上传结果未确认，请先检查网盘。':'';
      throw new Error(warning+'直连失败，请检查网盘地址、证书和跨域设置（CORS）。未切换到中转。');
    }
    throw error;
  } finally { clearTimeout(timer); }
};

self.onmessage=async ({data}:MessageEvent<DavRequest>)=>{
  try { self.postMessage({result:await runWebDav(data,direct)}); }
  catch (error) {
    self.postMessage({error:error instanceof Error ? error.message : '网盘直连失败。',conflict:error instanceof DavConflict});
  }
};
