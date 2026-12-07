// Runs upstream's own findNearestAnchor and resolveExitingAnchors over a seeded corpus and freezes the results.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=resolve(process.argv[2]);
const file='packages/torph/src/lib/utils/flip.ts';
const {findNearestAnchor,resolveExitingAnchors}=await import(pathToFileURL(`${root}/${file}`).href);
let seed=7;const rand=()=>((seed=(seed*1103515245+12345)%2147483648)/2147483648);
const nearest:string[]=[];const exits:string[]=[];
const list=(xs:string[])=>xs.join(',');
for(let c=0;c<400;c++){
 const n=Math.floor(rand()*12);
 const ids=Array.from({length:n},(_,i)=>`s${i}`);
 const persistent=ids.filter(()=>rand()<.45);
 for(let i=0;i<n;i++)for(const dir of ['backward-first','forward-first'] as const){
  const got=findNearestAnchor(i,ids,new Set(persistent),dir);
  nearest.push(`N\t${list(ids)}\t${list(persistent)}\t${i}\t${dir==='backward-first'?1:0}\t${got??''}\t${got!==null?1:0}`);
 }
 // resolveExitingAnchors: old in-flow boxes, some leaving, the rest kept when the new value still has their ID.
 const leaving=ids.filter(()=>rand()<.35);
 const newIds=ids.filter(id=>!leaving.includes(id)&&rand()<.8).concat(rand()<.5?['fresh']:[]);
 const children=ids.map(id=>({id}));
 const exiting=new Set(children.filter(ch=>leaving.includes(ch.id)));
 const anchors=resolveExitingAnchors(children,exiting,ids,new Set(newIds));
 const pairs=children.filter(ch=>exiting.has(ch)).map(ch=>{const a=anchors.get(ch);return `${ch.id}:${a??''}:${a!==null?1:0}`;});
 exits.push(`X\t${list(ids)}\t${list(leaving)}\t${list(newIds)}\t${pairs.join(';')}`);
}
writeFileSync(new URL('./anchor-goldens.tsv',import.meta.url),`# Generated from Torph c4c2359669224593597d5987d4be106fe6646f6b (${file}). MIT. Read by golden-data.hpp.\n${[...nearest,...exits].join('\n')}\n`);
writeFileSync(new URL('./anchor-upstream.json',import.meta.url),JSON.stringify({commit:'c4c2359669224593597d5987d4be106fe6646f6b',sha256:{[file]:createHash('sha256').update(readFileSync(`${root}/${file}`)).digest('hex')}},null,2)+'\n');
console.log(`${nearest.length} nearest-anchor rows, ${exits.length} exit-anchor cases exported`);
