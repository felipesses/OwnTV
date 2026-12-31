import { useEffect } from 'react';

import { directionScore, type Direction } from './spatialNavigation';

export function useRemoteNavigation(disabled: boolean) {
  useEffect(()=>{
    if(disabled) return;
    const onKey=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
      if(document.fullscreenElement)return;
      const active=document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if(active?.closest('input,textarea,select,video,[contenteditable=true],[role=slider],[role=dialog]'))return;
      const root=document.querySelector<HTMLElement>('[data-remote-root]');
      if(!root)return;
      const candidates=Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]),a[href], [tabindex="0"]')).filter(el=>el.tabIndex>=0&&!el.hidden&&el.getClientRects().length>0&&!el.closest('[aria-hidden=true],[inert]'));
      if(!active||active===document.body||!root.contains(active)){
        const first=root.querySelector<HTMLElement>('main button:not([disabled])')||candidates[0];if(first){event.preventDefault();first.focus();}return;
      }
      const current=active.getBoundingClientRect();let best:HTMLElement|undefined;let score=Infinity;
      for(const node of candidates){if(node===active)continue;const next=directionScore(current,node.getBoundingClientRect(),event.key as Direction);if(next<score){best=node;score=next;}}
      if(best){event.preventDefault();best.focus({preventScroll:true});best.scrollIntoView({block:'nearest',inline:'nearest',behavior:'auto'});}
    };
    window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);
  },[disabled]);
}
