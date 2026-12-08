import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const source=resolve(process.argv[2]??'');
const provenance=JSON.parse(readFileSync(new URL('./upstream.json',import.meta.url),'utf8'));
for(const [file,hash] of Object.entries(provenance.sha256)){
 if(createHash('sha256').update(readFileSync(`${source}/${file}`)).digest('hex')!==hash)throw new Error(`Upstream source differs from pinned commit: ${file}`);
}
const binary=resolve(process.argv[3]??new URL('../build/torph_engine_driver',import.meta.url).pathname);
const { CASES }=await import(pathToFileURL(`${source}/packages/test-cases/src/cases.ts`).href);
const { NUMBER_CASES }=await import(pathToFileURL(`${source}/packages/test-cases/src/number-cases.ts`).href);
const { verifyIdsKeepText }=await import(pathToFileURL(`${source}/packages/test-cases/src/verify.ts`).href);
const upstreamSegment=await import(pathToFileURL(`${source}/packages/torph/src/lib/text-morph/utils/segment.ts`).href);
const upstreamDiff=await import(pathToFileURL(`${source}/packages/torph/src/lib/text-morph/utils/diff.ts`).href);
const upstreamNumber=await import(pathToFileURL(`${source}/packages/torph/src/lib/text-morph/utils/number.ts`).href);
type Segment={id:string,string:string,kind?:string};
const hex=(s:string)=>s.length?Array.from({length:s.length},(_,i)=>s.charCodeAt(i).toString(16).padStart(4,'0')).join(''):'-';
const unhex=(s:string)=>s==='-'?'':String.fromCharCode(...(s.match(/.{4}/g)??[]).map(x=>parseInt(x,16)));
let sequence=1,calls=0;
const fixtures:any[]=[];
function native(op:number,value:string,previous:Segment[]=[],locale:any='en',cursor?:number,decimal='.',options:any={}) {
 const all=new Set([value,...value.split('\n'),...value.split(/[ \u00a0\n]/)]);
 const segmentation:any[]=[];
 for(const text of all)for(const byWord of [false,true]) segmentation.push([text,byWord,Array.from(new Intl.Segmenter(locale,{granularity:byWord?'word':'grapheme'}).segment(text),s=>s.segment)]);
 const currency=Array.from(new Set(Array.from(value+previous.map(s=>s.string).join('')).filter(c=>/\p{Sc}/u.test(c)))).join('');
 const input=[op,sequence++*100000,hex(value),hex(decimal),cursor??-999999,options.letters?1:0,options.numbers===false?0:1,previous.length,...previous.flatMap(s=>[hex(s.id),hex(s.string),hex(s.kind??'')]),segmentation.length,...segmentation.flatMap(([s,w,parts])=>[hex(s),w?1:0,parts.length,...parts.map(hex)]),hex(currency)].join(' ');
 const child=spawnSync(binary,{input,encoding:'utf8',maxBuffer:16*1024*1024});
 if(child.status!==0)throw new Error(`native ${op} ${JSON.stringify(value)}: ${child.error??child.stderr}`);
 const tokens=child.stdout.trim().split(/\s+/);let at=0;
 const read=()=>unhex(tokens[at++]);
 const segments=()=>{const count=Number(tokens[at++]),r:Segment[]=[];for(let i=0;i<count;i++){const id=read(),string=read(),kind=read();r.push({id,string,...(kind?{kind}:{})});}return r;};
 const result={segments:segments(),splits:new Map<string,Segment[]>()};
 const count=Number(tokens[at++]);for(let i=0;i<count;i++){const id=read();result.splits.set(id,segments());}
 if(at!==tokens.length)throw new Error('trailing native output');
 calls++;
 if(calls%100===0)console.log(`Native calls: ${calls}`);
 if(process.env.EXPORT_GOLDENS){
  const expected=op===0?{segments:upstreamSegment.segmentText(value,locale),splits:new Map()}:op===1?upstreamDiff.diffSegments(previous,value,locale):{segments:upstreamNumber.segmentNumber(value,previous,cursor,decimal),splits:new Map()};
  equal(expected,result,previous);
  fixtures.push({input,previous,expected:{segments:expected.segments,splits:[...expected.splits]}});
 }
 return result;
}
const api={segmentText:(v:string,l:any)=>native(0,v,[],l).segments,diffSegments:(p:Segment[],v:string,l:any)=>native(1,v,p,l,undefined,upstreamNumber.decimalSeparator(l))};
const nums={segmentNumber:(v:string,p?:Segment[],c?:number,d='.')=>native(2,v,p??[],'en',c,d).segments};
let failed=0,checks=0;
function check(label:string,fn:()=>any){checks++;try{const r=fn();if(!r.pass)throw new Error(r.detail);}catch(e){failed++;console.error('FAIL',label,String(e));}}
for(const c of CASES)check(c.label,()=>c.verify(api));
for(const c of NUMBER_CASES)check(c.label,()=>c.verify(nums));
for(const c of CASES)for(let i=1;i<c.values.length;i++)check(`kept text: ${c.label} ${i}`,()=>verifyIdsKeepText(api,c.values[i-1],c.values[i]));
// Differential checks preserve all text-derived IDs and origins. Only newly minted
// numeric IDs are renamed; counters intentionally belong to each native instance.
function equal(expected:any,actual:any,previous:Segment[]=[]){
 const previousIds=new Set(previous.map(s=>s.id)),renames=new Map<string,string>(),reverse=new Map<string,string>();
 function compare(a:Segment[],b:Segment[]){if(a.length!==b.length)throw new Error(`length ${a.length} != ${b.length}`);for(let i=0;i<a.length;i++){
  if(a[i].id.startsWith('\0')&&!previousIds.has(a[i].id)&&b[i].id.startsWith('\0')&&!previousIds.has(b[i].id)){
   if((renames.has(b[i].id)&&renames.get(b[i].id)!==a[i].id)||(reverse.has(a[i].id)&&reverse.get(a[i].id)!==b[i].id))throw new Error('mint collision');
   renames.set(b[i].id,a[i].id);reverse.set(a[i].id,b[i].id);
  }
  const mapped={...b[i],id:renames.get(b[i].id)??b[i].id};if(JSON.stringify(a[i])!==JSON.stringify(mapped))throw new Error(`segment ${i}: ${JSON.stringify(a[i])} != ${JSON.stringify(mapped)}`);
 }}
 compare(expected.segments,actual.segments);
 if(expected.splits.size!==actual.splits.size)throw new Error('split count');
 for(const [id,ss]of expected.splits){if(!actual.splits.has(id))throw new Error('split missing');compare(ss,actual.splits.get(id));}
 return {pass:true};
}
const values=[...new Set<string>(CASES.flatMap((c:{values:string[]})=>c.values)),'👩🏽‍💻 hello','hello 👨‍👩‍👧‍👦','café café','中文 文字','a\u00a0b',' a  b ','\n\na\n','🇺🇸🇯🇵'];
for(const value of values)check(`segment differential ${JSON.stringify(value)}`,()=>equal({segments:upstreamSegment.segmentText(value,'en'),splits:new Map()},native(0,value)));
for(const c of CASES){let previous=upstreamSegment.segmentText(c.values[0],'en');for(const value of c.values.slice(1)){
 const expected=upstreamDiff.diffSegments(previous,value,'en');
 check(`diff differential ${c.label}`,()=>equal(expected,native(1,value,previous),previous));
 previous=expected.segments;
}}
// Deterministic transitions beyond the named corpus, including repeated edits.
let rng=0xC4C2359;const random=(n:number)=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return (rng>>>0)%n;};
const words=['one','two','three','the','the~1','a:0','space-0','123','1,234','$20','-2.5','COVID-19',' ','\n','café','中文','👩🏽‍💻'];
let prev:Segment[]=[];
for(let i=0;i<240;i++){
 const value=Array.from({length:random(7)},()=>words[random(words.length)]).join(' ');
 const expected=upstreamDiff.diffSegments(prev,value,'en');
 check(`generated transition ${i}`,()=>equal(expected,native(1,value,prev),prev));prev=expected.segments;
}
if(process.env.EXPORT_GOLDENS)writeFileSync(process.env.EXPORT_GOLDENS,JSON.stringify({upstream:'c4c2359',fixtures},null,2)+'\n');
console.log(JSON.stringify({textCases:CASES.length,numberCases:NUMBER_CASES.length,checks,nativeCalls:calls,failed}));
if(failed)process.exit(1);
