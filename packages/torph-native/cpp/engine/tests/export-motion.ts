import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=resolve(process.argv[2]);
const base='packages/torph/src/lib/utils/';
const load=async(name:string)=>import(pathToFileURL(`${root}/${base}${name}.ts`).href);
const {parseEasing,slopeAt}=await load('easing');
const {carry,sampleEasing}=await load('animate');
const {spring}=await load('spring');
const eases=['linear','ease','ease-in','ease-out','ease-in-out','cubic-bezier(0.19, 1, 0.22, 1)','cubic-bezier(.3, -1, .8, 2)','linear(0, .5, 1)','linear(0, .25 40%, 1)','linear(0, 0.5 20% 60%, 1)','linear(0, .8 30%, .3 30%, 1)'];
const rows:string[]=[];
for(const ease of eases){const f=parseEasing(ease);for(let i=0;i<=100;i++){const t=i/100;rows.push(`E\t${ease}\t${t}\t${f(t)}\t${slopeAt(f,t)}`);}}
const carried:string[]=[];
for(const ease of eases)for(const v of [-3,0,1,5,8,40]){const c=carry(parseEasing(ease),v);for(let i=0;i<=40;i++){const t=i/40;carried.push(`C\t${ease}\t${v}\t${t}\t${c.k}\t${c.curve(t)}`);}}
const springs:string[]=[];
for(const p of [{},{stiffness:150},{stiffness:150,damping:19,mass:1.2},{stiffness:100,damping:30},{stiffness:200,damping:8,mass:2},{stiffness:100,damping:0}]){
 const s=spring(p);const points=s.easing.slice(7,-1).split(',').map(Number);if(!points.every(Number.isFinite))throw new Error('invalid reference');
 springs.push(`S\t${p.stiffness??100}\t${p.damping??10}\t${p.mass??1}\t0.001\t${s.duration}\t${points.join(',')}`);
}
const sampled:string[]=[];
for(const ease of eases)for(const duration of [0,100,400,1500]){
 const points=sampleEasing(carry(parseEasing(ease),8).curve,duration).slice(7,-1).split(',').map(Number);
 sampled.push(`P\t${ease}\t${duration}\t${points.join(',')}`);
}
writeFileSync(new URL('./motion-goldens.tsv',import.meta.url),`# Generated from Torph c4c2359669224593597d5987d4be106fe6646f6b. MIT. Read by golden-data.hpp.\n${[...rows,...carried,...springs,...sampled].join('\n')}\n`);
writeFileSync(new URL('./motion-upstream.json',import.meta.url),JSON.stringify({commit:'c4c2359669224593597d5987d4be106fe6646f6b',sha256:Object.fromEntries(['easing','animate','spring'].map(name=>[base+name+'.ts',createHash('sha256').update(readFileSync(`${root}/${base}${name}.ts`)).digest('hex')]))},null,2)+'\n');
console.log(`${rows.length} easing rows, ${carried.length} carry rows, ${springs.length} springs, ${sampled.length} sampled curves exported`);
