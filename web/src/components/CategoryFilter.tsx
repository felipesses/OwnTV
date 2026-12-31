import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
export default function CategoryFilter({ categories, selected, onSelect, compact = false }: { categories: string[]; selected: string; onSelect: (value: string) => void; compact?: boolean }) {
  const [query,setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('pt-BR');
    return q ? categories.filter(c => c.toLocaleLowerCase('pt-BR').includes(q)) : categories;
  },[categories,query]);
  return <section className={`category-filter ${compact ? 'category-compact' : ''}`} aria-label="Categorias"><h2>Categorias</h2>{categories.length>8&&<label className="category-search"><Search size={16}/><input aria-label="Buscar categoria" placeholder="Buscar categoria" value={query} onChange={e=>setQuery(e.target.value)}/></label>}<div className="category-options">{shown.map(c=><button key={c} className={selected===c?'category-active':''} aria-pressed={selected===c} onClick={()=>onSelect(c)}>{c === 'Todas' ? 'Todos' : c}</button>)}{shown.length===0&&<span className="muted-text">Nenhuma categoria</span>}</div></section>;
}
