/* Public browser key: RLS controls access. Never put secret admin keys here. */
window.SUB20_SYNC_CONFIG={url:'https://fnruapjwjxymptdrfemk.supabase.co',publishableKey:'sb_publishable_y2lwIrI3Mop1A_n2KGZuOw_JIInVuRS'};

/* Sub20: encryption + conservative 3-way merging, independent of transport. */
(function(root){
  'use strict';
  const enc=new TextEncoder(),dec=new TextDecoder();
  const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
  const canonical=v=>{
    if(v===undefined)return undefined;
    if(v===null||typeof v!=='object')return JSON.stringify(v);
    if(Array.isArray(v))return '['+v.map(x=>canonical(x)??'null').join(',')+']';
    return '{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
  };
  const same=(a,b)=>canonical(a)===canonical(b);
  const base64url=bytes=>{
    let s='';for(let i=0;i<bytes.length;i+=0x4000)s+=String.fromCharCode(...bytes.subarray(i,i+0x4000));
    return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
  };
  const decode=s=>{
    if(typeof s!=='string'||!s.length||!/^[A-Za-z0-9_-]+$/.test(s)||s.length%4===1)throw Error('Ongeldige sleutel of gegevens.');
    return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
  };
  function generateKey(){return base64url(crypto.getRandomValues(new Uint8Array(32)));}
  async function importKey(code){
    const raw=decode(String(code).trim());
    if(raw.length!==32)throw Error('De koppelcode is niet geldig.');
    return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
  }
  function validate(s){
    if(!s||s.version!==1||s.demo||!s.profile||!s.profile.consent||!Array.isArray(s.profile.days)||!s.profile.days.length||!['nl','en'].includes(s.lang))throw Error('Geen geldig persoonlijk profiel.');
    for(const k of ['activities','logs','checks','unavailable'])if(!Array.isArray(s[k]))throw Error('Ongeldig trainingslogboek.');
    if(!s.moves||typeof s.moves!=='object'||Array.isArray(s.moves))throw Error('Ongeldige trainingsplanning.');
    if(s.logs.length>10000||s.checks.length>10000||s.activities.length>2000||s.unavailable.length>3000)throw Error('Trainingslogboek is te groot.');
    const result=clone(s);
    if(!result.wearables||typeof result.wearables!=='object'||Array.isArray(result.wearables))result.wearables={};
    if(Object.keys(result.wearables).length>365)throw Error('Te veel horlogemetingen.');
    return result;
  }
  const aad=(uid,rev)=>enc.encode('Sub20-vault-v1|'+uid+'|'+rev);
  async function encrypt(key,uid,rev,state){
    const data=enc.encode(JSON.stringify(validate(state)));
    if(data.length>2000000)throw Error('Trainingslogboek is te groot.');
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(uid,rev),tagLength:128},key,data));
    return {iv:base64url(iv),ciphertext:base64url(ciphertext)};
  }
  async function decrypt(key,uid,row){
    if(!Number.isSafeInteger(row.revision)||row.revision<1||decode(row.iv).length!==12||row.ciphertext.length>2800000)throw Error('Ongeldige cloudversie.');
    try{
      const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(row.iv),additionalData:aad(uid,row.revision),tagLength:128},key,decode(row.ciphertext));
      return validate(JSON.parse(dec.decode(data)));
    }catch{throw Error('De koppelcode komt niet overeen, of de cloudgegevens zijn beschadigd. Niets werd overschreven.');}
  }
  // With a common ancestor, preserve independent edits and deletions. When both differ
  // from that ancestor on one same record, keep both versions and ask the user.
  const excluded=new Set(['__proto__','constructor','prototype']);
  function merge(base,local,remote,choice){
    if(!local||local.demo)return {state:validate(remote),conflicts:[]};
    if(!remote||remote.demo)return {state:validate(local),conflicts:[]};
    local=validate(local);remote=validate(remote);if(base&&!base.demo)base=validate(base);else base=null;
    const conflicts=[];
    const choose=(b,l,r,path)=>{
      if(same(l,r))return clone(l);
      if(base){if(same(l,b))return clone(r);if(same(r,b))return clone(l);}
      else {if(l===undefined)return clone(r);if(r===undefined)return clone(l);}
      conflicts.push(path);
      return clone(choice==='cloud'?r:l);
    };
    const byKey=(arr,getKey)=>new Map((arr||[]).map(x=>[getKey(x),x]));
    const mergeList=(k,getKey)=>{
      const B=byKey(base?.[k],getKey),L=byKey(local[k],getKey),R=byKey(remote[k],getKey);
      const keys=[...new Set([...L.keys(),...R.keys(),...B.keys()])].sort();
      return keys.map(key=>choose(B.get(key),L.get(key),R.get(key),k+':'+key)).filter(v=>v!==undefined);
    };
    const mergeObject=(k)=>{
      const B=base?.[k]||{},L=local[k]||{},R=remote[k]||{},out={};
      for(const field of new Set([...Object.keys(B),...Object.keys(L),...Object.keys(R)])){
        if(excluded.has(field))continue;
        const v=choose(B[field],L[field],R[field],k+':'+field);
        if(v!==undefined)out[field]=v;
      }
      return out;
    };
    const state={version:1,demo:false,lang:choose(base?.lang,local.lang,remote.lang,'lang')||'nl',
      profile:mergeObject('profile'),logs:mergeList('logs',x=>String(x.date)),checks:mergeList('checks',x=>String(x.date)),
      activities:mergeList('activities',x=>String(x.id)),unavailable:mergeList('unavailable',String),moves:mergeObject('moves'),wearables:mergeObject('wearables')};
    return {state:validate(state),conflicts};
  }
  const api={clone,canonical,same,generateKey,importKey,encrypt,decrypt,validate,merge};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.Sub20SyncCore=api;
})(typeof globalThis==='undefined'?this:globalThis);

