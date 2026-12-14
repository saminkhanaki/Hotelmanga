// HotelManga planner (test version). The chat flow, rules and texts are Samin's mock-up (part-4-mockup/planner-mockup.html),
// running on the real data bank (data/index.json). Live data comes from the /api/* connectors and fails softly.
import { flexMonths, FLEX_MIN, FLEX_LENS, flexLenFrom, readRevision, readLocal, whatNext, normalizeTime, maskTime, genderGroup, genderOk, GENDER_WHY, readFlightTimes, checkFlightTimes, fmtEventRange, scanAnime, moneyFrom, toUsd, money, USD_PER, startsToCatch as startsToCatchEv } from './revise.js';
import { chooseStays, nextPage } from './stays.js';
import { trimToTotal, buildRequest as buildItinReq, validate as validateItin, validatePlans as validatePlansAI } from './itinerary.js';
export function buildDB(index) {
  const short = (t) => t.replace(/\s*\(.*?\)/, '').split(':')[0].trim();
  const A = index.anime.map((a) => [a.id, short(a.title_en), a.location_ids.length]).sort((a, b) => b[2] - a[2]);
  const P = index.locations.map((p) => [p.id, p.name_en, p.visit_minutes || 60, p.prefecture, (p.cluster_ids || [])[0] || null, p.place_type, (p.interests || []).map((x) => x.slice(0, 4)), p.anime_ids || [], p.lat, p.lng]);
  const hid = new Map(index.hotels.map((h) => [h.id, h]));
  const C = {};
  for (const c of index.clusters) {
    const hs = (c.home_hotels || []).map((x) => { const h = hid.get(x.hotel_id ?? x); return h && !h.closed ? [h.name_en, h.categories || [], h.price_band, h.guest_rating ? h.guest_rating.score : null, Math.round((x.distance_km ?? 1) * 10) / 10, h.id] : null; }).filter(Boolean);
    const r = (c.reachable_hotels || [])[0]; const rh = r && hid.get(r.hotel_id ?? r);
    C[c.id] = { n: c.name.split(' - ')[0], u: c.area === 'urban' ? 1 : 0, la: c.centre.lat, lo: c.centre.lng, h: hs, nr: rh ? [rh.name_en, r.distance_km] : null };
  }
  return { A, P, C };
}
export function startPlanner(index, api) {
const H = new Map(index.hotels.map((h) => [h.id, h]));

const log=document.getElementById('log'),$=s=>document.querySelector(s);
const STEPS=['Anime','Origin & travellers','Dates','Flights','Anime vs culture','Stay & budget','Optional','Route sketches','Hotels','Final plan'];
const EVENTS=index.events.map((e)=>[e.id,e.name,e.anime_ids||[],e.recurrence,e.start,e.end,e.city,e.official_url||null,e.lat,e.lng,e.venue||null,e.ticket_url||null]);
function step(i){CUR=i;$('#stepl').textContent='Step '+(i+1)+'/'+STEPS.length;}
let NEWTURN=false; // after the visitor answers, show the START of the next content instead of jumping to the bottom
function el(h,c){const d=document.createElement('div');d.className=c||'';d.innerHTML=h;log.appendChild(d);
 if(c==='m u'){log.scrollTop=log.scrollHeight;NEWTURN=true}
 else if(NEWTURN){NEWTURN=false;log.scrollTop=Math.max(0,d.getBoundingClientRect().top-log.getBoundingClientRect().top+log.scrollTop-8)}
 return d}
function gc(g,h,c){const d=document.createElement('div');d.className=c||'';d.innerHTML=h;g.appendChild(d);return d} // a card inside a grid
const bot=(h)=>{if(h&&!/^Reading|^Thinking/.test(h))LASTQ=String(h).replace(/<[^>]*>/g,'');return el(h,'m')};
const user=h=>el(h,'m u');
let PEND=null;
function setSend(){const f=$('#fs');f.textContent=PEND&&PEND.sel.size?'Continue':'Send';f.classList.toggle('cont',!!(PEND&&PEND.sel.size))}
function chips(list,{multi=false,cta='Continue',next,tag,viaSend=false,anime=false}={}){
  if(multi)viaSend=true;
  const sel=new Set();const w=el('','chips');
  ONTEXT=async v=>{const ch=await choiceFromText(v,list,multi);if(!ch.length)return false;ONTEXT=null;
   if(viaSend){if(PEND&&PEND.w===w){ch.forEach(x=>{sel.add(x);[...w.children].forEach(c=>{if(c.textContent===x)c.classList.add('on')})});finishPend()}}
   else if(!multi){w.remove();next(ch)}else{w.remove();[...log.querySelectorAll('.go')].forEach(g=>g.remove());next(ch)}return true};
  if(viaSend){PEND={sel,w,next,anime};list.forEach(x=>{const b=document.createElement('button');b.className='chip';b.textContent=x;b.onclick=()=>{sel.has(x)?sel.delete(x):sel.add(x);b.classList.toggle('on');setSend()};w.appendChild(b)});return}
  list.forEach(x=>{const b=document.createElement('button');b.className='chip';b.textContent=x;b.onclick=()=>{
    if(multi){sel.has(x)?sel.delete(x):sel.add(x);b.classList.toggle('on')}else{w.remove();user(x);next([x])}};w.appendChild(b)});
  if(multi){const g=document.createElement('button');g.className='go';g.textContent=cta;g.onclick=()=>{const s=[...sel];if(!s.length)return;w.remove();g.remove();user(s.join(', '));next(s)};log.appendChild(g)}
}
const S={};
function start(){step(0);
 bot('Hi! I plan anime trips to Japan using real places and stays. Which anime do you love? Pick as many as you like.','Engine: step 1 of the interview. Chips come from <code>index.anime</code> (25 titles). No AI call yet.');
 chips([...DB.A.slice(0,6).map(a=>a[1]),'Not sure / none'],{viaSend:true,anime:true,next:s=>{S.anime=s;qOrigin()}});
 bot('These are the most popular. Is your anime not here? Type its name below (you can type several, separated by commas), then press Continue.','Engine: the chips show the 6 titles with the most places; anything else is typed. Haiku (or a name match) maps typed titles to the 25 in the data bank; unknown titles are told honestly.')}

// ---- new question order (Samin, 2026-12-06): anime, origin, travellers + cabin, dates, flights, events, then the stay questions
function askText(prompt,list,tag,done){ONTEXT=null;bot(prompt,tag);const w=chips2(list,x=>{PEND=null;w.remove();user(x);done(x)});PEND={sel:new Set(),w,typed:true,next:done}}
function chips2(list,cb,cls){const w=el('','chips'+((cls||list.some(x=>/^Depart /.test(x)))?' cards':''));list.forEach(x=>{const b=document.createElement('button');b.className='chip';b.textContent=x;b.onclick=()=>cb(x);w.appendChild(b)});return w}
function qOrigin(){step(1);if(S.txt&&S.txt.origin&&S.origin){delete S.txt.origin;bot(`Flying from <b>${S.origin}</b>, noted.`);return q5()}askText('Where will you fly from? Pick a city or type yours.',['Istanbul','London','Dubai','New York','Singapore'],'Engine: origin airport, used for the flight search (Aviasales and partner APIs). Typed cities are matched to airports by Haiku.',async x=>{const r=await llmStep('origin',x);const code=r&&(r.iata||'').length===3?r.iata.toUpperCase():null;if(api.has('llm_chat')&&!(r&&r.city)&&!code&&!iataOf(x)){const ch=await freeChat(x);if(!ch)qOrigin();return}S.origin=(r&&r.city)||x;if(code&&!iataOf(S.origin))S.origin=code;q5()})}
function q5(){step(1);if(S.txt&&S.txt.who&&S.who){delete S.txt.who;bot(`Travellers: <b>${S.who}</b>${S.pets?', with a pet':''}.`);return qCabin()}bot('Who is travelling? Enter how many men, women and children, and tick the box if a pet comes along. Then press Continue. I ask about men and women because some hotels in Japan have gender restrictions. If you prefer not to say, tick "I prefer not to say" and I will only consider hotels without gender restrictions.','Engine: exact numbers go to the flight and hotel searches, so only flights and stays with room for this group are shown, and they set the guest rules: children remove capsule hotels; pets, adults-only, women-only and men-only use new hotel data fields (guest_policy, pets, children_ok) (Samin, 2026-12-06).');
 const G={men:1,women:1,kids:0,pet:false};
 const txt=()=>[[G.men,'man','men'],[G.women,'woman','women'],[G.kids,'child','children']].filter(x=>x[0]>0).map(x=>x[0]+' '+(x[0]===1?x[1]:x[2])).join(', ')||'nobody yet';
 const row=(k,l)=>`<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 0"><span>${l}</span><span><button class="chip" data-k="${k}" data-d="-1" style="padding:4px 12px">−</button> <b id="g_${k}" style="display:inline-block;min-width:22px;text-align:center">${G[k]}</b> <button class="chip" data-k="${k}" data-d="1" style="padding:4px 12px">+</button></span></div>`;
 const w=el(row('men','Men')+row('women','Women')+row('kids','Children (under 12)')+`<label style="display:flex;gap:8px;align-items:center;padding:6px 0;cursor:pointer"><input type="checkbox" id="g_pet"> A pet travels with us</label><label style="display:flex;gap:8px;align-items:center;padding:6px 0;cursor:pointer"><input type="checkbox" id="g_nog"> I prefer not to say who is a man or a woman (count everyone as adults)</label>`,'card');
 w.querySelectorAll('button[data-k]').forEach(b=>b.onclick=()=>{const k=b.dataset.k;G[k]=Math.max(0,Math.min(9,G[k]+ +b.dataset.d));w.querySelector('#g_'+k).textContent=G[k]});
 w.querySelector('#g_pet').onchange=e=>{G.pet=e.target.checked};
 const paint=()=>{['men','women','kids'].forEach(k=>w.querySelector('#g_'+k).textContent=G[k]);w.querySelector('#g_pet').checked=G.pet};
 ONTEXT=async v=>{const r=await llmStep('travellers',v);let n=null;
  if(r){n={men:intP(r.men,0,9),women:intP(r.women,0,9),kids:intP(r.children,0,9),pet:r.pet}}
  else{const t=v.toLowerCase(),g=re=>{const m=t.match(re);return m?+m[1]:null};n={men:g(/(\d+)\s*(?:men|man|male)/),women:g(/(\d+)\s*(?:women|woman|female)/),kids:g(/(\d+)\s*(?:kids?|child|children)/),pet:/\b(pet|dog|cat)\b/.test(t)?true:null};
   }
  if(n.men==null&&n.women==null&&n.kids==null&&n.pet==null)return false;
  if(n.men!=null)G.men=n.men;if(n.women!=null)G.women=n.women;if(n.kids!=null)G.kids=n.kids;if(typeof n.pet==='boolean')G.pet=n.pet;paint();
  bot('I set <b>'+txt()+(G.pet?', with a pet':'')+'</b>. Change it with the + and − buttons if needed, then press Continue.');return true};
 PEND={sel:new Set([1]),w,anime:false,label:()=>(w.querySelector('#g_nog').checked&&G.men+G.women>0?(G.men+G.women)+' adult'+(G.men+G.women>1?'s':'')+(G.kids?', '+G.kids+' child'+(G.kids>1?'ren':''):''):txt())+(G.pet?', with a pet':''),next:()=>{
  if(G.men+G.women+G.kids===0){bot('Please add at least one traveller.');q5();return}
  const nog=w.querySelector('#g_nog').checked&&G.men+G.women>0;
  S.adultsOnly=nog?G.men+G.women:0;S.who=nog?[[S.adultsOnly,'adult','adults'],[G.kids,'child','children']].filter(x=>x[0]>0).map(x=>x[0]+' '+(x[0]===1?x[1]:x[2])).join(', '):txt();S.men=nog?null:G.men;S.women=nog?null:G.women;S.pax=G.men+G.women+G.kids;S.nAd=Math.max(1,G.men+G.women);S.nCh=G.kids;S.kids=G.kids>0;S.pets=G.pet;
  S.genderGrp=genderGroup({men:S.men,women:S.women,adultsOnly:S.adultsOnly});
  S.needs=[];if(G.pet)S.needs.push('Travelling with a pet');if(!nog&&G.men===0&&G.women>0)S.needs.push('Women only');if(!nog&&G.women===0&&G.men>0)S.needs.push('Men only');
  if(nog)bot(GENDER_WHY);
  qCabin()}};setSend()}
function qCabin(){if(S.txt&&S.txt.cabin&&S.cabin&&S.cabin.length){delete S.txt.cabin;bot(`Cabin: <b>${S.cabin.join(' / ')}</b>.`);return qDates()}
  bot('Which cabin for the flights? Pick one or more.','Engine: asked first so the flight search ranks the right fares. If nothing is found in a chosen class, the planner says so and shows the other classes (Samin, 2026-12-06).');
  chips(['Economy','Premium economy','Business / First'],{multi:true,next:c=>{S.cabin=c;qDates()}})}

// ---- dates: exact dates (start + length or end) or flexible (month + length)
const UTC=(y,m,d)=>new Date(Date.UTC(y,m-1,d)),addD=(d,n)=>new Date(d.getTime()+n*864e5),isoD=d=>d.toISOString().slice(0,10),fmtD=d=>d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}),dayDiff=(a,b)=>Math.round((a-b)/864e5);
// ---- typed input: Haiku turns the text into the structured answer for the CURRENT step (strict tool, see providers/anthropic.js);
// a local parser is the fallback when the connector is off or fails. A follow-up is asked only for what is truly missing.
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const MONTH_RE='(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const SEP='(?:-|–|—|to|and|until|till|through)';
const monthNo=t=>MONTHS.indexOf(t.slice(0,3).toLowerCase())+1;
const todayU=()=>{const n=new Date();return UTC(n.getUTCFullYear(),n.getUTCMonth()+1,n.getUTCDate())};
function nextOcc(m,d,yr){let y=yr||todayU().getUTCFullYear();let t=UTC(y,m,d);if(!yr&&t<todayU())t=UTC(y+1,m,d);return t}
const monthEnd=(m,yr)=>{const f=nextOcc(m,1,yr);return addD(UTC(f.getUTCFullYear(),f.getUTCMonth()+2,1),-1)};
// result shape: {from,to,min,max} = first and last possible start day, shortest and longest trip length (null = not given)
function parseDates(text){const t=String(text).toLowerCase().replace(/,/g,' ').replace(/(\d)(st|nd|rd|th)\b/g,'$1');
 const N={from:null,to:null,min:null,max:null};
 let m=t.match(new RegExp('(\\d+)\\s*'+SEP+'\\s*(\\d+)\\s*(?:days?|nights?)'));
 if(m){N.min=Math.min(+m[1],+m[2]);N.max=Math.max(+m[1],+m[2])}
 else if((m=t.match(/(\d+)\s*(?:-\s*)?(days?|nights?)/)))N.min=N.max=+m[1];
 else if(/\b(a|one)\s+week\b/.test(t))N.min=N.max=7;else if(/\b(two|2)\s+weeks?\b|\bfortnight\b/.test(t))N.min=N.max=14;else if(/\b(three|3)\s+weeks?\b/.test(t))N.min=N.max=21;
 if(N.min&&N.min<2){N.min=N.max=null}
 if(N.max)N.max=Math.min(30,N.max);if(N.min)N.min=Math.min(30,N.min);
 const NUM={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6};
 const rel=t.match(/\b(?:in|within|during)?\s*the\s+next\s+(\d+|a|an|one|two|three|four|five|six)\s+(m[a-z]*ths?|weeks?)\b|\bnext\s+(\d+|a|an|one|two|three|four|five|six)\s+(m[a-z]*ths?|weeks?)\b|\b(?:in|within)\s+the\s+next\s+(month)\b/);
 if(rel){const n=rel[5]?1:(+(rel[1]||rel[3])||NUM[rel[1]||rel[3]]),mon=rel[5]?true:/^m/.test(rel[2]||rel[4]);const f=addD(todayU(),1),e=mon?UTC(f.getUTCFullYear(),f.getUTCMonth()+n,f.getUTCDate()):addD(f,7*n);
  N.from=f;N.to=e;if(N.to<N.from)N.to=N.from;return N} // the trip may START anywhere in the period, it may end after it
 if(/\bnext month\b/.test(t)){const n=todayU();N.from=UTC(n.getUTCFullYear(),n.getUTCMonth()+2,1);N.to=addD(UTC(n.getUTCFullYear(),n.getUTCMonth()+3,1),-(N.min||7)-1);return N}
 const yrM=t.match(/\b(20\d\d)\b/);const yr=yrM?+yrM[1]:null;
 // day range inside one month: "10 to 20 march", "march 10-20", "between 10 and 20 march"
 let rg=t.match(new RegExp('\\b(\\d{1,2})\\s*'+SEP+'\\s*(\\d{1,2})\\s+(?:of\\s+)?'+MONTH_RE+'\\b'));let mo,d1,d2;
 if(rg){d1=+rg[1];d2=+rg[2];mo=monthNo(rg[3])}else if((rg=t.match(new RegExp('\\b'+MONTH_RE+'\\s+(\\d{1,2})\\s*'+SEP+'\\s*(\\d{1,2})\\b')))){mo=monthNo(rg[1]);d1=+rg[2];d2=+rg[3]}
 if(mo&&d1>=1&&d2>d1&&d2<=31){const a=nextOcc(mo,d1,yr),b=nextOcc(mo,d2,yr);
  if(N.min&&b-a>=N.max*864e5-864e5){N.from=a;N.to=addD(b,-N.min)}      // the range is the whole trip window
  else if(N.min){N.from=a;N.to=b}                                       // the range is where the trip may start
  else{N.from=a;N.min=N.max=Math.max(2,dayDiff(b,a))}                   // no length: the range is the trip
  if(N.to&&N.to<N.from)N.to=N.from;return N}
 const re=new RegExp('(?:\\b'+MONTH_RE+'\\s+(\\d{1,2})\\b|\\b(\\d{1,2})\\s+(?:of\\s+)?'+MONTH_RE+'\\b)','g');const dates=[];
 while((m=re.exec(t))){const mm=monthNo(m[1]||m[4]),d=+(m[2]||m[3]);if(mm&&d>=1&&d<=31)dates.push({mo:mm,d,i:m.index})}
 const bare=t.match(new RegExp('\\b'+MONTH_RE+'\\b'));
 if(dates.length>=2&&!/\b(after|before)\b/.test(t)){const a=nextOcc(dates[0].mo,dates[0].d,yr);let b=nextOcc(dates[1].mo,dates[1].d,yr);if(b<a)b=nextOcc(dates[1].mo,dates[1].d,a.getUTCFullYear()+1);const n=dayDiff(b,a);if(n>=2&&n<=30){N.from=a;N.to=a;N.min=N.max=n;return N}}
 if(dates.length){const dt=dates[0];const x=nextOcc(dt.mo,dt.d,yr);
  if(/\b(after|from)\b.*\b(onwards?)\b|\bafter\b|\bonwards?\b/.test(t)){N.from=addD(x,1);N.to=monthEnd(dt.mo,yr);if(N.to<N.from)N.to=N.from;return N}
  if(/\bbefore\b|\bby\b|\buntil\b|\bend by\b/.test(t)){const L=N.max||10;N.to=addD(x,-L-1);N.from=addD(N.to,-7);if(N.from<todayU())N.from=todayU();if(N.to<N.from)N.to=N.from;return N}
  N.from=N.to=x;return N}
 if(bare){const mo2=monthNo(bare[1]);N.from=nextOcc(mo2,1,yr);N.to=monthEnd(mo2,yr);if(N.from<todayU())N.from=todayU();return N}
 return N}
