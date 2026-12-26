import { useId, useState } from 'react';
import { Search } from 'lucide-react';
import { catalog } from '../data';
import { searchArtworks } from '../artwork-search';
import { typeLabels, type Artwork, type Entry } from '../types';
import { Input } from './ui/input';

type Props = {
  entry: Entry;
  onChange: (name: string) => void;
  onChoose: (art: Artwork) => void;
  error?: string;
};

export function CardNameInput({ entry, onChange, onChoose, error }: Props) {
  const id = useId();
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(-1);
  const results = searching && entry.name.trim()
    ? searchArtworks(catalog, entry.name)
        .filter(art => art.type === 'bank' || art.type === 'crypto')
        .sort((a, b) => Number(b.type === entry.type) - Number(a.type === entry.type))
        .slice(0, 3)
    : [];
  const open = results.length > 0;
  const dismiss = () => { setSearching(false); setActive(-1); };
  const choose = (art: Artwork) => { dismiss(); onChoose(art); };

  return <div className="entry-field field-name">
    <label htmlFor={id}>卡片名称 <span className="required">*</span></label>
    <div className="entry-name-input">
      <Search size={15} aria-hidden="true"/>
      <Input id={id} name="name" required maxLength={300} autoComplete="off" value={entry.name}
        placeholder="输入名称或搜索品牌" role="combobox" aria-autocomplete="list"
        aria-expanded={open} aria-controls={open ? id + '-list' : undefined}
        aria-activedescendant={open && results[active] ? id + '-' + active : undefined}
        aria-invalid={!!error} aria-describedby={error ? id + '-error' : undefined}
        onChange={event => { onChange(event.target.value); setSearching(true); setActive(-1); }}
        onBlur={dismiss}
        onKeyDown={event => {
          if (!open || event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            dismiss();
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActive(active < 0 ? (step === 1 ? 0 : results.length - 1) : (active + step + results.length) % results.length);
          } else if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            if (results[active]) choose(results[active]);
            else dismiss();
          }
        }}/>
    </div>
    {error && <span className="entry-error" id={id + '-error'} role="alert">{error}</span>}
    {open && <div id={id + '-list'} className="name-suggestions" role="listbox" aria-label="匹配的卡面">
      {results.map((art, index) => <div key={art.id} id={id + '-' + index} role="option"
        aria-selected={index === active} onMouseDown={event => event.preventDefault()}
        onClick={() => choose(art)}>
        <img src={art.image} alt=""/>
        <span>{art.name}</span>
        <small>{art.type === 'crypto' ? typeLabels.crypto : typeLabels.bank} · {art.network}</small>
      </div>)}
    </div>}
  </div>;
}