/* Sub20 encrypted personal sync. Core/transport do not load external scripts. */
(()=>{
'use strict';
const C=window.Sub20SyncCore,config=window.SUB20_SYNC_CONFIG||{},entry=document.querySelector('#syncEntry'),dlg=document.querySelector('#syncDialog');
if(!entry||!dlg||!C)return;
const URL=String(config.url||'').replace(/\/$/,'');
const KEY=String(config.publishableKey||'');
const ready=/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(URL)&&/^sb_publishable_/.test(KEY);
const nl=()=>state.lang!=='en',T=(n,e)=>nl()?n:e;
const e=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
let dbp,session=null,deviceKey=null,base=null,baseRevision=0,lastSync=0,conflict=null,status='idle',detail='',running=false,loading=true,queued=null,codeShown='',email='',flow=0,active=false,rotationPending=null,rotationBusy=false;
function db(){
 if(!dbp)dbp=new Promise((resolve,reject)=>{
  const req=indexedDB.open('Sub20EncryptedSyncV1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('vault');
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error(T('Beveiligde apparaatopslag is niet beschikbaar.','Secure device storage is unavailable.')));
 });return dbp;
}
async function get(k){const d=await db();return new Promise((ok,fail)=>{const r=d.transaction('vault').objectStore('vault').get(k);r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)})}
async function put(k,v){const d=await db();return new Promise((ok,fail)=>{const tx=d.transaction('vault','readwrite');if(v===undefined)tx.objectStore('vault').delete(k);else tx.objectStore('vault').put(v,k);tx.oncomplete=()=>ok();tx.onerror=()=>fail(Error(T('Apparaatopslag is vol of niet beschikbaar.','Device storage is full or unavailable.')));tx.onabort=tx.onerror})}
async function request(path,method='GET',body,token,additional={}){
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),16000);
 try{
 const h={apikey:KEY,Accept:'application/json',...additional};
 if(body!==undefined)h['Content-Type']='application/json';
 if(token)h.Authorization='Bearer '+token;
 const res=await fetch(URL+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:ctl.signal});
 let v=null;try{v=await res.json()}catch{}
 if(!res.ok){
  const msg=new Error(T('Verbinding met de beveiligde opslag is mislukt.','Could not connect to secure storage.'));
  msg.http=res.status;msg.code=v?.code||'';throw msg;
 }return v;
 }finally{clearTimeout(timer)}
}
async function persistSession(v){
 if(!v?.access_token||!v.refresh_token||!v.user?.id)throw Error(T('Aanmelding niet voltooid.','Sign-in was not completed.'));
 const s={uid:v.user.id,email:v.user.email||email,access:v.access_token,refresh:v.refresh_token,expires:Date.now()+Number(v.expires_in||3600)*1000};
 await put('session',s);session=s;
}
async function freshToken(){
 if(!session)throw Error(T('Meld je opnieuw aan.','Please sign in again.'));
 const work=async()=>{
  const existing=await get('session');
  if(existing?.uid===session.uid)session=existing;
  if(session.expires-Date.now()>90000)return session.access;
  try{
   const v=await request('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:session.refresh});
   await persistSession(v);return session.access;
  }catch(err){
   if(err.http===400||err.http===401){await put('session',undefined);session=null;setStatus('auth',T('Meld opnieuw aan; je lokale gegevens blijven behouden.','Sign in again; local data is preserved.'));}
   throw err;
  }
 };
 return navigator.locks?.request? navigator.locks.request('sub20-auth-refresh',work):work();
}
const table='/rest/v1/sub20_vaults';
const filter=()=>'?user_id=eq.'+encodeURIComponent(session.uid);
async function readRow(){const token=await freshToken();const rows=await request(table+filter()+'&select=user_id,revision,iv,ciphertext,changed_at','GET',undefined,token);if(!Array.isArray(rows)||rows.length>1)throw Error('Vault response invalid');return rows[0]||null;}
async function writeRow(row,data,key=deviceKey){
 const token=await freshToken(),rev=(row?.revision||0)+1;
 const payload={...await C.encrypt(key,session.uid,rev,data),revision:rev};
 try{
  const result=row?await request(table+filter()+'&revision=eq.'+row.revision,'PATCH',payload,token,{Prefer:'return=representation'}):await request(table,'POST',{user_id:session.uid,...payload},token,{Prefer:'return=representation'});
  return Array.isArray(result)&&result.length===1&&result[0].revision===rev?result[0]:null;
 }catch(err){if(err.http===409||err.code==='23505')return null;throw err;}
}
// Atomic staging and completion also protect browsers without Web Locks.
async function stageRotation(candidate){
 const d=await db();return new Promise((ok,fail)=>{
  const tx=d.transaction('vault','readwrite'), store=tx.objectStore('vault'), req=store.get('pendingRotation');let staged=false;
  req.onsuccess=()=>{if(!req.result){store.put(candidate,'pendingRotation');staged=true;}};
  tx.oncomplete=()=>ok(staged);tx.onerror=()=>fail(tx.error);tx.onabort=tx.onerror;
 });
}
async function completeRotation(candidate,applied){
 const d=await db();return new Promise((ok,fail)=>{
  const tx=d.transaction('vault','readwrite'),store=tx.objectStore('vault'),req=store.get('pendingRotation');let completed=false;
  req.onsuccess=()=>{
   if(req.result?.id!==candidate.id)return;
   if(applied)store.put({uid:candidate.uid,key:candidate.key},'key');
   store.delete('pendingRotation');completed=true;
  };
  tx.oncomplete=()=>ok(completed);tx.onerror=()=>fail(tx.error);tx.onabort=tx.onerror;
 });
}
// A staged non-exportable key stays on this device until the server confirms the
// new ciphertext. A failed or interrupted request never discards the old key.
async function settleRotation(row){
 const pending=await get('pendingRotation');
 rotationPending=pending?.uid===session?.uid?pending:null;
 if(!rotationPending||!row||row.revision<rotationPending.target)return {pending:rotationPending,applied:false};
 const candidate=rotationPending;
 try{await C.decrypt(candidate.key,session.uid,row);}
 catch{
  // Only discard a failed candidate if the old key authenticates a revision that
  // has already advanced past the compare-and-swap target.
  await C.decrypt(deviceKey,session.uid,row);
  if(!await completeRotation(candidate,false))throw Error(T('Een ander venster herstelt de code. Open Sync opnieuw.','Another window is recovering the code. Reopen Sync.'));
  rotationPending=null;
  return {pending:null,applied:false,rejected:true};
 }
 if(!await completeRotation(candidate,true)){
  const installed=await get('key');
  if(installed?.uid!==session.uid)throw Error(T('Een ander venster herstelt de code. Open Sync opnieuw.','Another window is recovering the code. Reopen Sync.'));
  await C.decrypt(installed.key,session.uid,row);
  deviceKey=installed.key;
 }else deviceKey=candidate.key;
 rotationPending=null;
 return {pending:null,applied:true};
}
function ensureSameSnapshot(remote){
 let disk;
 try{disk=C.validate(JSON.parse(localStorage.getItem('sub20-v1')||'null'));}
 catch{throw Error(T('Maak eerst een back-up en synchroniseer je persoonlijke plan.','Back up and sync your personal plan first.'));}
 if(!C.same(C.validate(state),remote)||!C.same(disk,remote))
  throw Error(T('Nog niet alle gegevens zijn gesynchroniseerd. Sluit dit venster, synchroniseer opnieuw en probeer daarna opnieuw.','Some changes have not synced. Close this window, sync again, then retry.'));
}
async function rotateVault(code){
 if(!active||!session||!deviceKey||!navigator.onLine||running||rotationBusy)
  throw Error(T('Wacht tot de synchronisatie klaar is en probeer online opnieuw.','Wait for sync to finish and retry online.'));
 rotationBusy=true;
 const work=async()=>{
  if(running||!active||!session||!deviceKey)throw Error(T('Synchronisatie is bezig. Probeer opnieuw.','Sync is busy. Please retry.'));
  running=true;
  try{
   // Same-user browser tabs may have already finished a rotation.
   const installed=await get('key');
   if(installed?.uid===session.uid)deviceKey=installed.key;
   const row=await readRow();
   if(!row)throw Error(T('Er is nog geen cloudkluis. Synchroniseer je gegevens eerst.','There is no cloud vault yet. Sync your data first.'));
   const existing=await settleRotation(row);
   if(existing.applied){finishRotation();return;}
   if(existing.rejected&&!code)throw Error(T('De vorige wijziging is niet doorgevoerd. Synchroniseer en maak een nieuwe code aan.','The previous change was not applied. Sync and create a new code.'));
   const data=await C.decrypt(deviceKey,session.uid,row);
   let candidate=existing.pending;
   // At the first confirmation all local edits must be in the cloud. When resuming
   // after a failed request, keep subsequent local edits intact for the next sync.
   if(!candidate){
    ensureSameSnapshot(data);
    if(!code)throw Error(T('Maak eerst een nieuwe code aan.','Generate a new code first.'));
    candidate={id:C.generateKey(),uid:session.uid,key:await C.importKey(code),target:row.revision+1};
    // Store first, write second. Never keep plaintext codes in persistent storage.
    if(!await stageRotation(candidate)){
     rotationPending=await get('pendingRotation');
     throw Error(T('Er is al een codewijziging bezig. Hervat die via Sync.','A pairing-code change is already pending. Resume it via Sync.'));
    }
    rotationPending=candidate;
   }
   if(candidate.target!==row.revision+1)throw Error(T('De cloudversie is gewijzigd. Sluit het venster en synchroniseer opnieuw.','The cloud revision changed. Close and sync again.'));
   // Do not write local data here: rotate only the authenticated cloud snapshot.
   // Edits after staging remain local and will merge normally with the new key.
   const saved=await writeRow(row,data,candidate.key);
   const actual=saved||await readRow();
   const checked=await settleRotation(actual);
   if(!checked.applied)throw Error(T('De codewijziging is nog niet bevestigd. Hervat ze via Sync. Je gegevens zijn niet gewist.','The code change is not confirmed yet. Resume it via Sync. Your data has not been deleted.'));
   finishRotation();
  }finally{running=false;}
 };
 try{
  if(navigator.locks?.request)await navigator.locks.request('sub20-vault-sync',{ifAvailable:true},lock=>{if(!lock)throw Error(T('Een ander venster synchroniseert. Probeer opnieuw.','Another window is syncing. Please retry.'));return work();});
  else await work();
 }finally{rotationBusy=false;}
}
function finishRotation(){
 codeShown='';flow=3;conflict=null;lastSync=Date.now();
 setStatus('ok',T('Nieuwe koppelcode actief. Gebruik deze op je andere apparaten.','New pairing code active. Use it on your other devices.'));
 paint();
}
function localSnapshot(){return state.demo?C.clone(state):C.validate(state);}
function safeToApply(){return !document.querySelector('#modal[open],#syncDialog[open]')&&!document.querySelector('input:focus,select:focus,textarea:focus');}
function apply(next){
 if(C.same(next,state))return;
 const prev=state;state=C.clone(next);
 if(!save()){state=prev;throw Error(T('De lokale opslag kon niet worden bijgewerkt.','Local storage could not be updated.'));}
 render();
}
function setStatus(s,d=''){
 status=s;detail=d;
 entry.dataset.sync=s;entry.textContent=s==='ok'?'↔ Sync ✓':s==='busy'?'↔ Sync…':s==='error'||s==='conflict'||s==='auth'?'↔ Sync !':'↔ Sync';
 entry.title=d||T('Synchronisatie tussen apparaten','Sync between devices');entry.setAttribute('aria-label',entry.title);
 if(dlg.open&&flow===3)paint();
}
function schedule(delay=400){
 clearTimeout(queued);queued=setTimeout(()=>sync(),delay);
}
async function sync(choice){
 if(!ready||!active||!session||!deviceKey||running||!navigator.onLine||document.visibilityState!=='visible')return;
 if(!safeToApply()){schedule(1800);return;}
 const work=async()=>{
  if(!active||!session||!deviceKey||running)return;
  running=true;setStatus('busy',T('Synchroniseren…','Syncing…'));
  try{
   for(let tries=0;tries<3;tries++){
    // The installed app may also be open in a second browser tab on this device.
    try{
     const disk=JSON.parse(localStorage.getItem('sub20-v1')||'null');
     if(disk&&!disk.demo&&!C.same(disk,state)){if(!safeToApply())return;state=C.validate(disk);render();}
    }catch{throw Error(T('Lokale gegevens konden niet veilig worden gelezen.','Local data could not be read safely.'));}
    const local=localSnapshot();
    // Refresh metadata across tabs. Never change active account unexpectedly.
    const installed=await get('key');
    if(installed?.uid===session.uid)deviceKey=installed.key;
    const meta=await get('base');
    if(meta?.uid===session.uid){base=meta.state;baseRevision=meta.revision;}
    const row=await readRow();
    const recovery=await settleRotation(row);
    if(recovery.pending){setStatus('error',T('Een codewijziging wacht op bevestiging. Open Sync en hervat ze.','A pairing-code change is awaiting confirmation. Open Sync to resume.'));return;}
    if(!row){
     if(local.demo){setStatus('idle',T('Maak eerst je persoonlijke trainingsplan.','Create your personal training plan first.'));return;}
     if(!active||!session||!deviceKey)return;
     if(!C.same(local,state)){schedule(500);return;}
     const saved=await writeRow(null,local);if(!saved)continue;
     if(!active||!session||!deviceKey)return;
     if(!C.same(local,state)){schedule(500);return;}
     await put('base',{uid:session.uid,revision:saved.revision,state:local});base=local;baseRevision=saved.revision;
     conflict=null;lastSync=Date.now();setStatus('ok',T('Gesynchroniseerd','Synced'));return;
    }
    if(baseRevision>row.revision)throw Error(T('Een oudere cloudversie werd aangetroffen. Niets werd overschreven.','An older cloud revision was found. Nothing was overwritten.'));
    const remote=await C.decrypt(deviceKey,session.uid,row);
    const token=row.revision+'|'+C.canonical(local);
    const selected=choice?.token===token?choice.mode:undefined;
    const merged=C.merge(base,local,remote,selected);
    if(merged.conflicts.length&&!selected){
     conflict={token,local,remote,revision:row.revision,fields:merged.conflicts};
     setStatus('conflict',T('Tegelijk gewijzigde gegevens. Kies welke versie bij overlappende wijzigingen moet blijven.','Simultaneous edits. Choose which version to keep for overlapping changes.'));return;
    }
    // An open form or further local modification must not be overwritten asynchronously.
    if(!active||!session||!deviceKey)return;
    if(!safeToApply()||!C.same(local,state)){schedule(800);return;}
    if(selected&&merged.conflicts.length)await put('conflictBackup',{local,cloud:remote,at:Date.now()});
    const result=merged.state;
    let newRow=row;
    if(!C.same(result,remote)){
     newRow=await writeRow(row,result);
     if(!newRow)continue;
    }
    if(!active||!session||!deviceKey)return;
    if(!safeToApply()||!C.same(local,state)){schedule(800);return;}
    apply(result);
    await put('base',{uid:session.uid,revision:newRow.revision,state:result});
    base=result;baseRevision=newRow.revision;conflict=null;lastSync=Date.now();setStatus('ok',T('Gesynchroniseerd','Synced'));return;
   }
   setStatus('error',T('De andere app was tegelijk actief. We proberen opnieuw.','Both apps were active. Retrying shortly.'));schedule(4000);
  }catch(err){
   if(status!=='auth')setStatus('error',err.message||T('Synchronisatie tijdelijk niet beschikbaar.','Sync is temporarily unavailable.'));
  }finally{running=false;}
 };
 try{if(navigator.locks?.request)await navigator.locks.request('sub20-vault-sync',{ifAvailable:true},lock=>lock?work():undefined);else await work();}catch{setStatus('error',T('Synchronisatie tijdelijk niet beschikbaar.','Sync is temporarily unavailable.'));}
}
function dlgBody(html){dlg.innerHTML='<div class="dialog-head"><h2>'+T('Synchronisatie','Sync')+'</h2><button class="x" type="button" aria-label="Close" data-sync-close>×</button></div>'+html;}
const b=(label,action,cls='')=>'<button type="button" class="btn '+cls+'" data-sync-action="'+action+'">'+label+'</button>';
function paint(){
 if(!ready){dlgBody('<div class="notice warn">'+T('Cloudsynchronisatie is nog niet geactiveerd. Je gegevens blijven op dit apparaat.','Cloud sync is not configured. Your data stays on this device.')+'</div>');return;}
 if(loading){dlgBody('<p>'+T('Beveiligde opslag laden…','Loading secure storage…')+'</p>');return;}
 if(!session){
  dlgBody('<p class="sub">'+T('Meld aan met je eigen Sub 20-account, niet je GitHub-wachtwoord. Gebruik op beide apparaten hetzelfde e-mailadres.','Sign in with your Sub 20 account, not your GitHub password. Use the same email on both devices.')+'</p><form id="syncLoginForm"><div class="form-grid"><div class="field"><label for="syncEmail">'+T('E-mailadres','Email address')+'</label><input id="syncEmail" type="email" autocomplete="username" required></div><div class="field"><label for="syncPassword">'+T('Wachtwoord','Password')+'</label><input id="syncPassword" type="password" autocomplete="current-password" required></div></div><div class="buttons"><button class="btn" type="submit">'+T('Aanmelden','Sign in')+'</button></div></form><p class="tiny" id="syncFeedback" role="status">'+e(detail)+'</p>');return;
 }
 if(flow===4&&codeShown){
  dlgBody('<div class="notice warn">'+T('Bewaar deze nieuwe geheime code in je wachtwoordbeheerder. Zonder koppelcode kun je je cloudgegevens niet herstellen. Deel de code met niemand.','Save this new secret code in your password manager. Without it you cannot recover your cloud data. Do not share it.')+'</div><div class="field" style="margin-top:16px"><label for="pairCode">'+T('Jouw nieuwe koppelcode','Your new pairing code')+'</label><input id="pairCode" readonly value="'+e(codeShown)+'"></div><div class="buttons">'+b(T('Ik heb de code veilig bewaard','I saved the code safely'),'activate')+b(T('Annuleren','Cancel'),'cancelCode','secondary')+'</div><p class="tiny" id="syncFeedback" role="status"></p>');return;
 }
 if(flow===5&&codeShown){
  dlgBody('<div class="notice warn">'+T('Maak eerst een back-up via Profiel. Bewaar de nieuwe geheime code in je wachtwoordbeheerder. Na bevestiging moeten je andere apparaten deze nieuwe code gebruiken. Je trainingsgegevens blijven behouden.','First make a backup in Profile. Save the new secret code in your password manager. Once confirmed, your other devices must use it. Your training data stays intact.')+'</div><div class="field" style="margin-top:16px"><label for="pairCode">'+T('Nieuwe koppelcode (43 tekens)','New pairing code (43 characters)')+'</label><input id="pairCode" readonly autocomplete="off" autocapitalize="none" spellcheck="false" value="'+e(codeShown)+'"></div><div class="buttons">'+b(T('Kopieer code','Copy code'),'copyRotation','secondary')+b(T('Ik heb de code veilig bewaard — vervangen','I saved the code safely — replace'),'confirmRotation')+b(T('Annuleren','Cancel'),'cancelRotation','secondary')+'</div><p class="tiny" id="syncFeedback" role="status"></p>');return;
 }
 if(!deviceKey||flow===2){
  dlgBody('<p class="sub">'+T('Gebruik dezelfde geheime koppelcode op je Mac en iPhone. Alleen gekoppelde apparaten kunnen je trainingen ontsleutelen.','Use the same secret pairing code on your Mac and iPhone. Only paired devices can decrypt your sessions.')+'</p><form id="syncKeyForm"><div class="field"><label for="syncKey">'+T('Koppelcode (43 tekens)','Pairing code (43 characters)')+'</label><input id="syncKey" type="password" maxlength="43" autocomplete="off" autocapitalize="none" spellcheck="false" required></div><label class="row" style="align-items:flex-start;justify-content:flex-start;margin:14px 0"><input type="checkbox" required><span>'+T('Ik wil mijn bestaande trainingsgegevens versleuteld synchroniseren met dit account.','I want my existing training data to sync encrypted with this account.')+'</span></label><div class="buttons"><button class="btn" type="submit">'+T('Koppel dit apparaat','Pair this device')+'</button>'+b(T('Eerste apparaat: nieuwe code','First device: generate code'),'new','secondary')+'</div></form><p class="tiny" id="syncFeedback" role="status">'+e(detail)+'</p>'+b(T('Afmelden','Sign out'),'disconnect','secondary small'));return;
 }
 flow=3;
 const when=lastSync?new Intl.DateTimeFormat(nl()?'nl-BE':'en-GB',{dateStyle:'short',timeStyle:'short'}).format(new Date(lastSync)):T('Nog niet','Not yet');
 const conflictButtons=conflict?'<div class="notice warn">'+conflict.fields.length+' '+T('overlappende wijziging(en). Niet-overlappende wijzigingen worden in beide gevallen samengevoegd.','overlapping edit(s). Non-overlapping changes are merged either way.')+'</div><div class="buttons">'+b(T('Lokaal behouden','Keep local'),'local','secondary')+b(T('Cloud behouden','Keep cloud'),'cloud','secondary')+b(T('Beide versies exporteren','Export both versions'),'backup','secondary')+'</div>':'';
 dlgBody('<div class="notice '+(status==='error'||status==='conflict'?'warn':'')+'">'+e(detail||T('Gekoppeld','Paired'))+'</div><p class="sub">'+T('Laatste synchronisatie: ','Last sync: ')+when+'</p><p class="tiny">'+T('Synchroniseert automatisch wanneer de app open en online is. Het wachtwoord van je account vervangt de geheime koppelcode niet.','Syncs automatically when the app is open and online. Your account does not replace your secret pairing code.')+'</p>'+conflictButtons+'<div class="buttons">'+b(T('Nu synchroniseren','Sync now'),'sync')+b(T('Andere koppelcode','Enter another code'),'rekey','secondary')+(rotationPending?b(T('Hervat codewijziging','Resume code change'),'resumeRotation','secondary'):b(T('Koppelcode vergeten? Vernieuwen','Forgot pairing code? Replace'),'startRotation','secondary'))+b(T('Apparaat ontkoppelen','Unpair device'),'disconnect','secondary')+'</div><p class="tiny" id="syncFeedback" role="status"></p>');
}
function feedback(msg){detail=msg;const f=dlg.querySelector('#syncFeedback');if(f)f.textContent=msg;}
async function pair(code){
 const key=await C.importKey(code);
 const row=await readRow();
 if(row)await C.decrypt(key,session.uid,row); // reject wrong key without any writes
 const old=await get('key');
 if(old?.uid&&old.uid!==session.uid)await put('base',undefined);
 await put('key',{uid:session.uid,key});
 deviceKey=key;active=true;flow=3;codeShown='';setStatus('idle',T('Apparaat gekoppeld.','Device paired.'));paint();dlg.close();schedule(100);
}
entry.addEventListener('click',()=>{flow=session?(deviceKey?3:2):0;paint();if(!dlg.open)dlg.showModal()});
dlg.addEventListener('cancel',ev=>{if(rotationBusy)ev.preventDefault()});
dlg.addEventListener('close',()=>{if(flow===4){codeShown='';flow=2;}if(flow===5){codeShown='';flow=3;}schedule(400)});
dlg.addEventListener('submit',async ev=>{
 ev.preventDefault();const form=ev.target,submit=form.querySelector('button[type="submit"]');if(!submit||submit.disabled)return;submit.disabled=true;
 try{
  if(form.id==='syncLoginForm'){
   email=form.querySelector('#syncEmail').value.trim();
   const field=form.querySelector('#syncPassword'),password=field.value;
   field.value='';
   const v=await request('/auth/v1/token?grant_type=password','POST',{email,password});
   await persistSession(v);const existing=await get('key');deviceKey=existing?.uid===session.uid?existing.key:null;
   active=!!deviceKey;flow=deviceKey?3:2;detail='';paint();if(active){dlg.close();schedule(400);}
  }else if(form.id==='syncKeyForm')await pair(form.querySelector('#syncKey').value.trim());
 }catch(err){const msg=form.id==='syncLoginForm'?(err.code==='email_not_confirmed'?T('Dit e-mailadres is nog niet bevestigd.','This email is not confirmed yet.'):err.code==='invalid_credentials'||err.http===400||err.http===401?T('E-mailadres of wachtwoord klopt niet, of je Sub 20-account is nog niet aangemaakt.','Email or password is incorrect, or your Sub 20 account has not been created.'):err.http===429?T('Te veel pogingen. Wacht even.','Too many attempts. Wait a moment.'):T('Aanmelden lukt niet. Controleer je internetverbinding en probeer opnieuw.','Sign-in did not work. Check your connection and try again.')):err.message;feedback(msg||T('Probeer opnieuw.','Try again.'));}finally{submit.disabled=false;}
});
dlg.addEventListener('click',async ev=>{
 const btn=ev.target.closest('button');if(!btn)return;
 if(rotationBusy)return;
 if(btn.hasAttribute('data-sync-close')){dlg.close();return;}
 const a=btn.dataset.syncAction;if(!a||btn.disabled)return;btn.disabled=true;
 try{
  
  if(a==='new'){const row=await readRow();if(row)throw Error(T('Dit account heeft al een kluis. Gebruik de bestaande koppelcode.','This account already has a vault. Use its existing pairing code.'));codeShown=C.generateKey();flow=4;paint();}
  if(a==='activate'){if(!codeShown)throw Error('Missing pairing code');await pair(codeShown);}
  if(a==='cancelCode'){codeShown='';flow=2;paint();}
  if(a==='sync'){dlg.close();schedule(50);}
  if(a==='backup'){if(conflict)download('Sub20_sync_conflict_backup.json',JSON.stringify({local:conflict.local,cloud:conflict.remote},null,2),'application/json');}
  if(a==='local'||a==='cloud'){if(!conflict)return;const choice={token:conflict.token,mode:a};dlg.close();await sync(choice);}
  if(a==='rekey'){flow=2;paint();}
  if(a==='startRotation'){
   if(!active||!deviceKey||status!=='ok'||running)throw Error(T('Synchroniseer eerst tot je Sync ✓ ziet.','Sync first until you see Sync ✓.'));
   const pending=await get('pendingRotation');
   if(pending?.uid===session.uid){rotationPending=pending;paint();return;}
   codeShown=C.generateKey();flow=5;paint();
  }
  if(a==='copyRotation'){
   try{await navigator.clipboard.writeText(codeShown);feedback(T('Code gekopieerd. Bewaar ze veilig.','Code copied. Save it securely.'));}
   catch{dlg.querySelector('#pairCode')?.select();feedback(T('Kopieer de geselecteerde code handmatig.','Copy the selected code manually.'));}
  }
  if(a==='cancelRotation'){codeShown='';flow=3;paint();}
  if(a==='confirmRotation'){await rotateVault(codeShown);}
  if(a==='resumeRotation'){await rotateVault(null);}
  if(a==='disconnect'){
   const pending=await get('pendingRotation');
   if(pending?.uid===session?.uid)throw Error(T('Voltooi eerst de lopende codewijziging.','Finish the pending code change first.'));
   if(!confirm(T('Dit apparaat ontkoppelen? Je lokale trainingen en de versleutelde cloudkluis blijven behouden.','Unpair this device? Local training and the encrypted cloud vault are preserved.')))return;
   active=false;clearTimeout(queued);
   try{if(session)await request('/auth/v1/logout?scope=local','POST',undefined,session.access)}catch{}
   await put('session',undefined);await put('key',undefined);await put('base',undefined);
   session=null;deviceKey=null;base=null;baseRevision=0;lastSync=0;conflict=null;flow=0;codeShown='';setStatus('idle');paint();
  }
 }catch(err){
  if((a==='confirmRotation'||a==='resumeRotation')&&rotationPending){codeShown='';flow=3;setStatus('error',T('Codewijziging niet bevestigd. Hervat via Sync.','Code change unconfirmed. Resume via Sync.'));paint();}
  feedback(err.message||T('Probeer opnieuw.','Try again.'));
 }finally{btn.disabled=false;}
});
document.addEventListener('click',ev=>{
 const btn=ev.target.closest('[data-reset]');
 if(btn&&active){ev.preventDefault();ev.stopImmediatePropagation();alert(T('Ontkoppel dit apparaat eerst via Sync voordat je lokale gegevens wist. Je cloudkluis blijft behouden.','Unpair via Sync before clearing local data. Your cloud vault will remain intact.'));}
},true);
document.addEventListener('sub20:form-closed',()=>schedule(200));
document.addEventListener('click',()=>schedule(1200));
document.addEventListener('change',()=>schedule(1200));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')schedule(300)});
window.addEventListener('focus',()=>schedule(300));window.addEventListener('online',()=>schedule(300));window.addEventListener('offline',()=>{if(active)setStatus('idle',T('Offline; je wijzigingen blijven lokaal bewaard.','Offline; your changes are saved locally.'))});
setInterval(()=>sync(),30000);
(async()=>{
 try{
  if(!ready)return;
  session=await get('session')||null;const pending=await get('pendingRotation');rotationPending=pending?.uid===session?.uid?pending:null;const k=await get('key');
  deviceKey=session&&k?.uid===session.uid?k.key:null;active=!!(session&&deviceKey);const m=await get('base');if(session&&m?.uid===session.uid){base=m.state;baseRevision=m.revision;}
  if(active)schedule(200);
 }catch{setStatus('error',T('Beveiligde apparaatopslag is niet beschikbaar.','Secure device storage is unavailable.'));}
 finally{loading=false;if(dlg.open)paint();}
})();
})();