let ONTEXT=null; // set while a step reads typed text itself; async, resolves true when it handled the text
let LASTQ='';let LLMERR=0,LLMLAST=null;
async function llmStep(step,text,extra){if(!api.has('llm_chat')){console.log('[planner] no llm_chat connector, using the local parser');return null}const r=await api.post('chat',{step,text,...extra});LLMLAST=r&&r.error||null;console.log('[planner] haiku',step,JSON.stringify(text),'->',JSON.stringify(r));if(r&&r.error==='no_credit'&&!LLMERR){LLMERR=1;bot('Your free credit for today is used up, so typing is paused. The buttons still work, and your credit refills tomorrow.')}else if(r&&r.error&&LLMERR!==String(r.error+r.message)){LLMERR=String(r.error+r.message);bot('The language model could not answer ('+r.error+(r.message?': '+r.message:'')+'). I will read what I can with simple rules; the buttons always work.')}return r&&!r.error&&r.result?r.result:null}
const isoP=x=>/^\d{4}-\d{2}-\d{2}$/.test(x||'')?new Date(x+'T00:00:00Z'):null;
const intP=(x,lo,hi)=>Number.isInteger(x)&&x>=lo&&x<=hi?x:null;
let PRE=null;
async function datesFromText(v){const w=bot('Reading your dates…');let N=null;PRE=null;
 const r=await llmStep('dates',v);
 if(r){const f=isoP(r.earliest_start),t=isoP(r.latest_start)||f;const mn=intP(r.min_days,2,30),mx=intP(r.max_days,2,30)||mn;PRE=r;if(f&&f>=todayU()||mn)N={from:f&&f>=todayU()?f:null,to:f&&f>=todayU()?(t&&t>=f?t:f):null,min:mn,max:mx&&mn?Math.max(mx,mn):mn}}
 if(!N||(!N.from&&!N.min)){const L=parseDates(v);if(L.from||L.min)N=L}
 if(N&&/\bnext\s+(?:\d+|a|an|one|two|three|four|five|six)?\s*(?:m[a-z]*ths?|weeks?)\b/i.test(v)){const L=parseDates(v);if(L.from&&L.to){N.from=L.from;N.to=L.to}}
 w.remove();if(!N||(!N.from&&!N.min))return false;
 const flexish=!N.from||(N.to&&N.to>N.from)||(N.max&&N.max>N.min);
 if(N.min&&N.min<FLEX_MIN&&flexish){bot(`The minimum trip length is 1 week (7 days), so ${N.min} day${N.min>1?'s':''} is too short.`);N.min=N.max=null}
 const ask=(q,list,tag,fn)=>{ONTEXT=null;PEND=null;clearChips();askText(q,list,tag,fn)};
 const fin=()=>{if(N.to&&N.to>addD(N.from,125))N.to=addD(N.from,125);if(!N.to||N.to<N.from)N.to=N.from;
  takePre();S.start=N.from;S.days=N.min;S.winW=dayDiff(N.to,N.from);S.daysMax=Math.max(N.max||N.min,N.min);S.flex=S.winW>0||S.daysMax>S.days;S.evNo=[];ONTEXT=null;PEND=null;setSend();clearChips();
  const dr=S.winW>0?`start between ${fmtD(N.from)} and ${fmtD(N.to)}`:`start ${fmtD(N.from)}`;
  bot(`Got it: ${dr}, <b>${S.days}${S.daysMax>S.days?' to '+S.daysMax:''} days</b>.`);evCheck()};
 const needDays=()=>ask('For how many days?',['5 days','7 days','10 days','12 days','14 days'],'Engine: dates were read from the typed text; the trip length is still needed.',async x=>{const q=await readDays(x);if(!q){bot('Please give a number of days, for example "10 days".');return needDays()}N.min=q[0];N.max=q[1];fin()});
 const needStart=()=>ask(`${N.min}${N.max>N.min?' to '+N.max:''} days, noted. When do you want to start? (a month or a date)`,flexMonths(new Date()).map(x=>x.label),'Engine: trip length read from the typed text; the start is still needed.',async x=>{const q=await readStart(x);if(!q){bot('I could not read a date there. Try "April 3" or just "April".');return needStart()}N.from=q.from;N.to=q.to;fin()});
 clearChips();
 if(!N.from)needStart();else if(!N.min)needDays();else fin();return true}
// everything else Haiku found in the same sentence is remembered once, so those questions are not asked again
function takePre(){const r=PRE;PRE=null;S.pre={};if(!r)return;
 if(r.culture_mix&&LAB.mix[r.culture_mix])S.pre.mix=LAB.mix[r.culture_mix];
 const st=Array.isArray(r.stay_styles)?r.stay_styles.map(x=>LAB.cat[x]).filter(Boolean):[];if(st.length)S.pre.stay=st;
 const cap={budget:70,mid:130,premium:250,luxury:null};
 if(r.max_price_per_night>0&&USD_PER[String(r.price_currency||'').toUpperCase()]){const cu=r.price_currency.toUpperCase();S.pre.price={n:toUsd(r.max_price_per_night,cu),orig:cu==='USD'?null:{n:r.max_price_per_night,cur:cu}}}
 else if(r.hotel_tier&&r.hotel_tier in cap)S.pre.price={n:cap[r.hotel_tier],tier:r.hotel_tier};
 S.cheapest=!!r.cheapest}
function priceTxt(p){return p.orig?`${money(p.orig.n,p.orig.cur)} (about $${p.n})`:'$'+p.n}
function setPrice(n,tier,orig){S.maxNight=n;S.maxOrig=orig||null;S.b=tier?[({budget:'Budget',mid:'Mid',premium:'Premium',luxury:'Luxury'})[tier]]:(n?['Budget','Mid','Premium','Luxury'].slice(0,n<=70?1:n<=130?2:n<=250?3:4):['Mixed'])}
async function readDays(x){const r=await llmStep('dates',x+' (trip length only)');if(r&&intP(r.min_days,2,30))return [r.min_days,intP(r.max_days,2,30)||r.min_days];const L=parseDates(x);if(L.min)return [L.min,L.max];const n=parseInt(x);return n>=2&&n<=30?[n,n]:null}
async function readStart(x){const r=await llmStep('dates',x+' (start date only)');const f=isoP(r&&r.earliest_start);if(f&&f>=todayU())return {from:f,to:isoP(r.latest_start)||f};const L=parseDates(x);return L.from?{from:L.from,to:L.to||L.from}:null}
function clearChips(){if(PEND&&PEND.w)PEND.w.remove();document.querySelectorAll('#log .chips').forEach(c=>c.remove());PEND=null;setSend()}
// typed answer to a chip question: Haiku picks from the offered options, local word match as fallback
async function choiceFromText(v,list,multi){const r=await llmStep('choice',v,{question:LASTQ,options:list,multi:!!multi});let ch=r&&Array.isArray(r.choices)?r.choices.filter(x=>list.includes(x)):[];
 if(!ch.length){const t=v.toLowerCase();ch=list.filter(o=>{const ol=o.toLowerCase();return t.includes(ol)||ol.split(/[^a-z]+/).some(w=>w.length>=4&&t.includes(w))});}
 return multi?ch:ch.slice(0,1)}
const BACK_TO={dates:()=>qDates(),anime:()=>{S.evNo=[];start()},origin:()=>qOrigin(),'fly from':()=>qOrigin(),traveller:()=>q5(),cabin:()=>q5(),flights:()=>flights(),'stay type':()=>q3(),stay:()=>q3(),budget:()=>qPrice(),transport:()=>q6(),culture:()=>q2()};
function backRequest(v){const t=v.toLowerCase();if(!/\b(go back|back to|change (my|the)|redo|restart|edit my|start over|wrong)\b/.test(t))return false;
 const k=Object.keys(BACK_TO).find(k=>t.includes(k));
 if(k){ONTEXT=null;bot('Sure, let us redo that step.');BACK_TO[k]();return true}
 ONTEXT=null;bot('Which step do you want to change?');chips(['Anime','Origin','Travellers','Dates','Stay type','Budget'],{next:x=>{({Anime:()=>BACK_TO.anime(),Origin:()=>qOrigin(),Travellers:()=>q5(),Dates:()=>qDates(),'Stay type':()=>q3(),Budget:()=>q4()})[x[0]]()}});return true}
function qDates(){step(2);if(S.txt&&S.txt.dates&&S.start&&S.days){delete S.txt.dates;bot(`Dates: from <b>${fmtD(S.start)}</b>${S.winW>0?' (any start up to '+fmtD(addD(S.start,S.winW))+')':''}, <b>${S.days}${S.daysMax>S.days?' to '+S.daysMax:''} days</b>.`);return evCheck()}S.winW=0;S.daysMax=null;bot('When do you want to travel?','Engine: exact dates or a flexible month. The planner always also checks 2 days before and after your start date and 2 days shorter or longer than your length, like a flight-search site.');
 chips(['I know my dates','I am flexible'],{next:x=>{if(x[0]==='I am flexible')return qFlex();
  bot('Enter your start date and either the number of days or the end date. Then press Continue.');
  const st=document.createElement('input');const en=document.createElement('input');st.type=en.type='date';st.min=isoD(todayU());st.value=isoD(addD(todayU(),14));let len=10;en.value=isoD(addD(new Date(st.value),len));
  const w=el(`<div class="card" style="display:grid;gap:8px"><label>Start date <input id="d_st" type="date" value="${st.value}"></label><label>Number of days <button class="chip" id="d_m" style="padding:4px 12px">−</button> <b id="d_n">${len}</b> <button class="chip" id="d_p" style="padding:4px 12px">+</button></label><label>or end date <input id="d_en" type="date" value="${en.value}"></label></div>`);
  const q=i=>w.querySelector(i);const sync=()=>{q('#d_n').textContent=len;q('#d_en').value=isoD(addD(new Date(q('#d_st').value),len))};
  q('#d_m').onclick=()=>{len=Math.max(2,len-1);sync()};q('#d_p').onclick=()=>{len=Math.min(30,len+1);sync()};q('#d_st').onchange=sync;
  q('#d_en').onchange=()=>{len=Math.max(2,Math.min(30,dayDiff(new Date(q('#d_en').value),new Date(q('#d_st').value))));sync()};
  PEND={sel:new Set([1]),w,anime:false,label:()=>`${fmtD(new Date(q('#d_st').value))}, ${len} days`,next:()=>{S.start=new Date(q('#d_st').value);S.days=len;S.flex=false;S.winW=0;evCheck()}};ONTEXT=datesFromText;setSend()}});ONTEXT=datesFromText}
function qFlex(){bot('Which month would you like to travel in?','Engine: with a flexible choice the flight search checks many more departure days of that month. The first month starts about 10 days from today (real date), the rest follow.');
 const FM=flexMonths(new Date());
 chips(FM.map(x=>x.label),{next:m=>{const f=FM.find(x=>x.label===m[0])||FM[0];bot('And for how many days?');
  flexDays(n=>{S.start=UTC(f.start.getUTCFullYear(),f.start.getUTCMonth()+1,f.start.getUTCDate());S.days=n;S.flex=true;S.winW=0;evCheck()})}});ONTEXT=datesFromText}
// flexible trips are at least 1 week; the length is always asked, never assumed
function flexDays(fn){askText('How long do you want to stay? A trip is at least 1 week.',FLEX_LENS,'Engine: with a flexible choice the length is asked explicitly; the minimum is 7 days, a shorter typed number is explained and asked again (Samin, 2026-12-14).',async x=>{
  const n=await readFlexDays(x);if(n==null){bot('Please give a number of days or weeks, at least 7, for example "10 days" or "2 weeks".');return flexDays(fn)}
  if(n<FLEX_MIN){bot(`The minimum trip length is 1 week (7 days), so ${n} day${n>1?'s':''} is too short. How many days would you like, 7 or more?`);return flexDays(fn)}
  fn(n)})}
