/* 老師大屏的連線模組。沒有填 config.js 時整個停用，遊戲就是單機版。 */
const NET=(()=>{
 const cfg=window.FB_CONFIG,ready=!!(cfg?.databaseURL&&window.firebase);
 if(!ready)return{ready:false,why:!cfg?.databaseURL?'還沒填 config.js':'連不到 Firebase'};
 firebase.initializeApp(cfg);const auth=firebase.auth(),db=firebase.database(),NOW=firebase.database.ServerValue.TIMESTAMP;
 if(window.FB_EMU){auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});db.useEmulator('127.0.0.1',9000)}
 const N={ready:true,user:null,teams:{},pres:{},ans:{},buzz:{},online:false,busy:false};
 let room=null,offs=[],openAt=0,pickT=0;
 const listen=(ref,f)=>{ref.on('value',s=>f(s.val()),e=>toast('連線被拒絕：'+e.code));offs.push(()=>ref.off())};
 const round=()=>`${S.net.sid}-${S.i}`,fail=e=>{console.error(e);toast(({'auth/popup-blocked':'瀏覽器擋住了登入視窗，請允許彈出視窗','auth/popup-closed-by-user':'登入視窗已關閉','auth/unauthorized-domain':'這個網址還沒加入 Firebase 的授權網域','auth/operation-not-allowed':'Firebase 還沒啟用 Google 登入','PERMISSION_DENIED':'資料庫規則拒絕，請確認規則已發布'})[e.code]||'連線失敗：'+(e.code||e.message))};
 const authReady=new Promise(r=>auth.onAuthStateChanged(u=>{N.user=u&&!u.isAnonymous?u:null;r()}));
 N.url=()=>new URL('play.html',location.href).href.split('#')[0]+'#'+S.net.pin;
 async function login(){await authReady;if(!N.user){const p=new firebase.auth.GoogleAuthProvider();p.setCustomParameters({prompt:'select_account'});N.user=(await auth.signInWithPopup(p)).user}}
 const meta=()=>({hostUid:N.user.uid,createdAt:NOW,expiresAt:Date.now()+12*3600e3,n:S.cfg.teams});
 N.open=async()=>{if(N.busy)return;N.busy=true;render();try{await login();
   for(let k=0;;k++){const pin=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
    try{await db.ref('rooms/'+pin).set({meta:meta(),state:{phase:'LOBBY',open:false,buzz:false,round:'-'}});S.net={pin,sid:'',cls:S.net?.cls||''};break}catch(e){if(k>3)throw e}}
   attach()}catch(e){fail(e)}N.busy=false;render()};
 N.resume=async()=>{try{await login();const s=await db.ref(`rooms/${S.net.pin}/meta/hostUid`).get();if(s.val()!==N.user.uid)throw{code:'房間已經關閉'};attach();N.push()}catch(e){fail(e);S.net=null;render()}};
 function detach(){offs.forEach(f=>f());offs=[];room=null;N.teams={};N.pres={};N.ans={};N.buzz={}}
 function attach(){detach();room=db.ref('rooms/'+S.net.pin);
  listen(db.ref('.info/connected'),v=>{N.online=!!v;render()});
  listen(room.child('teams'),v=>{N.teams=v||{};render()});listen(room.child('presence'),v=>{N.pres=v||{};render()});
  listen(room.child('state/openAt'),v=>openAt=v||0);
  listen(room.child('answers'),v=>{N.ans=v||{};merge();if(S.phase=='VOTE')render()});
  listen(room.child('buzz'),v=>{N.buzz=v||{};if(S.phase=='REVEAL'&&S.buzz&&N.queue().length&&!pickT)pickT=setTimeout(()=>{pickT=0;N.take(0)},350)})}
 // 平板答案併入計分紀錄。揭曉後不再併入；老師代填的組別不覆蓋
 function merge(){if(!S.net||S.phase!='VOTE')return;const a=N.ans[round()]||{},r=rec();r.ms??={};r.c??={};r.m??={};
  for(const n in a){const i=n-1;if(i>=S.cfg.teams||r.m[i])continue;r.v[i]=a[n].v;r.s[i]=a[n].s;r.ms[i]=openAt?Math.max(0,a[n].t-openAt):null;r.c[i]=a[n].c}save()}
 N.queue=()=>Object.entries(N.buzz[round()]||{}).sort((a,b)=>a[1]-b[1]).map(([n])=>n-1);
 N.take=k=>{const q=N.queue();if(!q.length)return;const r=rec();r.sp=q[k%q.length];r.qk=k%q.length;r.b=0;S.buzz=false;sfx('bell');save();render();N.push();N.log()};
 N.state=()=>{const p=S.phase,q=Q();if(p=='SETUP'||!q)return{phase:'LOBBY',open:false,buzz:false,round:'-'};
  const s={phase:p,i:S.i,total:S.list.length,round:round(),q:q.q,opt:q.opt,open:p=='VOTE'&&!!S.open,buzz:p=='REVEAL'&&!!S.buzz,score:Array.from({length:S.cfg.teams},(_,n)=>score(n))};
  if(p=='REVEAL'){const r=rec();s.ans=q.ans;s.gain=r.v.map((_,n)=>gain(r,q,n));s.pick=r.v.map(v=>v??-1);if(r.sp!=null){s.sp=r.sp;s.seat=seat(S.i,r.k)}}return s};
 let was='';
 N.push=()=>{if(!room)return Promise.resolve();const s=N.state();s.openAt=s.open&&was!=s.round?(was=s.round,NOW):(openAt||null);
  return room.update({state:s,'meta/n':S.cfg.teams}).catch(fail)};
 N.fresh=async()=>{S.net.sid=Date.now().toString(36);was='';openAt=0;if(room)await room.update({answers:null,buzz:null}).catch(fail)};
 N.free=n=>room.update({['teams/'+n]:null,['presence/'+n]:null}).catch(fail);
 N.close=async()=>{try{await room.remove()}catch(e){fail(e)}detach();S.net=null;save();render()};
 // 每題揭曉時寫入一筆，之後改分或加分會覆寫同一筆
 N.log=()=>{if(!room||!N.user)return;const base=`records/${N.user.uid}/${S.net.sid}`,q=Q(),r=rec(),t={};
  for(let n=0;n<S.cfg.teams;n++)t[n+1]={v:r.v[n]??-1,s:!!r.s[n],ms:r.ms?.[n]??null,c:r.c?.[n]??null,m:!!r.m?.[n]};
  const x=sp(S.i);
  db.ref().update({[base+'/at']:parseInt(S.net.sid,36),[base+'/cls']:S.net.cls||'',[`${base}/q/${S.i}`]:{id:q.id,name:q.name,set:CONFIG.SETS[q.set].name,law:CONFIG.LAWS[q.law],ans:q.ans,t,sp:x+1,seat:x<0?null:seat(S.i,r.k),b:r.b}}).catch(fail)};
 N.csv=async()=>{try{await login();const v=(await db.ref('records/'+N.user.uid).get()).val()||{},L=v=>v<0||v==null?'':'ABC'[v],rows=[['日期時間','場次','班級','題號','題目','主題','定律','正解','組別','答案','答對','有把握','作答秒數','修改次數（含信心）','老師代填','說明者座號','說明加分']];
   for(const id of Object.keys(v).sort()){const g=v[id],d=new Date(g.at);for(const[i,q]of Object.entries(g.q||{}))for(const[n,a]of Object.entries(q.t||{}))rows.push([d.toLocaleString('zh-TW',{hour12:false}),id,g.cls,+i+1,q.name,q.set,q.law,L(q.ans),n,L(a.v),a.v<0?'':+(a.v==q.ans),a.v<0?'':+a.s,a.ms==null?'':(a.ms/1000).toFixed(1),a.c??'',+!!a.m,q.sp==n?q.seat:'',q.sp==n?q.b:''])}
   if(rows.length<2)return toast('雲端還沒有紀錄');
   const cell=x=>{x=String(x??'');if(/^[=+\-@\t]/.test(x))x="'"+x;return/[",\n]/.test(x)?`"${x.replace(/"/g,'""')}"`:x};
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv'}));a.download='牛頓預測賽作答紀錄.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);toast(`已下載 ${rows.length-1} 筆`)}catch(e){fail(e)}};
 return N})();
