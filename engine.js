(function(root,factory){if(typeof module==='object')module.exports=factory();else root.Sub20=factory()})(this,function(){
const DAY=86400000, days=['Zo','Ma','Di','Wo','Do','Vr','Za'];
const dateKey=d=>{d=new Date(d);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const from=s=>new Date(s+'T12:00:00'), add=(s,n)=>{let d=from(s);d.setDate(d.getDate()+n);return dateKey(d)},diff=(a,b)=>Math.round((from(a)-from(b))/DAY), weekday=s=>from(s).getDay(),today=()=>dateKey(new Date());
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)), num=(v,d=0)=>Number.isFinite(+v)?+v:d;
const seconds=s=>{let m=String(s).trim().match(/^(\d{1,3}):([0-5]\d)$/);return m?+m[1]*60+ +m[2]:null};
const time=s=>{s=Math.round(s);return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')};
const pace=s=>time(s)+'/km';
const phase=(i,n)=>n<=7?'Taper':i>=n-7?'Taper':i/n<.32?'Basis':i/n<.65?'Opbouw':'Race-specifiek';
const activitiesAt=(state,d)=>(state.activities||[]).filter(a=>a.date===d||(!a.date&&+a.day===weekday(d)));
// Completed activities use stable IDs in the existing encrypted activities array.
// Legacy daily running logs remain valid; arbitrary runs can coexist on one date.
const completedActivities=state=>(state.activities||[]).filter(a=>a&&a.completed===true&&typeof a.date==='string');
function runningRecords(state){
 const legacy=(state.logs||[]).filter(l=>l.status==='done');
 const additional=completedActivities(state).filter(a=>a.sportCode==='run').map(a=>({...a,title:a.title||'Looptraining',minutes:num(a.duration),distance:num(a.distance),status:'done'}));
 return [...legacy,...additional];
}
function latestRunTime(state,d=today()){
 const record=runningRecords(state).filter(l=>l.date<=d&&diff(d,l.date)<=180&&num(l.distance)>=4.95&&num(l.distance)<=5.15&&seconds(l.result)>=750&&seconds(l.result)<=7200).sort((a,b)=>b.date.localeCompare(a.date)||num(b.ts)-num(a.ts))[0];
 return record?seconds(record.result):seconds(state.profile?.recent5k)||seconds(state.profile?.pb)||0;
}
function bestRunTime(state){
 const results=[seconds(state.profile?.pb),...runningRecords(state).filter(l=>num(l.distance)>=4.95&&num(l.distance)<=5.15).map(l=>seconds(l.result))].filter(t=>t>=750&&t<=7200);
 return results.length?Math.min(...results):null;
}
function sportKey(a){
 if(a.sportCode)return a.sportCode;
 const sport=String(a.sport||'').toLowerCase();
 if(/voetbal|football/.test(sport))return 'football';
 if(/wielrennen|cycling|fietsen/.test(sport))return 'cycling';
 if(/kracht|fitness|strength/.test(sport))return 'strength';
 if(/zwemmen|swimming/.test(sport))return 'swimming';
 return sport;
}
function loadActivitiesAt(state,d){
 const all=activitiesAt(state,d),actual=new Set(all.filter(a=>a.completed).map(sportKey));
 // An actual logged session substitutes for a matching scheduled sport on the same day.
 const fulfilled=new Set(all.filter(a=>a.completed&&a.plannedId).map(a=>a.plannedId));return all.filter(a=>a.completed||!fulfilled.has(a.id)&&(a.manualTraining===true||!actual.has(sportKey(a))));
}
const isStrength=a=>a.sportCode==='strength'||/kracht|strength|fitness/i.test(String(a.sport||''));
function strengthPlan(state,runs,start=today(),end=state.profile.race){
 const p=state.profile||{},all=state.activities||[],done=completedActivities(state),recordedRuns=runningRecords(state);
 if(p.strengthEnabled===false||p.health==='hold'||num(p.age,25)<18||diff(end,start)<=7)return [];
 const fromWeek=d=>add(d,-((weekday(d)+6)%7)),limit=Math.min(365,Math.max(0,diff(end,start))),planned=[];
 const established=done.filter(a=>isStrength(a)&&a.date<=start&&diff(start,a.date)<=35).length>=2;
 const max=established?2:1, runDates=new Map(runs.map(s=>[s.date,s]));
 const loadAt=d=>activitiesAt(state,d).filter(a=>!(a.completed&&a.sportCode==='run'));
 const existingStrength=all.filter(a=>isStrength(a));
 const strengthDates=d=>existingStrength.some(a=>a.date===d||!a.date&&num(a.day)===weekday(d));
 const adjacentHard=d=>[-1,0,1].some(i=>{let k=add(d,i),r=runDates.get(k);return r?.hard||r?.type==='long'||activitiesAt(state,k).some(a=>num(a.rpe)>=7)||recordedRuns.some(l=>l.date===k&&num(l.rpe)>=7);});
 for(let i=0;i<limit;i++){
  const d=add(start,i),w=fromWeek(d),s=runDates.get(d);
  if(diff(end,d)<=7||!(p.days||[]).map(Number).includes(weekday(d))||state.unavailable?.includes(d)||currentCheck(state,d)!=='normal'||adjacentHard(d))continue;
  if(loadAt(d).length||s&&s.type!=='easy'&&s.type!=='walkrun'&&s.type!=='rest')continue;
  if([-1,0,1].some(k=>strengthDates(add(d,k)))||planned.some(x=>Math.abs(diff(d,x.date))<2))continue;
  const dates=Array.from({length:7},(_,j)=>add(w,j));
  const existing=dates.filter(strengthDates).length;
  if(existing+planned.filter(x=>fromWeek(x.date)===w).length>=max)continue;
  // Do not fill the last non-sport/non-run recovery day.
  const occupied=dates.filter(k=>runDates.get(k)&&runDates.get(k).type!=='rest'||activitiesAt(state,k).length||planned.some(x=>x.date===k));
  if(!occupied.includes(d)&&occupied.length>=6)continue;
  // Conservative, technique-first assistance; not a maximal lifting or plyometric program.
  const variant=(planned.length+done.filter(isStrength).length)%2?'B':'A';
  planned.push({date:d,variant,minutes:established?25:20,sets:established?2:1,rpe:established?'5–6':'4–5',paired:!!s&&s.type!=='rest'});
 }
 return planned;
}
const block=(state,d)=>{let dates=[d];for(let n=1;n<=2;n++) dates.push(add(d,n),add(d,-n));return dates.some(k=>{
 let delta=Math.abs(diff(k,d));return loadActivitiesAt(state,k).some(a=>num(a.rpe)>=7 && delta<=1) || runningRecords(state).some(a=>a.date===k&&num(a.rpe)>=7&&delta<=1);
})};
function currentCheck(state,d){let records=[...(state.checks||[]),...runningRecords(state),...completedActivities(state).filter(a=>a.sportCode!=='run')].filter(x=>x.date<=d).sort((a,b)=>b.date.localeCompare(a.date)||((b.ts||0)-(a.ts||0))||Number(b.pain==='yes'||b.health==='ill')-Number(a.pain==='yes'||a.health==='ill'));let latest=records[0];if(!latest)return 'normal';let age=diff(d,latest.date);if(latest.pain==='yes'||latest.health==='ill'||latest.health==='pain')return 'hold';if(age<=2&&(num(latest.fatigue)>=4||num(latest.sleep)===1||num(latest.rpe)>=9||latest.energy==='low'))return 'light';return 'normal'}
function plan(state,start=today(),end=state.profile.race){
 const p=state.profile,n=Math.max(0,Math.min(365,diff(end,start))), weeks=Math.ceil(n/7);
 if(!p||!p.race||diff(end,start)<0)return [];
 let level=p.level, count=clamp(num(p.frequency,3),1,7), km=Math.max(0,num(p.km)), known=latestRunTime(state,start), baseline=known?known/5:0;
 const novice=level==='beginner'||count<2||km<8||num(p.age,25)<18, existing=Math.min(count, p.days.length), maxRuns=novice?Math.min(3,existing):Math.min(5,existing),
 daysAvail=p.days.map(Number), result=[], planHard=[];
 const actual=runningRecords(state).filter(l=>l.distance>0&&diff(start,l.date)>0&&diff(start,l.date)<=14);
 const recent=actual.reduce((s,l)=>s+num(l.distance),0)/2, baselineKm=actual.length>=3?Math.min(km||recent,recent):km;
 let baselineMin=baselineKm>0?baselineKm*((baseline||420)+80)/60:Math.min(45,maxRuns*15);
 for(let w=0;w<weeks;w++){
   const dates=Array.from({length:Math.min(7,n-w*7)},(_,i)=>add(start,w*7+i)),ownRunDays=dates.filter(d=>activitiesAt(state,d).some(a=>a.manualTraining===true&&sportKey(a)==='run')),ownMinutes=ownRunDays.reduce((sum,d)=>sum+loadActivitiesAt(state,d).filter(a=>sportKey(a)==='run').reduce((n,a)=>n+num(a.duration),0),0);let candidates=[];
   for(let j=0;j<7&&w*7+j<n;j++){let d=add(start,w*7+j);if(!ownRunDays.includes(d)&&daysAvail.includes(weekday(d))&&!loadActivitiesAt(state,d).some(a=>num(a.rpe)>=6)&&!(state.unavailable||[]).includes(d))candidates.push(d)}
   // Select evenly across available dates; prioritize the days with least external load.
   const sportDays=Array.from({length:7},(_,i)=>add(start,w*7+i)).filter(d=>loadActivitiesAt(state,d).some(a=>num(a.rpe)>=4)).length;const occupied=dates.filter(d=>ownRunDays.includes(d)||loadActivitiesAt(state,d).some(a=>num(a.rpe)>=4)).length;const runLimit=Math.max(0,Math.min(maxRuns-ownRunDays.length,6-occupied));let selected=[];if(candidates.length>runLimit){for(let k=0;k<runLimit;k++)selected.push(candidates[Math.round(k*(candidates.length-1)/Math.max(1,runLimit-1))])}else selected=candidates;
   selected=Array.from(new Set(selected));
   let phaseName=phase(Math.max(0,diff(start,p.start||start))+w*7,Math.max(1,diff(end,p.start||start))), weekly=baselineMin*(1+Math.min(.20,Math.floor(w/2)*.04));
   // Future growth is provisional; actual results override baseline on every recalculation.
   weekly*=sportDays>=3?.75:sportDays>=2?.88:1;if(w>0&&w%4===3)weekly*=.83;if(phaseName==='Taper')weekly*=.60;weekly=Math.max(0,weekly-ownMinutes);
   const externalHard=Array.from({length:7},(_,i)=>add(start,w*7+i)).reduce((a,d)=>a+loadActivitiesAt(state,d).filter(x=>num(x.rpe)>=7).length,0);
   let hardLimit=novice||n<8||selected.length<2||phaseName==='Basis'&&w===0?0:Math.min(1,Math.max(0,2-externalHard));
   let hardDate=selected.find(d=>!block(state,d)&&!planHard.some(h=>Math.abs(diff(d,h))<=1)&&currentCheck(state,d)==='normal'&&diff(end,d)>3);
   let remaining=weekly;
   for(let d of selected){
      let check=currentCheck(state,d),type='easy', cap=clamp(num(p.minutes,40),10,120), minutes=Math.min(cap,Math.max(8,Math.floor(weekly/Math.max(1,selected.length))));
      let long=d===selected[selected.length-1]&&selected.length>=3&&!novice&&!block(state,d)&&hardDate!==d&&phaseName!=='Taper';
      if(check==='hold'||p.health==='hold'){type='rest';minutes=0}
      else if(novice){type='walkrun';minutes=Math.min(minutes,25)}
      else if(hardLimit&&d===hardDate&&check==='normal'&&minutes>=26&&remaining>=minutes){type=phaseName==='Race-specifiek'?'interval':(phaseName==='Opbouw'&&w%2===0?'tempo':'fartlek');planHard.push(d)}
      else if(long&&check==='normal'){type='long';minutes=Math.min(cap,Math.floor(minutes*1.15))}
      if(block(state,d)&&!hardLimit&&type!=='rest')minutes=Math.min(minutes,25);if(check==='light'&&type!=='rest'){type=novice?'walkrun':'easy';minutes=Math.min(minutes,20)}
      if(diff(end,d)<=2&&type!=='rest'){type='easy';minutes=Math.min(minutes,15)}
      minutes=Math.max(0,Math.min(minutes,Math.floor(remaining)));remaining-=minutes;if(['interval','tempo','fartlek'].includes(type)&&minutes<26)type='easy';if(minutes<8){type='rest';minutes=0}
      result.push(session(d,type,minutes,baseline,phaseName,check));
   }
 }
 // The event is a goal, not a medical clearance or a guaranteed sub-20 effort.
 result.push(session(end,currentCheck(state,end)==='hold'||p.health==='hold'?'rest':'race',0,baseline,'Wedstrijddag',currentCheck(state,end)));
 return result.sort((a,b)=>a.date.localeCompare(b.date))
}
const labels={easy:['Rustige duurloop','Easy run'],long:['Langere duurloop','Long run'],walkrun:['Wandelen / lopen','Run / walk'],interval:['Intervaltraining','Intervals'],tempo:['Drempeltraining','Threshold'],fartlek:['Versnellingen','Strides'],rest:['Rust & herstel','Rest & recovery'],race:['Wedstrijddag','Race day']};
function session(date,type,minutes,p,ph,check){
 const easy=p?pace(p+75)+' – '+pace(p+125):'Praattest / RPE 2–3';
 let steps=[],desc='',intensity='RPE 2–3',target=easy,hard=false;
 if(type==='rest'){desc='Neem rust. Forceer geen training bij pijn of ziekte.';target='—'}
 else if(type==='race'){desc='Loop alleen als je fit bent. Kies een realistisch tempo op basis van recente prestaties.';intensity='Wedstrijd';target=p?pace(p):'Op gevoel';}
 else if(type==='walkrun'){target='RPE 2–3';steps=[['Rustig wandelen',Math.min(5,Math.floor(minutes/3))],['Wandel/loop afwisselend (1–2 min lopen)',Math.max(0,minutes-2*Math.min(5,Math.floor(minutes/3)))],['Rustig wandelen',Math.min(5,Math.floor(minutes/3))]];desc='Bouw loopgewenning op, zonder tempo na te jagen.'}
 else if(['interval','tempo','fartlek'].includes(type)){
  hard=true;let warm=10,cool=7,work=Math.max(0,minutes-warm-cool);
  if(type==='interval'){let reps=Math.max(2,Math.min(6,Math.floor(work/4)));steps=[['Inlopen',warm]];for(let i=0;i<reps;i++)steps.push(['Vlot maar beheerst',2],['Rustig dribbelen',2]);if(work-reps*4>0)steps.push(['Rustig lopen',work-reps*4]);steps.push(['Uitlopen',cool]);intensity='RPE 7–8';target=p?pace(p+5)+' – '+pace(p+20):'RPE 7–8';desc='Werk gecontroleerd aan snelheid en loopefficiëntie.'}
  else if(type==='tempo'){steps=[['Inlopen',warm],['Beheerst stevig',work],['Uitlopen',cool]];target=p?pace(p+20)+' – '+pace(p+40):'RPE 6–7';intensity='RPE 6–7';desc='Train een stevig, vol te houden tempo.'}
  else {steps=[['Inlopen',warm],['Rustig lopen met 4 × 20 sec vlot, volledig herstel',work],['Uitlopen',cool]];intensity='RPE 5–7 kort';target='Ontspannen versnellen';desc='Stimuleer techniek zonder maximaal te sprinten.'}
 }else{let warm=Math.min(5,Math.floor(minutes/3));steps=[['Rustig starten',warm],['Ontspannen lopen',minutes-2*warm],['Uitlopen',warm]];desc=type==='long'?'Vergroot je aerobe basis op comfortabel tempo.':'Bouw aerobe conditie op met weinig vermoeidheid.'}
 return {date,type,title:labels[type][0],minutes,phase:ph,check,steps,desc,intensity,target,hard,km:minutes&&p?+(minutes*60/(p+100)).toFixed(1):null};
}
// Manual schedule overrides survive the rolling plan, profile edits and sync.
// Keep a small immutable description of the session, not a second training log.
const moveTypes=new Set(['easy','long','walkrun','interval','tempo','fartlek']);
const movePhases=new Set(['Basis','Opbouw','Race-specifiek','Taper']);
const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&dateKey(from(d))===d;
function cleanMoves(moves){
 const out={};
 for(const [origin,v] of Object.entries(moves&&typeof moves==='object'&&!Array.isArray(moves)?moves:{}).slice(0,1000)){
  if(!validDay(origin))continue;
  if(validDay(v)){out[origin]=v;continue;}
  if(v&&validDay(v.to)&&moveTypes.has(v.type)&&Number.isFinite(+v.minutes)&&+v.minutes>=8&&+v.minutes<=120){
   out[origin]={to:v.to,type:v.type,minutes:Math.round(+v.minutes),phase:movePhases.has(v.phase)?v.phase:'Basis'};
  }
 }
 return out;
}
function makeMove(s,to){const original=s.move||s;return {to,type:original.type,minutes:original.minutes,phase:original.phase};}
function canMoveSession(s,state,start=today()){
 return !!(s&&s.date>=start&&s.date<state.profile.race&&moveTypes.has((s.move||s).type)&&!(state.logs||[]).some(l=>l.date===s.date)&&!runningRecords(state).some(l=>l.date===s.date));
}
function moveBlock(state,plans,s,d,start=today()){
 const original=s.move||s, origin=s.origin||s.date, end=state.profile.race;
 if(!validDay(d)||d<start||d>=end||Math.abs(diff(d,origin))>7)return 'date';
 if((state.logs||[]).some(l=>l.date===d)||runningRecords(state).some(l=>l.date===d))return 'logged';
 if((state.unavailable||[]).includes(d))return 'unavailable';
 if(plans.some(x=>x.date===d&&x.date!==s.date&&(x.type!=='rest'||x.move)))return 'occupied';
 if(activitiesAt(state,d).some(a=>num(a.rpe)>=4||a.manualTraining===true&&sportKey(a)==='run'))return 'sport';
 if(state.profile.health==='hold'||currentCheck(state,d)!=='normal')return 'recovery';
 const hard=['interval','tempo','fartlek'].includes(original.type);
 if(hard&&diff(end,d)<=3||original.type==='long'&&diff(end,d)<=2)return 'race';
 if(hard&&(block(state,d)||plans.some(x=>x.date!==s.date&&x.hard&&Math.abs(diff(x.date,d))<=1)))return 'recovery';
 return '';
}
function applyMoves(state,plans,start=today()){
 const clean=cleanMoves(state.moves), end=state.profile.race, reservations=[];
 const destinations=new Set();
 for(const [origin,v] of Object.entries(clean).sort(([a],[b])=>a.localeCompare(b))){
  const s=plans.find(x=>x.date===origin);
  const rec=typeof v==='string'&&s&&moveTypes.has(s.type)?makeMove(s,v):v;
  if(!rec||typeof rec==='string'||origin>=end||rec.to>=end||Math.abs(diff(rec.to,origin))>7||destinations.has(rec.to))continue;
  if(origin<start&&rec.to<start)continue;
  reservations.push({origin,...rec});destinations.add(rec.to);
 }
 const removed=new Set(reservations.flatMap(r=>[r.origin,r.to]));
 const result=plans.filter(s=>!removed.has(s.date)||s.type==='race');
 const baseline=latestRunTime(state,start)/5;
 for(const r of reservations){
  if(r.to<start||(state.logs||[]).some(l=>l.date===r.to)||runningRecords(state).some(l=>l.date===r.to))continue;
  const stub={date:r.to,origin:r.origin,move:r};
  // Respect new sport commitments and recovery changes after rescheduling.
  const reason=moveBlock(state,result,stub,r.to,start);
  const cap=clamp(num(state.profile.minutes,40),10,120);
  const type=reason?'rest':r.type, minutes=reason?0:Math.min(r.minutes,cap);
  const moved=session(r.to,type,minutes,baseline,r.phase,currentCheck(state,r.to));
  if(reason){moved.desc='Deze verplaatste training vraagt een nieuwe planning door een gewijzigde sportactiviteit of herstelstatus.';}
  result.push({...moved,origin:r.origin,move:r,moveBlocked:reason});
 }
 return result.sort((a,b)=>a.date.localeCompare(b.date));
}

// Illustrative, uncalibrated scenario model: not a clinical or statistically validated prediction.
// Use actual 5K times only, avoid extrapolating a trend beyond twelve weeks.
function goalChance(state,asOf=today()){
 const p=state.profile||{},remaining=validDay(p.race)?diff(p.race,asOf):NaN,target=1200;
 if(!Number.isFinite(remaining)||remaining<0)return {available:false,reason:'past'};
 const validTime=v=>{const t=seconds(v);return t>=750&&t<=7200?t:null;};
 const byDate=new Map();
 for(const l of runningRecords(state)){
  const value=validTime(l.result);
  if(l.status!=='done'||!value||!validDay(l.date)||l.date>asOf||diff(asOf,l.date)>180||num(l.distance)<4.95||num(l.distance)>5.15)continue;
  const old=byDate.get(l.date);if(!old||value<old)byDate.set(l.date,value);
 }
 const series=Array.from(byDate,([date,value])=>({date,value})).sort((a,b)=>a.date.localeCompare(b.date)).slice(-10);
 const recent=validTime(p.recent5k),pb=validTime(p.pb),last=series[series.length-1];
 const reference=last?.value||recent||pb;
 if(!reference)return {available:false,reason:'missing'};
 const age=last?diff(asOf,last.date):null,source=last?'logged':recent?'profile':'pb',slopes=[];
 for(let i=0;i<series.length;i++)for(let j=i+1;j<series.length;j++){
  const days=diff(series[j].date,series[i].date);
  if(days>=14&&days<=120)slopes.push(7*Math.log(series[j].value/series[i].value)/days);
 }
 slopes.sort((a,b)=>a-b);
 const middle=slopes.length?(slopes[Math.floor((slopes.length-1)/2)]+slopes[Math.ceil((slopes.length-1)/2)])/2:0;
 const useTrend=slopes.length>0&&age<=45;
 const rate=useTrend?clamp(middle*(series.length-1)/(series.length+1),-.005,.005):0;
 const weeks=Math.min(84,remaining)/7,projected=reference*Math.exp(rate*weeks);
 // Deliberately assumed rather than empirically calibrated dispersion. More time or
 // fewer observations means wider scenarios, never a guaranteed improvement.
 const spread=Math.max(15,reference*(.012+.003*weeks+(useTrend?0:.015)+(age===null||age>30?.01:0)));
 const fraction=1/(1+Math.exp((projected-target)/spread));
 const percent=Math.round(fraction*20)*5;
 return {available:true,percent,reference,source,date:last?.date||null,remaining,count:series.length,trend:useTrend,illustrative:true};
}
function feasibility(p){let t=seconds(p.recent5k)||seconds(p.pb),n=diff(p.race,today());if(!t||p.level==='beginner')return 'Bouw eerst een comfortabele 5 km op. Een Sub 20-datum is voorlopig een ambitie, geen voorspelling.';if(t<1200)return 'Je ingevoerde record is al onder 20 minuten. Focus op een duurzame volgende race.';if(n<28||t>1500||n<70&&t>1320)return 'Sub 20 op deze datum is onzeker. Kies desnoods een tussendoel rond je huidige niveau of verplaats de race.';return 'Je traject heeft ruimte om te trainen, maar Sub 20 is nooit gegarandeerd. Evalueer op basis van echte resultaten.'}
function pacing(t,mode){let parts=Array(5).fill(Math.floor(t/5)),rem=t-parts[0]*5;for(let i=0;i<rem;i++)parts[4-i]++;if(mode==='negative'){parts[0]+=5;parts[1]+=2;parts[3]-=2;parts[4]-=5}return parts.map((v,i)=>({km:i+1,split:v,total:parts.slice(0,i+1).reduce((a,b)=>a+b,0)}))}
return {today,dateKey,add,diff,weekday,days,seconds,time,pace,plan,session,activitiesAt,loadActivitiesAt,completedActivities,runningRecords,latestRunTime,bestRunTime,strengthPlan,currentCheck,feasibility,pacing,labels,cleanMoves,makeMove,canMoveSession,moveBlock,applyMoves,goalChance};
});