async function readFlexDays(x){const m=flexLenFrom(x);if(m!=null)return m;const q=await readDays(x);return q?q[0]:null}
// ---- flights: up to 5 best combinations from start-2..start+2 outbound and length-2..length+2 return
async function flights(){step(3);S.txt={};S.cabinShown=null;
 if((S.cabin||[]).length===1&&S.cabin[0]==='Business / First'){S.cabinShown=['Economy','Premium economy'];bot('I found no <b>Business / First</b> fares for these dates, so I am showing <b>Economy and Premium economy</b> instead.','Mock-up simulation of the rule: when nothing is found in a chosen class, say so and show the other classes. The real planner does this from the live flight search result.')}
const o=[];const base=S.start,L=S.days;const span=S.flex?14:2;const WIN=S.winW>0||S.daysMax>L;
 if(WIN){const W=S.winW||0,st=Math.max(1,Math.ceil(W/6));for(let k=0;k<=W;k+=st)o.push(k);if(!o.includes(W))o.push(W)}else for(let k=-span;k<=span;k+=(S.flex?3:1))o.push(k);
 const dls=WIN?Array.from({length:Math.min(6,(S.daysMax||L)-L+1)},(_,i)=>i):[-2,-1,0,1,2];
 const combos=[];o.forEach(k=>{dls.forEach(dl=>{if(L+dl>=2)combos.push({k,len:L+dl,out:addD(base,k),back:addD(base,k+L+dl)})})});
 bot(`Best flights for you:`,`Engine: checked ${o.length} departure days x 5 return lengths = ${combos.length} combinations for ${S.pax||1} traveller(s) in ${S.cabinShown?S.cabinShown.join(" / "):(S.cabin||["Economy"]).join(" / ")}, ranked by price and flight time together. Mock-up: real date combinations, but no fares or flight times because no flight API is connected yet; the airports are examples. The plan starts in the arrival airport city and ends in the departure airport city.`);
 const GK=Object.keys(GATE).filter(k=>gateCid(GATE[k]));
 let pick=[],fares=[];let pricedN=0;
 const evenly=(arr,n)=>arr.length<=n?arr.slice():Array.from({length:n},(_,i)=>arr[Math.round(i*(arr.length-1)/(n-1))]);
 if(api.has('flights')&&iataOf(S.origin)&&GK.length){ // cheapest cached fares over the whole window (grouped_prices per month), best prices first
  const W=S.winW||0,Lmax=Math.max(S.daysMax||L,L),wide=W>0||Lmax>L;
  const from=wide?S.start:addD(S.start,-2),to=wide?addD(S.start,W):addD(S.start,2),dmin=wide?L:Math.max(2,L-2),dmax=wide?Lmax:L+2;
  const gates=GK.slice(0,2);
  const r=await api.post('flights',{origin:iataOf(S.origin),window:{from:isoD(from),to:isoD(to),min_days:dmin,max_days:dmax},destinations:gates.map(g=>GCODE[g]||'tokyo'),adults:S.pax||1,currency:'USD'});
  console.log('[planner] flights window',isoD(from),isoD(to),dmin+'-'+dmax+'d ->',r&&r.offers?r.offers.length+' priced offers, coverage '+JSON.stringify(r.coverage):JSON.stringify(r));
  (r&&r.offers||[]).slice(0,5).forEach(o=>{const g=gates.find(x=>(GCODE[x]||'tokyo')===o.destination)||gates[0];const out=new Date(o.depart+'T00:00:00Z'),back=new Date(o.return+'T00:00:00Z');
   pick.push({out,back,len:o.days,gin:g,gout:g});fares.push(o)});
  pricedN=pick.length;
 }
 if(pick.length<5){ // fill with unpriced real date combinations, listed BELOW the priced ones
  const have=new Set(pick.map(c=>isoD(c.out)+isoD(c.back)));
  const want=(S.flex||WIN)?evenly(combos,8):[combos.find(c=>c.k===0&&c.len===L),combos.find(c=>c.k===-1&&c.len===L),combos.find(c=>c.k===1&&c.len===L),combos.find(c=>c.k===0&&c.len===L-1),combos.find(c=>c.k===2&&c.len===L+1)];
  want.filter(Boolean).forEach(c=>{if(pick.length<5&&!have.has(isoD(c.out)+isoD(c.back))){pick.push({...c,gin:GK[0],gout:GK[0]});fares.push(null)}});
 }
 const labels=pick.map((c,i)=>{const f=fares[i];const route=c.gin===c.gout?`${GATE[c.gin].n} (${GATE[c.gin].c}) both ways`:`Arrive ${GATE[c.gin].n} (${GATE[c.gin].c}) · Return from ${GATE[c.gout].n} (${GATE[c.gout].c})`;
  const price=f&&f.price!=null?` · cached ≈ $${Math.round(f.price)} (may be old)${f.transfers!=null?' · '+(f.transfers?f.transfers+' stop'+(f.transfers>1?'s':''):'direct'):''}`:' · no cached fare, check the site';
  return `Depart ${fmtD(c.out)} → Return ${fmtD(c.back)} · ${c.len} days · ${route}${price}`});
 bot(pricedN?`I found cached fares for <b>${pricedN}</b> option${pricedN>1?'s':''}, cheapest first. <b>These prices are cached from past Aviasales searches (per adult) and can be out of date: the live price on the site is often higher.</b> Use them only to compare dates, and check the real price with the platform button. The exact price is confirmed on the booking site at payment. Tap an option to select it, check it on the platform button, then press Continue.`:'I could not find cached fares for these dates (fares are cached from recent Aviasales searches, so some dates have none). Here are real date options without a price: select one and check the price on the platform button.');
 // select, review on the platform, then Continue: nothing is final until the visitor presses Continue
 let sel=-1;const grid=el('','chips cards');const panel=el('','m');panel.style.display='none';
 const cont=document.createElement('button');cont.className='go';cont.textContent='Continue with this flight';cont.disabled=true;cont.style.opacity='.5';log.appendChild(cont);
 const extra=chips2(['I already have tickets / one-way / already in Japan','Change my dates'],x=>{clean();user(x);if(x==='Change my dates'){S.evNo=[];qDates();return}askHave()});
 const clean=()=>{grid.remove();panel.remove();cont.remove();extra.remove()};
 const linkCache={};
 // Trip.com flights link in the official partner format (generated in the Trip.com partner tool):
 //   /flights/<Origin>-to-<Dest>/tickets-<ORI>-<DES>?flighttype=S&dcity=&acity=&Allianceid=&SID=&trip_sub1=&trip_sub3=<flights code>
 // CONFIRMED: path, dcity, acity, Allianceid, SID, trip_sub1, trip_sub3. NOT CONFIRMED (best guess, ignored by Trip.com if wrong): flighttype=RT, ddate, rdate, triptype, class, quantity, childqty.
 const TRIP_AFF={Allianceid:'7977215',SID:'301114528'},TRIP_FLIGHT_CODE='D22081866',TRIP_CLASS={'Economy':'y','Premium economy':'s','Business / First':'c'};
 const CITYNAME=Object.fromEntries(Object.entries(IATA).map(([n,c])=>[c,n.replace(/\b\w/g,x=>x.toUpperCase()).replace(/\s+/g,'-')]));
 const DESTCODE={Tokyo:['TYO','Tokyo'],Osaka:['OSA','Osaka'],Nagoya:['NGO','Nagoya'],Fukuoka:['FUK','Fukuoka']};
 function tripFlight(c){const o=iataOf(S.origin);if(!o||!c)return null;const [dc,dn]=DESTCODE[c.gin]||DESTCODE.Tokyo;const on=CITYNAME[o]||o;
  const q=new URLSearchParams({flighttype:'RT',dcity:o,acity:dc,ddate:isoD(c.out),rdate:isoD(c.back),triptype:'rt',class:TRIP_CLASS[(S.cabin||[])[0]]||'y',quantity:String(S.nAd||S.pax||1),childqty:String(S.nCh||0),...TRIP_AFF,trip_sub1:'',trip_sub3:TRIP_FLIGHT_CODE});
  return {platform:'Trip.com',url:`https://www.trip.com/flights/${on}-to-${dn}/tickets-${o}-${dc}?`+q}}
 // Expedia flights link through the Expedia Travel Creator affiliate wrapper (format copied from the link builder's example).
 // CONFIRMED from the example: wrapper (siteid, landingPage, camref, creativeref, adref), expedia.co.uk Flights-Search, leg1 syntax, TANYT, d1=YYYY-M-D, dd/mm/yyyy dates, cabinclass:economy, passengers=adults:N,infantinlap:N.
 // GUESSED (round trip is not in the example): trip=roundtrip, leg2, toDate, d2, fromType/toType:METROCODE for city codes, cabin words premiumeconomy/business/first, no children (Expedia needs their ages).
 const EXPEDIA_AFF={camref:'1100l5HYBM',creativeref:'1011l87747',adref:'PZUrfV3p0c'},EXP_CABIN={'Economy':'economy','Premium economy':'premiumeconomy','Business / First':'business'};
 function expediaFlight(c){const o=iataOf(S.origin);if(!o||!c)return null;const [dc,dn]=DESTCODE[c.gin]||DESTCODE.Tokyo;const on=(CITYNAME[o]||o).replace(/-/g,' ');
  const dmy=d=>isoD(d).split('-').reverse().join('/'),ymd=d=>{const [y,m,dd]=isoD(d).split('-');return `${+y}-${+m}-${+dd}`};
  const val=v=>encodeURIComponent(v).replace(/%3A/g,':').replace(/%2C/g,',').replace(/%2F/g,'/'); // same escaping as the example: inside the landing page only spaces are escaped; brackets are escaped once, by the outer encoding
  const leg=(f,fc,t,tc,d)=>`from:${f} (${fc}),to:${t} (${tc}),departure:${dmy(d)}TANYT,fromType:METROCODE,toType:METROCODE`;
  const prm={'flight-type':'on',mode:'search',trip:'roundtrip',leg1:leg(on,o,dn,dc,c.out),leg2:leg(dn,dc,on,o,c.back),options:'cabinclass:'+(EXP_CABIN[(S.cabin||[])[0]]||'economy'),fromDate:dmy(c.out),toDate:dmy(c.back),d1:ymd(c.out),d2:ymd(c.back),passengers:`adults:${S.nAd||S.pax||1},infantinlap:N`};
  const landing='https://www.expedia.co.uk/Flights-Search?'+Object.entries(prm).map(([k,v])=>k+'='+val(v)).join('&');
  return {platform:'Expedia',url:'https://expedia.com/affiliate?siteid=1&landingPage='+encodeURIComponent(landing).replace(/\(/g,'%28').replace(/\)/g,'%29')+'&camref='+EXPEDIA_AFF.camref+'&creativeref='+EXPEDIA_AFF.creativeref+'&adref='+EXPEDIA_AFF.adref}}
 async function linksFor(i){const base=await linksFor0(i);return [...(base||[]),tripFlight(pick[i]),expediaFlight(pick[i])].filter(Boolean)}
 async function linksFor0(i){const f=fares[i];if(f&&(f.links||f.link))return f.links||[{platform:'Aviasales',url:f.link}];
  if(linkCache[i])return linkCache[i]; // no cached fare: still build the search link (with our marker) on the server
  const c=pick[i];const r=api.has('flights')&&iataOf(S.origin)?await api.post('flights',{origin:iataOf(S.origin),pairs:[{depart:isoD(c.out),return:isoD(c.back),destination:GCODE[c.gin]||'tokyo'}],adults:S.pax||1,currency:'USD'}):null;
  const o=r&&r.offers&&r.offers[0];return linkCache[i]=o?(o.links||[{platform:'Aviasales',url:o.link}]):[]}
 labels.forEach((lb,i)=>{const b=document.createElement('button');b.className='chip';b.textContent=lb;b.onclick=async()=>{sel=i;[...grid.children].forEach((c,j)=>c.classList.toggle('on',j===i));
   panel.style.display='';panel.innerHTML=`<b>Selected:</b> ${lb}<br><span class="fine">Preparing the booking links…</span>`;cont.disabled=false;cont.style.opacity='1';
   panel.scrollIntoView({block:'nearest'});
   const links=await linksFor(i);if(sel!==i)return;
   panel.innerHTML=`<b>Selected:</b> ${lb}${flightButtons(links)}<br><span class="fine">You can pick another option. It becomes final only when you press Continue.</span>`;
   liveBox(i);
   cont.scrollIntoView({block:'nearest'})};grid.appendChild(b)});
 // live prices and times (Sky Scrapper): only on request, one search per option, answers are cached on disk, the number of checks is capped
 const liveRes={};const hm=t=>String(t||'').slice(11,16),hrs=t=>+String(t).slice(11,13)+(+String(t).slice(14,16))/60,dOf=t=>UTC(+t.slice(0,4),+t.slice(5,7),+t.slice(8,10));
 const stopTx=n=>n==null?'':n?`${n} stop${n>1?'s':''}`:'direct';
 const legTx=(t,l)=>l?`${t}: <b>${fmtD(dOf(l.departAt))} ${hm(l.departAt)}</b> ${l.from} → <b>${fmtD(dOf(l.arriveAt))} ${hm(l.arriveAt)}</b> ${l.to} (local times) · ${stopTx(l.stops)}${l.durationMin?' · '+Math.floor(l.durationMin/60)+' h '+l.durationMin%60+' min':''}${l.airline?' · '+l.airline:''}`:'';
 function liveHtml(r){const q=r&&r.quota?` Live checks used ${r.quota.label||''}: ${r.quota.used} of ${r.quota.cap}.`:'';
  if(!r||r.error)return `<b>The live check failed.</b> <span class="fine">Reason: ${r&&r.message?r.message:(r&&r.error)||'no answer from the planner server (is the server window still open?)'}.</span> The cached fares above still apply.`;
  const when=r.cachedAt||r.checked_at,ts=when?new Date(when).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
  if(r.state==='capped'||r.capped)return `<b>Live checks are used up</b>${q} Showing the cached Aviasales fares (may be old).`;
  if(r.state==='loading')return `<b>Sky Scrapper had not finished collecting flights and found none yet.</b> Waiting a few minutes before pressing again helps (it uses up to 2 more checks).${q}`;
  if(r.state==='unknown_airport')return `<b>Sky Scrapper did not recognise one of the airports.</b>${q}`;
  const o=r.offers&&r.offers[0];if(!o||!o.out)return `<b>No live flights found</b> for these exact dates and ${r.passengers||1} traveller(s) in ${r.cabin||'economy'}. Try another option, or check the Aviasales button.${q}`;
  const n=r.passengers||1,tot=Math.round(o.price),pi=r.priceIs||'total',fm=x=>'$'+Math.round(x).toLocaleString('en-US');
  const priceTx=n<2?fm(tot):pi==='total'?`${fm(tot)} for ${n} travellers in total (about ${fm(tot/n)} each)`:pi==='per_person'?`${fm(tot)} per traveller (${fm(tot*n)} for ${n})`:`${fm(tot)} (search made for ${n} travellers; check on the booking site whether this is per person or in total)`;
  return `<b>Live price: ${priceTx}</b> · ${r.places?r.places.from+' ⇄ '+r.places.to:''} · ${r.cabin||'economy'}${r.source?' · '+r.source:''}<br>${legTx('Going',o.out)}<br>${o.back?legTx('Return',o.back):'<i>Return flight details were not loaded.</i>'}<br><span class="fine">Checked ${ts}${r.fromCache?' (saved answer, no new check used)':''}.${r.incomplete?' <b>Partial result</b>: the search had not finished, so a cheaper flight may exist.':''}${q} Aviasales usually shows a similar total (in a real test it was within about 2%), but it uses other sources and updates at other times. Confirm the final price on the booking site.</span>`}
 function liveBox(i){if(!api.has('flights_live')||!iataOf(S.origin))return;const box=el('','');box.style.marginTop='8px';panel.appendChild(box);
  const show=()=>{const r0=liveRes[i],done=r0&&r0.state==='ok';box.innerHTML=(r0?liveHtml(r0)+'<br>':'')+(done?'':`<button class="go ghost">${r0?'Try the live check again':'Check live price and flight times'} (uses 1 live check)</button>`);const bt=box.querySelector('button');if(bt)bt.onclick=async()=>{bt.disabled=true;bt.textContent='Checking live, this can take up to 15 seconds…';const c=pick[i];
    const r=await api.post('flights-live',{origin:iataOf(S.origin),destination:GCODE[c.gin]||'tokyo',depart:isoD(c.out),return:isoD(c.back),adults:S.pax||1,cabin:(S.cabinShown||S.cabin||['Economy'])[0],currency:'USD'});
    if(sel!==i)return;liveRes[i]=r;show()}};show()}
 cont.onclick=()=>{if(sel<0)return;const i=sel;clean();user(labels[i]);
  S.fareLinks=null;const off=arrOff();S.flyOut=pick[i].out;S.flyBack=pick[i].back;S.arrH=null;S.depH=null;S.start=addD(pick[i].out,off);S.days=Math.max(2,pick[i].len-off);S.N=S.days;S.gin=pick[i].gin;S.gout=pick[i].gout;S.m=S.start.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
  const lv=liveRes[i]&&liveRes[i].offers&&liveRes[i].offers[0];
  if(lv&&lv.out&&lv.back&&lv.out.arriveAt&&lv.back.departAt){timesForm({arrDate:isoD(dOf(lv.out.arriveAt)),arrTime:hm(lv.out.arriveAt),depDate:isoD(dOf(lv.back.departAt)),depTime:hm(lv.back.departAt)},'live');return}
  bot(`Good: your flight leaves on <b>${fmtD(pick[i].out)}</b>${off?`. Long flights from ${S.origin} normally land the next day, so I start your stay on <b>${fmtD(S.start)}</b>`:''}. Your return flight leaves Japan on <b>${fmtD(pick[i].back)}</b>. That gives <b>${S.days} days</b> in Japan, and the plan is built between your arrival and that flight.`,'Engine: cached fares carry no flight times, so the arrival day is estimated from the distance (long-haul routes land the next day). The visitor can type the real times next (Samin, 2026-12-11).');timesForm({arrDate:isoD(S.start),arrTime:'',depDate:isoD(S.flyBack),depTime:''},'estimate')};
 // Flight times are required: the confirmed arrival into Japan and departure from Japan are the source of truth for the plan
 // (the visitor may book a different flight than the one shown). Prefilled from the live search when it has them, else typed or entered by hand.
 function timesForm(pre,source){ONTEXT=null;
  const note=source==='live'?'I read these from the live flight search. Check them against your ticket, change them if they are wrong, then confirm.':'I have no flight times for this route, so please fill them in from your ticket (or from the flight you will book). You can also just type them, for example "I land in Japan 18:10 on 9 Feb and fly back 9:05 on 23 Feb".';
  bot(`Please confirm your flight times in Japan. They are required, because the first day starts after you land and the last day ends before you must be at the airport. If you book a different flight on the booking site, enter its times. ${note}`,'Engine: arrival date and time into Japan and departure date and time from Japan are mandatory; the confirmed values (not the example flight) set the plan start day, first-day start hour, number of days and the last-day airport time.');
  const inp=(id,type,v,l)=>`<label style="display:flex;flex-direction:column;gap:2px;font-size:13px">${l}<input id="${id}" ${type==='time'?'type="text" inputmode="numeric" placeholder="HH:MM (24h)" maxlength="5" autocomplete="off" style="width:130px;':'type="'+type+'" style="'}padding:8px;border-radius:8px;border:1px solid var(--bd,#556);background:transparent;color:inherit" value="${v||''}"></label>`;
  const w=el(`<div style="font-weight:600;margin-bottom:4px">Arrival in Japan</div><div style="display:flex;gap:10px;flex-wrap:wrap">${inp('ft_ad','date',pre.arrDate,'Date')}${inp('ft_at','time',pre.arrTime,'Landing time (24-hour)')}</div><div style="font-weight:600;margin:10px 0 4px">Departure from Japan</div><div style="display:flex;gap:10px;flex-wrap:wrap">${inp('ft_dd','date',pre.depDate,'Date')}${inp('ft_dt','time',pre.depTime,'Take-off time (24-hour)')}</div><button class="go" id="ft_ok" style="margin-top:10px">These are my flight times</button><div id="ft_err" class="fine" style="margin-top:6px"></div>`,'card');
  const g=id=>w.querySelector('#'+id);const vals=()=>({arrDate:g('ft_ad').value,arrTime:normalizeTime(g('ft_at').value)||'',depDate:g('ft_dd').value,depTime:normalizeTime(g('ft_dt').value)||''});
  const refresh=()=>{const c=checkFlightTimes(vals());g('ft_ok').disabled=!c.ok;g('ft_err').textContent=c.ok?`${c.days} days in Japan.`:c.error};
  w.querySelectorAll('input').forEach(i=>i.oninput=()=>{if(i.id==='ft_at'||i.id==='ft_dt'){const m=maskTime(i.value);if(m!==i.value)i.value=m}refresh()});w.querySelectorAll('#ft_at,#ft_dt').forEach(i=>i.onblur=()=>{const n=normalizeTime(i.value);if(n)i.value=n;refresh()});refresh();
  ONTEXT=async v=>{const r=await llmStep('flighttimes',v,{around:isoD(S.start)});
   if(r&&r.answer&&!r.arrival_date&&!r.arrival_time&&!r.departure_date&&!r.departure_time){bot(r.answer);return true}
   let ft=r?readFlightTimes(r,{today:todayU(),text:v}):null;
   if(!ft||(!ft.arrival.date&&!ft.arrival.time&&!ft.departure.date&&!ft.departure.time)){ // plain-rule fallback
    const M={jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11},tx=String(v).toLowerCase();
    const tm=[...tx.matchAll(/\b(\d{1,2})[:.h](\d{2})\s*(am|pm)?|\b(\d{1,2})\s*(am|pm)\b/g)].map(m=>{let h=m[1]!=null?+m[1]:+m[4];const mi=m[2]?+m[2]:0,ap=m[3]||m[5];if(ap==='pm'&&h<12)h+=12;if(ap==='am'&&h===12)h=0;return String(h).padStart(2,'0')+':'+String(mi).padStart(2,'0')});
    const dm=[...tx.matchAll(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(\d{1,2})\b/g)].map(m=>{const d=+(m[1]||m[4]),mo=M[m[2]||m[3]];let y=S.start.getUTCFullYear();let dt=UTC(y,mo+1,d);if(dayDiff(dt,S.start)<-3)dt=UTC(y+1,mo+1,d);return isoD(dt)});
    if(!tm.length&&!dm.length){if(r&&r.answer){bot(r.answer);return true}await freeChat(v);return true}
    ft={arrival:{date:dm[0]||null,time:tm[0]||null},departure:{date:dm[1]||null,time:tm[1]||null},answer:null}}
   if(ft.arrival.date)g('ft_ad').value=ft.arrival.date;if(ft.arrival.time)g('ft_at').value=normalizeTime(ft.arrival.time)||'';if(ft.departure.date)g('ft_dd').value=ft.departure.date;if(ft.departure.time)g('ft_dt').value=normalizeTime(ft.departure.time)||'';refresh();
   const c=checkFlightTimes(vals());bot((ft.answer?ft.answer+' ':'')+(c.ok?'I filled in your times. Check them, then press "These are my flight times".':'I filled in what I could read. Please complete the empty boxes: '+c.error));return true};
  g('ft_ok').onclick=()=>{const c=checkFlightTimes(vals());if(!c.ok){g('ft_err').textContent=c.error;return}
   const v=vals();w.remove();ONTEXT=null;user(`Land ${v.arrDate} ${v.arrTime} · leave ${v.depDate} ${v.depTime}`);
   S.start=UTC(+v.arrDate.slice(0,4),+v.arrDate.slice(5,7),+v.arrDate.slice(8,10));S.flyBack=UTC(+v.depDate.slice(0,4),+v.depDate.slice(5,7),+v.depDate.slice(8,10));S.arrH=c.arrH;S.depH=c.depH;S.days=c.days;S.N=c.days;S.winW=0;S.m=S.start.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
   bot(`Confirmed: you land in Japan on <b>${fmtD(S.start)} at ${v.arrTime}</b> and leave on <b>${fmtD(S.flyBack)} at ${v.depTime}</b>. That is <b>${S.days} days</b>. The first day starts after you land and the last day ends before you must be at the airport.`);events()}}
 function askHave(){askText('No problem. Type your arrival date and how many days you stay (for example "Apr 3, 10 days"), or just the number of days.',['10 days','8 days','12 days'],'Haiku reads typed dates into arrive, depart and days; the mock-up only reads the number.',t=>{S.gin=S.gout=null;const n=parseInt((String(t).match(/(\d+)\s*(days|day|nights)/i)||String(t).match(/(\d+)\s*$/)||[])[1]);S.days=n||S.days;S.N=S.days;S.m=S.start.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});bot(`Got it: <b>${S.days} days</b>.`);events()})
 }
}
// ---- events: anime events from the data bank within 15 days of the trip
function eventsNear(IN){const ids=chosenIds();if(!ids.length)return [];const s0=S.start,W=(!IN&&S.winW>0)?S.winW:0,e0=addD(S.start,S.days+W);const out=[];
 EVENTS.filter(e=>e[2].some(a=>ids.includes(a))).forEach(e=>{const y0=+e[4].slice(0,4);let best=null;
  (e[3]==='annual'?[-1,0,1,2]:[0]).forEach(dy=>{const st=UTC(y0+dy+(e[3]==='annual'?(s0.getUTCFullYear()-y0-0):0)-(e[3]==='annual'?dy:0)+(e[3]==='annual'?dy:0),+e[4].slice(5,7),+e[4].slice(8,10));
   let en=UTC(+e[5].slice(0,4)+(st.getUTCFullYear()-y0),+e[5].slice(5,7),+e[5].slice(8,10));if(en<st)en=UTC(en.getUTCFullYear()+1,en.getUTCMonth()+1,en.getUTCDate());
   const mid0=addD(st,Math.floor(dayDiff(en,st)/2));const inside=dayDiff(en,s0)>=0&&dayDiff(e0,st)>=0;const lo=dayDiff(st,s0)>0?st:s0,hi=dayDiff(en,e0)<0?en:e0;const mid=inside?(dayDiff(mid0,lo)<0?lo:dayDiff(hi,mid0)<0?hi:mid0):mid0;const dist=inside?0:Math.min(Math.abs(dayDiff(mid0,s0)),Math.abs(dayDiff(mid0,e0)));if(!best||dist<best.dist)best={st,en,dist,mid,lo,hi,win:W>0&&inside}});
  if(best&&(IN?best.dist===0&&!(S.evJoinNo||[]).includes(e[0]):((best.dist>0&&best.dist<=15)||best.win)&&!(S.evNo||[]).includes(e[0])))out.push({e,...best})});
 return out.sort((a,b)=>a.dist-b.dist).slice(0,2)}
const fmtDY=d=>d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});const evRange=x=>fmtEventRange(x.st,x.en,fmtD,fmtDY);
const startsToCatch=x=>startsToCatchEv(x,{s0:S.start,W:S.winW,L:S.days});
function evCheck(){ONTEXT=null;const ev=eventsNear();if(!ev.length){flights();return}
 const inWin=ev.find(x=>x.win&&startsToCatch(x).length);
 if(inWin){const x=inWin,L=S.days,opts=startsToCatch(x);
  bot(`<b>${x.e[1]}</b> runs ${evRange(x)}, inside the dates you gave. Do you want me to plan your trip so you catch it? Pick a start date that includes it.`,'Engine: when the traveller gives a month or a range, events of the chosen anime inside that window are found first; the offered start dates make the trip cover the event (fully when the trip is long enough, else partly).');
  const lab=opts.map(d=>`Start ${fmtD(d)} → back ${fmtD(addD(d,L-1))}`);
  chips([...lab,'No, any time in my dates'],{next:c=>{const i=lab.indexOf(c[0]);if(i>=0){S.start=opts[i];S.winW=0;S.flex=false;S.daysMax=S.days;S.evNo=[];flights()}else{S.evNo=(S.evNo||[]).concat(ev.map(y=>y.e[0]));flights()}}});return}
 bot(ev.map(x=>`<b>${x.e[1]}</b> runs ${evRange(x)}, it is ${x.dist} day${x.dist>1?'s':''} from your trip. Would you like to change your dates so you can be there?`).join('<br>'),'Engine: for each event of your anime, the middle day of the event is compared with the start and the end of your trip. If it is outside the trip but within 15 days of either end, the planner offers to change the dates, before any ticket is chosen (Samin, 2026-12-06).');
 chips(['Yes, change my dates','No, keep my dates'],{next:c=>{if(c[0].startsWith('Yes')){qDates()}else{S.evNo=(S.evNo||[]).concat(ev.map(x=>x.e[0]));flights()}}})}
function events(){S.evGo=[];const ins=eventsNear(true).slice(0,2);if(!ins.length){q2();return}
 const e=ins[0];S.evJoinNo=S.evJoinNo||[];
 bot(`<b>${e.e[1]}</b> takes place in ${e.e[6]}, ${evRange(e)}, and overlaps your trip. Would you like to join it? If yes, I give that day to the event.`,'Engine: any event whose days overlap the trip (even one day at the start or end) is offered with its city. If the traveller says yes, one day of the plan is given to the event (a day inside the overlap, preferring an ordinary day near the middle of the overlap over an arrival or transfer day).');
 chips(['Yes, join the event','No, skip it'],{next:c=>{if(c[0].startsWith('Yes'))S.evGo.push({...e,dayN:dayDiff(e.mid,S.start)+1,nLo:dayDiff(e.lo,S.start)+1,nHi:dayDiff(e.hi,S.start)+1});else S.evJoinNo.push(e.e[0]);S.evStay=null;q2()}})}
function q2(){if(S.pre&&S.pre.mix){S.mix=S.pre.mix;delete S.pre.mix;bot(`I noted: <b>${S.mix}</b>.`);return q3()}step(4);bot('Now your stay. Only anime places, or some traditional Japan too (temples, onsen, food)?','Engine: sets <code>culture_mix</code>, which changes the interest weights used to score areas and the share of non-anime days.');
 chips(['Anime only','Mostly anime + some traditional','Equal mix'],{next:s=>{S.mix=s[0];q3()}})}
function q3(){if(S.pre&&S.pre.stay){S.stay=S.pre.stay;delete S.pre.stay;bot(`I noted your stay style: <b>${S.stay.join(', ')}</b>.`);return qPrice()}step(5);bot('What kind of stay do you like? Pick any (or "Surprise me").','Engine: six hotel categories from the data bank, multi-select. Becomes the hotel filter. Asked last, after dates and travellers are known.');
 chips(['Anime Pilgrimage','Manga Sleepover','Otaku Districts','Capsule / Cyberpunk','Character Themed','Traditional Ryokan','Surprise me'],{multi:true,next:s=>{S.stay=s;qPrice()}})}
