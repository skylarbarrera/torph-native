import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const binary=resolve(process.argv[2]);
const data=JSON.parse(readFileSync(new URL('./goldens.json',import.meta.url),'utf8'));
const unhex=(s:string)=>s==='-'?'':String.fromCharCode(...(s.match(/.{4}/g)??[]).map(x=>parseInt(x,16)));
let count=0;
const child=spawnSync(binary,{input:data.fixtures.map((f:any)=>f.input).join('\n'),encoding:'utf8',maxBuffer:16*1024*1024});
 if(child.status!==0)throw new Error(`fixture ${count}: ${child.error??child.stderr}`);
const lines=child.stdout.trim().split('\n');
if(lines.length!==data.fixtures.length)throw new Error('fixture output count');
for(const fixture of data.fixtures){
 const tokens=lines[count].trim().split(/\s+/);let at=0;
 const read=()=>unhex(tokens[at++]);
 const segments=()=>{const n=Number(tokens[at++]),r:any[]=[];for(let i=0;i<n;i++){const id=read(),string=read(),kind=read();r.push({id,string,...(kind?{kind}:{})});}return r;};
 const actual={segments:segments(),splits:[] as [string,any[]][]};
 const n=Number(tokens[at++]);for(let i=0;i<n;i++){const id=read();actual.splits.push([id,segments()]);}
 const prior=new Set(fixture.previous.map((s:any)=>s.id));
 const rename=new Map<string,string>(),reverse=new Map<string,string>();
 const compare=(expected:any[],got:any[])=>{
  if(expected.length!==got.length)throw new Error(`fixture ${count}: segment count`);
  for(let i=0;i<expected.length;i++){
   const a=expected[i],b=got[i];
   if(a.id.startsWith('\0')&&!prior.has(a.id)&&b.id.startsWith('\0')&&!prior.has(b.id)){
    if((rename.has(b.id)&&rename.get(b.id)!==a.id)||(reverse.has(a.id)&&reverse.get(a.id)!==b.id))throw new Error(`fixture ${count}: ID collision`);
    rename.set(b.id,a.id);reverse.set(a.id,b.id);
   }
   if(a.id!==(rename.get(b.id)??b.id)||a.string!==b.string||a.kind!==b.kind)throw new Error(`fixture ${count}: segment ${i}`);
  }
 };
 compare(fixture.expected.segments,actual.segments);
 const splits=new Map(actual.splits);
 if(splits.size!==fixture.expected.splits.length)throw new Error(`fixture ${count}: split count`);
 for(const [id,ss] of fixture.expected.splits){if(!splits.has(id))throw new Error(`fixture ${count}: missing split`);compare(ss,splits.get(id)!);}
 if(at!==tokens.length)throw new Error('trailing output');
 count++;
}
console.log(`${count} frozen upstream fixtures passed (${data.upstream})`);
