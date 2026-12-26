import { useEffect, useRef, useState, type ReactNode, type PointerEvent } from 'react';
import { usePresence, useReducedMotion } from 'framer-motion';
import { X, ArrowLeft, ChevronDown, CreditCard, Smartphone, MapPin, Plus, Upload, Check, ArrowUpRight, Wifi, Image as ImageIcon } from 'lucide-react';
import { artById, catalog, countries, countryShort } from './data';
import { type Entry, type Artwork, type ItemType, typeLabels, blankEntry } from './types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './components/ui/dialog';
import { Button } from './components/ui/button';
import { ToggleGroup, ToggleGroupItem } from './components/ui/toggle-group';
import { Input } from './components/ui/input';
import { Tabs, TabsList, TabsTrigger } from './components/ui/tabs';
import { searchArtworks } from './artwork-search';
import { applyArtwork } from './artwork-entry';
import { AddressPaste } from './components/address-paste';
import { CountryFlag } from './components/country-flag';
import { SimCardFace } from './components/sim-card';
import { AddressCardFace } from './components/address-card';
import { MAX_MAP_URL_LENGTH } from './validation';
import { CardNameInput } from './components/card-name-input';
import { entryError, prepareEntry, suggestedName, type FieldError } from './entry-draft';

export function Modal({title,subtitle,onClose,children,wide=false,sheet=false,className='',initialField,onEscape}:{title:string;subtitle?:string;onClose:()=>void;children:ReactNode;wide?:boolean;sheet?:boolean;className?:string;initialField?:string;onEscape?:()=>void}) {
  const restoreFocus = useRef<HTMLElement | null>(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const [present, safeToRemove] = usePresence();
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (present || !safeToRemove) return;
    // Keep the parent mounted for Radix's exit animation, including programmatic closes.
    const timer = setTimeout(safeToRemove, reducedMotion ? 0 : 220);
    return () => clearTimeout(timer);
  }, [present, safeToRemove, reducedMotion]);
  return <Dialog open={present} onOpenChange={open=>{if(!open)onClose();}}><DialogContent className={`modal ${wide?'wide':''} ${sheet?'detail-sheet':''} ${className}`} showCloseButton={false} inert={!present}
    onOpenAutoFocus={event=>{
      if (!initialField || window.matchMedia('(pointer: coarse)').matches) return;
      const field=(event.currentTarget as HTMLElement).querySelector<HTMLElement>(`[name="${initialField}"]`);
      if (field) { event.preventDefault(); field.focus(); }
    }}
    onEscapeKeyDown={event=>{
      if (onEscape) { event.preventDefault(); onEscape(); }
      else if (initialField && document.activeElement?.matches('[role="combobox"][aria-expanded="true"]')) event.preventDefault();
    }}
    onCloseAutoFocus={event=>{
    event.preventDefault();
    const activeDialog = document.querySelector('[data-slot="dialog-content"][data-state="open"]');
    const target = restoreFocus.current;
    // Closing a detail sheet must not steal focus from the editor opened on top of it.
    if (target?.isConnected && (!activeDialog || activeDialog.contains(target))) target.focus();
    else if (!activeDialog) document.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
  }}><div className="modal-inner"><DialogHeader className="modal-head"><div><DialogTitle>{title}</DialogTitle><DialogDescription className={subtitle?undefined:"sr-only"}>{subtitle||title}</DialogDescription></div><Button type="button" variant="ghost" size="icon-sm" aria-label="关闭窗口" onClick={onClose}><X size={18}/></Button></DialogHeader><div className="modal-body">{children}</div></div></DialogContent></Dialog>;
}
function tiltCard(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType !== 'mouse' || !window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
  const card = event.currentTarget;
  const rect = card.getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
  card.style.setProperty('--card-rx', `${(0.5-y)*7}deg`);
  card.style.setProperty('--card-ry', `${(x-0.5)*9}deg`);
  card.style.setProperty('--card-light-x', `${x*100}%`);
  card.style.setProperty('--card-light-y', `${y*100}%`);
}
function resetCard(event: PointerEvent<HTMLDivElement>) {
  for (const name of ['--card-rx','--card-ry','--card-light-x','--card-light-y']) event.currentTarget.style.removeProperty(name);
  delete event.currentTarget.dataset.pressed;
}
export function CardArt({entry,small=false}:{entry:Partial<Entry>;small?:boolean}) {
  const art=artById.get(entry.artId||'');
  const src=entry.customImage||art?.image;
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[src]);
  const hasImage = !!src && !failed;
  if(entry.type==='sim')return <SimCardFace entry={entry}/>;
  return <div className={`card-art ${hasImage?'':'generated'} ${small?'small':''}`} onPointerMove={tiltCard} onPointerLeave={resetCard} onPointerCancel={resetCard} onPointerDown={event=>{if(event.button===0&&event.currentTarget.closest('button'))event.currentTarget.dataset.pressed='true';}} onPointerUp={event=>{delete event.currentTarget.dataset.pressed;}}>
    <div className="card-art-surface" style={hasImage?undefined:{background:entry.color||'#6570d8'}}>
      {hasImage?<img src={src} alt={`${art?.name||entry.name||'自定义'}卡面`} loading="lazy" onError={()=>setFailed(true)}/>:<><div className="card-wordmark">{entry.issuer||'Folio'}<Wifi size={23}/></div><div className="chip"><i/><i/><i/></div><div className="card-art-bottom"><span>{entry.name||'YOUR EVERYDAY CARD'}</span><strong>{entry.network||'CARD'}</strong></div></>}
      <span className="card-art-sheen" aria-hidden="true"/>
    </div>
  </div>;
}
export function CountryBadge({country}:{country:string}){return <span className="country-badge" title={country}><CountryFlag country={country}/>{countryShort(country)}</span>;}