function q4(){step(5);bot('And your budget per night, per room?','Engine. Budget uses the 4 price bands, never made-up prices.');
 chips(['Budget','Mid','Premium','Luxury','Mixed'],{multi:true,cta:'Continue',next:b=>{S.b=b;qPrice()}})}
function qPrice(){if(S.pre&&S.pre.price){const p=S.pre.price;delete S.pre.price;setPrice(p.n,p.tier,p.orig);bot(p.tier?`I noted: <b>${p.tier}</b> hotels${p.n?', up to about '+priceTxt(p)+' per night':''}.`:`I noted: up to <b>${priceTxt(p)}</b> per night.`);return q6()}askText('And the most you want to pay per night for a room, ? Type a number (for example 120; I read it as US dollars unless you add £, € or ¥) or pick one. I will keep only stays whose average price per night for your dates fits. Exact prices are always confirmed on the booking site.',['Up to $60','Up to $100','Up to $150','Up to $250','No limit'],'Engine: the maximum price per night is used to filter hotels with the live Agoda price for the stay dates. Hotels with no live price are kept but marked "price not available".',x=>{const mf=moneyFrom(x);
 if(mf&&!mf.cur){askText(`Which currency is <b>${mf.n}</b> a night?`,['US dollars','British pounds','Euros','Japanese yen'],'Engine: a number without a currency is never assumed to be dollars; the planner asks.',async y=>{const code=(String(y).trim().match(/^[A-Za-z]{3}$/)||[''])[0].toUpperCase();const m2=moneyFrom('1 '+y);const cu=m2&&m2.cur||(USD_PER[code]?code:null);
   if(!cu){const r=await llmStep('revise','the price is '+mf.n+' per night, currency: '+y,{where:'Budget',question:'currency',brief:{pending_price:mf.n}});const rv=r?readRevision(r,{today:todayU(),iataOf,parseDates,text:'the price is '+mf.n+' per night, currency: '+y}):null;if(rv&&rv.changes.price){setPrice(rv.changes.price.n,null,rv.changes.price.orig);bot(`Noted: up to <b>${priceTxt(rv.changes.price)}</b> a night.`);return q6()}bot('I could not tell the currency. Type a 3-letter code such as USD, EUR, GBP or JPY.');return qPrice()}
   const u=toUsd(mf.n,cu);setPrice(u,null,cu==='USD'?null:{n:mf.n,cur:cu});bot(`Noted: up to <b>${cu==='USD'?'$'+u:money(mf.n,cu)+' (about $'+u+')'}</b> a night. I compare hotel prices in US dollars with an approximate rate.`);q6()});return}
 const n=mf?toUsd(mf.n,mf.cur):0;if(!(n>0)&&!/no limit|unlimited|any|skip/i.test(x)){bot('I did not catch a price. Type a number, for example 120 (and the currency if it is not US dollars), or pick one.');return qPrice()}
 const nl=/no limit|unlimited|any/i.test(x)||!(n>0);setPrice(nl?null:n,null,!nl&&mf.cur!=='USD'?mf:null);if(!nl&&mf.cur!=='USD')bot(`Noted: up to <b>${money(mf.n,mf.cur)}</b> a night, about <b>$${n}</b>. I compare hotel prices in US dollars with an approximate rate.`);q6()})}
function q6(){step(6);bot('Optional: how do you want to get around outside the cities?','Engine. Transport decides how non-urban days are written (car, taxi, or a warning).');
 chips(['Rail and metro only','I will rent a car','Mix, you decide','Skip'],{next:s=>{S.tr=s[0];spareStep()}})}
let FULLMODE=false;
function spareStep(){FULLMODE=true;const nat=build(0).days.length;FULLMODE=false;S.nat=nat;const N=total();
 if(N<=nat){sketches();return}
 bot('Would you like the easier days at the <b>start</b> of the trip, at the <b>end</b>, or <b>balanced</b> through it? I will arrange the free time for you.','Engine (no AI): the plan was built first and needs fewer days than your flights give; the spare days are placed where you choose. No announcement needed (Samin, 2026-12-05).');
 chips(['Lighter start: rest after the flight and beat jet lag','Lighter end: buffer for shopping, souvenirs and the flight home','Balanced: a lighter day after each move'],{next:x=>{S.spare=x[0].startsWith('Lighter start')?'start':x[0].startsWith('Lighter end')?'end':'spread';sketches()}})}
// ===== Mock-up engine: uses real records from data/index.json (all 25 anime, 245 places, 75 areas). Rail times are rough guesses. =====
const DB=buildDB(index);
const ALABEL={};DB.A.forEach(a=>ALABEL[a[1]]=a[0]);
const PLALL=DB.P.map(p=>({id:p[0],n:p[1],m:p[2],pf:p[3],cid:p[4],t:p[5],i:p[6],a:p[7],la:p[8],lo:p[9]}));
const PL=PLALL.filter(p=>p.cid&&DB.C[p.cid]&&DB.C[p.cid].h.length); // Samin: an area with no hotel data is not offered at all
const CAT={'Anime Pilgrimage':'anime-pilgrimage','Manga Sleepover':'manga-sleepover','Otaku Districts':'otaku-districts','Capsule / Cyberpunk':'capsule-cyberpunk','Character Themed':'character-themed','Traditional Ryokan':'ryokan'};
const km=(a,b,c,d)=>{const r=Math.PI/180,x=(c-a)*r,y=(d-b)*r*Math.cos((a+c)/2*r);return 6371*Math.sqrt(x*x+y*y)};
const GATE={Tokyo:{n:'Tokyo',c:'HND / NRT',la:35.68,lo:139.76},Osaka:{n:'Osaka',c:'KIX',la:34.69,lo:135.50},Nagoya:{n:'Nagoya',c:'NGO',la:35.17,lo:136.91},Fukuoka:{n:'Fukuoka',c:'FUK',la:33.59,lo:130.40}};
const GATE_R=30; // km: the first and last stay must be within this distance of the arrival and departure airport city
const gateCid=g=>{let best=null,bd=1e9;[...new Set(PL.map(p=>p.cid))].forEach(cid=>{const c=DB.C[cid];if(!c||!c.h.length)return;const d=km(g.la,g.lo,c.la,c.lo);if(d<bd){bd=d;best=cid}});return bd<=GATE_R?best:null};
const rail=k=>Math.max(0.5,Math.round((0.6+k/170)*2)/2);
const TRAD=p=>p.i.some(x=>['trad','onse','natu','food','muse'].includes(x));
function chosenIds(){return (S.anime||[]).map(l=>ALABEL[l]).filter(Boolean)}
function seq(items){ // walking order: nearest neighbour
  if(items.length<3)return items;const out=[items.shift()];
  while(items.length){const l=out[out.length-1];let bi=0,bd=1e9;items.forEach((x,i)=>{const d=km(l.la,l.lo,x.la,x.lo);if(d<bd){bd=d;bi=i}});out.push(items.splice(bi,1)[0])}return out}
function unitsFor(pred,{others=true}={}){ // one unit per area (cluster)
  const by={};PL.forEach(p=>{if(!p.cid)return;(by[p.cid]=by[p.cid]||[]).push(p)});
  const U=[];Object.entries(by).forEach(([cid,ps])=>{const hit=ps.filter(pred);if(!hit.length)return;
    const rest=others?ps.filter(p=>!pred(p)&&p.t!=='station'&&p.m>=20):[];
    const c=DB.C[cid];U.push({cid,pf:ps[0].pf,u:c.u,city:c.n,score:hit.reduce((s,p)=>s+p.m,0),hit:hit.map(p=>p.n),
      items:seq(hit.slice()).concat(seq(rest.slice())).map(p=>({n:p.n,m:p.m,id:p.id,la:p.la,lo:p.lo,hit:pred(p)})),anime:[...new Set(hit.flatMap(p=>p.a))]})});
  return U}
// ---- comfort rules (Samin 2026-12-05): max 3 vehicle rides per day (prefer 0), max about 120 min in transit per day;
// only a lodging-change day may use up to 5 h of travel (rail), and bases stay at least 2 nights.
const DAY_RIDES=3,DAY_MIN=120,XFER_MAX=5;
const rideMin=(k_,u)=>k_<=1.5?0:Math.round(u?10+k_/18*60:k_/45*60+5);
const oneWay=(c1,c2,u2)=>{if(c1===c2)return 0;const a=DB.C[c1],b=DB.C[c2];return rideMin(reach(a,b,u2),u2)};
const toArea=(base,cid,u)=>cid===base.cid?rideMin(base.hotelKm,u):oneWay(base.cid,cid,u);
function dayRides(base,areas){const r=[];const f=toArea(base,areas[0].cid,areas[0].u);if(f>0)r.push(f);
  for(let i=1;i<areas.length;i++){const m=oneWay(areas[i-1].cid,areas[i].cid,areas[i].u);if(m>0)r.push(m)}
  const l=areas[areas.length-1];const bk=toArea(base,l.cid,l.u);if(bk>0)r.push(bk);
  return {n:r.length,min:r.reduce((a,b)=>a+b,0)}}
function packDays(units,{start,limit=21*60,gap=15,base}){ // days run to 21:00; lunch 12:30, dinner 18:30
  const days=[];let queue=units.flatMap(u=>u.items.map(it=>({...it,u})));let first=true;
  while(queue.length){const st=first?start[0]:start[1];let t=Math.round(st*60);let lunched=st>=13,dined=false,items=[],u0=queue[0].u,areas=[u0];
    while(queue.length){const it=queue[0];
      if(it.u!==areas[areas.length-1]){
        const real0=items.filter(x=>!x.meal).reduce((a,x)=>a+x.m+gap,0);
        if(!it.u.u||!u0.u||areas.length>=2&&false)break;           // a non-urban area is its own day
        if(real0>=300)break;                                         // day already full: prefer fewer rides
        const ok=base?dayRides(base,[...areas,it.u]):{n:2,min:60};
        if(ok.n>DAY_RIDES||ok.min>DAY_MIN)break;
        areas.push(it.u)}
      if(!lunched&&t>=12*60+15){items.push({meal:'Lunch',t,m:60,n:'Lunch',pr:'about ¥1,000-1,500 per person'});t+=75;lunched=true}
      if(!dined&&t>=17*60+45){const dt=Math.max(t,18*60+15);items.push({meal:'Dinner',t:dt,m:75,n:'Dinner',pr:'about ¥2,500-4,000 per person'});t=dt+90;dined=true}
      const real=items.filter(x=>!x.meal).length;
      const remMin=queue.filter(q=>q.u===it.u).reduce((a,q)=>a+q.m+gap,0);
      if(real&&t+it.m>limit&&!(remMin<=110&&t+remMin<=limit+60))break; queue.shift();
      items.push({...it,t});t+=it.m+gap}
    if(!dined&&t<=19*60){const dt=Math.max(t,18*60+15);items.push({meal:'Dinner',t:dt,m:75,n:'Dinner',pr:'about ¥2,500-4,000 per person'});t=dt+90}
    const rides=base?dayRides(base,areas):{n:0,min:0};
    days.push({u:u0,areas,rides,items,end:t,cities:[...new Set(items.filter(x=>x.u).map(x=>x.u.city))]});first=false}
  return days}
const ORD=(rs,startR)=>{const out=[],left=rs.slice();let cur=startR||{la:35.68,lo:139.76};while(left.length){let bi=0,bd=1e9;left.forEach((r,i)=>{const d=km(cur.la,cur.lo,r.la,r.lo);if(d<bd){bd=d;bi=i}});cur=left.splice(bi,1)[0];out.push(cur)}return out};
function regionsFrom(units,tag){const by={};units.forEach(u=>(by[u.pf]=by[u.pf]||[]).push(u));
  return Object.entries(by).map(([pf,us])=>{const la=us.reduce((s,u)=>s+DB.C[u.cid].la,0)/us.length,lo=us.reduce((s,u)=>s+DB.C[u.cid].lo,0)/us.length;
    return {pf,units:us.sort((a,b)=>b.score-a.score),la,lo,score:us.reduce((s,u)=>s+u.score,0),tag}})}
function extensionRegions(used,{mode,base}){ // more cities when the anime places do not fill the nights
  const pfs=[...new Set(PL.map(p=>p.pf))].filter(pf=>!used.has(pf));const R=[];
  pfs.forEach(pf=>{const pred=mode==='trad'?(p=>p.pf===pf&&TRAD(p)):(p=>p.pf===pf&&(p.a.length||TRAD(p)));
    const us=unitsFor(pred,{others:false}).filter(u=>u.pf===pf&&DB.C[u.cid].h.length);if(!us.length)return;
    const reg=regionsFrom(us,'ext')[0];const d=base?km(base.la,base.lo,reg.la,reg.lo):0;
    reg.rank=reg.score/(1+d/150);reg.dist=d;if(d<700)R.push(reg)});
  return R.sort((a,b)=>b.rank-a.rank)}
const reach=(a,b,u)=>km(a.la,a.lo,b.la,b.lo)*(u?1.5:1.0);
const okReach=(a,c)=>reach(a,c,c.u)<=(c.u?24:100); // the cluster-link rules of the data bank
function fillShort(b,limit){ // short days get more places of the same area or of areas within the ride rules (marked nearby); never invent
  const taken=new Set(b.days.flatMap(d=>d.items.map(i=>i.id)));
  let pool=PL.filter(p=>p.cid&&p.pf===b.pf&&!taken.has(p.id)&&p.t!=='station'&&p.m>=20);
  b.days.forEach(d=>{const mins=()=>d.items.filter(x=>!x.meal).reduce((a,x)=>a+x.m+15,0);if(mins()>=300||d.u.dayTrip)return;const real=d.items.filter(x=>!x.meal);if(!real.length)return;
    let last=real[real.length-1],t=Math.max(...real.map(i=>i.t+i.m+15));const dinner=d.items.find(x=>x.meal==='Dinner');
    const cand=pool.filter(p=>{const c=DB.C[p.cid];const ar=d.areas.some(a=>a.cid===p.cid)?d.areas:[...d.areas,{cid:p.cid,u:c.u}];
      if(!c.u&&!d.areas.every(a=>a.cid===p.cid))return false;if(d.areas.some(a=>!a.u)&&!d.areas.every(a=>a.cid===p.cid))return false;
      const r=dayRides(b,ar);return r.n<=DAY_RIDES&&r.min<=DAY_MIN}).sort((a,b2)=>km(last.la,last.lo,a.la,a.lo)-km(last.la,last.lo,b2.la,b2.lo));
    for(const p of cand){if(mins()>=330)break;if(t+p.m>limit)continue;const c=DB.C[p.cid];
      if(!d.areas.some(a=>a.cid===p.cid)){if(!c.u||d.areas.some(a=>!a.u))continue;const r2=dayRides(b,[...d.areas,{cid:p.cid,u:c.u}]);if(r2.n>DAY_RIDES||r2.min>DAY_MIN)continue}
      const slot={n:p.n,m:p.m,id:p.id,la:p.la,lo:p.lo,hit:false,t,u:{cid:p.cid,u:c.u,city:c.n,anime:[]}};
      if(dinner&&t<dinner.t){d.items.splice(d.items.indexOf(dinner),0,slot);dinner.t=Math.max(dinner.t,t+p.m+15);t=dinner.t+90}else{d.items.push(slot);t+=p.m+15}
      if(!d.areas.some(a=>a.cid===p.cid))d.areas.push(slot.u);last=p;pool=pool.filter(x=>x!==p)}
    d.rides=dayRides(b,d.areas);d.end=Math.max(d.end,t)})}
function makeBases(units,{startFirst,limit}){ // anime areas -> bases (hotels) -> comfortable days
  const bases=[];units.slice().sort((a,b)=>b.score-a.score).forEach(u=>{
    let best=null,bm=1e9;bases.forEach(b=>{const m=toArea(b,u.cid,u.u);if(m*2<=DAY_MIN&&m<bm){bm=m;best=b}});
    if(best){best.units.push(u);return}
    const hot=pickHotel(u.cid);bases.push({cid:u.cid,pf:u.pf,u:u.u,hot,hotelKm:hot.none?5:hot.list[0][4],units:[u],score:0})});
  bases.forEach(b=>{b.score=b.units.reduce((a,u)=>a+u.score,0);
    b.units.sort((x,y)=>toArea(b,x.cid,x.u)-toArea(b,y.cid,y.u)||y.score-x.score);
    b.days=packDays(b.units,{start:[startFirst,9.5],limit,base:b});fillShort(b,limit)});
  return bases}
