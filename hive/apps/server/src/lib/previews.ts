// Live previews of web pages (chat artifacts and Builder projects): kept in memory for an hour, shown only to the
// person who made them, served from /preview/<token> in a sandbox with no origin (see the CSP in app.ts).
import { randomBytes } from 'node:crypto';

// The sandbox has no origin, so localStorage throws. Many small apps save state there, so give them an in-memory
// stand-in: the page works, and nothing is kept once the preview closes.
const STORE_SHIM = '<script>(()=>{for(const k of["localStorage","sessionStorage"]){try{window[k].length}catch{const m=new Map();Object.defineProperty(window,k,{configurable:true,value:{getItem:(x)=>m.has(String(x))?m.get(String(x)):null,setItem:(x,v)=>void m.set(String(x),String(v)),removeItem:(x)=>void m.delete(String(x)),clear:()=>m.clear(),key:(i)=>[...m.keys()][i]??null,get length(){return m.size}}})}}})()</script>';
/** Right after <head> (or the doctype), so the page keeps standards mode. */
export function inHead(h: string, add: string) {
  const m = /<head(?:\s[^>]*)?>/i.exec(h) ?? /<!doctype[^>]*>/i.exec(h);
  return m ? h.slice(0, m.index + m[0].length) + add + h.slice(m.index + m[0].length) : add + h;
}
export const withShim = (h: string) => inHead(h, STORE_SHIM);

const previews = new Map<string, { userId: string; html: string; at: number }>();
export function makePreview(userId: string, html: string, builder = false) {
  const now = Date.now();
  for (const [k, v] of previews) if (now - v.at > 3600_000 || previews.size > 300) previews.delete(k);
  const token = randomBytes(18).toString('base64url');
  previews.set(token, { userId, html, at: now });
  return builder ? `/preview/b/${token}` : `/preview/${token}`;
}
export function readPreview(userId: string, token: string) {
  const p = previews.get(token);
  return p && p.userId === userId ? p.html : null;
}
