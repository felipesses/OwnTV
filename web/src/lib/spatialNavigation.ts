export type Direction = 'ArrowLeft'|'ArrowRight'|'ArrowUp'|'ArrowDown';
export interface Rect { left:number; top:number; width:number; height:number }
export function directionScore(origin: Rect, candidate: Rect, direction: Direction): number {
  const x = candidate.left + candidate.width/2 - (origin.left + origin.width/2);
  const y = candidate.top + candidate.height/2 - (origin.top + origin.height/2);
  const primary = direction==='ArrowLeft' ? -x : direction==='ArrowRight'?x:direction==='ArrowUp'?-y:y;
  const cross = direction==='ArrowLeft'||direction==='ArrowRight'?Math.abs(y):Math.abs(x);
  if (primary<1) return Infinity;
  // Prefer the same row or column; allow crossing panes when no aligned item exists.
  return primary + cross*2.8 + (cross/primary)*30;
}