function build(k,F){ // F: plan structure proposed by the AI planner ({regions:[{pf,nights}],pace}); k: 0 most anime, 1 balanced (traditional), 2 easy (one base, relaxed)
  const ids=chosenIds();const N=total();const relaxed=F?F.pace==='relaxed':k===2;const limit=relaxed?20*60+30:21*60;
  const pred=ids.length?(p=>p.a.some(a=>ids.includes(a))):(p=>p.i.some(x=>['otak','mang'].includes(x)));
  let units=unitsFor(pred);if(!units.length)units=unitsFor(p=>p.pf==='Tokyo'&&p.a.length);
  const plan={days:[],regions:[],left:[],added:[],ids,warn:[]};
  let bases=makeBases(units,{startFirst:(NOSIGHT()?9.5:Math.min(20,Math.max(15.5,Math.round((S.arrH+4)*2)/2))),limit}).sort((a,b)=>b.score-a.score);
  if(F){const SF=NOSIGHT()?9.5:Math.min(20,Math.max(15.5,Math.round((S.arrH+4)*2)/2));bases=[];plan.ai=F;
    F.regions.forEach(f=>{let us=units.filter(u=>u.pf===f.pf),ext=0;
      if(!us.length){const ex=extensionRegions(new Set(PL.map(q=>q.pf).filter(x=>x!==f.pf)),{mode:'trad',base:null})[0];if(ex){us=ex.units;ext=1}}
      if(!us.length)return;
      const bs=makeBases(us,{startFirst:SF,limit}).sort((a,b)=>b.score-a.score);const b=bs[0];if(!b)return;
      bs.slice(1).forEach(x=>plan.left.push(...x.units.flatMap(u=>u.hit)));if(ext)b.ext=1;
      if(b.days.length>f.nights){b.days.slice(f.nights).forEach(d=>plan.left.push(...d.items.filter(i=>i.hit).map(i=>i.n)));b.days.length=f.nights}
      if(b.days.length<f.nights){ // fewer anime days than nights: more places of the same area (data bank), never invented
        const used=new Set(b.days.flatMap(d=>d.items.map(i=>i.id)));
        const more=PL.filter(q=>q.cid&&q.pf===f.pf&&q.t!=='station'&&q.m>=20&&!used.has(q.id)&&toArea(b,q.cid,DB.C[q.cid].u)*2<=DAY_MIN);
        const byC={};more.forEach(q=>(byC[q.cid]=byC[q.cid]||[]).push(q));
        const us2=Object.entries(byC).map(([cid,ps])=>({cid,pf:f.pf,u:DB.C[cid].u,city:DB.C[cid].n,score:0,hit:[],anime:[],items:seq(ps.slice(0,10).map(q=>({n:q.n,m:q.m,id:q.id,la:q.la,lo:q.lo,hit:false})))}));
        if(us2.length)packDays(us2,{start:[9.5,9.5],limit,base:b}).forEach(d=>{if(b.days.length<f.nights&&d.items.filter(x=>!x.meal).reduce((a,x)=>a+x.m+15,0)>=240)b.days.push(d)})}
      bases.push(b)})}
  // a base needs at least 2 days; try a second day from nearby places, else drop it (unless it is the only one)
  bases=bases.filter((b,i)=>{if(b.days.length>=2)return true;
    const pool=PL.filter(p=>p.cid&&p.pf===b.pf&&p.t!=='station'&&p.m>=20&&!b.days.some(d=>d.items.some(x=>x.id===p.id))&&toArea(b,p.cid,DB.C[p.cid].u)*2<=DAY_MIN);
    if(pool.reduce((a,p)=>a+p.m+15,0)>=240){const un={cid:b.cid,pf:b.pf,u:b.u,city:DB.C[b.cid].n,score:0,hit:[],anime:[],items:seq(pool.slice(0,8).map(p=>({n:p.n,m:p.m,id:p.id,la:p.la,lo:p.lo,hit:false})))};
      b.units.push(un);b.days=packDays(b.units,{start:[(NOSIGHT()?9.5:Math.min(20,Math.max(15.5,Math.round((S.arrH+4)*2)/2))),9.5],limit,base:b});fillShort(b,limit);return b.days.length>=2||i===0}
    plan.left.push(...b.units.flatMap(u=>u.hit));return bases.length===1});
  const maxB=F?6:(k===2?1:(N>=12?4:3));
  if(bases.length>maxB){bases.slice(maxB).forEach(b=>plan.left.push(...b.units.flatMap(u=>u.hit)));bases=bases.slice(0,maxB)}
  // route order and the 5 h rule on lodging-change days
  const cen=b=>({la:DB.C[b.cid].la,lo:DB.C[b.cid].lo});
  const GA=S.gin&&GATE[S.gin],GB=S.gout&&GATE[S.gout]; // start and end city follow the flights (Samin, 2026-12-06)
  if(GA&&GB&&bases.length){const pts=bases.map(b=>({...cen(b),_b:b}));const o1=ORD(pts,GA).map(o=>o._b),o2=ORD(pts,GB).map(o=>o._b).reverse();
    const sc=o=>km(GA.la,GA.lo,cen(o[0]).la,cen(o[0]).lo)+km(GB.la,GB.lo,cen(o[o.length-1]).la,cen(o[o.length-1]).lo);bases=sc(o1)<=sc(o2)?o1:o2}
  else bases=ORD(bases.map(b=>({...cen(b),_b:b}))).map(o=>o._b);
  const needS=()=>GA&&bases.length&&km(GA.la,GA.lo,cen(bases[0]).la,cen(bases[0]).lo)>GATE_R&&gateCid(GA),needE=()=>GB&&bases.length&&km(GB.la,GB.lo,cen(bases[bases.length-1]).la,cen(bases[bases.length-1]).lo)>GATE_R&&gateCid(GB);
  const NN=N-((needS()?1:0)+(needE()?1:0))-(NOSIGHT()&&!FULLMODE&&!needS()?1:0);
  for(let i=1;i<bases.length;){const h=rail(km(cen(bases[i-1]).la,cen(bases[i-1]).lo,cen(bases[i]).la,cen(bases[i]).lo));
    if(h>XFER_MAX){plan.left.push(...bases[i].units.flatMap(u=>u.hit));plan.warn.push('Dropped '+bases[i].units[0].city.split(' / ')[0]+': more than 5 h of travel from the previous stay');bases.splice(i,1)}else i++}
  bases.forEach((b,i)=>{if(i>0){const h=rail(km(cen(bases[i-1]).la,cen(bases[i-1]).lo,cen(b).la,cen(b).lo));b.days=packDays(b.units,{start:[Math.min(17,Math.round((10+h)*2)/2),9.5],limit,base:b});fillShort(b,limit)}});
  const tot=()=>bases.reduce((s,p)=>s+p.days.length,0);
  if(F){const lens=trimToTotal(bases.map(b=>b.days.length),NN);bases.forEach((b,i)=>{b.days.slice(lens[i]).forEach(d=>plan.left.push(...d.items.filter(x=>x.hit).map(x=>x.n)));b.days.length=lens[i]});bases=bases.filter(b=>b.days.length)} // the plan never has more days than the trip
  const SHARE={'Anime only':0,'Mostly anime + some traditional':0.25,'Equal mix':0.5}[S.mix]||0; // share of NON-anime days the user asked for
  const animeSlots=(FULLMODE||F)?99:NN-Math.round(NN*SHARE);
  while(tot()>animeSlots&&bases.length){const p=bases.slice().sort((a,b)=>a.score/a.days.length-b.score/b.days.length)[0];
    const lost=p.days.pop();plan.left.push(...lost.items.filter(i=>i.hit).map(i=>i.n));if(p.days.length<2&&bases.length>1){plan.left.push(...p.days.flatMap(d=>d.items.filter(i=>i.hit).map(i=>i.n)));bases=bases.filter(x=>x!==p)}else if(!p.days.length)bases=bases.filter(x=>x!==p)}
  const used=new Set(bases.map(p=>p.pf));let guard=0;
  const AO=(S.mix||'')==='Anime only';
  while(!FULLMODE&&!F&&(k===1||k===0)&&tot()<NN&&guard++<4&&bases.length){const last=bases[bases.length-1];const ex=extensionRegions(used,{mode:AO?'anime':'trad',base:{la:cen(last).la,lo:cen(last).lo}})[0];if(!ex)break;used.add(ex.pf);
    const nb=makeBases(ex.units,{startFirst:13.5,limit}).sort((a,b)=>b.score-a.score)[0];if(!nb||nb.days.length<2)continue;
    const h=rail(km(cen(last).la,cen(last).lo,cen(nb).la,cen(nb).lo));if(h>XFER_MAX)continue;
    const room=NN-tot();if(nb.days.length>room)nb.days.length=room;if(nb.days.length<2)break;nb.ext=1;bases.push(nb);plan.added.push(ex.pf)}
  const spare=FULLMODE?0:Math.max(0,NN-tot());plan.spare=spare;plan.spareMode=S.spare||'spread';
  // gateway stays: the plan starts in the arrival airport's city and ends in the departure airport's city
  if(!FULLMODE){const gs=needS(),ge=needE();
    const gb=(G,cid,kind)=>({cid,pf:DB.C[cid].n.split(' / ')[0].startsWith('Tokyo')?'Tokyo':(PL.find(q=>q.cid===cid)||{}).pf,u:DB.C[cid].u,hot:pickHotel(cid),units:[],score:0,gate:kind,days:[{u:{u:true,city:G.n},areas:[],rides:{n:0,min:0},items:[],end:0,cities:[G.n],freeKind:kind}]});
    if(ge)bases.push(gb(GB,ge,'return'));if(gs)bases.unshift(gb(GA,gs,'arrive'))}
  // event in the trip: put the event city's stay across the event date so no extra intercity trip is needed (Samin, 2026-12-06)
  if(!FULLMODE&&(S.evGo||[]).length){const x=S.evGo[0];const mid=bases.filter(b=>!b.gate),head=bases.filter(b=>b.gate==='arrive'),tail=bases.filter(b=>b.gate==='return');
   const perms=a=>a.length<2?[a]:a.flatMap((v,i)=>perms([...a.slice(0,i),...a.slice(i+1)]).map(r=>[v,...r]));
   const isEv=b=>!b.gate&&(DB.C[b.cid].n.split(' / ').includes(x.e[6])||b.days.some(d=>(d.cities||[]).some(c=>c.includes(x.e[6]))));
   let best=null;perms(mid).forEach(pm=>{const o=[...head,...pm,...tail];let off=0,ok=false,dist=0;o.forEach((b,i)=>{const s0=off+1,e0=off+b.days.length;if(isEv(b)&&e0>=x.nLo&&s0<=x.nHi)ok=true;off=e0;if(i>0)dist+=km(cen(o[i-1]).la,cen(o[i-1]).lo,cen(b).la,cen(b).lo)});
    if(ok&&(!best||dist<best.dist))best={o,dist}});
   if(best){let o=best.o;const mm=o.filter(b=>!b.gate);
    if(head.length&&GA&&mm.length&&km(GA.la,GA.lo,cen(mm[0]).la,cen(mm[0]).lo)<=GATE_R){mm[0].days.unshift({...head[0].days[0]});o=o.filter(b=>b!==head[0])}
    if(tail.length&&GB&&mm.length&&km(GB.la,GB.lo,cen(mm[mm.length-1]).la,cen(mm[mm.length-1]).lo)<=GATE_R){mm[mm.length-1].days.push({...tail[0].days[0]});o=o.filter(b=>b!==tail[0])}
    bases=o}}
  if(!FULLMODE&&NOSIGHT()&&bases.length&&!bases[0].gate&&!(bases[0].days[0]&&bases[0].days[0].freeKind==='arrive')){const b0=bases[0];b0.days.unshift({u:{u:true,city:(b0.days[0]&&b0.days[0].cities&&b0.days[0].cities[0])||''},areas:[],rides:{n:0,min:0},items:[],end:0,cities:(b0.days[0]&&b0.days[0].cities)||[],freeKind:'arrive'})}
  // far event and the traveller said yes: one day and night in the event city, inside the event window (Samin, 2026-12-11)
  S.evStayDone=false;
  if(!FULLMODE&&S.evStay&&(S.evGo||[]).length){const x=S.evGo[0];const has=bases.some(b=>!b.gate&&(DB.C[b.cid].n.split(' / ').includes(x.e[6])||b.days.some(d=>(d.cities||[]).some(c=>c.includes(x.e[6])))));
   let cid=null,bd=40;if(x.e[8]!=null)Object.keys(DB.C).forEach(k=>{const c=DB.C[k];if(!c.h.length)return;const d=km(c.la,c.lo,x.e[8],x.e[9]);if(d<bd){bd=d;cid=k}});
   const donor=bases.filter(b=>!b.gate&&b.days.length>=2).sort((a,b)=>b.days.length-a.days.length)[0];
   if(!has&&cid&&donor){const lost=donor.days.pop();plan.left.push(...lost.items.filter(i=>i.hit).map(i=>i.n));
    const nb={cid,pf:(PL.find(q=>q.cid===cid)||{}).pf,u:DB.C[cid].u,hot:pickHotel(cid),units:[],score:0,label:x.e[6],evBase:1,days:[{u:{u:true,city:x.e[6]},areas:[],rides:{n:0,min:0},items:[],end:0,cities:[x.e[6]],freeKind:'event'}]};
    const nearEv=G=>G&&x.e[8]!=null&&km(G.la,G.lo,x.e[8],x.e[9])<=GATE_R;const lo=bases.length&&(bases[0].gate==='arrive'||!nearEv(GA))?1:0,hi=bases.length&&(bases[bases.length-1].gate==='return'||!nearEv(GB))?bases.length-1:bases.length;
    let bi=-1,bs=1e9;for(let i=lo;i<=hi;i++){const n=bases.slice(0,i).reduce((a,b)=>a+b.days.length,0)+1;if(n>=x.nLo&&n<=x.nHi&&Math.abs(n-x.dayN)<bs){bs=Math.abs(n-x.dayN);bi=i}}
    if(bi>=0){bases.splice(bi,0,nb);S.evStayDone=true}else donor.days.push(lost)}}
  // flatten
  let n=1;bases.forEach((p,pi)=>{const first=pi===0;const hot=p.hot||pickHotel(p.cid);const nm=p.label?p.label:p.gate?(GATE[p.gate==='arrive'?S.gin:S.gout].n):DB.C[p.cid].n.startsWith('Tokyo')?'Tokyo':(DB.C[p.cid].n.split(' / ')[1]||DB.C[p.cid].n.split(' / ')[0]);
    plan.regions.push({pf:p.pf,nights:p.days.length,hotel:hot,baseCid:p.cid,city:nm,ext:p.ext});
    p.days.forEach((d,di)=>{let xfer=null;if(di===0&&!first){const pv=cen(bases[pi-1]),c=cen(p);xfer=rail(km(pv.la,pv.lo,c.la,c.lo))}
      plan.days.push({n:n++,pf:p.pf,d,xfer,first:di===0&&first,regionIdx:pi,base:p,trad:!!p.ext&&!AO,free:d.freeKind,sugg:[]})})});
  if(spare>0){const taken=new Set(plan.days.flatMap(x=>x.d.items.map(i=>i.id)));
    const sugg=pf=>PL.filter(q=>q.pf===pf&&q.cid&&q.t!=='station'&&!taken.has(q.id)).slice(0,3).map(q=>q.n);
    const freeDay=(bi,kind)=>{const b=plan.regions[bi];return {n:0,pf:b.pf,free:kind,sugg:sugg(b.pf),d:{items:[],rides:{n:0,min:0},cities:[b.city],areas:[],u:{u:true}},xfer:null,first:false,regionIdx:bi,base:null}};
    const mixAnimeOnly=(S.mix||'')==='Anime only';
    const tradDay=(bi)=>{ // non-anime day (temples, gardens, onsen, food, museums) in the same region; never an empty day
      if(mixAnimeOnly)return null;const b=bases[bi];if(!b)return null;
      const c=PL.filter(q=>q.pf===b.pf&&q.cid&&q.t!=='station'&&q.m>=20&&!taken.has(q.id)&&(TRAD(q)||!q.a.length)&&toArea(b,q.cid,DB.C[q.cid].u)*2<=DAY_MIN);
      c.sort((x,y)=>(x.a.length?1:0)-(y.a.length?1:0));
      const by={};c.forEach(q=>(by[q.cid]=by[q.cid]||[]).push(q));
      const units=Object.entries(by).map(([cid,ps])=>({cid,pf:b.pf,u:DB.C[cid].u,city:DB.C[cid].n,score:0,hit:[],anime:[],items:seq(ps.slice(0,8).map(q=>({n:q.n,m:q.m,id:q.id,la:q.la,lo:q.lo,hit:true})))}));
      if(!units.length)return null;
      const ds=packDays(units,{start:[9.5,9.5],limit:21*60,base:b});const d=ds[0];
      if(!d||d.items.filter(x=>!x.meal).reduce((a,x)=>a+x.m+15,0)<240)return null;
      d.items.forEach(x=>{if(x.id)taken.add(x.id)});
      return {n:0,pf:b.pf,free:false,trad:true,xfer:null,first:false,regionIdx:bi,base:b,d}};
    const liveDay=(bi)=>{const b=plan.regions[bi],C=DB.C[b.baseCid];return {n:0,pf:b.pf,free:false,live:true,sugg:[],d:{items:[],rides:{n:0,min:0},cities:[b.city],areas:[],u:{u:true}},xfer:null,first:false,regionIdx:bi,base:null,la:C.la,lo:C.lo}}; // non-anime day: sights found live (Google Places / Tripadvisor APIs) at display time
    const mk=(bi,kind,allowFill)=>(allowFill&&(tradDay(bi)||(!mixAnimeOnly&&liveDay(bi))))||freeDay(bi,kind);
    const nb=plan.regions.length;const mode=plan.spareMode;
    if(mode==='start'){const sd=[];for(let j=0;j<spare;j++)sd.push(mk(0,'start',j>0));sd.forEach(x=>plan.regions[0].nights++);plan.days=[...sd,...plan.days]}
    else if(mode==='end'){const ed=[];for(let j=0;j<spare;j++)ed.push(mk(nb-1,'end',j<spare-1));ed.forEach(x=>plan.regions[nb-1].nights++);plan.days=[...plan.days,...ed]}
    else{const ins=[];for(let j=0;j<spare;j++){const bi=j%nb;const idx=plan.days.findIndex(x=>x.regionIdx===bi);ins.push({at:idx+1,day:mk(bi,'spread',true)})}
      ins.sort((a,b)=>b.at-a.at);ins.forEach(x=>{plan.days.splice(x.at,0,x.day);plan.regions[x.day.regionIdx].nights++})}
    if(mode==='start'&&plan.days[0].free){plan.days[0].first=true;if(plan.days[1])plan.days[1].first=false}
    plan.days.forEach((x,i)=>x.n=i+1)}
  const rl=d=>d.d.items.filter(i=>!i.meal);const mins=d=>rl(d).reduce((a,i)=>a+i.m+15,0);
  plan.active=plan.days.filter(d=>!d.free).length;plan.nonAnime=plan.days.filter(d=>d.trad||d.live).length;
  plan.half=plan.days.filter(d=>!d.free&&!d.live&&mins(d)<(d.first||d.xfer?150:300)).length;plan.full=plan.days.filter(d=>!d.free&&!d.live&&!d.trad).length-plan.half;plan.freeN=plan.days.filter(d=>d.free).length;
  plan.maxRides=Math.max(0,...plan.days.map(d=>d.d.rides.n));plan.maxMin=Math.max(0,...plan.days.map(d=>d.d.rides.min));
  plan.xfers=plan.days.filter(d=>d.xfer).map(d=>d.xfer);
  plan.count=plan.days.reduce((s,d)=>s+rl(d).length,0);plan.hours=Math.round(plan.days.reduce((s,d)=>s+rl(d).reduce((a,i)=>a+i.m,0),0)/60);
  return plan}
function pickHotel(cid){const c=DB.C[cid];if(!c.h.length)return {none:1,near:c.nr};
  const want=(S.stay||[]).map(x=>CAT[x]).filter(Boolean);const bands=(S.b||[]).filter(x=>x!=='Mixed').map(x=>x.toLowerCase());
  const isM=h=>want.some(w=>h[1].includes(w)||(w==='manga-sleepover'&&h[1].includes('manga-kissa')));
  const sc=h=>(isM(h)?100:0)+(bands.length&&bands.includes(h[2])?15:0)+(h[3]||7)*2-h[4]*0.3;
  const ok=h=>!(S.kids&&h[1].includes('capsule-cyberpunk'))&&genderOk((H.get(h[5])||{}).gender_policy,S.genderGrp||'unknown'); // children: capsule hotels are removed
  const hs=c.h.filter(ok).sort((a,b)=>sc(b)-sc(a));if(!hs.length)return {none:1,near:c.nr};const top=hs.slice(0,3);return {all:hs.slice(0,18),list:top,km:hs[0][4],u:c.u,want:want.length,matched:top.filter(isM).length,isM}}
function total(){if(S.N)return S.N;const t=S.n||'7 nights';return t.startsWith('3')?4:t.startsWith('9')?10:t.startsWith('13')?14:7}
const hh=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
const plansCache={};let AIPLANS=null;const getPlan=k=>plansCache[k]||(plansCache[k]=build(k,AIPLANS?AIPLANS[k]:undefined));
// ---- the AI planner proposes the plan structures (areas and nights); fixed rules validate them (itinerary.js) and the engine builds the days
async function aiPlans(){
 if(!api.has('llm_chat'))return {why:'off'};
 const ids=chosenIds();const N=total();
 const pred=ids.length?(p=>p.a.some(a=>ids.includes(a))):(p=>p.i.some(x=>['otak','mang'].includes(x)));
 let units=unitsFor(pred,{others:false});if(!units.length)units=unitsFor(p=>p.pf==='Tokyo'&&p.a.length,{others:false});
 const GA=(S.gin&&GATE[S.gin])||GATE.Tokyo,GB=(S.gout&&GATE[S.gout])||GA;
 const cand={};const add=(pf,us,kind)=>{const la=us.reduce((a,u)=>a+DB.C[u.cid].la,0)/us.length,lo=us.reduce((a,u)=>a+DB.C[u.cid].lo,0)/us.length;
  cand[pf]={pf,kind,anime_places:us.reduce((a,u)=>a+u.hit.length,0),anime_minutes:us.reduce((a,u)=>a+u.score,0),anime_days:Math.ceil(us.reduce((a,u)=>a+u.score,0)/330),towns:[...new Set(us.map(u=>DB.C[u.cid].n.split(' / ').pop()))].slice(0,5),rail_hours_from_arrival:rail(km(GA.la,GA.lo,la,lo)),la,lo}};
 const by={};units.forEach(u=>(by[u.pf]=by[u.pf]||[]).push(u));Object.entries(by).forEach(([pf,us])=>add(pf,us,'anime'));
 extensionRegions(new Set(Object.keys(by)),{mode:'trad',base:GA}).slice(0,6).forEach(r=>add(r.pf,r.units,'culture'));
 const allMin={};PL.forEach(q=>{if(q.cid&&q.t!=='station')allMin[q.pf]=(allMin[q.pf]||0)+q.m+15});
 Object.values(cand).forEach(c=>{c.max_nights=Math.floor((allMin[c.pf]||0)/300)});
 const list=Object.values(cand).filter(c=>c.max_nights>=2).sort((a,b)=>b.anime_minutes-a.anime_minutes).slice(0,12);
 const maxRegions=S.cities&&S.cities.max?Math.max(1,Math.min(6,S.cities.max)):(N>=12?4:3);
 const payload={brief:{anime:(S.anime||[]).filter(a=>ALABEL[a]),total_nights:N,max_areas:maxRegions,culture_mix:S.mix||null,travellers:{adults:S.pax||1,children:!!S.kids},hotel_budget_usd_per_night:S.maxNight||null,stay_styles:S.stay||null,light_days:S.spare||null,
   arrival:{city:GA.n,date:S.start?isoD(S.start):null,hour:S.arrH??null},departure:{city:GB.n,hour:S.depH??null},events:(S.evGo||[]).map(x=>({name:x.e[1],city:x.e[6],between_days:[x.nLo,x.nHi]}))},
  candidates:list.map(({la,lo,...x})=>x)};
 const rch=(a,b)=>rail(km(cand[a].la,cand[a].lo,cand[b].la,cand[b].lo));
 const ctx={candidates:Object.fromEntries(list.map(c=>[c.pf,c])),total:N,maxRegions,minCoverage:ids.length?0.5:0,
  routeOk:pfs=>{const o=ORD(pfs.map(pf=>({pf,la:cand[pf].la,lo:cand[pf].lo})),GA);for(let i=1;i<o.length;i++)if(rch(o[i-1].pf,o[i].pf)>XFER_MAX)return false;return true},
  coverage:regs=>{const per=Math.max(2,Math.round(N/maxRegions))*330;const ref=list.map(c=>Math.min(c.anime_minutes,per)).sort((a,b)=>b-a).slice(0,maxRegions).reduce((a,b)=>a+b,0);if(!ref)return 1;const got=regs.reduce((a,r)=>a+Math.min(cand[r.pf].anime_minutes,r.nights*330),0);return Math.min(1,got/ref)}};
 const r=await llmStep('plans','',{payload});
 if(!r)return {why:LLMLAST==='no_credit'?'credit':'error'};
 const v=validatePlansAI(r,ctx);console.log('[planner] plans',JSON.stringify(v));
 return v.plans.length?{plans:v.plans,rejected:v.rejected.length}:{why:'invalid'}}
