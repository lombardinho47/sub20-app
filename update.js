/* Sub20: updates are installed in the background. Never interrupt a form or timer.
 * Registration is intentionally on the same origin and scope as the home-screen icon. */
(() => {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  let registration, pending=false, reloading=false;
  let controlledOnce=!!navigator.serviceWorker.controller;
  const safe=()=>!document.querySelector('dialog[open]') && !document.querySelector('input:focus,textarea:focus,select:focus') && document.visibilityState==='visible';
  const refresh=()=>{
    if(!pending || reloading || !safe()) return;
    reloading=true; location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(!controlledOnce){controlledOnce=true;return;} // initial installation must not reload
    pending=true;
    refresh();
  });
  const check=async()=>{
    if(document.visibilityState!=='visible') return;
    try{await registration?.update()}catch{}
    refresh();
  };
  async function start(){
    try{
      registration=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
      await check();
      document.addEventListener('visibilitychange',check);
      window.addEventListener('pageshow',check);
      window.addEventListener('focus',check);
      window.addEventListener('online',check);
      document.addEventListener('sub20:form-closed',refresh);
      // The update check does nothing offline, and state/profile data is not touched.
      setInterval(check,60000);
    }catch{}
  }
  start();
})();
