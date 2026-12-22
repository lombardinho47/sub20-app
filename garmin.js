/* Garmin's official Personal API. The key stays on this device.
   Only selected daily measurements enter the normal, encrypted Sub20 vault. */
(()=>{
'use strict';
const base='https://personal.connectapi.garmin.com', tokenPath='/personalapitoken-service/personal-api/personal-api-key/token';
const nl=()=>state.lang!=='en', t=(a,b)=>nl()?a:b;
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&E.dateKey(new Date(d+'T12:00:00'))===d;
let dbp, link=null, token=null, expires=0, busy=false, nextTry=0, notice='', generation=0, initialized=false;
const metrics={sleepSeconds:[1,86400],sleepScore:[0,100],restingHeartRate:[15,250],hrv:[1,300],bodyBattery:[1,100],stress:[0,100],steps:[0,200000],distanceMeters:[0,500000]};
function cleanRecord(v){
 const out={};
 for(const [name,[min,max]] of Object.entries(metrics)){
  const value=v?.[name];
  if(typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max)out[name]=Math.round(value);
 }
 return out;
}
function clean(v){
 const out={};
 for(const [date,record] of Object.entries(v&&typeof v==='object'&&!Array.isArray(v)?v:{}).sort(([a],[b])=>b.localeCompare(a)).slice(0,365)){
  if(!validDate(date)||date>E.today())continue;
  const r=cleanRecord(record);
  if(Object.keys(r).length)out[date]=r;
 }
 return out;
}
function parse(date,sleep,summary,hrv){
 const sl=sleep?.dailySleepDTO||sleep, su=summary, h=hrv?.hrvSummary;
 const correct=v=>v&&(!v.calendarDate||v.calendarDate===date);
 const r={};
 if(correct(sl)){
  r.sleepSeconds=sl.sleepTimeSeconds;
  if(sl.sleepTimeSeconds>0)r.sleepScore=sl.sleepScores?.overall?.value;
 }
 if(correct(su)&&su.includesWellnessData!==false){
  Object.assign(r,{restingHeartRate:su.restingHeartRate,bodyBattery:su.bodyBatteryMostRecentValue,stress:su.averageStressLevel,steps:su.totalSteps,distanceMeters:su.totalDistanceMeters});
 }
 if(correct(h))r.hrv=h.lastNightAvg;
 return cleanRecord(r);
}
function db(){
 if(!dbp)dbp=new Promise((ok,fail)=>{
  const req=indexedDB.open('Sub20GarminDeviceV1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('local');
  req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(Error('storage'));
 });
 return dbp;
}
async function get(k){
 const d=await db();return new Promise((ok,fail)=>{
  const r=d.transaction('local').objectStore('local').get(k);r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(Error('storage'));
 });
}
async function put(k,v){
 const d=await db();return new Promise((ok,fail)=>{
  const tx=d.transaction('local','readwrite');if(v===undefined)tx.objectStore('local').delete(k);else tx.objectStore('local').put(v,k);
  tx.oncomplete=()=>ok();tx.onerror=tx.onabort=()=>fail(Error('storage'));
 });
}
async function seal(apiKey){
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']),iv=crypto.getRandomValues(new Uint8Array(12));
 const secret=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(apiKey));
 return {key,iv,secret,lastPull:0,lastDate:''};
}
async function unseal(saved){
 return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:saved.iv},saved.key,saved.secret));
}
async function request(path,auth,method='GET'){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{
  const res=await fetch(base+path,{method,headers:{Authorization:auth,Accept:'application/json'},cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
  if(res.status===204)return null;
  if(!res.ok){const e=Error('Garmin HTTP '+res.status);e.http=res.status;throw e}
  return await res.json();
 }finally{clearTimeout(timer)}
}
async function access(apiKey){
 const v=await request(tokenPath,'ApiKey '+apiKey,'POST');
 const value=v?.access_token||v?.accessToken;
 if(typeof value!=='string'||!value||value.length>8192)throw Error('token');
 token=value;
 expires=Date.now()+Math.min(23*3600000,Math.max(30000,(Number(v.expires_in)||86400)*1000-60000));
 return token;
}
function status(err){
 if(err?.http===401||err?.http===403)return t('Garmin heeft de toegang geweigerd. Controleer of je sleutel nog geldig is.','Garmin denied access. Check that the key is still valid.');
 if(err?.http===429)return t('Garmin beperkt tijdelijk de aanvragen. We proberen later opnieuw.','Garmin is rate limiting requests. Retrying later.');
 return t('Verbinding met Garmin niet gelukt. Controleer internet en Garmin-toegang. Een webapp kan door Garmin geblokkeerd worden.','Garmin connection failed. Check internet and Garmin access. Garmin may block web apps.');
}
function apply(date,record){
 if(state.demo||!state.profile?.consent||!Object.keys(record).length||date!==E.today())return false;
 const old=state.wearables||{},prev=old[date]||{},next={...prev,...record};
 if(JSON.stringify(prev)===JSON.stringify(next))return false;
 state.wearables=clean({...old,[date]:next});
 if(!save()){state.wearables=old;throw Error('storage')}
 // Only a human-completed subjective check-in participates in the training algorithm.
 if(!document.querySelector('dialog[open],input:focus,select:focus,textarea:focus'))render();
 const display=document.querySelector('#garminDailyMetrics');if(display)display.innerHTML=summary();
 document.dispatchEvent(new Event('sub20:form-closed'));
 return true;
}
async function data(date,auth){
 const p=encodeURIComponent(date),responses=await Promise.allSettled([
  request('/sleep-service/sleep/dailySleep?date='+p,'Bearer '+auth),
  request('/usersummary-service/usersummary/daily?calendarDate='+p,'Bearer '+auth),
  request('/hrv-service/hrv/'+p,'Bearer '+auth)
 ]);
 const errors=responses.filter(x=>x.status==='rejected').map(x=>x.reason);
 if(responses.every(x=>x.status==='rejected'))throw errors[0];
 return {record:parse(date,...responses.map(x=>x.status==='fulfilled'?x.value:null)),partial:errors.length>0};
}
async function refresh(force=false,providedKey){
 if(busy||(!link&&!providedKey)||state.demo||!state.profile?.consent)return false;
 const date=E.today();
 if(!force&&(!navigator.onLine||document.visibilityState!=='visible'||Date.now()<nextTry||(link?.lastDate===date&&Date.now()-link.lastPull<3600000)))return false;
 busy=true;const g=generation,previous=link;
 try{
  if(providedKey||!token||Date.now()>=expires)await access(providedKey||await unseal(link));
  const result=await data(date,token);
  if(g!==generation)return false;
  if(providedKey)link=await seal(providedKey);
  if(g!==generation)return false;
  link={...link,lastDate:date,lastPull:Date.now()};
  await put('connection',link);
  if(g!==generation)return false;
  apply(date,result.record);
  notice=Object.keys(result.record).length?t('Garmin-metingen opgehaald.','Garmin measurements fetched.'):t('Garmin verbonden, nog geen metingen voor vandaag.','Garmin connected; no measurements for today yet.');
  if(result.partial)notice+=' '+t('Sommige metingen zijn niet beschikbaar.','Some measurements are unavailable.');
  return true;
 }catch(err){
  if(g===generation){if(providedKey&&link!==previous){try{await put('connection',previous||undefined)}catch{}}link=previous;token=null;expires=0;notice=status(err);nextTry=Date.now()+(err?.http===429?3600000:900000)}
  return false;
 }finally{busy=false}
}
function displayValue(value,format){return value===undefined?'—':format(value)}
function summary(){
 const r=state.wearables?.[E.today()];
 if(!r)return '<p class="tiny">'+t('Nog geen Garmin-metingen voor vandaag.','No Garmin measurements for today.')+'</p>';
 const list=[
  [t('Slaapduur','Sleep duration'),displayValue(r.sleepSeconds,v=>Math.floor(Math.round(v/60)/60)+'u '+(Math.round(v/60)%60)+'m')],
  [t('Slaapscore','Sleep score'),displayValue(r.sleepScore,v=>v+'/100')],
  [t('Rusthartslag','Resting HR'),displayValue(r.restingHeartRate,v=>v+' bpm')],
  ['HRV',displayValue(r.hrv,v=>v+' ms')],
  ['Body Battery',displayValue(r.bodyBattery,v=>v+'/100')],
  [t('Stressscore','Stress score'),displayValue(r.stress,v=>v+'/100')],
  [t('Stappen','Steps'),displayValue(r.steps,v=>v.toLocaleString())],
  [t('Dagafstand','Daily distance'),displayValue(r.distanceMeters,v=>(v/1000).toFixed(1)+' km')]
 ];
 return '<div class="form-grid">'+list.map(([name,val])=>'<div><span class="tiny">'+name+'</span><div><strong>'+esc(val)+'</strong></div></div>').join('')+'</div>';
}
function sleepSuggestion(){
 const score=state.wearables?.[E.today()]?.sleepScore;
 // Garmin's published bands, mapped only to editable subjective sleep-quality choices.
 return typeof score==='number'?(score>=80?3:score>=60?2:1):'';
}
function cardHtml(){
 return '<div class="notice" style="margin-bottom:16px"><div class="row"><strong>Garmin</strong>'+btn(link?t('Koppeling beheren','Manage connection'):t('Garmin koppelen','Connect Garmin'),'type="button" data-garmin','secondary small')+'</div><div id="garminDailyMetrics" style="margin-top:10px">'+summary()+'</div><p class="tiny">'+t('Horlogemetingen worden automatisch opgehaald; bevestig zelf hoe je je voelt.','Watch measurements are fetched automatically; confirm how you feel yourself.')+'</p></div>';
}
function settings(){
 requireProfile(()=>{
  const info='<p class="sub">'+t('Koppel je persoonlijke Garmin Connect-account via de officiële Personal API. Bewaar je sleutel als een wachtwoord; voer hem alleen hier in.','Connect your personal Garmin Connect account via its official Personal API. Protect the key like a password; enter it only here.')+'</p>';
  const terms='<p class="tiny">'+t('De sleutel blijft versleuteld in apparaatopslag en wordt nooit naar Supabase gestuurd. Alleen geselecteerde dagelijkse metingen worden lokaal bewaard en indien Sync actief is, versleuteld gesynchroniseerd.','The key stays encrypted in device storage and is never sent to Supabase. Only selected daily measurements are saved locally and, if Sync is enabled, synchronized encrypted.')+'</p>';
  if(link){
   modal('Garmin',info+terms+'<div class="notice">'+esc(notice||t('Koppeling op dit apparaat geconfigureerd.','Connection configured on this device.'))+'</div><div style="margin:12px 0">'+summary()+'</div><div class="buttons">'+btn(t('Nu ophalen','Fetch now'),'type="button" data-garmin-refresh')+btn(t('Ontkoppelen','Disconnect'),'type="button" data-garmin-disconnect','secondary')+btn(t('Naar check-in','Back to check-in'),'type="button" data-check','secondary')+'</div>');
   return;
  }
  modal('Garmin',info+'<p><a href="https://developer.garmin.com/gc-developer-program/personal/personal-api/" target="_blank" rel="noopener noreferrer">'+t('Instructies voor een persoonlijke sleutel','Instructions for a personal key')+'</a></p>'+terms+'<form id="garminForm">'+field(t('Persoonlijke API-sleutel','Personal API key'),input('apiKey','','password','required autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="4096"'))+'<label class="row" style="align-items:flex-start;justify-content:flex-start;margin:14px 0"><input type="checkbox" required><span>'+t('Ik geef toestemming om slaap, hartslag, HRV en dagelijkse activiteitsmetingen op te halen en lokaal op te slaan. Met Sync worden deze ook versleuteld gesynchroniseerd.','I consent to fetch and locally store sleep, heart rate, HRV and daily activity metrics. When Sync is on, these also sync encrypted.')+'</span></label>'+btn(t('Koppelen en testen','Connect and test'),'type="submit"')+'</form><p id="garminFeedback" class="tiny" role="status">'+esc(notice)+'</p>');
  $('#garminForm').onsubmit=async ev=>{
   ev.preventDefault();const form=ev.target,field=form.querySelector('input[name="apiKey"]'),submit=form.querySelector('[type="submit"]'),key=field.value.trim();
   if(!key||busy)return;field.value='';submit.disabled=true;
   const el=$('#garminFeedback');if(el)el.textContent=t('Verbinding testen…','Testing connection…');
   if(await refresh(true,key)){settings();return;}
   if(el)el.textContent=notice;submit.disabled=false;
  };
 });
}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('button[data-reset]');
 if(b&&link){ev.preventDefault();ev.stopImmediatePropagation();alert(t('Ontkoppel Garmin eerst via de dagelijkse check-in.','First disconnect Garmin through the daily check-in.'));}
},true);
document.addEventListener('click',async ev=>{
 const b=ev.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-garmin')){settings();return}
 if(b.hasAttribute('data-garmin-refresh')){if(busy)return;b.disabled=true;await refresh(true);settings();return}
 if(b.hasAttribute('data-garmin-disconnect')){
  if(!confirm(t('Garmin op dit toestel ontkoppelen? Bestaande metingen blijven bewaard.','Disconnect Garmin on this device? Existing measurements are retained.')))return;
  generation++;link=null;token=null;expires=0;await put('connection',undefined);notice=t('Garmin ontkoppeld.','Garmin disconnected.');settings();
 }
});
window.Sub20Garmin={cardHtml,summary,sleepSuggestion,clean,parse,settings};
const wake=()=>{if(initialized)refresh(false)};
(async()=>{try{link=await get('connection')||null;initialized=true;wake()}catch{notice=t('Apparaatopslag is niet beschikbaar.','Device storage is unavailable.');initialized=true}})();
document.addEventListener('visibilitychange',wake);window.addEventListener('focus',wake);window.addEventListener('online',wake);setInterval(wake,15*60*1000);
})();