async function sketches(){step(7);for(const k in plansCache)delete plansCache[k];AIPLANS=null;
 const ids=chosenIds();const names=(S.anime||[]).filter(a=>ALABEL[a]);
 const have=new Set(PL.filter(p=>p.a.some(a=>ids.includes(a))).map(p=>DB.C[p.cid].n.split(' / ').pop()));
 const skip=[...new Set(PLALL.filter(p=>p.cid&&DB.C[p.cid]&&!DB.C[p.cid].h.length&&p.a.some(a=>ids.includes(a))).map(p=>DB.C[p.cid].n.split(' / ').pop()))].filter(n=>!have.has(n));
 if(skip.length)bot('Not offered yet: <b>'+skip.join(', ')+'</b>. We have no stay data there yet, so I left those areas out instead of sending you somewhere you cannot book.','Engine: a cluster with no verified hotel is dropped from planning (Samin, 2026-12-05).');
let AIR=null;
 if(api.has('llm_chat')){const w=bot('HotelManga Planner is designing your plan options from the places in our data bank…');AIR=await aiPlans();if(w&&w.remove)w.remove()}
 if(AIR&&AIR.plans)AIPLANS=AIR.plans;
 else if(AIR&&AIR.why!=='off')bot(AIR.why==='credit'?'Not enough free credit left for the AI planner, so I used the standard route builder.':'The AI planner could not give a usable set of plans just now, so I used the standard route builder.');
 bot(`Here ${AIPLANS?(['','is one way','are two ways','are three ways'][AIPLANS.length]):'are three ways'} to do it, built around <b>`+(names.length?names.join(', '):'your stay style')+'</b>.'+(names.length?'':' You picked no anime, so I start from your stay style and general highlights.'),'Engine: the AI planner chose which areas to stay in and how many nights each, from data-bank candidates; fixed rules then checked areas, nights, travel legs and anime coverage, and the engine built the days. Without the AI the rule-based builder is used.');
 const info=[['Most anime',(S.mix||'')==='Anime only'?'Every place of your anime, then more anime areas nearby if nights remain':'Every place of your anime, then culture days (temples, food, onsen) to fill the nights'],['Balanced',(S.mix||'')==='Anime only'?'Anime days first, then more anime areas in another city':'Anime days first, then a traditional stay (temples, gardens, onsen) in another city'],['Easy','One hotel, relaxed days (until about 17:00), day trips to nearby areas']];
 const MINA=Math.ceil(total()*0.6);const seen=new Set();const good=[];
 const info0=info.slice();if(AIPLANS)AIPLANS.forEach((a,k)=>{info[k]=[a.name,a.why]});
 const pick=ks=>ks.forEach(k=>{const p=getPlan(k);console.log('[planner] built',k,JSON.stringify({active:p.active,need:MINA,ai:!!p.ai,regions:p.regions.map(r=>r.city+r.nights),free:p.freeN,left:p.left.length,warn:p.warn}));const key=p.regions.map(r=>r.city+r.nights).join('>');if(p.active>=MINA&&!seen.has(key)){seen.add(key);good.push(k)}});
 pick(AIPLANS?AIPLANS.map((_,k)=>k):[0,1,2]);
 if(AIPLANS&&!good.length){AIPLANS=null;for(const k in plansCache)delete plansCache[k];info.splice(0,info.length,...info0);bot('The AI planner\'s options did not pass my checks, so I used the standard route builder.');pick([0,1,2])}
 if(good.length<3)bot(good.length?`I could not build more than <b>${good.length} plan${good.length>1?'s':''}</b> for you with these anime.`:`I could not build a plan for you with these anime.`,'Engine: a plan is shown only if most of the days have real activities; duplicates are hidden. The 60% rule works silently and is not announced (Samin, 2026-12-05).');
 const gridEl=el('','cards');
 good.forEach((k,gi)=>{const p=getPlan(k);const LET='ABC'[gi]+' · ';const route=p.regions.map(r=>r.city+' '+r.nights).join(' → ');
  const c=gc(gridEl,`<h4>${LET+info[k][0]}</h4><p><b>${route}</b></p><p>${info[k][1]}${(p.ai&&p.ai.regions.some(f=>p.regions.filter(x=>x.pf===f.pf).reduce((a,x)=>a+x.nights,0)<f.nights))?' <i>Adjusted to fit your flight times.</i>':''}</p><p>${p.count} places to visit</p><button class="go" style="margin-top:8px">Pick this</button>`,'card');
  c.querySelector('button').onclick=()=>{[...log.querySelectorAll('.card')].forEach(x=>x.style.display='none');user(LET+info[k][0]);S.sk=k;edit(k)}});
 if(good.length<3){bot('Want to add another anime? I will then build the plan'+(good.length===2?'':'s')+' I could not make.');
  chips(['Add another anime','No, I will pick from these'],{next:x=>{if(x[0]!=='Add another anime')return;[...log.querySelectorAll('.card')].forEach(y=>y.style.display='none');
   bot('Which one? Pick from these, or type a name below.','Engine: adds titles to the brief and re-runs the whole plan.');
   const rest=DB.A.map(a=>a[1]).filter(a=>!(S.anime||[]).includes(a)).slice(0,6);
   chips(rest,{viaSend:true,anime:true,next:y=>{S.anime=[...(S.anime||[]).filter(a=>a!=='Not sure / none'),...y];spareStep()}})}})}
 else el('<button class="go ghost">Show me others</button>').onclick=()=>bot('Other route sets are not available in this test version yet. You can change your answers by typing below.')}
async function edit(i){bot('Great choice. Next, your stays. If you want anything changed in the plan, just type it below at any time.','Engine: no edit buttons; a typed change goes to Haiku, which updates the brief, and the engine re-runs (Samin, 2026-12-06).');await refine(getPlan(i));hotels()}

// ---- Haiku lays out the days of each stay (module itinerary.js validates everything it returns)
async function refine(p){
 if(!api.has('llm_chat')||p.refined)return;p.refined=1;
 const ok=day=>!day.free&&!day.live&&!day.first&&!day.xfer&&day.n>1&&day.d.items.some(x=>!x.meal);
 const taken=new Set(p.days.flatMap(x=>x.d.items.map(i=>i.id)));
 const byId=new Map(PLALL.map(q=>[q.id,q]));
 let did=0,fail=0,noCredit=false;const jobs=[];
 p.regions.forEach((r,ri)=>{const days=p.days.filter(x=>x.regionIdx===ri&&ok(x));if(!days.length)return;
  const base=days[0].base;if(!base)return;
  const unit=cid=>({cid,u:DB.C[cid].u,city:DB.C[cid].n});
  const own=days.flatMap(x=>x.d.items.filter(i=>!i.meal&&i.id));
  const ownIds=new Set(own.map(i=>i.id));
  const near=PL.filter(q=>q.pf===r.pf&&q.cid&&q.t!=='station'&&q.m>=20&&!taken.has(q.id)&&!ownIds.has(q.id)&&toArea(base,q.cid,DB.C[q.cid].u)*2<=DAY_MIN).sort((a,b)=>toArea(base,a.cid,DB.C[a.cid].u)-toArea(base,b.cid,DB.C[b.cid].u)).slice(0,18);
  const pool=[...own.map(i=>{const q=byId.get(i.id)||{};const cid=q.cid||(i.u&&i.u.cid);return {id:i.id,n:i.n,m:i.m,la:i.la,lo:i.lo,cid,hit:!!i.hit,u:unit(cid)}}),...near.map(q=>({id:q.id,n:q.n,m:q.m,la:q.la,lo:q.lo,cid:q.cid,hit:false,u:unit(q.cid)}))].filter(q=>q.cid);
  const reg={city:r.city,days:days.map(x=>({n:x.n,start:Math.min(...x.d.items.filter(i=>!i.meal).map(i=>i.t)),items:x.d.items.filter(i=>!i.meal||true).map(i=>i.meal?i:{...i,id:i.id})})).map(x=>({...x,items:x.items.filter(i=>!i.meal)})),pool,
   ridesOf:cids=>dayRides(base,cids.map(unit)),maxRides:DAY_RIDES,maxMin:DAY_MIN};
  jobs.push({r,days,reg})});
 if(!jobs.length)return;
 el('<div class="note">HotelManga Planner is arranging your days from the places in our data bank…</div>');
 for(const j of jobs){
  const r=await llmStep('itinerary','',{payload:buildItinReq(j.reg)});
  if(!r){if(LLMLAST==='no_credit')noCredit=true;fail++;continue}
  const v=validateItin(r,j.reg);
  console.log('[planner] itinerary',j.reg.city,'accepted',v.days.length,'rejected',JSON.stringify(v.rejected));
  v.days.forEach(a=>{const day=j.days.find(x=>x.n===a.n);const old=day.d;
   day.d={...old,items:a.items,rides:a.rides,end:a.end,areas:a.areas.map(x=>unit2(x.cid)),cities:[...new Set(a.items.filter(x=>x.u).map(x=>x.u.city))],u:(a.items.find(x=>x.u)||{u:old.u}).u||old.u};
   day.why=a.why;did++});
  fail+=v.rejected.length}
 const rl=d=>d.d.items.filter(i=>!i.meal);
 p.count=p.days.reduce((s,d)=>s+rl(d).length,0);p.hours=Math.round(p.days.reduce((s,d)=>s+rl(d).reduce((a,i)=>a+i.m,0),0)/60);
 p.maxRides=Math.max(0,...p.days.map(d=>d.d.rides.n));p.maxMin=Math.max(0,...p.days.map(d=>d.d.rides.min));
 if(noCredit)bot('Not enough free credit left to let HotelManga Planner arrange the days, so I kept the standard layout.');
 else if(did)bot(`HotelManga Planner arranged ${did} day${did>1?'s':''}, checked against our data bank, travel limits and your anime places${fail?`; ${fail} proposal${fail>1?'s were':' was'} rejected and the standard layout stays for ${fail>1?'those days':'that day'}`:''}.`);
 else bot('HotelManga Planner could not improve the layout, so the standard one stays.')}
const unit2=cid=>({cid,u:DB.C[cid].u,city:DB.C[cid].n});
function bookPanel(h){const rec=h[5]?H.get(h[5]):null;const links=rec?partnerLinks(rec):[];
 if(!links.length)return '<p class="fine">No partner link for this stay yet. Please book on your usual site.</p>';
 return `<details class="book"><summary>Book this stay</summary><div><p class="fine"><b>Choose where to book</b></p>${links.map(([n,u])=>`<a class="opt" href="${u}" target="_blank" rel="sponsored noopener">${n} <span data-price="${n==='Agoda'?h[5]:''}">Check price</span></a>`).join('')}
 <p class="fine">Affiliate links: we may earn a commission at no extra cost to you. Prices and availability are shown by the booking site.</p></div></details>`}
