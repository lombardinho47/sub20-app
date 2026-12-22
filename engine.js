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
const block=(state,d)=>{let dates=[d];for(let n=1;n<=2;n++) dates.push(add(d,n),add(d,-n));return dates.some(k=>{
 let delta=Math.abs(diff(k,d));return activitiesAt(state,k).some(a=>num(a.rpe)>=7 && delta<=1) || (state.logs||[]).some(a=>a.date===k&&a.status==='done'&&num(a.rpe)>=7&&delta<=1);
})};
function currentCheck(state,d){let records=[...(state.checks||[]),...(state.logs||[]).filter(x=>x.status==='done')].filter(x=>x.date<=d).sort((a,b)=>b.date.localeCompare(a.date)||((b.ts||0)-(a.ts||0))||Number(b.pain==='yes'||b.health==='ill')-Number(a.pain==='yes'||a.health==='ill'));let latest=records[0];if(!latest)return 'normal';let age=diff(d,latest.date);if(latest.pain==='yes'||latest.health==='ill'||latest.health==='pain')return 'hold';if(age<=2&&(num(latest.fatigue)>=4||num(latest.sleep)===1||num(latest.rpe)>=9||latest.energy==='low'))return 'light';return 'normal'}
function plan(state,start=today(),end=state.profile.race){
 const p=state.profile,n=Math.max(0,Math.min(365,diff(end,start))), weeks=Math.ceil(n/7);
 if(!p||!p.race||diff(end,start)<0)return [];
 let level=p.level, count=clamp(num(p.frequency,3),1,7), km=Math.max(0,num(p.km)), known=seconds(p.recent5k)||seconds(p.pb), baseline=known?known/5:0;
 const novice=level==='beginner'||count<2||km<8||num(p.age,25)<18, existing=Math.min(count, p.days.length), maxRuns=novice?Math.min(3,existing):Math.min(5,existing),
 daysAvail=p.days.map(Number), result=[], planHard=[];
 const actual=[...(state.logs||[])].filter(l=>l.status==='done'&&l.distance>0&&diff(start,l.date)>0&&diff(start,l.date)<=14);
 const recent=actual.reduce((s,l)=>s+num(l.distance),0)/2, baselineKm=actual.length>=3?Math.min(km||recent,recent):km;
 let baselineMin=baselineKm>0?baselineKm*((baseline||420)+80)/60:Math.min(45,maxRuns*15);
 for(let w=0;w<weeks;w++){
   let candidates=[];
   for(let j=0;j<7&&w*7+j<n;j++){let d=add(start,w*7+j);if(daysAvail.includes(weekday(d))&&!activitiesAt(state,d).some(a=>num(a.rpe)>=6)&&!(state.unavailable||[]).includes(d))candidates.push(d)}
   // Select evenly across available dates; prioritize the days with least external load.
   const sportDays=Array.from({length:7},(_,i)=>add(start,w*7+i)).filter(d=>activitiesAt(state,d).some(a=>num(a.rpe)>=4)).length;const runLimit=Math.max(0,Math.min(maxRuns,6-sportDays));let selected=[];if(candidates.length>runLimit){for(let k=0;k<runLimit;k++)selected.push(candidates[Math.round(k*(candidates.length-1)/Math.max(1,runLimit-1))])}else selected=candidates;
   selected=Array.from(new Set(selected));
   let phaseName=phase(Math.max(0,diff(start,p.start||start))+w*7,Math.max(1,diff(end,p.start||start))), weekly=baselineMin*(1+Math.min(.20,Math.floor(w/2)*.04));
   // Future growth is provisional; actual results override baseline on every recalculation.
   weekly*=sportDays>=3?.75:sportDays>=2?.88:1;if(w>0&&w%4===3)weekly*=.83;if(phaseName==='Taper')weekly*=.60;
   const externalHard=Array.from({length:7},(_,i)=>add(start,w*7+i)).reduce((a,d)=>a+activitiesAt(state,d).filter(x=>num(x.rpe)>=7).length,0);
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
function feasibility(p){let t=seconds(p.recent5k)||seconds(p.pb),n=diff(p.race,today());if(!t||p.level==='beginner')return 'Bouw eerst een comfortabele 5 km op. Een Sub 20-datum is voorlopig een ambitie, geen voorspelling.';if(t<1200)return 'Je ingevoerde record is al onder 20 minuten. Focus op een duurzame volgende race.';if(n<28||t>1500||n<70&&t>1320)return 'Sub 20 op deze datum is onzeker. Kies desnoods een tussendoel rond je huidige niveau of verplaats de race.';return 'Je traject heeft ruimte om te trainen, maar Sub 20 is nooit gegarandeerd. Evalueer op basis van echte resultaten.'}
function pacing(t,mode){let parts=Array(5).fill(Math.floor(t/5)),rem=t-parts[0]*5;for(let i=0;i<rem;i++)parts[4-i]++;if(mode==='negative'){parts[0]+=5;parts[1]+=2;parts[3]-=2;parts[4]-=5}return parts.map((v,i)=>({km:i+1,split:v,total:parts.slice(0,i+1).reduce((a,b)=>a+b,0)}))}
return {today,dateKey,add,diff,weekday,days,seconds,time,pace,plan,session,activitiesAt,currentCheck,feasibility,pacing,labels};
});