type EntryFormProps = {
  initial: Entry;
  onClose: () => void;
  onSave: (entry: Entry, continueAdding: boolean) => Promise<void>;
  busy: boolean;
  isEdit?: boolean;
};

export function EntryForm({initial,onClose,onSave,busy,isEdit=false}: EntryFormProps) {
  const [entry,setEntry] = useState(initial);
  const [error,setError] = useState('');
  const [invalid,setInvalid] = useState<FieldError>();
  const [uploading,setUploading] = useState(false);
  const [artSearch,setArtSearch] = useState('');
  const [artFilter,setArtFilter] = useState('all');
  const [showArt,setShowArt] = useState(false);
  const [expanded,setExpanded] = useState(isEdit);
  const drafts = useRef<Partial<Record<ItemType,Entry>>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const payment = entry.type === 'bank' || entry.type === 'crypto';
  const sim = entry.type === 'sim';
  const address = entry.type === 'address';
  const pending = busy || uploading;
  const firstField = (v:Entry) => {
    if (v.type === 'sim') return 'issuer';
    if (v.type === 'address') return 'line1';
    return !v.name ? 'name' : !v.country ? 'country' : 'number';
  };
  const focusField = (key:string) => requestAnimationFrame(() => {
    formRef.current?.querySelector<HTMLElement>(`[name="${key}"]`)?.focus();
  });
  const resetErrors = () => { setError(''); setInvalid(undefined); };
  const patch = (key:keyof Entry,value:string|boolean) => {
    if (invalid?.field === key) setInvalid(undefined);
    setEntry(e=>({...e,[key]:value}));
  };
  const switchType = (type: ItemType) => {
    if (!type || type === entry.type || pending) return;
    // Keep unrelated new records separate when switching back and forth.
    drafts.current[entry.type] = entry;
    const fresh = blankEntry(type);
    const next = drafts.current[type] ?? (isEdit
      ? {...entry,type,artId:'',customImage:'',mapUrl:'',subtype:type==='sim'?entry.simType:fresh.subtype}
      : fresh);
    setEntry(next);
    resetErrors();
    setExpanded(isEdit);
    scrollRef.current?.scrollTo({top:0});
  };
  const availableArt = showArt ? searchArtworks(catalog.filter(art=>artFilter==='all'||art.type===artFilter),artSearch) : [];
  const openPicker = () => {
    setArtFilter(entry.type);
    setArtSearch('');
    setShowArt(true);
    focusField('artSearch');
  };
  const closePicker = () => {
    setShowArt(false);
    focusField('chooseArt');
  };
  const chooseArt = (art:Artwork, fromName=false) => {
    const old = artById.get(entry.artId);
    const replaceName = fromName || entry.name === old?.name;
    const next = applyArtwork({...entry, name:replaceName ? '' : entry.name},art);
    setEntry(next);
    resetErrors();
    setShowArt(false);
    scrollRef.current?.scrollTo({top:0});
    focusField(firstField(next));
  };
  const fieldProps = (key:keyof Entry) => ({
    name:key,
    'aria-invalid':invalid?.field===key,
    'aria-describedby':invalid?.field===key ? 'entry-field-error' : undefined,
  });
  const fieldError = (key:keyof Entry) => invalid?.field===key &&
    <span className="entry-error" id="entry-field-error" role="alert">{invalid.message}</span>;
  const field = (key:keyof Entry,label:string,placeholder='',required=false,type='text',full=false) =>
    <label className={`entry-field field-${key}${full?' full':''}`}>
      {label}{required&&<span className="required"> *</span>}
      {key==='notes'
        ? <textarea name="notes" value={entry.notes} placeholder={placeholder} rows={2} maxLength={5000} onChange={e=>patch(key,e.target.value)}/>
        : <Input {...fieldProps(key)} type={type} value={String(entry[key])} placeholder={placeholder} required={required}
            inputMode={key==='number'||key==='iccid'?'numeric':undefined}
            maxLength={key==='number'?30:key==='mapUrl'?MAX_MAP_URL_LENGTH:300}
            onChange={e=>patch(key,e.target.value)}/>}
      {fieldError(key)}
    </label>;
  const countryField = <label className="entry-field field-country">
    国家 / 地区 <span className="required">*</span>
    <Input {...fieldProps('country')} required list="country-options" value={entry.country}
      onChange={e=>patch('country',e.target.value)} placeholder="选择或输入" maxLength={100}/>
    {fieldError('country')}
  </label>;
  const defaultName = suggestedName(entry);
  const preview = entry.name || !defaultName ? entry : {...entry,name:defaultName};
  const detailHint = payment
    ? entry.artId ? [entry.issuer,entry.network,entry.subtype].filter(Boolean).join(' · ') : '发卡机构、持卡人、币种等'
    : sim ? '名称、套餐、续费日期等' : '收件人、城市、邮编等';
  const upload=async(file?:File)=>{
    if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024){setError('请选择不超过 5 MB 的 JPG、PNG 或 WebP 图片。');return;}
    setUploading(true);setError('');
    try{const bitmap=await createImageBitmap(file);const canvas=document.createElement('canvas');const scale=Math.min(1,900/Math.max(bitmap.width,bitmap.height));canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const customImage=canvas.toDataURL('image/webp',0.88);setEntry(e=>({...e,customImage,artId:''}));}catch{setError('无法读取这张图片，请换一张试试。');}finally{setUploading(false);}
  };
  const submit = async (again:boolean) => {
    if (pending || showArt) return;
    resetErrors();
    const clean = prepareEntry(entry);
    const problem = entryError(clean);
    if (problem) {
      if (problem.field==='mapUrl') setExpanded(true);
      setInvalid(problem);
      focusField(problem.field);
      return;
    }
    if (!formRef.current?.reportValidity()) return;
    try { await onSave(clean, again && !isEdit); }
    catch (err) { setError((err as Error).message); }
  };
  const picker = <section className="inline-art-picker" aria-label="卡面图鉴">
    <div className="picker-search">
      <Button type="button" variant="ghost" onClick={closePicker}><ArrowLeft size={16}/>返回</Button>
      <Input name="artSearch" aria-label="搜索可选卡面" value={artSearch} onChange={e=>setArtSearch(e.target.value)}
        placeholder="搜索品牌或卡面" onKeyDown={e=>{
          if (e.key==='Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (availableArt.length===1) chooseArt(availableArt[0]);
          }
        }}/>
    </div>
    <div className="picker-filters">
      <Tabs value={artFilter} onValueChange={setArtFilter}><TabsList aria-label="卡面分类">
        <TabsTrigger value="all">全部</TabsTrigger><TabsTrigger value="bank">银行卡</TabsTrigger><TabsTrigger value="crypto">U 卡</TabsTrigger>
      </TabsList></Tabs>
      <span className="art-picker-hint" role="status">{availableArt.length} 张卡面</span>
    </div>
    {availableArt.length ? <div className="art-options" key={artFilter+artSearch}>
      {availableArt.map(a=><button type="button" key={a.id} onClick={()=>chooseArt(a)}
        aria-pressed={entry.artId===a.id} className={entry.artId===a.id?'chosen':''}>
        <img src={a.image} alt="" loading="lazy"/><span>{a.name}</span>{entry.artId===a.id&&<Check size={14}/>}
      </button>)}
    </div> : <div className="art-picker-empty"><p>没有匹配的卡面</p>
      <Button type="button" variant="outline" onClick={()=>{setArtSearch('');setArtFilter('all');focusField('artSearch');}}>清除筛选</Button></div>}
  </section>;
  return <Modal title={showArt?'选择卡面':isEdit?'编辑记录':'添加记录'} onClose={()=>{if (!pending) showArt ? closePicker() : onClose();}}
    wide className={`entry-form-modal${showArt?' picking-art':''}`}
    initialField={firstField(initial)} onEscape={showArt?closePicker:undefined}>
    <form ref={formRef} className="entry-editor" autoComplete="off" noValidate
      onSubmit={event=>{event.preventDefault();void submit(false);}}
      onKeyDown={event=>{
        if (!showArt && (event.ctrlKey||event.metaKey) && event.key==='Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          void submit(false);
        }
      }}>
      {showArt && picker}
      <div className="entry-form-content" hidden={showArt}>
        <ToggleGroup type="single" spacing={1} className="type-picker" aria-label="记录类型"
          value={entry.type} disabled={pending} onValueChange={value=>switchType(value as ItemType)}>
          {(Object.keys(typeLabels) as ItemType[]).map(type=><ToggleGroupItem value={type} key={type} aria-label={typeLabels[type]}>
            {type==='sim'?<Smartphone/>:type==='address'?<MapPin/>:<CreditCard/>}
            {type==='sim'?'SIM 卡':type==='address'?'地址':typeLabels[type]}
          </ToggleGroupItem>)}
        </ToggleGroup>
        <div className="entry-form-scroll" ref={scrollRef}>
          <div className="entry-form-layout">
            <aside className={`entry-preview ${payment?'payment-preview':'automatic-preview'}`}>
              <div className="entry-preview-art">
                {payment?<CardArt entry={entry}/>:sim?<SimCardFace entry={preview}/>:<AddressCardFace entry={preview}/>}
              </div>
              {payment && <div className="entry-art-controls">
                <Button variant="outline" type="button" name="chooseArt" disabled={pending} onClick={openPicker}>
                  <ImageIcon/>{entry.artId||entry.customImage?'更换卡面':'选择卡面'}
                </Button>
                <label className="entry-upload"><Upload size={15}/>{uploading?'上传中…':'上传卡面'}
                  <input type="file" aria-label="上传卡面" disabled={pending} accept="image/png,image/jpeg,image/webp"
                    onChange={e=>{void upload(e.target.files?.[0]);e.target.value='';}}/>
                </label>
                <label className="color-field">底色<input type="color" aria-label="卡片底色" disabled={pending} value={entry.color||'#646ce3'}
                  onChange={e=>setEntry(v=>({...v,color:e.target.value,artId:'',customImage:''}))}/></label>
              </div>}
            </aside>
            <div className="form-fields entry-fields">
              {payment && <>
                <CardNameInput entry={entry} onChange={value=>patch('name',value)}
                  error={invalid?.field==='name'?invalid.message:undefined} onChoose={art=>chooseArt(art,true)}/>
                {countryField}
                {field('number','卡号 / 末 4 位','建议只填末 4 位')}
                {field('expiry','有效期','',false,'month')}
              </>}
              {sim && <>
                {field('issuer','运营商','Tello / giffgaff',true)}
                {countryField}
                {field('phone','电话号码','含国际区号',true,'tel')}
                <label className="entry-field field-simType">SIM 类型
                  <select name="simType" value={entry.simType} onChange={e=>patch('simType',e.target.value)}>
                    <option>eSIM</option><option>实体 SIM</option>
                  </select>
                </label>
              </>}
              {address && <>
                <AddressPaste entry={entry} onApply={next=>{setEntry(next);resetErrors();setExpanded(true);}} disabled={busy}/>
                {field('name','地址名称',defaultName||'留空自动命名')}
                {countryField}
                {field('line1','街道地址','门牌、街道',true,'text',true)}
              </>}
              <button className="entry-disclosure full" type="button" aria-expanded={expanded}
                aria-controls="entry-details" onClick={()=>setExpanded(v=>!v)}>
                <span>更多信息</span>
                <small>{expanded?'收起':detailHint}</small>
                <ChevronDown size={16}/>
              </button>
              <div className="entry-details full" id="entry-details" hidden={!expanded}>
                {payment && <>
                  {field('issuer','发卡机构','银行或服务商')}
                  {field('holder','持卡人','姓名')}
                  {field('currency',entry.type==='crypto'?'币种 / 资产':'币种',entry.type==='crypto'?'USDT / USDC':'USD')}
                  {field('network','卡组织','Visa / 银联')}
                  {field('subtype','卡片类型','借记卡 / 信用卡')}
                </>}
                {sim && <>
                  {field('name','卡片名称',defaultName||'留空自动命名')}
                  {field('plan','套餐','1 GB + 100 分钟')}
                  {field('renewal','续费 / 保号日期','',false,'date')}
                  {field('iccid','ICCID','SIM 卡序列号')}
                </>}
                {address && <>
                  {field('line2','楼层 / 房间','地址补充')}
                  {field('city','城市')}
                  {field('region','省 / 州')}
                  {field('postal','邮编')}
                  {field('holder','收件人','姓名')}
                  {field('phone','联系电话','含国际区号',false,'tel')}
                  {field('mapUrl','地图链接','https://',false,'url',true)}
                </>}
                {field('tags','标签',address?'收件,账单':'旅行,日常',false,'text',!payment)}
                {field('notes','备注','勿填密码或安全码',false,'text',true)}
              </div>
            </div>
          </div>
        </div>
        {error&&<div className="error-message entry-form-error" role="alert">{error}</div>}
        <footer className="modal-actions entry-form-actions">
          <label className="entry-favorite"><input type="checkbox" checked={entry.favorite} onChange={e=>patch('favorite',e.target.checked)}/>收藏</label>
          <Button variant="ghost" type="button" disabled={pending} onClick={onClose}>取消</Button>
          {!isEdit && <Button variant="outline" type="button" disabled={pending} onClick={()=>void submit(true)}>保存并继续</Button>}
          <Button type="submit" disabled={pending} aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl / ⌘ + Enter">{busy?'保存中…':'保存'}</Button>
        </footer>
      </div>
    </form>
    <datalist id="country-options">{countries.map(c=><option key={c} value={c}/>)}</datalist>
  </Modal>;
}

export function SourceLink({artId}:{artId:string}) {const art=artById.get(artId);return art?<a href={art.source} target="_blank" rel="noreferrer" className="source-link">卡面来源 <ArrowUpRight size={12}/></a>:null;}