const catName=c=>({'anime-pilgrimage':'Anime Pilgrimage','manga-sleepover':'Manga Sleepover','otaku-districts':'Otaku Districts','capsule-cyberpunk':'Capsule / Cyberpunk','character-themed':'Character Themed','ryokan':'Traditional Ryokan','manga-kissa':'Manga Sleepover','general':'General'}[c]);
const FLIGHT_PLAT={'Aviasales':['✈','#00a7e1'],'Trip.com':['T','#287dfa'],'Expedia':['E','#fbcc33']}; // add more flight platforms here when we get more affiliate programs
function flightButtons(links){const L=(links||[]).filter(l=>/^https:\/\//.test(l.url||''));
 if(!L.length)return '<br>Price not available here. Check the site of your airline or a flight search site.';
 return `<br>See this flight, its price and conditions (opens in a new tab). The exact price is confirmed on the booking site at payment.<div class="plat">${L.map(l=>{const [t,c]=FLIGHT_PLAT[l.platform]||[l.platform[0],'#555'];return `<a class="pbtn" href="${l.url}" target="_blank" rel="sponsored noopener" title="Open on ${l.platform}" aria-label="See this flight on ${l.platform}"><span class="pi" style="background:${c}">${t}</span>${l.platform}</a>`}).join('')}</div>`}
const PLAT={'Agoda':['A','#e0003c'],'Trip.com':['T','#287dfa'],'Booking.com':['B','#003b95'],'Hotels.com':['H','#d32f2f']};
const stayDates=(p,i)=>{const start=S.start?addD(S.start,0):UTC(2027,4,10);let off=0;for(let k=0;k<i;k++)off+=p.regions[k].nights;const ci=addD(start,off);return {ci:isoD(ci),co:isoD(addD(ci,p.regions[i].nights)),n:p.regions[i].nights,ad:S.nAd||S.pax||2,ch:S.nCh||0}};
// Put the traveller's dates and guests into a platform link (Agoda, Trip.com, Booking.com). Hotels.com is left as is.
function withStay(name,url,st){if(!st||!/^https:\/\//.test(url||''))return url;
 const add=(u,o)=>{try{const x=new URL(u);for(const k in o)x.searchParams.set(k,o[k]);return x.toString()}catch(e){return u}};
 if(name==='Booking.com')return add(url,{checkin:st.ci,checkout:st.co,group_adults:st.ad,group_children:st.ch,no_rooms:1});
 if(name==='Agoda')return add(url,{checkIn:st.ci,checkOut:st.co,los:st.n,rooms:1,adults:st.ad,children:st.ch});
 if(name==='Trip.com'){if(/trip\.com\/t\//.test(url))return url;return add(url,{checkIn:st.ci,checkOut:st.co,adult:st.ad,children:st.ch,crn:1})}
 return url}
function platButtons(h,price,st){const rec=h[5]?H.get(h[5]):null;const links=rec?partnerLinks(rec):[];
 const ag=price&&price.link;const L=links.map(([n,u])=>[n,withStay(n,n==='Agoda'&&ag?ag:u,st)]).filter(([n,u])=>/^https:\/\//.test(u||''));
 if(!L.length)return '<p class="fine">No booking link for this stay yet. Please book on your usual site.</p>';
 return `<div class="plat">${L.map(([n,u])=>{const [t,c]=PLAT[n]||[n[0],'#555'];return `<a class="pbtn" href="${u}" target="_blank" rel="sponsored noopener" title="Open on ${n}" aria-label="Open this stay on ${n}"><span class="pi" style="background:${c}">${t}</span>${n}</a>`}).join('')}</div>`}
async function stayPrices(p,i,list){if(!api.has('hotel_price'))return null;
 const start=S.start?addD(S.start,0):UTC(2027,4,10);let off=0;for(let k=0;k<i;k++)off+=p.regions[k].nights;const ci=addD(start,off);
 const res=await api.post('hotel-prices',{hotels:list.map(h=>({id:h[5],name:h[0],prefecture:(H.get(h[5])||{}).prefecture,agoda_hotel_id:(H.get(h[5])||{}).agoda_hotel_id||null})),checkin:isoD(ci),checkout:isoD(addD(ci,p.regions[i].nights)),adults:S.nAd||S.pax||2,children:S.nCh||0,currency:'USD'});
 console.log('[planner] hotel prices region',i,res&&res.prices?Object.keys(res.prices).length+' priced of '+list.length:JSON.stringify(res));
 return res&&res.prices?res.prices:null}
async function hotels(){step(8);let p=getPlan(S.sk||0);
 // far event: before the hotels are chosen, ask whether to add a night in the event city (Samin, 2026-12-11)
 const fx=(S.evGo||[])[0];
 if(fx&&S.evStay==null&&fx.e[8]!=null){const inCity=p.regions.some(r=>{const c=DB.C[r.baseCid];return r.city===fx.e[6]||(c&&c.n.split(' / ').includes(fx.e[6]))});
  const near=Math.min(...p.regions.map(r=>{const c=DB.C[r.baseCid];return c?rail(km(c.la,c.lo,fx.e[8],fx.e[9])):0}));const nr=p.regions.length?p.regions.reduce((a,r)=>{const c=DB.C[r.baseCid];const h=c?rail(km(c.la,c.lo,fx.e[8],fx.e[9])):0;return h===near?r:a},p.regions[0]):null;
  if(!inCity&&near>2.5){await new Promise(res=>{bot(`Heads-up before we choose hotels: <b>${fx.e[6]}</b> is about <b>${near} hours each way by rail</b> from ${nr?nr.city:'your base'}. That is not a realistic day trip. Would you like one day and night in ${fx.e[6]} for the event? If yes, that day is given to the event and a stay in ${fx.e[6]} is added to your hotels (one other day is shortened to make room). If no, I keep the normal plan.`,'Engine: asked before the hotels are chosen when the event city is more than 2.5 h by rail from every stay of the plan. Yes adds a one-night region in the event city and rebuilds the plan; no keeps the plan with an honest note (Samin, 2026-12-11).');
   chips([`Yes, stay in ${fx.e[6]} for the event`,'No, keep my normal plan'],{next:c=>{S.evStay=c[0].startsWith('Yes');res()}})});
   if(S.evStay){Object.keys(plansCache).forEach(k=>delete plansCache[k]);p=getPlan(S.sk||0);if(!S.evStayDone)bot(`I could not fit a stay in ${fx.e[6]} inside the event dates, so the normal plan stays.`)}}}
 const nd=S.needs||[];
 if(S.kids)bot('Because you travel with children, I removed capsule hotels (most do not accept children).','Engine: rule applied to the hotel list.');
 if(nd.includes('Travelling with a pet')||nd.includes('Women only')||nd.includes('Men only')||(S.genderGrp||'unknown')==='unknown')bot((S.genderGrp||'unknown')==='unknown'?'Because gender was not given, I only consider hotels without a gender restriction. Our data bank does not yet record pets or every hotel gender policy, so please check the hotel page before booking.':'Note: our hotel data does not yet say which stays are pet-friendly, women-only or men-only. In the real planner these fields are filled in the data bank and used as a hard filter; until then, please check the hotel page before booking.','Data gap: new fields guest_policy, pets and children_ok for every hotel (design 2.7).');
 bot('Prices below are the <b>average price per night</b> for your dates, from Agoda when available'+(S.maxNight?`, kept to <b>${S.maxOrig?money(S.maxOrig.n,S.maxOrig.cur)+' (about $'+S.maxNight+')':'$'+S.maxNight} or less</b>`:'')+'. The exact price is always confirmed on the booking site at payment.');
 for(let i=0;i<p.regions.length;i++){const r=p.regions[i];
  bot(`Stay ${i+1} · <b>${r.city}, ${r.nights} night${r.nights>1?'s':''}</b>. `+(r.hotel.none?'Honest answer for this area:':'Best matches for your style:'),r.hotel.none?'Engine: no HotelManga stay in the area home radius, so it shows the nearest listed stay and an Agoda area-search link (Part 5).':'Engine: home hotels of the base area, filtered by your categories, price limit and live price, ranked by base score. Real records.');
  if(r.hotel.none){el(`<div class="hot card"><h4>No HotelManga stay in this area yet</h4><p>${r.hotel.near?'Nearest listed: '+r.hotel.near[0]+', about '+r.hotel.near[1]+' km away.':'No listed stay within range.'}</p><p><span style="color:var(--soft)">Please check Agoda or your usual site for stays in this area.</span></p></div>`);continue}
  const w=bot('Checking prices…');const prices=await stayPrices(p,i,r.hotel.all||r.hotel.list);w.remove();
  const pr=h=>prices&&prices[h[5]]&&prices[h[5]].per_night?Math.round(prices[h[5]].per_night):null;
  const sold=h=>!!(prices&&prices[h[5]]&&prices[h[5]].available===false);
  let list=r.hotel.list.filter(h=>!sold(h)),note='';
  let over=new Map(),pick=null,ordered=r.hotel.all.filter(h=>!sold(h)),ranked=true,cs=null;
  if(prices){cs=chooseStays(r.hotel.all,{price:pr,sold,cap:S.maxNight||null,limit:99});ordered=cs.list;ranked=cs.kind==='fit'||cs.kind==='tolerance'||cs.kind==='nocap';over=cs.over;pick=cs.pick;
   const capTxt=S.maxOrig?money(S.maxOrig.n,S.maxOrig.cur)+' (about $'+S.maxNight+')':'$'+S.maxNight;
   if(cs.hidden)note+=`${cs.hidden} stay${cs.hidden>1?'s are':' is'} sold out for your dates and ${cs.hidden>1?'were':'was'} left out. `;
   if(cs.kind==='tolerance')note+=`Nothing in this area is within your ${capTxt} budget for your dates, so these are up to 20% over it (each shows how much). `;
   if(cs.kind==='fit'&&over.size)note+=`Some options are up to 20% over your ${capTxt} budget; each shows how much. `;
   if(cs.kind==='none')note+=`No available stay of ${capTxt} or less (or within 20% over) is in this area for your dates. These are the closest options, each shown with how much it is over your budget. `;
   if(ordered.slice(0,3).some(h=>pr(h)==null))note+='Stays marked "availability not confirmed" could not be checked live: please check the booking site before you plan around them. '}
  const used=new Set();const pg={cats:h=>h[1],match:h=>!r.hotel.want||r.hotel.isM(h),onlyCapsule:(S.stay||[]).length>0&&(S.stay||[]).every(x=>CAT[x]==='capsule-cyberpunk'),ranked};
  list=nextPage(ordered,used,pg);list.forEach(h=>used.add(h));if(pick&&!list.includes(pick))pick=list.find(h=>pr(h)!=null)||null;
  if(r.hotel.want&&!r.hotel.matched)note=`No stay in your chosen style (${(S.stay||[]).filter(x=>CAT[x]).join(', ')}) is in this area yet. These are the closest. `+note;
  if(note)el(`<div class="fine" style="padding:4px 2px">${note}</div>`);
  r.chosen=pick||list[0]||null;
  if(list.length>1)el('<span class="fine">Tap a stay to choose it for your plan (the first confirmed one is chosen for you). Check the booking sites first if you like. You can change your choice until you press Continue.</span>','');
  const g=el('','cards');
  const addCards=items=>items.forEach((h,j)=>{const n=pr(h);const priceHtml=n!=null?`<p class="price"><b>About $${n} per night</b>${over.get(h)?` <span class="badge" style="background:#ffb86b;color:#201000">$${Math.round(over.get(h))} over your budget</span>`:''} <span class="fine">average for your dates (Agoda). Check the exact price on the booking site.</span></p>`:`<p class="price"><b>${prices?'Availability not confirmed':'Price not available here'}</b> <span class="fine">${prices?'we could not check this stay live for your dates. Check the booking site.':'check the booking site. Live prices are not connected.'}</span></p>`;
   const card=gc(g,`<div class="pn"><h4>${h[0]}</h4>${r.hotel.want&&r.hotel.isM(h)?'<span class="badge" style="background:var(--cy);color:#04121a">your style</span>':''}${h[3]?`<span class="badge">${h[3]} · Agoda</span>`:''}</div><p>${h[1].map(c=>`<span class="badge">${catName(c)}</span>`).join('')}<span class="badge">${h[2][0].toUpperCase()+h[2].slice(1)}</span></p><p>About ${h[4]} km from the places, ${r.hotel.u?'by metro or on foot':'by car or taxi'}.</p>${priceHtml}${platButtons(h,prices&&prices[h[5]],stayDates(p,i))}<a class="stay-big" href="/stay/${h[5]}/" target="_blank" rel="noopener">See this stay on HotelManga →</a>`,'hot card '+(h===r.chosen?'pick':''));card.style.cursor='pointer';if(r.chosen===h){[...g.children].forEach(c=>c.classList.remove('pick'));card.classList.add('pick')}card.onclick=e=>{if(e.target.closest('a'))return;r.chosen=h;[...g.children].forEach(c=>c.classList.toggle('pick',c===card))}});
  addCards(list);
  const left=()=>ordered.filter(h=>!used.has(h)).length;
  if(left()){const mb=el('<button class="go ghost">Show 3 more stays</button>');mb.onclick=()=>{const nx=nextPage(ordered,used,pg);nx.forEach(h=>used.add(h));addCards(nx);if(left()){mb.scrollIntoView&&mb.scrollIntoView({block:'nearest'})}else{const m=el('<span class="fine">That is every stay we have checked for this area.</span>','');mb.replaceWith(m)}}}
  else if(used.size>3)el('<span class="fine">That is every stay we have checked for this area.</span>','');}
 bot('Booking buttons are affiliate links: we may earn a commission at no extra cost to you.');
 chips(['Continue with my chosen stays','Change my stay preferences'],{next:s=>{if(s[0].startsWith('Change'))q2();else plan()}})}
function plan(){step(9);const p=getPlan(S.sk||0);const month=(S.m&&S.m!=='Not sure')?S.m:'your dates';
 bot('Your plan is ready.','Check-out 11:00, check-in 15:00 and train times are examples; the real planner uses each hotel\'s own times and the real timetable (Navitime). Sonnet wrote the short notes on top of the fixed skeleton; the validator checked every id against the data bank before saving. Cost of this plan: about $0.08.');
 let html='',warn=[];

 const dt=n=>fmtD(addD(S.start,n-1));
 const hotN=r=>(r&&r.hotel&&!r.hotel.none&&r.hotel.list&&r.hotel.list[0])?(r.chosen||r.hotel.list[0])[0]:'a stay in '+(r?r.city:'town')+' (no HotelManga stay here yet)';
 const hh=t=>{const m=Math.round(t*60);return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
 const stay=(day,r)=>{const prev=day.regionIdx>0?p.regions[day.regionIdx-1]:null;
  if(day.n===1)return `🏨 Arrive in Japan${S.gin?' at '+GATE[S.gin].c:''}. Check in at <b>${hotN(r)}</b> from 15:00 (or leave your bags there if you arrive early).`;
  if(day.xfer&&prev)return `🏨 Check out of <b>${hotN(prev)}</b> at 11:00. Be at the station by 12:15 for a train around 12:30 to ${r.city} (about ${day.xfer} h). Check in at <b>${hotN(r)}</b> from 15:00 (you arrive around ${hh(12.5+day.xfer)}).`;
  return `🏨 Stay at <b>${hotN(r)}</b>.`};
 const stayEnd=()=>{const lr=p.regions[p.regions.length-1];return `🏨 Check out of <b>${hotN(lr)}</b> at 11:00, then go to the airport for your flight home (be there 3 h before departure${S.depH!=null?': your flight leaves around '+hh(S.depH)+', so leave the hotel by about '+hh(Math.max(0,S.depH-4.5)):''}).`};
 (S.evGo||[]).forEach(x=>{const inW=p.days.filter(d=>!d.evd&&d.n>=x.nLo&&d.n<=x.nHi&&d.n<=S.days);const ord=inW.filter(d=>!d.first&&!d.xfer&&!d.free);const inEv=inW.filter(d=>p.regions[d.regionIdx].city===x.e[6]||(DB.C[d.base&&d.base.cid]&&DB.C[d.base.cid].n.split(' / ').includes(x.e[6])));const c=(inEv.length?inEv:(ord.length?ord:inW)).sort((a,b)=>((a.xfer||a.first)?5:0)+Math.abs(a.n-x.dayN)-(((b.xfer||b.first)?5:0)+Math.abs(b.n-x.dayN)))[0];if(c)c.evd={...x,base:!(p.regions[c.regionIdx].city===x.e[6]||(c.base&&DB.C[c.base.cid]&&DB.C[c.base.cid].n.split(' / ').includes(x.e[6])))}});
 p.days.forEach(day=>{const r=p.regions[day.regionIdx],d=day.d;const u=d.u;
  if(day.evd){const x=day.evd;const e=x.e;const bc=DB.C[r.baseCid];const far=x.base&&bc&&e[8]!=null?rail(km(bc.la,bc.lo,e[8],e[9])):0;
   const L=(u,t)=>`<a href="${u}" target="_blank" rel="noopener" style="color:var(--cy)">${t}</a>`;
   const links=[e[7]?L(e[7],'official event page'):'',e[11]?L(e[11],'tickets'):'',(e[8]!=null&&e[9]!=null)?L(`https://www.google.com/maps/search/?api=1&query=${e[8]},${e[9]}`,'exact spot on the map'):''].filter(Boolean);
   const farTxt=far>2.5?`<div class="it"><span class="badge">heads-up: ${e[6]} is about ${far} h each way from ${r.city} by rail</span> That is not a realistic day trip. ${S.evStay===false?'You chose to keep the normal plan, so allow a very long day or add a stay there yourself.':'Consider sleeping in '+e[6]+' for this day.'} Check Navitime for the real timetable.</div>`:'';
   html+=`<div class="day"><h4>Day ${day.n} · ${dt(day.n)} · Event day · ${e[6]}</h4><div class="it stay">${stay(day,r)}</div><div class="it"><span class="badge">event day you chose</span>${x.base&&far<=2.5?'<span class="badge">your base is '+r.city+': about '+(far||1.5)+' h each way by rail, check Navitime</span>':''}</div>${farTxt}<div class="it"><b>${e[1]}</b>${e[10]?' · '+e[10]:''} runs ${evRange(x)}. Today belongs to the event; check the official programme for times and for tickets.${links.length?'<br>'+links.join(' · '):'<br><span style="color:var(--soft)">We have no official link for this event yet.</span>'}</div><div class="it"><b>Lunch and evening</b>: around the event area, you decide on the spot.</div></div>`;return}
  if(day.live){const q=t=>`https://www.google.com/maps/search/${t}/@${day.la},${day.lo},14z`;
   html+=`<div class="day"><h4>Day ${day.n} · ${dt(day.n)} · Non-anime day · ${r.city}</h4><div class="it stay">${stay(day,r)}</div><div class="it"><span class="badge">non-anime day: top sights found live</span></div><div class="it"><b>Top-rated sights in ${r.city}</b>: a few well-reviewed places for this day, read live when you open the plan from Google Places (place IDs only are stored) and Wikivoyage/Wikipedia (with attribution). <span style="color:var(--soft)">Suggestion, not verified by us.</span> · <a href="${q('tourist+attractions')}" target="_blank" style="color:var(--cy)">see them in Google Maps</a></div><div class="it"><b>Lunch nearby</b>: <a href="${q('restaurants')}" target="_blank" style="color:var(--cy)">restaurants and cafés around here</a></div><div class="it"><b>Evening</b>: <a href="${q('izakaya')}" target="_blank" style="color:var(--cy)">izakaya, bars and night views</a>. You decide on the spot.</div></div>`;return}
  if(day.free==='arrive'&&day.n===1){const L0=S.arrH!=null?S.arrH:12,C=DB.C[r.baseCid]||{la:0,lo:0};const lk=(q,t)=>`<a href="https://www.google.com/maps/search/${q}/@${C.la},${C.lo},15z" target="_blank" style="color:var(--cy)">${t}</a>`;
   const late=L0+2.5>=19;
   html+=`<div class="day"><h4>Day ${day.n} · ${dt(day.n)} · Arrival half day · ${r.city}</h4><div class="it stay">${stay(day,r)}</div><div class="it"><span class="badge">no sightseeing today</span><span class="badge">0 rides</span></div><div class="it"><b>On landing (around ${hh(L0)}${S.arrH==null?', assumed: your flight time is not known yet':''})</b>: immigration, baggage and customs take about 1 to 1.5 h. Pick up your Suica / Pasmo card and your eSIM or pocket Wi-Fi, then take the train or airport bus to the city (about 1 h). You are at the hotel around ${hh(L0+2.5)}.</div><div class="it"><b>${late?'Tonight':'Afternoon and evening'}</b>: check in from 15:00 (or leave your bags), rest, and keep the day free. Sightseeing starts ${late?'tomorrow morning':'tomorrow'}, so you are rested and over the first jet lag.</div><div class="it"><b>Eat and drink near the hotel</b> (suggestions, not verified by us): ${lk('restaurants','restaurants')} · ${lk('cafe','cafes')} · ${lk('izakaya','izakaya and bars')} · ${lk('convenience+store','convenience stores')}. You decide on the spot.</div></div>`;return}
  if(day.free){const T={arrive:['Arrival day','Land, check in and settle. Easy dinner near the hotel and an early night; tomorrow you travel on.'],return:['Last night near the airport','Back near your departure airport: souvenirs, last favourite meals, packing. Easy transfer for your flight home.'],start:['Arrive · rest day','Slow start after the flight: check in, short walk around the hotel, an easy dinner. Early night to beat jet lag.'],end:['Free day · buffer','Souvenirs, last favourite meals, packing, and an easy transfer for your flight home.'],event:['Event stay','Your night in the event city.'],spread:['Light day','Sleep in, laundry, cafés and shopping, or an onsen / sento. No fixed schedule.']}[day.free];
   html+=`<div class="day"><h4>Day ${day.n} · ${dt(day.n)} · ${T[0]} · ${r.city}</h4><div class="it stay">${stay(day,r)}</div><div class="it">${day.xfer?'<span class="badge">lodging change · rail about '+day.xfer+' h, check Navitime</span>':''}<span class="badge">${day.free==='arrive'||day.free==='return'?'airport city':'free day you chose'}</span><span class="badge">0 rides</span></div><div class="it">${T[1]}</div>${day.sugg.length?`<div class="it">Optional if you feel like it (more places nearby): ${day.sugg.join(', ')}</div>`:''}</div>`;return}
  const first=day.first,title=(day.xfer?'To '+r.city+' · ':first?'Arrive · ':'')+d.cities.join(' + ');
  let badge='';if(day.trad)badge+='<span class="badge">non-anime day: temples, food, onsen, culture</span>';
  if(day.xfer)badge+=`<span class="badge">lodging change · rail about ${day.xfer} h, check Navitime</span>`;
  const rd=d.rides;const car=d.areas.some(a=>!a.u);
  badge+=rd.n===0?'<span class="badge">0 rides: everything within walking distance of the hotel</span>':`<span class="badge ${car?'car':''}">${rd.n} ride${rd.n>1?'s':''} by ${car?'car or taxi':'metro or train'} · about ${rd.min} min in transit</span>`;
  if(car)warn.push('Day '+day.n+' needs a car or taxi (non-urban area)');
  const rl=d.items.filter(i=>!i.meal);
  const gm=i=>`https://www.google.com/maps/search/?api=1&query=${i.la},${i.lo}`;
  const near=(q)=>rl.length?`https://www.google.com/maps/search/${q}/@${rl[0].la},${rl[0].lo},16z`:'#';
  const arr=day.first&&day.n===1,L0=S.arrH!=null?S.arrH:12,lateArr=arr&&L0+4>=20.5;
  const rl0=rl;if(arr)rl.splice(0,rl.length,...(lateArr?[]:rl0.slice(0,2)));
  const cap=(day.first||day.xfer)?'2-3':'5-6',capN=(day.first||day.xfer)?3:6;
  const rows=[];
  if(arr){const ck=hh(L0+2.5);rows.push(`<b>On landing (around ${hh(L0)}${S.arrH==null?', assumed: your flight time is not known yet':''})</b>: immigration, baggage and customs take about 1 to 1.5 h. Pick up your Suica / Pasmo card and your eSIM or pocket Wi-Fi, then take the train or airport bus to the city (about 1 h). You are at the hotel around ${ck}.`);
   rows.push(`<b>Afternoon</b>: check in from 15:00 (or leave your bags and have a first meal nearby). Rest a little; the first day is deliberately light.`)}
  rows.push(arr?(lateArr?'<b>Tonight</b>: you land late, so there is no sightseeing today: just check in, an easy dinner near the hotel (a convenience store or ramen shop is fine) and an early night.':`<b>Evening, light</b>: ${rl.length?(rl.length>1?'1 or 2 places':'one place')+' close to the hotel, then an easy dinner and an early night to beat jet lag.':'an easy walk around the hotel, an easy dinner and an early night to beat jet lag.'}`):rl.length<=capN?`<b>${rl.length} place${rl.length>1?'s':''} in this area</b>: an easy day, you can see all of them.`:`<b>${rl.length} places in this area</b>. A full day fits about ${cap} of them, so pick the ones you like and take them in any order.`);
  let cum=0;const early=!arr&&!day.xfer&&!first;
  rl.forEach(i=>{if(early&&cum===0)rows.push('<b>Morning</b> (from about 09:30)');if(early&&cum>=200&&!rows.some(x=>/^<b>Afternoon/.test(x)))rows.push('<b>Afternoon</b>');cum+=i.m+15;rows.push(`• <a href="${gm(i)}" target="_blank" style="color:var(--cy)">${i.n}</a> · about ${i.m} min${i.hit?'':' <span style="color:var(--soft)">(nearby)</span>'} <span style="color:var(--soft)">· open in Google Maps</span><span class="ta" data-p="${i.id}"></span>`)});
  if(api.has('place_info')&&rl.length)rows.push(`<button class="go ghost" data-act="ratings" data-ids="${rl.map(i=>i.id).join(',')}">Show Tripadvisor ratings</button>`);
  const used=new Set(d.items.map(x=>x.id));
  const food=[]; // restaurants come from the expansion-phase restaurant list (names, then Google place_id); until then only a Google Maps search
  if(!arr)rows.push(food.length?`<b>Lunch nearby</b>: ${food.map(q=>`<a href="${gm(q)}" target="_blank" style="color:var(--cy)">${q.n}</a>`).join(' · ')}`:`<b>Lunch nearby</b>: 3 restaurants within a short walk (verified list, shown here once the restaurant data is added) · <a href="${near('restaurants')}" target="_blank" style="color:var(--cy)">see restaurants around here in Google Maps</a>`);
  if(!arr)rows.push(`<b>Evening</b>: nightlife ideas around here (izakaya, bars, night views) · <a href="${near('izakaya')}" target="_blank" style="color:var(--cy)">see what is open in Google Maps</a>. You decide on the spot.`);
  if(!u.u)rows.push('<a href="#" style="color:var(--cy)">Book a car (DiscoverCars) / private taxi tour (Viator)</a>');
  html+=`<div class="day"><h4>Day ${day.n} · ${dt(day.n)} · ${title}</h4><div class="it stay">${stay(day,r)}</div><div class="it">${day.trip?'':''}${badge}</div>${day.why?`<div class="it"><span class="badge">layout</span> ${day.why.replace(/</g,'&lt;')}</div>`:''}${rows.map(x=>`<div class="it">${x}</div>`).join('')}</div>`});
 const D=S.depH!=null?S.depH:12,leave=Math.max(5,D-4.5),late=leave>=13;
 html+=`<div class="day"><h4>Day ${p.days.length+1} · ${dt(p.days.length+1)} · Departure</h4><div class="it stay">${stayEnd()}</div><div class="it"><b>Flight</b>: ${S.gout?'home from '+GATE[S.gout].n+' ('+GATE[S.gout].c+')':'back to your airport'}, around ${hh(D)}${S.depH==null?' (assumed: your flight time is not known yet)':''}. Be at the airport 3 h before (check-in and bag drop for an international flight) and allow about 1 to 1.5 h from the city. So <b>leave the hotel around ${hh(leave)}</b>.</div><div class="it">${late?`<b>Morning</b>: a free, light morning near the hotel for last souvenirs (Don Quijote, Pokémon Center, a convenience-store snack run) and one last favourite meal. Pack, and check out by 11:00.`:'<b>Today</b>: no sightseeing, the flight comes first. Check out and go straight to the airport; buy last snacks at the airport.'} Flights link: Aviasales.</div></div>`;
 const nm=i=>i.n,sumRows=p.regions.map((r,i)=>{const ds=p.days.filter(d=>d.regionIdx===i);if(!ds.length)return '';const a=ds[0].n,z=ds[ds.length-1].n;const ev=ds.find(d=>d.evd);const foc=ev?[ev.evd.e[1]]:[...new Set(ds.flatMap(d=>(d.d.items||[]).filter(x=>!x.meal&&x.hit).map(nm)))].slice(0,3);
  return `<tr><td>${a===z?a:a+'-'+z}</td><td>${a===z?dt(a):dt(a)+' - '+dt(z)}</td><td>${r.city}</td><td>${foc.join(', ')||'free time, shopping, rest'}</td><td>${hotN(r)}</td></tr>`}).join('');
 const sumTable=`<div style="overflow-x:auto"><table class="sumtab" style="border-collapse:collapse;width:100%;font-size:.88rem;margin:6px 0"><thead><tr><th>Days</th><th>Dates</th><th>City</th><th>Focus</th><th>Stay</th></tr></thead><tbody>${sumRows}<tr><td>${p.days.length+1}</td><td>${dt(p.days.length+1)}</td><td>Departure</td><td>Flight home</td><td></td></tr></tbody></table></div><style>.sumtab th,.sumtab td{border:1px solid var(--line,#3a3560);padding:5px 8px;text-align:left;vertical-align:top}</style>`;
 const allNames=p.days.flatMap(d=>(d.d.items||[]).map(x=>x.n||'')).join(' ').toLowerCase();const mo=S.start.getUTCMonth()+1,dd=S.start.getUTCDate();
 const tips=['Get a Suica or Pasmo card on day 1 (it also works on phones) and an eSIM or pocket Wi-Fi for maps and translation.'];
 if(p.regions.length>1)tips.push('You change hotels '+(p.regions.length-1)+' time'+(p.regions.length>2?'s':'')+': a small suitcase or a luggage forwarding service (Takkyubin) makes the rail days easier. Keep room in your bag for merchandise.');
 if(/ghibli|universal|usj|nintendo/.test(allNames))tips.push('Timed-ticket places (Ghibli Museum, Universal Studios Japan, Super Nintendo World) sell out weeks ahead: book as soon as the dates are final.');
 tips.push('Book your first hotels now; cities with festivals or events fill up early.');
 if(mo===12&&dd>=22||mo===1&&dd<=5)tips.push('New Year: many shops, restaurants and some sights close from about 29 Dec to 3 Jan, but big shopping areas such as Akihabara open again early in January. Check opening days before you go.');
 if(mo===3&&dd>=18||mo===4&&dd<=10)tips.push('Cherry blossom time: peak dates change every year, so check the forecast; hotels fill up 10 to 12 weeks ahead.');
 if(mo===4&&dd>=24||mo===5&&dd<=6)tips.push('Golden Week (about 29 Apr to 5 May): trains and hotels are very busy and expensive.');
 if(mo===11)tips.push('Autumn leaves peak in mid to late November in Kyoto: book early.');
 if(mo>=12||mo<=2)tips.push('Winter is cold and mostly dry and clear: bring layers and good walking shoes.');
 el(`<div class="card"><h4>Your plan · ${total()} nights · ${month}</h4><p>${p.regions.map(r=>r.city+' '+r.nights).join(' → ')}</p><p>${p.count} places · about ${p.hours} h of visits</p>${sumTable}${html}
 <p class="fine"><b>Good to know</b></p><ul class="fine">${tips.map(x=>'<li>'+x+'</li>').join('')}</ul>
 <p class="fine">${p.left.length?'Left out for lack of nights: '+[...new Set(p.left)].join(', ')+'. ':''}${warn.length?'Warnings: '+[...new Set(warn)].join('; ')+'. ':''}All times are estimates: check Google Maps or Navitime on the day.</p>
 <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button class="go ghost" data-act="print">Save as PDF</button><button class="go ghost" data-act="edit">Change something</button></div></div>`);
 bot('Every Book button opens the list of partners. Have a great trip!');wireActs()}

function finishPend(){const P=PEND;PEND=null;setSend();const s=[...P.sel];user(P.label?P.label():s.join(', '));P.w.remove();P.next(s)}
async function handleTyped(v){const dh=ONTEXT===datesFromText;if(!dh&&backRequest(v))return;if(ONTEXT&&await ONTEXT(v))return;if(dh&&backRequest(v))return;freeChat(v)}
function sendFree(){const v=$('#ft').value.trim();
 if(PEND&&PEND.typed&&v){const P=PEND;PEND=null;$('#ft').value='';P.w.remove();user(v);P.next(v);return}
 if(v&&!(PEND&&PEND.anime)){$('#ft').value='';user(v);handleTyped(v);return}
 if(v&&ONTEXT&&!(PEND&&PEND.anime)){const h=ONTEXT;$('#ft').value='';user(v);if(h(v))return;freeChat(v);return}
 if(PEND&&(PEND.anime||!v)){if(!v){if(PEND.sel.size)finishPend();return}
  $('#ft').value='';user(v);
  const parts=v.split(/[,;]| and /i).map(x=>x.trim()).filter(Boolean);
  if(!api.has('llm_chat')){localAnime(parts);return}
  animeIntake(v);return}
 if(!v)return;$('#ft').value='';user(v);freeChat(v)}
$('#fs').onclick=sendFree;$('#ft').onkeydown=e=>{if(e.key==='Enter')sendFree()};
function animeByName(t){const n=x=>x.toLowerCase().replace(/[.!]/g,'');return DB.A.find(a=>n(a[1])===n(t)||a[0]===t.toLowerCase().replace(/\s+/g,'-'))}
function selectAnime(P,name){P.sel.add(name);[...P.w.children].forEach(c=>{if(c.textContent===name)c.classList.add('on')});if(![...P.w.children].some(c=>c.textContent===name)){const b=document.createElement('button');b.className='chip on';b.textContent=name;b.onclick=()=>{P.sel.has(name)?P.sel.delete(name):P.sel.add(name);b.classList.toggle('on');setSend()};P.w.appendChild(b)}}
function localAnime(parts){const miss=[];parts.forEach(t=>{const a=animeByName(t);if(a)selectAnime(PEND,a[1]);else miss.push(t)});
  bot(miss.length?`Added what I know. I do not have <b>${miss.join(', ')}</b> in the data bank yet, so I will plan around the others and say so in the plan.`:'Added. Press Continue when you are ready.','Engine: typed titles are matched to the 25 anime in the data bank; unknown ones are reported, never invented.');setSend()}
// typed text at the anime step: the model decides what it is (anime names, a whole trip request, a greeting) and fills every later step it can
async function animeIntake(v){const P=PEND;const w=bot('Thinking…');
 const r=await llmStep('revise',v,{where:'Anime',question:LASTQ,brief:{pending_price:S.pendPrice||null},animeList:DB.A.map(a=>a[1])});w.remove();
 if(!r){if(LLMLAST!=='no_credit')bot('The language model did not answer just now, so I read this as anime names only.');localAnime(v.split(/[,;]| and /i).map(x=>x.trim()).filter(Boolean));return}
 const ictx={today:todayU(),iataOf,parseDates,text:v};
 const res=readRevision(r,ictx);const c=res.changes;if(res.answer)bot(res.answer);
 let usedLocal=false;
 if(!Object.keys(c).length&&!res.answer&&!res.clarify){ // the model gave nothing usable: read what plain rules can, and say so
  const lc=readLocal(v,ictx).changes,sc=scanAnime(v,DB.A.map(a=>a[1]));Object.assign(c,lc);if(sc.length)c.anime=[...(c.anime||[]),...sc];usedLocal=Object.keys(c).length>0;
  console.log('[planner] model gave nothing usable; dropped groups:',res.dropped,'raw:',JSON.stringify(r).slice(0,400));
  if(usedLocal)bot('The language model did not give a usable reading, so I read only the clear parts myself.')}
 const names=[],unknown=[];(c.anime||[]).forEach(t=>{const a=animeByName(t)||DB.A.find(a=>a[1].toLowerCase().includes(t.toLowerCase())&&t.length>=4);a?names.push(a[1]):unknown.push(t)});
 delete c.anime;if(res.askPrice)S.pendPrice=res.askPrice;else if(c.price)S.pendPrice=null;const said=applyBrief(c);names.forEach(n=>selectAnime(P,n));setSend();
 const parts=[];if(names.length)parts.push('anime <b>'+names.join(', ')+'</b>');said.filter(Boolean).forEach(x=>parts.push(x));
 const miss=unknown.length?` I do not have <b>${unknown.join(', ')}</b> in the data bank yet, so I will plan around the others and say so in the plan.`:'';
 if(!parts.length&&!unknown.length){if(res.clarify)bot(res.clarify);else if(!res.answer)bot(res.dropped.length?'I could not confirm '+res.dropped.join(', ')+' from your own words, so I left it out. Please say it again a little more directly.':'The language model returned nothing I can use for that message. Please try again, or use the buttons.');return}
 if(P.sel.size&&!res.askPrice&&(said.length||c.price||c.mix||c.stay||c.tr)){bot('I understood: '+parts.join('; ')+'.'+miss+(res.clarify?' '+res.clarify:''));gnote();PEND=null;P.w.remove();setSend();P.next([...P.sel]);return}
 bot((parts.length?'I understood: '+parts.join('; ')+'.':'')+miss+(P.sel.size?' Press Continue when you are ready, or tell me more.':' Anime is optional: pick one, type one, or press "Not sure / none".')+(res.clarify?' '+res.clarify:''));gnote()}
function partnerLinks(h){const b=h.booking||{};const o=[];if(b.agoda_url)o.push(['Agoda',b.agoda_url]);if(b.trip_url)o.push(['Trip.com',b.trip_url]);if(b.hotels_url)o.push(['Hotels.com',b.hotels_url]);if(typeof b.booking_url==='string'&&/(^|\.)booking\.com\//.test(b.booking_url.replace(/^https?:\/\//,'')))o.push(['Booking.com',b.booking_url]);return o}
// arrival half day: no sightseeing unless the flight lands in the morning (then sightseeing starts in the afternoon); unknown landing = noon
const NOSIGHT=()=>!(S.arrH!=null&&S.arrH<12);
const ORG={IST:[41,29],LON:[51.5,-0.1],DXB:[25.2,55.4],NYC:[40.7,-74],SIN:[1.4,103.9],PAR:[48.9,2.4],BER:[52.4,13.5],FRA:[50,8.6],DOH:[25.3,51.6],THR:[35.4,51.2],LAX:[34,-118.4],SYD:[-33.9,151.2],YTO:[43.7,-79.4],AMS:[52.3,4.8],MAD:[40.5,-3.6],ROM:[41.8,12.2],MOW:[55.4,37.9],DEL:[28.6,77.1],BKK:[13.7,100.7]};
// most long flights to Japan land the next day: estimate that from the distance (exact times are not in cached data)
function arrOff(){const o=ORG[iataOf(S.origin)];if(!o)return 0;return km(o[0],o[1],35.7,139.7)>=6500?1:0}
const IATA={istanbul:'IST',london:'LON',dubai:'DXB','new york':'NYC',singapore:'SIN',paris:'PAR',berlin:'BER',frankfurt:'FRA',doha:'DOH',tehran:'THR','los angeles':'LAX',sydney:'SYD',toronto:'YTO',amsterdam:'AMS',madrid:'MAD',rome:'ROM',moscow:'MOW',delhi:'DEL',bangkok:'BKK'};
const iataOf=(t)=>{const s=String(t||'').trim();if(/^[A-Za-z]{3}$/.test(s))return s.toUpperCase();return IATA[s.toLowerCase()]||null};
const GCODE={Tokyo:'tokyo',Osaka:'osaka',Nagoya:'NGO',Fukuoka:'FUK'};
async function liveFares(pick){const out=pick.map(()=>null);const o=iataOf(S.origin);if(!o||!api.has('flights')||!pick.length)return out;
 const gins=[...new Set(pick.map(c=>c.gin))];
 const res=await Promise.all(gins.map(g=>api.post('flights',{origin:o,destination:GCODE[g]||'tokyo',depart:isoD(S.start),nights:S.days,adults:S.pax||1,currency:'USD'})));
 pick.forEach((c,i)=>{const r=res[gins.indexOf(c.gin)];const hit=(r&&r.offers||[]).find(x=>x.depart===isoD(c.out)&&x.return===isoD(c.back));if(hit)out[i]=hit});
 return out}
async function livePrices(p){if(!api.has('hotel_price'))return;
 p.regions.forEach(async(r,i)=>{if(r.hotel.none)return;const list=r.hotel.list;const start=S.start?addD(S.start,0):UTC(2027,4,10);
  let off=0;for(let k=0;k<i;k++)off+=p.regions[k].nights;const ci=addD(start,off);
  const res=await api.post('hotel-prices',{hotels:list.map(h=>({id:h[5],name:h[0],prefecture:(H.get(h[5])||{}).prefecture,agoda_hotel_id:(H.get(h[5])||{}).agoda_hotel_id||null})),checkin:isoD(ci),checkout:isoD(addD(ci,r.nights)),adults:S.nAd||S.pax||2,children:S.nCh||0,currency:'USD'});
  if(!res||!res.prices)return;Object.entries(res.prices).forEach(([id,v])=>{if(!v.per_night)return;document.querySelectorAll(`[data-live="${id}"]`).forEach(e=>{e.textContent=`About $${Math.round(v.per_night)} per night for these dates (live from Agoda, test)`;e.style.color='var(--cy)'});
   document.querySelectorAll(`[data-price="${id}"]`).forEach(e=>{e.textContent=`about $${Math.round(v.per_night)} / night`})})})}
function wireActs(){log.querySelectorAll('[data-act]').forEach(b=>{if(b._w)return;b._w=1;b.onclick=async()=>{const a=b.dataset.act;
  if(a==='print')print();else if(a==='edit')bot('Type what you want changed in the box below. Changes to a finished plan are not wired in this test version, so start again from the stay questions if needed.');
  else if(a==='ratings'){b.disabled=true;b.textContent='Loading…';const ids=b.dataset.ids.split(',');const r=await api.post('place-info',{places:ids.map(id=>{const p=PLALL.find(x=>x.id===id);return {id,name:p.n,lat:p.la,lng:p.lo}})});
   let n=0;Object.entries((r&&r.places)||{}).forEach(([id,i])=>{if(!i.rating)return;log.querySelectorAll(`.ta[data-p="${id}"]`).forEach(e=>{e.textContent=` · Tripadvisor ${i.rating}/5${i.reviews?' ('+i.reviews+' reviews)':''}`;e.style.color='var(--cy)'});n++});b.textContent=n?'Ratings loaded':'No Tripadvisor match for these places'}}})}
const LAB={mix:{anime_only:'Anime only',mostly_anime:'Mostly anime + some traditional',equal_mix:'Equal mix'},tr:{rail_only:'Rail and metro only',rail_taxi:'Mix, you decide',rent_car:'I will rent a car'},band:{budget:'Budget',mid:'Mid',premium:'Premium',luxury:'Luxury'},cat:{'anime-pilgrimage':'Anime Pilgrimage','manga-sleepover':'Manga Sleepover','otaku-districts':'Otaku Districts','capsule-cyberpunk':'Capsule / Cyberpunk','character-themed':'Character Themed',ryokan:'Traditional Ryokan'}};
function gnote(){if(S.explainGender){S.explainGender=0;bot(GENDER_WHY)}}
function applyBrief(c){S.txt=S.txt||{};const said=[];
 if(c.origin){S.origin=c.origin;S.txt.origin=1;said.push('flying from <b>'+c.origin+'</b>')}
 if(c.dates){const d=c.dates;if(d.from&&d.from>=todayU()){S.start=d.from;S.winW=d.to?dayDiff(d.to,d.from):0;S.flex=S.winW>0}if(d.min){S.days=d.min;S.daysMax=Math.max(d.max||d.min,d.min);S.flex=S.flex||S.daysMax>S.days;if(S.N)S.N=S.days}else if(d.from)S.daysMax=S.days;S.evNo=[];S.txt.dates=1;
  said.push((d.from?'start <b>'+fmtD(S.start)+(S.winW>0?' to '+fmtD(d.to):'')+'</b>':'')+(d.min?(d.from?', ':'')+'<b>'+S.days+(S.daysMax>S.days?' to '+S.daysMax:'')+' days</b>':''))}
 if(c.travellers){const t=c.travellers;let nm,nw;const nk=(t.kids!=null?t.kids:(S.nCh||0));
  if(t.adults){nm=0;nw=0;S.adultsOnly=t.adults;S.men=null;S.women=null}else{nm=t.men!=null?t.men:(S.men!=null?S.men:0);nw=t.women!=null?t.women:(S.women!=null?S.women:0);S.adultsOnly=0;S.men=nm;S.women=nw}
  const ad=S.adultsOnly||nm+nw;S.pax=ad+nk;S.nAd=Math.max(1,ad);S.nCh=nk;S.kids=nk>0;if(t.pet!=null)S.pets=t.pet;
  S.who=(S.adultsOnly?[[S.adultsOnly,'adult','adults'],[nk,'child','children']]:[[nm,'man','men'],[nw,'woman','women'],[nk,'child','children']]).filter(x=>x[0]>0).map(x=>x[0]+' '+(x[0]===1?x[1]:x[2])).join(', ')||S.who;
  S.needs=[];if(S.pets)S.needs.push('Travelling with a pet');if(!S.adultsOnly){if(nm===0&&nw>0)S.needs.push('Women only');if(nw===0&&nm>0)S.needs.push('Men only')}S.genderGrp=genderGroup({men:S.men,women:S.women,adultsOnly:S.adultsOnly});if(S.adultsOnly)S.explainGender=1;S.txt.who=1;said.push('travellers: <b>'+S.who+'</b>')}
 if(c.cities){S.cities=c.cities;said.push('<b>'+(c.cities.min===c.cities.max?c.cities.min:c.cities.min+' to '+c.cities.max)+' cities</b> (noted as a preference)')}
 if(c.cabin){S.cabin=c.cabin;S.txt.cabin=1;said.push('cabin <b>'+c.cabin.join(' / ')+'</b>')}
 const early=CUR<7;S.pre=S.pre||{};
 if(c.price){if(early)S.pre.price={n:c.price.n,tier:c.price.tier,orig:c.price.orig};else setPrice(c.price.n,c.price.tier,c.price.orig);said.push(c.price.tier&&!c.price.n?'<b>'+c.price.tier+'</b> hotels':'up to <b>'+priceTxt(c.price)+'</b> a night')}
 if(c.mix){if(early)S.pre.mix=c.mix;else S.mix=c.mix;said.push('<b>'+c.mix+'</b>')}
 if(c.stay){if(early)S.pre.stay=c.stay;else S.stay=c.stay;said.push('stay style <b>'+c.stay.join(', ')+'</b>')}
 if(c.tr){S.tr=c.tr;said.push('<b>'+c.tr+'</b>')}
 if(c.anime){const names=c.anime.map(t=>Object.keys(ALABEL).find(k=>k.toLowerCase()===t.toLowerCase())||Object.keys(ALABEL).find(k=>k.toLowerCase().includes(t.toLowerCase())||t.toLowerCase().includes(k.toLowerCase()))).filter(Boolean);
  if(names.length){S.anime=[...new Set([...(S.anime||[]).filter(a=>a!=='Not sure / none'),...names])];said.push('anime <b>'+names.join(', ')+'</b>')}else said.push('(I do not have that anime in the data bank yet)')}
 return said}
let CUR=0;
async function freeChat(v){
 // typed text that no step read itself: the model works out what changed (or asks one question), the step then runs again with it
 const w=bot('Thinking…');
 const ctx={today:todayU(),iataOf,parseDates,text:v};
 const brief={pending_price:S.pendPrice||null,arrival_in_japan:S.start?isoD(S.start)+(S.arrH!=null?' '+Math.floor(S.arrH)+':'+String(Math.round((S.arrH%1)*60)).padStart(2,'0'):' (time not confirmed)'):null,departure_from_japan:S.flyBack?isoD(S.flyBack)+(S.depH!=null?' '+Math.floor(S.depH)+':'+String(Math.round((S.depH%1)*60)).padStart(2,'0'):' (time not confirmed)'):null,origin:S.origin,start:S.start?isoD(S.start):null,days:S.days,travellers:S.who,cabin:S.cabin,budget:S.b,mix:S.mix,stay:S.stay,transport:S.tr};
 const r=await llmStep('revise',v,{where:STEPS[CUR],question:LASTQ,brief});
 let res=r?readRevision(r,ctx):{changes:{},clarify:null,answer:null};
 if(!Object.keys(res.changes).length&&!res.clarify&&!res.answer)res=readLocal(v,ctx);
 if(res.askPrice)S.pendPrice=res.askPrice;else if(res.changes.price)S.pendPrice=null;
 w.remove();
 const c=res.changes;if(res.answer&&Object.keys(c).length)bot(res.answer);
 if(!Object.keys(c).length){
  if(res.answer)bot(res.answer);
  if(res.clarify||!res.answer)bot(res.clarify||(r?'I could not tell what you want to change. Tell me, for example, "leave on Feb 5", "fly from London" or "up to $100 a night", or use the buttons.':'I could not read that without the chat connector. Please use the buttons, or type something like "fly from London on Feb 5".'));return false}
 const said=applyBrief(c);
 const next=whatNext(c,CUR);
 bot('Updated: '+said.filter(Boolean).join('; ')+'.'+(res.clarify?' '+res.clarify:''));gnote();
 const go=f=>{clearChips();ONTEXT=null;f()};
 if(next==='events'){bot('Checking events and flights again for the new dates.');go(evCheck)}
 else if(next==='flights'){bot('Searching flights again.');go(flights)}
 else if(next==='sketches'){bot('Rebuilding the route options with this.');go(sketches)}
 else if(CUR===1&&(!S.origin||!S.who)){go(!S.origin?qOrigin:q5)}
 else if(CUR===2){go(S.start&&S.days?evCheck:qDates)}
 else if(CUR>=4&&CUR<=6){go(!S.mix?q2:!S.stay?q3:!S.b?qPrice:!S.tr?q6:spareStep)}
 return true
}

start();

}
