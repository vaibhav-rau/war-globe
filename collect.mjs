// Pulls every feed, writes JSON into ./data. Each source fails on its own: the last good file is kept.
import fs from 'node:fs';import zlib from 'node:zlib';
import {load} from 'cheerio';import {Delaunay} from 'd3-delaunay';import pc from 'polygon-clipping';
import CONFLICTS from './conflicts.mjs';import MAPS from './maps.mjs';
const OUT=process.env.OUT||'data';fs.mkdirSync(OUT,{recursive:true});
const UA={'User-Agent':'WarGlobe/1.0 (https://github.com/'+(process.env.GITHUB_REPOSITORY||'vaibhav-rau/war-globe')+')'};
const now=Date.now(),H=36e5,D=24*H,iso=t=>new Date(t).toISOString();
const rd=(f,d)=>{try{return JSON.parse(fs.readFileSync(`${OUT}/${f}`,'utf8'))}catch{return d}};
const wr=(f,o)=>fs.writeFileSync(`${OUT}/${f}`,JSON.stringify(o));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(u,{type='json',tries=3,ms=40000}={}){let e;for(let i=0;i<tries;i++){try{const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(ms)});if(!r.ok)throw Error(`HTTP ${r.status}`);return type=='json'?await r.json():type=='buf'?Buffer.from(await r.arrayBuffer()):await r.text()}catch(x){e=x;await sleep(1500*(i+1)**2)}}throw Error(`${e.message} ${u.slice(0,90)}`)}
const W='https://en.wikipedia.org/w/api.php?format=json&formatversion=2&';
const wiki=q=>get(W+new URLSearchParams(q));
const r3=x=>Math.round(x*1e3)/1e3,r4=x=>Math.round(x*1e4)/1e4;
const km=(a,b,c,d)=>{const k=Math.PI/180,x=(c-a)*k*Math.cos((b+d)/2*k),y=(d-b)*k;return 6371*Math.hypot(x,y)};
const world=JSON.parse(fs.readFileSync(new URL('./assets/countries.geojson',import.meta.url)));
const geo=Object.fromEntries(world.features.map(f=>[f.properties.name,f.geometry.type=='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates]));
const inRing=(p,r)=>{let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if(a[1]>p[1]!=b[1]>p[1]&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])c=!c}return c};
const inMP=(p,m)=>m.some(q=>inRing(p,q[0])&&!q.slice(1).some(h=>inRing(p,h)));
const countryAt=p=>world.features.find(f=>inMP(p,geo[f.properties.name]))?.properties.name||'';
const prev=rd('status.json',{sources:{}});const S={...prev.sources};
const FORCE=['push','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME);// new code or a manual run refreshes everything
async function run(id,label,every,fn){const p=S[id]||{};if(p.ok&&every&&!FORCE&&now-Date.parse(p.checked)<every-5*6e4){console.log('skip',id);return}
 try{const r=await fn();S[id]={label,ok:true,checked:iso(Date.now()),asof:r?.asof||iso(Date.now()),count:r?.count??null,note:r?.note};console.log('ok',id,JSON.stringify(S[id]))}
 catch(e){S[id]={...p,label,ok:false,error:String(e.message).slice(0,160),checked:iso(Date.now())};console.log('FAIL',id,e.stack?.slice(0,400))}}

/* ---------- territorial control ---------- */
export function parseMark(m){m=m.toLowerCase().replace(/_/g,' ').replace(/\.(svg|png|gif)$/,'').trim();let x;
 const c=s=>s.replace(/dark red/,'darkred').replace(/bright-green/,'lime').replace(/-68a|\d+$/g,s2=>s.startsWith('ochre')?s2:'').trim();
 if(/^dot green/.test(m))return{k:'town',c:['lime']};if(/^dot yellow/.test(m))return{k:'town',c:['yellow']};
 if(x=m.match(/^location dot ([a-z ]+\d*)(?:-([a-z]+))?$/))return{k:'town',c:[x[1]=='lime'?'limeloc':c(x[1])]};
 if(x=m.match(/^map-dot-([a-z]+)/))return{k:'town',c:[c(x[1])]};
 if(x=m.match(/^\d+x\d+-([a-z]+)-([a-z]+)(?:-([a-z]+))?-anim$/))return{k:'contested',c:[x[1],x[2]]};
 if(x=m.match(/^map-ctl\d-([a-z]+)\+([a-z-]+)/))return{k:'mixed',c:[c(x[1]),c(x[2])]};
 if(x=m.match(/^map-circle-([a-z]+)/))return{k:'siege',c:[x[1]]};if(x=m.match(/^map-arc([nsew]+)-([a-z]+)/))return{k:'pressure',c:[x[2]],dir:x[1]};
 if(x=m.match(/^fighter-jet-([a-z]+)/))return{k:'airbase',c:[x[1]]};if(x=m.match(/^helicopter-([a-z]+)/))return{k:'airbase',c:[x[1]]};
 if(x=m.match(/^abm-([a-z]+)/))return{k:'base',c:[x[1]]};if(x=m.match(/^anchor pictogram ([a-z]+)/))return{k:'port',c:[x[1]]};
 if(x=m.match(/^map-peak-([a-z]+)/))return{k:'hill',c:[x[1]]};if(x=m.match(/^\dx\ddot-([a-z]+)/))return{k:'rural',c:[x[1]]};return null}
const MK={'mk.rus':'Location dot red.svg','mk.ukr':'Location dot blue.svg','mk.con':'80x80-red-blue-anim.gif','mk.grz':'Map-ctl2-red+blue.svg'};
const mkArc=m=>{const x=m.match(/^mk\.([ru])([NSEW]{2})$/);return x?`Map-arc${x[2]}-${x[1]=='r'?'red':'blue'}.svg`:''};
export function parseModule(txt){const o=[];for(let l of txt.split('\n')){if(/^\s*--/.test(l))continue;l=l.replace(/--\[\[.*?\]\]/g,'');for(const m of l.matchAll(/\{\s*lat\s*=\s*["']?\s*([-\d.]+)\s*["']?\s*,\s*long\s*=\s*["']?\s*([-\d.]+)\s*["']?\s*,\s*mark\s*=\s*(?:"([^"]+)"|'([^']+)'|([\w.]+))([\s\S]*?)(?=\{\s*lat\s*=|$)/g)){
 const raw=m[3]||m[4]||MK[m[5]]||mkArc(m[5]);const k=raw&&parseMark(raw);if(!k)continue;const g=(n)=>(m[6].match(new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|(\\d+))`))||[]).slice(1).find(Boolean)||'';
 const lab=g('label').replace(/&shy;/g,'');o.push({lat:+m[1],lon:+m[2],size:+g('marksize')||6,name:lab.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g,'$1').replace(/<br ?\/?>/g,' ').replace(/<[^>]*>|'{2,3}|&nbsp;/g,'').trim()||g('link').replace(/#.*/,''),...k})}}return o.filter(p=>Math.abs(p.lat)<90&&Math.abs(p.lon)<=180&&(p.lat||p.lon))}
const pick=(f,c)=>f[c]||(c=='limeloc'&&f.lime)||(c=='lime'&&f.limeloc)||(c=='green'&&(f.lime||f.limeloc))||(c=='lime'&&f.green)||(c=='darkred'&&f.red)||null;
export function areas(pts,mp){// nearest-town (Voronoi) cells merged by holder and clipped to the border
 const seen=new Set();pts=pts.filter(p=>{const k=p.lon.toFixed(3)+p.lat.toFixed(3);if(seen.has(k))return false;seen.add(k);return true});
 let b=[180,90,-180,-90];mp.forEach(q=>q[0].forEach(([x,y])=>{b=[Math.min(b[0],x),Math.min(b[1],y),Math.max(b[2],x),Math.max(b[3],y)]}));
 const v=Delaunay.from(pts,p=>p.lon,p=>p.lat).voronoi([b[0]-1,b[1]-1,b[2]+1,b[3]+1]);const g={};
 pts.forEach((p,i)=>{const c=v.cellPolygon(i);if(!c)return;const r=c.map(([x,y])=>[r4(x),r4(y)]);(g[p.owner]??=[]).push([r])});
 const o={};for(const[k,cells]of Object.entries(g)){let u=[];const st=200;for(let i=0;i<cells.length;i+=st){let part;try{part=pc.union(...cells.slice(i,i+st))}catch{part=cells.slice(i,i+st)}try{u=u.length?pc.union(u,part):part}catch{u=u.concat(part)}}
  try{o[k]=pc.intersection(u,mp)}catch{o[k]=[];for(const c of cells)try{o[k].push(...pc.intersection(c,mp))}catch{}}}return o}
async function yearAgo(){const m=MAPS.find(m=>m.id=='ukraine'),t=iso(now-365*D);let x='';let d;for(const n of[`Module:${m.title} detailed map`,...m.also]){const q=await wiki({action:'query',prop:'revisions',rvprop:'content|timestamp',rvslots:'main',rvlimit:1,rvstart:t,titles:n});const r=q.query.pages[0].revisions?.[0];if(r){x+=r.slots.main.content+'\n';d??=r.timestamp}}
 const pts=parseModule(x).filter(t=>!['siege','pressure'].includes(t.k)&&inMP([t.lon,t.lat],geo.Ukraine)).map(p=>({...p,owner:p.k=='contested'||p.k=='mixed'?'c':p.c[0]}));if(pts.length<200)throw Error('only '+pts.length);const a=areas(pts,geo.Ukraine);wr('yearago.json',{type:'FeatureCollection',asof:d,features:[{type:'Feature',properties:{},geometry:{type:'MultiPolygon',coordinates:a.red.map(q=>q.map(r=>r.map(([x,y])=>[r3(x),r3(y)])))}}]})}
async function control(){const q=await wiki({action:'query',prop:'revisions',rvprop:'content|timestamp',rvslots:'main',titles:MAPS.flatMap(m=>[`Module:${m.title} detailed map`,...(m.also||[])]).join('|')});
 const by=Object.fromEntries(q.query.pages.map(p=>[p.title.replace(/^Module:| detailed map$/g,''),p]));const polys=[],towns=[],bases=[],legend=[];
 for(const m of MAPS){const p=by[m.title];if(!p?.revisions){console.log('missing map',m.title);continue}const rev=p.revisions[0],pts=parseModule([rev.slots.main.content,...(m.also||[]).map(t=>q.query.pages.find(p=>p.title==t)?.revisions?.[0].slots.main.content||'')].join('\n'));if(pts.length<5)throw Error('empty '+m.id);
  const used={};const own=x=>{const f=pick(m.f,x);return f?f[0]:'Unclear'},col=x=>pick(m.f,x)?.[1]||'#7d8489';
  for(const t of pts){const names=[...new Set(t.c.map(own))];t.owner=t.k=='contested'||t.k=='mixed'?'Contested':names[0];
   if(['siege','pressure'].includes(t.k)){towns.push({t:'s',m:m.id,n:t.name,x:r4(t.lon),y:r4(t.lat),o:names[0],c:col(t.c[0]),k:t.k,dir:t.dir});continue}
   if(['airbase','base','port'].includes(t.k))bases.push({m:m.id,n:t.name,x:r4(t.lon),y:r4(t.lat),k:t.k,o:names[0],c:col(t.c[0])});
   else if(t.k!='hill'&&t.k!='rural')towns.push({t:t.k[0],m:m.id,n:t.name,x:r4(t.lon),y:r4(t.lat),z:t.size,i:m.countries.some(c=>geo[c]&&inMP([t.lon,t.lat],geo[c]))||!countryAt([t.lon,t.lat])?1:0,o:t.k=='town'?names[0]:names.join(' / '),c:t.k=='town'?col(t.c[0]):'#ffffff'});
   if(t.owner!='Contested')used[t.owner]=col(t.c[0])}
  for(const cn of m.countries){const mp=geo[cn];if(!mp){console.log('no country',cn);continue}const own2=pts.filter(t=>!['siege','pressure'].includes(t.k)&&t.owner!='Unclear'&&inMP([t.lon,t.lat],mp));if(own2.length<8)continue;
   for(const[o,g]of Object.entries(areas(own2,mp)))if(g.length)polys.push({type:'Feature',properties:{m:m.id,o,c:o=='Contested'?'#f3efe2':used[o]||'#7d8489'},geometry:{type:'MultiPolygon',coordinates:g.map(q=>q.map(r=>r.map(([x,y])=>[r3(x),r3(y)])))}})}
  if(m.countries.length)legend.push({id:m.id,label:m.label,updated:rev.timestamp,url:'https://en.wikipedia.org/wiki/'+encodeURIComponent(p.title.replace(/ /g,'_')),f:Object.entries(used).filter(e=>polys.some(p=>p.properties.m==m.id&&p.properties.o==e[0]))})}
 try{await yearAgo()}catch(e){console.log('year-ago front failed',e.message)}
 wr('control.json',{type:'FeatureCollection',features:polys});wr('towns.json',{towns,bases,legend});return{count:towns.length,asof:legend.map(l=>l.updated).sort().pop(),note:`${legend.length} war maps`}}

/* ---------- Ukraine: units and attack arrows. OFF by default ----------
   DeepState's licence forbids republishing its API without permission. Ask at https://api.deepstatemap.live/request,
   then set the repository variable DEEPSTATE_PERMISSION to granted. */
async function deepstate(){const j=await get('https://deepstatemap.live/api/history/last');const u=[],a=[],air=[];const poly=[];
 for(const f of j.map.features){const n=(f.properties.name||'').split('///').map(s=>s.trim()),en=n[1]||n[0],d=f.properties.description||'';
  if(f.geometry.type=='Point'){const[x,y]=f.geometry.coordinates;const ar=d.match(/icon=arrow_(\d+)/);if(ar)a.push([r4(x),r4(y),+ar[1]]);else if(/icon=(enemy|headquarter)/.test(d)||/units\./.test(n[2]||''))u.push([r4(x),r4(y),en.slice(0,120),/headquarter/.test(d)?1:0]);else if(/airfield/.test(n[2]||''))air.push([r4(x),r4(y),en.slice(0,90)])}
  else if(f.geometry.type=='Polygon'&&/status\.(occupied|unknown)|territories\.(crimea|ordlo)/.test(n[2]||''))poly.push({type:'Feature',properties:{s:/unknown/.test(n[2])?'grey':'occ'},geometry:{type:'Polygon',coordinates:f.geometry.coordinates.map(r=>r.map(([x,y])=>[r4(x),r4(y)]))}})}
 if(!poly.length)throw Error('no polygons');wr('ukraine.json',{asof:j.datetime,id:j.id,units:u,arrows:a,airfields:air,area:{type:'FeatureCollection',features:poly}});return{count:u.length,asof:iso(j.id*1000),note:`${u.length} units, ${a.length} attack arrows`}}

/* ---------- Wikipedia current events: sourced battle reports ---------- */
const MON=['January','February','March','April','May','June','July','August','September','October','November','December'];
export const plain=s=>s.replace(/<ref[\s\S]*?<\/ref>|<ref[^>]*\/>|<!--[\s\S]*?-->/g,'').replace(/\{\{[^{}]*\}\}/g,'').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g,'$1').replace(/\[https?:[^\]]*\]/g,'').replace(/'{2,}/g,'').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
export function parseDay(t,date){const m=t.match(/'''Armed conflicts and attacks'''([\s\S]*?)(?=\n'''[A-Z]|\n\{\{Current events|$)/);if(!m)return[];const st=[],o=[];
 for(const l of m[1].split('\n')){const b=l.match(/^(\*+)\s*(.*)/);if(!b)continue;const d=b[1].length;st.length=d-1;const links=[...b[2].matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)].map(x=>x[1].trim());
  const src=[...b[2].matchAll(/\[(https?:\/\/[^\s\]]+)\s*([^\]]*)\]/g)].map(x=>[x[1],plain(x[2]).replace(/^\(|\)$/g,'')]);const text=plain(b[2]);
  if(src.length)o.push({date,text,src:src.slice(0,3),links,topics:st.filter(Boolean).map(s=>s.text),tl:st.filter(Boolean).flatMap(s=>s.links)});else st[d-1]={text,links}}return o}
const NUM={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
const killed=s=>{let m=s.match(/(\d[\d,]*|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b)\s+(?:[\w-]+\s+){0,3}(?:are|is|were|was)?\s*killed/i)||s.match(/kill(?:s|ed|ing)\s+(?:at least\s+|about\s+|over\s+)?(\d[\d,]*|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b)/i);m=m||s.match(/^(?:at least |about |around |over |more than )?(\d[\d,]*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b[^.]{0,140}?\b(?:are|is|were|was) killed/i);if(!m)return 0;const w=m[1].toLowerCase();return NUM[w]||+w.replace(/,/g,'')||0};
async function battles(){const days=[...Array(31)].map((_,i)=>new Date(now-i*D));const T=days.map(d=>`Portal:Current events/${d.getUTCFullYear()} ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`);
 const q=await wiki({action:'query',prop:'revisions',rvprop:'content',rvslots:'main',titles:T.join('|')});let ev=[];
 for(const p of q.query.pages){if(!p.revisions)continue;const i=T.indexOf(p.title);ev.push(...parseDay(p.revisions[0].slots.main.content,iso(days[i]).slice(0,10)))}
 if(ev.length<20)throw Error('only '+ev.length+' events');
 const cache=rd('coords.json',{});const need=[...new Set(ev.flatMap(e=>[...e.links,...e.tl]))].filter(t=>!(t in cache));
 for(let i=0;i<need.length;i+=50){const b=need.slice(i,i+50);let c={},r;const got={};do{r=await wiki({action:'query',prop:'coordinates',coprop:'type|dim',colimit:'max',redirects:1,titles:b.join('|'),...c});for(const p of r.query.pages||[])if(p.coordinates)got[p.title]=[r4(p.coordinates[0].lon),r4(p.coordinates[0].lat),p.coordinates[0].type||''];
   var maps=[...(r.query.normalized||[]),...(r.query.redirects||[])];c=r.continue}while(c);const mv=Object.fromEntries(maps.map(x=>[x.from,x.to]));for(const t of b){let k=t;for(let n=0;n<4&&mv[k];n++)k=mv[k];cache[t]=got[k]||0}await sleep(300)}
 const live=new Set(ev.flatMap(e=>[...e.links,...e.tl]));for(const k in cache)if(!live.has(k))delete cache[k];wr('coords.json',cache);
 const alias={'Democratic Republic of the Congo':'Dem. Rep. Congo','South Sudan':'S. Sudan','Central African Republic':'Central African Rep.','United States':'United States of America','Gaza Strip':'Palestine','State of Palestine':'Palestine'};
 const rank=t=>/^city/.test(t)?0:t==''?2:/adm3|isle|waterbody|mountain|airport|landmark|edu|railway/.test(t)?1:/adm2/.test(t)?3:/adm1|region|state/.test(t)?4:9;const rk=x=>Math.max(rank(x[1][2]),/province|region|governorate|oblast|\bstate$|west bank|gaza strip|department|kurdistan|sea$|desert|valley/i.test(x[0])?4:0);
 const out=[];for(const e of ev){const c=e.links.map(t=>[t,cache[t]]).filter(x=>x[1]&&!/country/.test(x[1][2])&&!geo[alias[x[0]]||x[0]]).sort((a,b)=>rk(a)-rk(b));let g=c[0],prec=g?(rk(g)>=3?'region':'place'):'';
  if(!g){g=e.tl.slice().reverse().map(t=>[t,cache[t]]).find(x=>x[1]&&!/country/.test(x[1][2])&&!geo[alias[x[0]]||x[0]]);if(g)prec='area'}
  const text=e.topics.join(' ')+' '+e.text;const conf=CONFLICTS.filter(k=>new RegExp(k.kw,'i').test(e.text)),conf2=CONFLICTS.filter(k=>new RegExp(k.kw,'i').test(text));
  if(!g){const cn=[...e.links,...e.tl].map(t=>alias[t]||t).find(t=>geo[t]);const cf=conf.find(k=>!cn||k.countries.includes(cn))||(!cn&&conf2[0]);if(cf)g=[cn&&cf.countries[0]==cn?cn:cf.name,[cf.lon,cf.lat]];else if(cn){let s=[0,0],n=0;const big=geo[cn].slice().sort((a,b)=>b[0].length-a[0].length)[0][0];big.forEach(p=>{s[0]+=p[0];s[1]+=p[1];n++});g=[cn,[r3(s[0]/n),r3(s[1]/n)]]}prec='country'}
  const o={d:e.date,t:e.text,s:e.src,p:e.topics.slice(-1)[0]||'',k:killed(e.text)};if(g){o.x=g[1][0];o.y=g[1][1];o.at=g[0];o.pr=prec}
  const cn=g&&prec!='country'?countryAt([o.x,o.y]):'';o.c=[...new Set([...(conf2.length?conf2:[]),...CONFLICTS.filter(k=>!conf2.length&&cn&&k.countries[0]==cn)].map(k=>k.id))];out.push(o)}
 wr('battles.json',out);const loc=out.filter(o=>o.x!=null).length;return{count:out.length,asof:out.map(o=>o.d).sort().pop(),note:`${loc} placed on the map`}}

/* ---------- conflict index ---------- */
const num=s=>{const m=s.replace(/\[[^\]]*\]/g,'').replace(/,/g,'').match(/\d+(?:[–-]\d+)?/g);if(!m)return 0;return Math.max(...m[0].split(/[–-]/).map(Number))};
async function index(){const h=await wiki({action:'parse',page:'List of ongoing armed conflicts',prop:'text'});const $=load(h.parse.text);const rows=[];
 $('style,sup.reference').remove();$('table.wikitable').each((_,t)=>{const hd=$(t).find('tr').first().text();if(!/Cumulative/i.test(hd))return;const yrs=[...hd.matchAll(/(20\d\d)\s*fatalities/g)].map(m=>+m[1]);
  $(t).find('tr').slice(1).each((_,r)=>{const c=$(r).children('td,th');if(c.length<7)return;const tx=i=>$(c[i]).text().replace(/\s+/g,' ').trim();const a=$(c[1]).find('a[title]').first();rows.push({start:tx(0),title:a.attr('title')||'',name:a.text(),places:$(c[3]).find('a').map((_,a)=>$(a).text()).get().filter(Boolean),cum:tx(4),y:yrs,a:tx(5),b:tx(6)})})});
 if(rows.length<30)throw Error('conflict table changed: '+rows.length);
 const nm=s=>s.toLowerCase().replace(/[–—-]/g,'-');const used=new Set();const list=CONFLICTS.map(c=>{for(const t of c.dup||[]){const d=rows.find(r=>nm(r.title)==nm(t));if(d)used.add(d)}const r=(c.row&&rows.find(r=>nm(r.title)==nm(c.row)))||null;if(r)used.add(r);return{...c,r}});
 for(const r of rows)if(!used.has(r)){const cn=r.places.find(p=>geo[p]);if(!cn)continue;const big=geo[cn].slice().sort((a,b)=>b[0].length-a[0].length)[0][0];const s=big.reduce((a,p)=>[a[0]+p[0],a[1]+p[1]],[0,0]);list.push({id:'auto-'+nm(r.title).replace(/\W+/g,'-'),name:r.name||r.title,lon:r3(s[0]/big.length),lat:r3(s[1]/big.length),zoom:5,countries:[cn],parties:[],wiki:r.title,r,auto:1})}
 const ex={};const ts=list.map(c=>c.wiki);for(let i=0;i<ts.length;i+=20){let c={};do{const q=await wiki({action:'query',prop:'extracts',exintro:1,explaintext:1,exlimit:20,redirects:1,titles:ts.slice(i,i+20).join('|'),...c});const mv=Object.fromEntries([...(q.query.normalized||[]),...(q.query.redirects||[])].map(x=>[x.to,x.from]));for(const p of q.query.pages)if(p.extract){ex[p.title]=p.extract;let k=p.title;for(let n=0;n<3&&mv[k];n++){k=mv[k];ex[k]=p.extract}}else if(p.missing)console.log('no article',p.title);c=q.continue}while(c)}
 const tier=n=>n>=1e4?1:n>=1e3?2:n>=100?3:4;
 const out=list.map(c=>{const{r,row,kw,dup,tier:tt,...o}=c;let e=(ex[c.wiki]||'').replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*(?:romanized|pronounced|lit\.|IPA|:)[^()]*\)/g,'').replace(/\s+/g,' ').trim();if(e.length>620)e=(e.slice(0,620).match(/^[\s\S]*[.!?](?=\s)/)||[e.slice(0,600)+'…'])[0];
  const n=r?Math.max(num(r.a),num(r.b)):0;return{...o,summary:e,tier:tt||(r?(c.shared?Math.max(2,tier(n)):tier(n)):4),start:r?.start,cum:r?.cum,ya:r?.y[0],a:r?.a,yb:r?.y[1],b:r?.b,group:c.shared?r?.name||r?.title:undefined}});
 const hi={gaza:2,lebanon:2,iran:2,ukraine:1};out.forEach(o=>{if(hi[o.id])o.tier=Math.min(o.tier,hi[o.id])});
 wr('conflicts.json',out);return{count:out.length,note:`${rows.length} rows in the source table`}}

/* ---------- GDELT: machine-read news, last 48 h ---------- */
export function unzip(b){let e=b.length-22;while(e>=0&&b.readUInt32LE(e)!=0x06054b50)e--;const cd=b.readUInt32LE(e+16),m=b.readUInt16LE(cd+10),sz=b.readUInt32LE(cd+20),lo=b.readUInt32LE(cd+42);const st=lo+30+b.readUInt16LE(lo+26)+b.readUInt16LE(lo+28);const d=b.subarray(st,st+sz);return(m?zlib.inflateRawSync(d):d).toString('utf8')}
// Peaceful countries are skipped: there the software mostly picks up ordinary crime and sport
const SKIP=new Set('US CA UK AS NZ FR GM IT SP PO EI NL BE LU SW NO DA FI IC SZ AU JA MT CY GR EZ HU SN HK MC'.split(' '));
const WAR=/kill|strike|attack|bomb|drone|missile|shell|troop|army|militar|rebel|clash|soldier|offensive|raid|fight|insurg|militant|terror|gunm|blast|explo|artillery|rocket|front-?line|ambush|siege|invad|navy|jihad|junta|houthi|hezbollah|hamas/i;
const CODE={18:'Assault',180:'Attack',181:'Abduction',182:'Assault',183:'Bombing',184:'Human shields',185:'Assassination attempt',186:'Assassination',190:'Military action',191:'Blockade',192:'Occupation of territory',193:'Small-arms fighting',194:'Artillery or tank fire',195:'Air or drone strike',196:'Ceasefire violation',200:'Mass violence',201:'Expulsion',202:'Mass killing',203:'Ethnic cleansing',204:'WMD use'};
export function gdeltRows(txt){const o=[];for(const l of txt.split('\n')){const c=l.split('\t');if(c.length<61)continue;const root=+c[28],base=+c[27];if(!(root==19||root==20||base==183||base==186)||base==192||base==191)continue;if(!/[34]/.test(c[51])||SKIP.has(c[53])||!WAR.test(c[60].replace(/^https?:\/\/[^/]+/,'')))continue;
 const ty=[c[5],c[12],c[13],c[15],c[22],c[23]].join(' ');if(base==190&&!/MIL|REB|INS|SEP|UAF|IMG/.test(ty)&&+c[31]<4)continue;if(!/^https?:/.test(c[60]))continue;
 o.push({x:r4(+c[57]),y:r4(+c[56]),n:c[52].split(',').slice(0,2).join(','),k:CODE[base]||CODE[root*10]||'Armed clash',m:+c[31],t:c[59].slice(0,12),u:c[60].trim()})}return o}
async function gdelt(){const st=rd('events.json',{last:'',ev:[]});if(st.v!=3){st.last='';st.ev=[];}const f=t=>iso(t).replace(/\D/g,'').slice(0,12)+'00';const q=Math.floor(now/9e5)*9e5;const files=[];for(let t=q;t>now-48*H;t-=9e5){const k=f(t);if(k<=st.last)break;files.push(k)}
 let ok=0,last=st.last,ev=st.ev;const jobs=files.slice();await Promise.all([...Array(6)].map(async()=>{while(jobs.length){const k=jobs.shift();try{const r=gdeltRows(unzip(await get(`http://data.gdeltproject.org/gdeltv2/${k}.export.CSV.zip`,{type:'buf',tries:2})));ev.push(...r);ok++;if(k>last)last=k}catch{}}}));
 if(!ok&&files.length>2)throw Error('no files readable');const cut=f(now-48*H).slice(0,12),seen=new Map();for(const e of ev){if(e.t<cut)continue;const k=e.u;const p=seen.get(k);if(!p||p.m<e.m)seen.set(k,e)}
 ev=[...seen.values()].sort((a,b)=>b.t.localeCompare(a.t)).slice(0,6000);wr('events.json',{v:3,last,ev});return{count:ev.length,note:`${ok} new files`}}

/* ---------- military aircraft ---------- */
const HEX=[[0xadf7c8,0xafffff,'United States'],[0xa00000,0xafffff,'United States'],[0x400000,0x43ffff,'United Kingdom'],[0x380000,0x3bffff,'France'],[0x3c0000,0x3fffff,'Germany'],[0x300000,0x33ffff,'Italy'],[0x340000,0x37ffff,'Spain'],[0x100000,0x1fffff,'Russia'],[0x4b8000,0x4bffff,'Turkey'],[0x488000,0x48ffff,'Poland'],[0x508000,0x50ffff,'Ukraine'],[0x738000,0x73ffff,'Israel'],[0x710000,0x717fff,'Saudi Arabia'],[0x896000,0x896fff,'United Arab Emirates'],[0x800000,0x83ffff,'India'],[0x780000,0x7bffff,'China'],[0x840000,0x87ffff,'Japan'],[0x718000,0x71ffff,'South Korea'],[0x7c0000,0x7fffff,'Australia'],[0xc00000,0xc3ffff,'Canada'],[0x4d0000,0x4d03ff,'NATO / Luxembourg'],[0x480000,0x487fff,'Netherlands'],[0x448000,0x44ffff,'Belgium'],[0x468000,0x46ffff,'Greece'],[0x4a8000,0x4affff,'Sweden'],[0x478000,0x47ffff,'Norway'],[0x458000,0x45ffff,'Denmark'],[0x460000,0x467fff,'Finland'],[0x4a0000,0x4a7fff,'Romania'],[0x06a000,0x06afff,'Qatar'],[0x010000,0x017fff,'Egypt'],[0x760000,0x767fff,'Pakistan'],[0x730000,0x737fff,'Iran'],[0x740000,0x747fff,'Jordan'],[0xe40000,0xe7ffff,'Brazil'],[0x0ac000,0x0acfff,'Colombia'],[0x706000,0x706fff,'Kuwait'],[0x4b0000,0x4b7fff,'Switzerland'],[0x440000,0x447fff,'Austria'],[0x498000,0x49ffff,'Czechia'],[0x470000,0x477fff,'Hungary'],[0x490000,0x497fff,'Portugal']];
const role=t=>/^(K35|KC|K46|A332|A310|IL78|A33M)/.test(t)?'Tanker':/^(R135|RC|P8|E3|E7|E737|Q4|Q9|RQ|MQ|U2|P3|E8|E6|GLF5|GLEX|G550|C68|BE20|B350|HRON|TB2)/.test(t)?'Surveillance':/^(B52|B1|B2$)/.test(t)?'Bomber':/^(F1[568]|F22|F35|EUFI|RFAL|TOR|GRIF|MIR|A10|F5|HAWK|M346|MG|SU)/.test(t)?'Fighter / jet trainer':/^(H|EH|AS|A139|A109|A169|EC|NH|UH|S61|S70|S92|LYNX|V22|MI|TIGR|B06|B412|R44)/.test(t)?'Helicopter / tiltrotor':/^(C17|C130|C30J|A400|C5|IL76|A124|C160|C27|CN35|C295|Y20|KC39)/.test(t)?'Transport':'Other';
async function planes(){const P=new Map(Object.entries(rd('planes.json',{ac:{}}).ac));for(const[h,a]of P)a.live=0;let n=0,err;for(let i=0;i<3;i++){try{const j=await get('https://api.adsb.lol/v2/mil',{tries:2});const t0=Date.now();for(const a of j.ac||[]){if(a.lat==null||a.alt_baro=='ground')continue;const t=Math.round((t0-(a.seen_pos||0)*1000)/1000);if(t0/1000-t>300)continue;const o=P.get(a.hex)||{tr:[]};const v=parseInt(a.hex,16);
   Object.assign(o,{f:(a.flight||'').trim(),t:a.t||'',d:a.desc||'',r:a.r||'',x:r4(a.lon),y:r4(a.lat),a:a.alt_baro??null,g:Math.round(a.gs||0),h:Math.round(a.track??a.true_heading??0),s:t,live:1,ro:role(a.t||''),co:HEX.find(x=>v>=x[0]&&v<=x[1])?.[2]||''});const l=o.tr[o.tr.length-1];if(!l||l[2]<t-20)o.tr.push([o.x,o.y,t]);o.tr=o.tr.filter(p=>p[2]>now/1000-3*3600).slice(-24);P.set(a.hex,o)}n++}catch(e){err=e}if(i<2)await sleep(45000)}
 if(!n)throw err;const ac=Object.fromEntries([...P].filter(([h,a])=>a.live));wr('planes.json',{t:Date.now(),ac});return{count:Object.keys(ac).length}}

/* ---------- US Navy fleet (USNI weekly tracker) ---------- */
const SEAS=[[/japan/i,139.7,35.0,'Japan'],[/philippine sea/i,131,19,'Philippine Sea'],[/south china/i,114.5,14,'South China Sea'],[/east china/i,125,29,'East China Sea'],[/arabian sea/i,62.5,19.5,'Arabian Sea'],[/persian|arabian gulf/i,51.6,27,'Persian Gulf'],[/gulf of oman/i,59.2,24.8,'Gulf of Oman'],[/red sea/i,38,20,'Red Sea'],[/gulf of aden/i,48,12.4,'Gulf of Aden'],[/eastern med/i,32.5,33.6,'Eastern Mediterranean'],[/mediterranean/i,18.5,35,'Mediterranean Sea'],[/indian ocean/i,75,-2,'Indian Ocean'],[/baltic/i,19,57,'Baltic Sea'],[/north sea/i,3,56.5,'North Sea'],[/norwegian/i,5,67,'Norwegian Sea'],[/caribbean/i,-70,15,'Caribbean Sea'],[/eastern pacific/i,-122,30,'Eastern Pacific'],[/western atlantic/i,-73,35.5,'Western Atlantic'],[/eastern atlantic/i,-14,43,'Eastern Atlantic'],[/north atlantic/i,-35,50,'North Atlantic'],[/atlantic/i,-60,34,'Atlantic'],[/singapore|malacca/i,104,1.2,'Singapore Strait'],[/thailand/i,100.9,12.2,'Gulf of Thailand'],[/australia/i,147,-20,'Australia'],[/hawaii|pearl/i,-158,20.8,'Hawaii'],[/guam/i,144.6,13.3,'Guam'],[/korea/i,129.6,35,'Korea'],[/pacific/i,-170,25,'Pacific'],[/vietnam/i,109,14,'Vietnam'],[/black sea/i,34,43.5,'Black Sea']];
const CL={CVN:'Aircraft carrier',LHA:'Amphibious assault ship',LHD:'Amphibious assault ship',LPD:'Amphibious transport dock',LSD:'Dock landing ship',DDG:'Guided-missile destroyer',CG:'Guided-missile cruiser',LCS:'Littoral combat ship',ESB:'Expeditionary sea base',SSGN:'Guided-missile submarine',LCC:'Command ship'};
export function parseFleet(html){const $=load(html);const o=[];let reg=null;const seen=new Set();$('h1,h2,h3,h4,p,li').each((_,e)=>{const tx=$(e).text().replace(/\s+/g,' ').trim();if(/^h/.test(e.tagName)){const s=tx.length<70&&SEAS.find(s=>s[0].test(tx));if(s)reg=s;else if(tx.length<70)reg=/^(carrier|destroyer|cruiser|amphib|marine|squadron|air wing|in addition|commander)/i.test(tx)?reg:null;return}
 if(!reg)return;for(const m of tx.matchAll(/(USS\s+)?([A-Z][\w.'’ -]{2,34}?)\s*\((CVN|LHA|LHD|LPD|LSD|DDG|CG|LCS|ESB|SSGN|LCC)-(\d+)\)/g)){const id=m[3]+'-'+m[4];if(seen.has(id))continue;seen.add(id);const name=m[2].replace(/^.*\b(?:USS|destroyer|cruiser|ship|carrier|dock)\s+/,'').trim();o.push({id,n:'USS '+name,k:CL[m[3]],r:reg[3],x:reg[1],y:reg[2],big:/CVN|LHA|LHD/.test(m[3])?1:0})}});return o}
// USNI refuses automated page requests, so only its feed is used. fleet-baseline.json is a hand-checked copy of a recent week; whichever is newer wins.
async function fleet(){const base=JSON.parse(fs.readFileSync(new URL('./fleet-baseline.json',import.meta.url)));const reg=n=>SEAS.find(x=>x[3]==n);
 const useBase=()=>{const ships=base.ships.map(([id,n,r])=>({id,n:'USS '+n,k:CL[id.split('-')[0]],r,x:reg(r)[1],y:reg(r)[2],big:/CVN|LHA|LHD/.test(id)?1:0}));wr('fleet.json',{asof:base.asof,url:base.url,ships});return{count:ships.length,asof:base.asof}};
 let x;try{x=await get('https://news.usni.org/category/fleet-tracker/feed',{type:'text',tries:1})}catch{const cur=rd('fleet.json',null);if(cur&&cur.asof>base.asof)return{count:cur.ships.length,asof:cur.asof,note:'Feed not reachable, last copy kept'};return useBase()}
 const $=load(x,{xml:true});let it;$('item').each((_,i)=>{const e=$(i);if(/Fleet and Marine Tracker/i.test(e.find('title').text())&&(!it||Date.parse(e.find('pubDate').text())>Date.parse(it.find('pubDate').text())))it=e});if(!it)throw Error('no tracker post');
 const body=it.find('content\\:encoded').text(),url=it.find('link').first().text(),date=iso(Date.parse(it.find('pubDate').text()));if(date<=base.asof)return useBase();let s=parseFleet(body);if(s.length<6)s=parseFleet(await get(url,{type:'text'}));if(s.length<6)throw Error('parsed only '+s.length+' ships');wr('fleet.json',{asof:date,url,ships:s});return{count:s.length,asof:date}}

/* ---------- chokepoints (IMF PortWatch) ---------- */
const CK={chokepoint1:['Suez Canal',32.35,30.5],chokepoint2:['Panama Canal',-79.7,9.1],chokepoint3:['Bosporus Strait',29.05,41.1],chokepoint4:['Bab el-Mandeb Strait',43.35,12.6],chokepoint5:['Malacca Strait',101.3,2.6],chokepoint6:['Strait of Hormuz',56.4,26.5],chokepoint7:['Cape of Good Hope',18.6,-35],chokepoint8:['Gibraltar Strait',-5.6,35.95],chokepoint11:['Taiwan Strait',119.6,24.6],chokepoint26:['Kerch Strait',36.6,45.2]};
async function choke(){const NM="portname IN ('Suez Canal','Bab el-Mandeb Strait','Strait of Hormuz','Bosporus Strait','Taiwan Strait','Malacca Strait','Kerch Strait','Cape of Good Hope','Gibraltar Strait','Panama Canal')";
 const q=async(a,b)=>{const u='https://services9.arcgis.com/weJ1QsnbMYJlCHdG/ArcGIS/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query?'+new URLSearchParams({where:`${NM} AND date>=DATE '${iso(a).slice(0,10)}' AND date<DATE '${iso(b).slice(0,10)}'`,outFields:'date,portname,n_total,n_tanker',returnGeometry:false,resultRecordCount:1000,f:'json'});let j;for(let i=0;i<4;i++){j=await get(u);if(!j.error)return j.features.map(f=>f.attributes);await sleep(13000)}throw Error(j.error.message)};
 const nw=await q(now-35*D,now+D);if(!nw.length)throw Error('no rows');const last=Math.max(...nw.map(a=>+new Date(a.date)));let old=[];try{old=await q(last-372*D,last-358*D)}catch(e){console.log('year-ago transits',e.message)}
 const av=a=>a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length*10)/10:null;const o=[];for(const[n,x,y]of Object.values(CK)){const v=nw.filter(a=>a.portname==n).sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,7);if(!v.length)continue;o.push({n,x,y,now:av(v.map(a=>a.n_total)),tk:av(v.map(a=>a.n_tanker)),yr:av(old.filter(a=>a.portname==n).map(a=>a.n_total)),asof:iso(+new Date(v[0].date)).slice(0,10)})}
 wr('choke.json',o);return{count:o.length,asof:iso(last)}}

/* ---------- NASA satellite heat near fighting ---------- */
async function fires(){const pts=[];const tw=rd('towns.json',{towns:[]}).towns;const ut=tw.filter(t=>t.m=='ukraine'&&t.t!='s');for(const t of ut)if(ut.some(u=>u.o!=t.o&&km(t.x,t.y,u.x,u.y)<25))pts.push([t.x,t.y,18]);for(const t of tw)if(t.t=='c'||t.t=='s')pts.push([t.x,t.y,15]);const c7=iso(now-7*D).slice(0,10);for(const b of rd('battles.json',[]))if(b.pr=='place'&&b.d>=c7)pts.push([b.x,b.y,15]);
 const g=new Map();for(const p of pts){const k=Math.floor(p[0]*2)+','+Math.floor(p[1]*2);g.has(k)?g.get(k).push(p):g.set(k,[p])}
 const o=[];let ok=0,er,tot=0;for(const[u]of[['noaa-20-viirs-c2/csv/J1_VIIRS_C2'],['suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2'],['noaa-21-viirs-c2/csv/J2_VIIRS_C2']]){try{const t=await get(`https://firms.modaps.eosdis.nasa.gov/data/active_fire/${u}_Global_24h.csv`,{type:'text',ms:90000,tries:2});ok++;for(const l of t.split('\n').slice(1)){const c=l.split(',');if(c.length<12||c[8][0]=='l')continue;tot++;const y=+c[0],x=+c[1];const a=Math.floor(x*2),b=Math.floor(y*2);let hit=0;for(let i=-1;i<2&&!hit;i++)for(let j=-1;j<2&&!hit;j++)for(const p of g.get((a+i)+','+(b+j))||[])if(km(x,y,p[0],p[1])<p[2]){hit=1;break}if(hit)o.push([r4(x),r4(y),Math.round(+c[11]*10)/10,c[5]+'T'+c[6].padStart(4,'0')])}}catch(e){er=e}}if(!ok)throw er;o.sort((a,b)=>b[2]-a[2]);wr('fires.json',o.slice(0,6000));return{count:Math.min(o.length,6000),note:`from ${tot} detections worldwide`}}

/* ---------- optional: live ships through AISStream (needs a free key) ---------- */
async function ais(){const key=process.env.AISSTREAM_KEY;const P=new Map();await new Promise((res,rej)=>{const w=new WebSocket('wss://stream.aisstream.io/v0/stream');const t=setTimeout(()=>{w.close();res()},100000);w.onopen=()=>w.send(JSON.stringify({APIKey:key,BoundingBoxes:[[[23,47],[30.5,60]],[[11,32],[30.5,45]],[[43,27],[47.3,42]],[[31,31],[37,36.6]],[[21,117],[27,123]],[[5,109],[21,121]],[[8,-73],[14,-59]],[[53.5,9],[66,30]]],FilterMessageTypes:['PositionReport']}));
 w.onmessage=async e=>{try{const j=JSON.parse(typeof e.data=='string'?e.data:await e.data.text());if(j.error)return rej(Error(j.error));const m=j.MetaData,p=j.Message.PositionReport;P.set(m.MMSI,[r4(m.longitude),r4(m.latitude),Math.round(p.Cog),Math.round(p.Sog*10)/10,(m.ShipName||'').trim(),m.MMSI])}catch{}};w.onerror=()=>{clearTimeout(t);rej(Error('websocket failed'))}});if(!P.size)throw Error('no ships');wr('ships.json',{t:Date.now(),s:[...P.values()].slice(0,12000)});return{count:P.size}}

/* ---------- wars that are too new for the index ---------- */
export function fresh(){const L=rd('conflicts.json',[]).filter(c=>!c.id.startsWith('new-')),B=rd('battles.json',[]);if(!L.length||!B.length)return;const cut=iso(now-10*D).slice(0,10),g={};
 for(const b of B){b.c=b.c.filter(i=>!i.startsWith('new-'));if(b.c.length||b.x==null||b.d<cut)continue;const cn=countryAt([b.x,b.y]);if(cn)(g[cn]??=[]).push(b)}
 for(const[cn,v]of Object.entries(g)){const mil=v.some(b=>/air ?strike|missile|invad|invasion|military|troops|\barmy\b|militant|rebel|coup/i.test(b.t));if(!mil&&v.length<3)continue;const id='new-'+cn.toLowerCase().replace(/\W+/g,'-');v.forEach(b=>b.c.push(id));const w=(v.map(b=>b.p).find(Boolean)||'').split(/,\s/)[0];L.push({id,name:w||'Attacks in '+cn,lon:v[0].x,lat:v[0].y,zoom:5,countries:[cn],parties:[],wiki:w||cn,summary:'Picked up automatically from new reports. '+v[v.length-1].t,tier:4,since:v.map(b=>b.d).sort()[0]})}
 wr('conflicts.json',L);wr('battles.json',B)}

if(process.argv[1]?.endsWith('collect.mjs')){
 const t=Promise.all([run('planes','Military aircraft (adsb.lol)',0,planes)]);
 await run('index','Conflict index and deaths (Wikipedia)',3*H,index);await run('control','Town-by-town control (Wikipedia)',3*H,control);
 if(process.env.DEEPSTATE_PERMISSION=='granted')await run('deepstate','Ukraine front and units (DeepState)',3*H,deepstate);else{delete S.deepstate;fs.rmSync(`${OUT}/ukraine.json`,{force:true})}await run('battles','Battle reports (Wikipedia current events)',H,battles);
 await Promise.all([run('gdelt','News detections (GDELT)',0,gdelt),run('fleet','US Navy positions (USNI News)',6*H,fleet),run('choke','Ship transits (IMF PortWatch)',12*H,choke),run('fires','Satellite heat (NASA FIRMS)',2*H,fires)]);
 if(process.env.AISSTREAM_KEY)await run('ais','Live ships (AISStream)',0,ais);await t;
 fresh();wr('status.json',{generated:iso(Date.now()),sources:S});if(!Object.values(S).some(s=>s.ok))process.exit(1);process.exit(0)}
