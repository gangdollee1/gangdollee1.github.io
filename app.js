{
const $=id=>document.getElementById(id);
/* ---------- 상태 ---------- */
let D={prompts:{},outfits:{},story:'',assets:[]};
let isAdmin=false,cur=null,files=[];
const local={}; // 방금 올린 이미지: 경로 → 미리보기 URL (배포 전까지 사용)
const src=p=>local[p]||p;
const store={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}}};

/* ---------- GitHub API ---------- */
function guessRepo(){
  const h=location.hostname,seg=location.pathname.split('/').filter(Boolean)[0];
  if(!h.endsWith('.github.io'))return {owner:'',repo:''};
  const owner=h.replace('.github.io','');
  return {owner,repo:seg&&!/\.html?$/i.test(seg)?seg:h};
}
const cfg=()=>({token:store.get('gh_token')||'',owner:store.get('gh_owner')||guessRepo().owner,repo:store.get('gh_repo')||guessRepo().repo});
async function gh(path,opt={}){
  const c=cfg();
  const r=await fetch(`https://api.github.com/repos/${c.owner}/${c.repo}/contents/${path}`,{...opt,headers:{Authorization:'Bearer '+c.token,Accept:'application/vnd.github+json',...(opt.headers||{})}});
  if(!r.ok){const t=await r.text();throw new Error(r.status+' '+(JSON.parse(t||'{}').message||''))}
  return r.json();
}
const b64=s=>btoa(unescape(encodeURIComponent(s)));
const unb64=s=>decodeURIComponent(escape(atob(s.replace(/\n/g,''))));
let saving=Promise.resolve();
function saveData(mut){
  // 저장은 한 번에 하나씩: 최신 data.json을 받아 변경을 적용하고 다시 올림
  saving=saving.then(async()=>{
    let sha,base=D;
    try{const f=await gh('data.json');sha=f.sha;base=JSON.parse(unb64(f.content))}catch(e){if(!String(e.message).startsWith('404'))throw e}
    const next=mut(JSON.parse(JSON.stringify(base)));
    await gh('data.json',{method:'PUT',body:JSON.stringify({message:'update data',content:b64(JSON.stringify(next,null,2)),sha})});
    D=next;renderAll();toast('저장했어요 · 사이트 반영까지 1~2분 걸려요');
  });
  return saving.catch(e=>{toast('저장 실패: '+e.message);throw e});
}
function shrink(file,max=1800){
  return new Promise(res=>{
    if(!/^image\/(png|jpe?g|webp)$/.test(file.type))return res(file);
    const img=new Image(),u=URL.createObjectURL(file);
    img.onload=()=>{
      const k=Math.min(1,max/Math.max(img.width,img.height));
      if(k===1&&file.size<1.5e6){URL.revokeObjectURL(u);return res(file)}
      const c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(u);
      c.toBlob(b=>res(b||file),'image/webp',.9);
    };
    img.onerror=()=>{URL.revokeObjectURL(u);res(file)};img.src=u;
  });
}
async function uploadImage(file,i=0){
  const blob=await shrink(file);
  const ext=blob.type==='image/webp'?'webp':(file.name.split('.').pop()||'png').toLowerCase();
  const path=`images/${Date.now().toString(36)}-${i}.${ext}`;
  const data=await new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(String(fr.result).split(',')[1]);fr.readAsDataURL(blob)});
  await gh(path,{method:'PUT',body:JSON.stringify({message:'add image',content:data})});
  local[path]=URL.createObjectURL(blob);
  return path;
}
async function removeImage(path){
  if(!path||!path.startsWith('images/'))return;
  try{const f=await gh(path);await gh(path,{method:'DELETE',body:JSON.stringify({message:'remove image',sha:f.sha})})}catch(e){}
}

/* ---------- 알림 ---------- */
let tt;function toast(m){const t=$('toast');t.textContent=m;t.hidden=false;clearTimeout(tt);tt=setTimeout(()=>t.hidden=true,3500)}

/* ---------- 라우팅 ---------- */
function route(){
  const v=location.hash==='#asset'?'asset':location.hash==='#story'?'story':'profile';
  $('v-profile').hidden=v!=='profile';$('v-profile2').hidden=v!=='profile';$('v-asset').hidden=v!=='asset';$('v-story').hidden=v!=='story';
  $('crumb').textContent=v.toUpperCase();
  for(const [n,k] of [['nProfile','profile'],['nStory','story'],['nAsset','asset']]){if(k===v)$(n).setAttribute('aria-current','page');else $(n).removeAttribute('aria-current')}
  window.scrollTo(0,0);
}
addEventListener('hashchange',route);route();

/* ---------- 사원증 ---------- */
$('flip').addEventListener('click',()=>$('flip').classList.toggle('on'));

/* ---------- Prompt 카드 ---------- */
const CARDS=[{k:'male',name:'Male',img:'male.webp'},{k:'female',name:'Female',img:'female.webp'},{k:'past',name:'Past',img:'past.webp'}];
let sel='male',open=true;
const KINDS={prompts:'프롬프트'};
const panels=[...document.querySelectorAll('#pPanels .prompt[data-kind]')];
function renderCards(){
  const box=$('pcards');box.textContent='';
  CARDS.forEach((c,i)=>{
    const on=open&&c.k===sel;
    const w=document.createElement('div');w.className='pc'+(on?' on':'');
    const im=document.createElement('button');im.className='im';im.setAttribute('aria-label',c.name+' 사진 크게 보기');
    const img=document.createElement('img');img.src=c.img;img.alt=c.name;im.append(img);
    im.addEventListener('click',()=>openViewer({title:'Prompt',urls:CARDS.map(x=>x.img),labels:CARDS.map(x=>x.name)},i));
    const lb=document.createElement('button');lb.className='lb';lb.setAttribute('aria-pressed',String(on));lb.setAttribute('aria-expanded',String(on));
    const t=document.createElement('span');t.textContent=c.name;const ic=document.createElement('i');ic.textContent=on?'−':'+';lb.append(t,ic);
    lb.addEventListener('click',()=>{panels.forEach(p=>p._mode&&p._mode(false));oMode(false);if(c.k===sel)open=!open;else{sel=c.k;open=true;osel=0}renderCards();renderPrompt()});
    w.append(im,lb);box.append(w);
  });
}
function renderPrompt(){
  $('pPanels').hidden=!open;
  const c=CARDS.find(x=>x.k===sel);
  for(const p of panels){
    const kind=p.dataset.kind,v=(D[kind]||{})[sel]||'',pre=p.querySelector('pre');
    p.querySelector('.pt').textContent=c.name+' '+p.dataset.label;
    pre.textContent=v||(isAdmin?'아직 비어 있어요. 수정을 눌러 '+KINDS[kind]+'를 넣어 주세요.':'아직 등록된 '+KINDS[kind]+'가 없어요.');
    pre.classList.toggle('none',!v);p.querySelector('.pcp').disabled=!v;
    if(p.querySelector('textarea').hidden)p.querySelector('.pe').hidden=!isAdmin;
  }
  renderOutfit();
}
for(const p of panels){
  const kind=p.dataset.kind,ta=p.querySelector('textarea'),box=p.querySelector('.pbox'),pe=p.querySelector('.pe'),pcan=p.querySelector('.pcan'),psv=p.querySelector('.psv'),pcp=p.querySelector('.pcp');
  p._mode=on=>{box.hidden=on;ta.hidden=!on;pe.hidden=on||!isAdmin;psv.hidden=!on;pcan.hidden=!on;pcp.hidden=on;if(on){ta.value=(D[kind]||{})[sel]||'';ta.focus()}};
  pcp.addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText((D[kind]||{})[sel]||'');pcp.textContent='복사됨'}catch(e){pcp.textContent='복사 실패'}
    setTimeout(()=>pcp.textContent='복사',1500);
  });
  pe.addEventListener('click',()=>p._mode(true));
  pcan.addEventListener('click',()=>p._mode(false));
  psv.addEventListener('click',async()=>{const v=ta.value.trim(),k=sel;psv.disabled=true;try{await saveData(d=>(d[kind]={...(d[kind]||{}),[k]:v},d));p._mode(false)}catch(e){}psv.disabled=false});
}


/* 복장: 카드마다 여러 벌 (이름 + 프롬프트) */
let osel=0,oNew=false,oEditing=false;
function outfitList(k){const v=(D.outfits||{})[k];if(Array.isArray(v))return v;if(typeof v==='string'&&v)return [{name:'기본',text:v}];return []}
function renderOutfit(){
  if(oEditing)return;
  const c=CARDS.find(x=>x.k===sel),list=outfitList(sel);
  if(osel>=list.length)osel=Math.max(0,list.length-1);
  $('oPanel').hidden=!list.length&&!isAdmin;
  $('oTitle').textContent=c.name+' Outfit';
  const t=$('otabs');t.textContent='';
  list.forEach((o,i)=>{const b=document.createElement('button');b.className='ot';b.setAttribute('role','tab');b.setAttribute('aria-selected',String(i===osel));b.textContent=o.name||'복장 '+(i+1);b.addEventListener('click',()=>{osel=i;renderOutfit()});t.append(b)});
  if(isAdmin){const a=document.createElement('button');a.className='ot add';a.textContent='+ 복장 추가';a.addEventListener('click',()=>{oNew=true;oMode(true)});t.append(a)}
  const cur=list[osel];
  $('otext').textContent=cur?(cur.text||'아직 비어 있어요.'):(isAdmin?'복장이 없어요. + 복장 추가를 눌러 회사 유니폼, 일상복처럼 만들어 보세요.':'');
  $('otext').classList.toggle('none',!cur||!cur.text);
  $('oCopy').disabled=!cur||!cur.text;
  $('oEdit').hidden=!isAdmin||!cur;$('oDel').hidden=!isAdmin||!cur;
}
function oMode(on){
  oEditing=on;$('obox').hidden=on;$('oedit').hidden=!on;$('otabs').hidden=on;
  $('oSave').hidden=!on;$('oCancel').hidden=!on;$('oCopy').hidden=on;
  if(on){$('oEdit').hidden=true;$('oDel').hidden=true;const cur=oNew?{name:'',text:''}:outfitList(sel)[osel]||{name:'',text:''};$('oname').value=cur.name||'';$('oarea').value=cur.text||'';$('oname').focus()}
  else{oNew=false;renderOutfit()}
}
$('oEdit').addEventListener('click',()=>{oNew=false;oMode(true)});
$('oCancel').addEventListener('click',()=>oMode(false));
$('oSave').addEventListener('click',async()=>{
  const name=$('oname').value.trim()||'복장',text=$('oarea').value.trim(),k=sel,idx=osel,isNew=oNew;
  $('oSave').disabled=true;
  try{
    await saveData(d=>{const all={...(d.outfits||{})};let l=Array.isArray(all[k])?[...all[k]]:(typeof all[k]==='string'&&all[k]?[{name:'기본',text:all[k]}]:[]);
      if(isNew)l.push({name,text});else l[idx]={name,text};all[k]=l;d.outfits=all;return d});
    if(isNew)osel=outfitList(k).length-1;oMode(false);
  }catch(e){}
  $('oSave').disabled=false;
});
let oArm=false;
$('oDel').addEventListener('click',async()=>{
  if(!oArm){oArm=true;$('oDel').textContent='한 번 더 누르면 삭제';setTimeout(()=>{oArm=false;$('oDel').textContent='삭제'},3000);return}
  oArm=false;$('oDel').textContent='삭제';const k=sel,idx=osel;
  try{await saveData(d=>{const all={...(d.outfits||{})};let l=Array.isArray(all[k])?[...all[k]]:(typeof all[k]==='string'&&all[k]?[{name:'기본',text:all[k]}]:[]);l.splice(idx,1);all[k]=l;d.outfits=all;return d});osel=Math.max(0,idx-1);renderOutfit()}catch(e){}
});
$('oCopy').addEventListener('click',async()=>{
  const cur=outfitList(sel)[osel];
  try{await navigator.clipboard.writeText(cur&&cur.text||'');$('oCopy').textContent='복사됨'}catch(e){$('oCopy').textContent='복사 실패'}
  setTimeout(()=>$('oCopy').textContent='복사',1500);
});

/* 인물 정보 */
const DEF_INFO=[{k:'직장',v:'SAJANG COMPANY 기록관리실 2기'},{k:'좋아하는 것',v:''},{k:'싫어하는 것',v:''},{k:'액세서리',v:''},{k:'정체',v:'도깨비'}];
let infoEditing=false;
const infoRows=()=>Array.isArray(D.info)?D.info:DEF_INFO;
function renderInfo(){
  if(infoEditing)return;
  const dl=$('infoList');dl.textContent='';
  const rows=infoRows().filter(r=>isAdmin||(r.v&&r.v.trim()));
  if(!rows.length){const dt=document.createElement('dd');dt.className='e';dt.textContent='아직 공개된 정보가 없어요';dl.append(dt)}
  for(const r of rows){
    const dt=document.createElement('dt');dt.textContent=r.k||'항목';
    const dd=document.createElement('dd');dd.textContent=r.v||'—';if(!r.v)dd.className='e';
    dl.append(dt,dd);
  }
  $('iEdit').hidden=!isAdmin;
}
function addRow(r={k:'',v:''}){
  const w=document.createElement('div');w.className='irow';
  const k=document.createElement('input');k.className='field';k.value=r.k;k.placeholder='항목';k.setAttribute('aria-label','항목 이름');
  const v=document.createElement('textarea');v.className='field';v.rows=2;v.value=r.v;v.placeholder='내용';v.setAttribute('aria-label','내용');
  const x=document.createElement('button');x.className='x';x.textContent='✕';x.setAttribute('aria-label','항목 삭제');x.addEventListener('click',()=>w.remove());
  w.append(k,x,v);$('infoEdit').append(w);return k;
}
function infoMode(on){
  infoEditing=on;$('infoView').hidden=on;$('infoEdit').hidden=!on;
  $('iEdit').hidden=on||!isAdmin;$('iAdd').hidden=!on;$('iCancel').hidden=!on;$('iSave').hidden=!on;
  if(on){$('infoEdit').textContent='';infoRows().forEach(r=>addRow(r))}else renderInfo();
}
$('infoPhoto').addEventListener('click',()=>openViewer({title:'이강돌',urls:['male.webp']}));
$('iEdit').addEventListener('click',()=>infoMode(true));
$('iCancel').addEventListener('click',()=>infoMode(false));
$('iAdd').addEventListener('click',()=>addRow().focus());
$('iSave').addEventListener('click',async()=>{
  const rows=[...$('infoEdit').querySelectorAll('.irow')].map(w=>{const k=w.querySelector('input'),v=w.querySelector('textarea');return {k:k.value.trim(),v:v.value.trim()}}).filter(r=>r.k||r.v);
  $('iSave').disabled=true;
  try{await saveData(d=>(d.info=rows,d));infoMode(false)}catch(e){$('iSave').textContent='저장 실패';setTimeout(()=>$('iSave').textContent='저장',1500)}
  $('iSave').disabled=false;
});

/* ---------- STORY ---------- */
const blocks=[...document.querySelectorAll('.blk[data-field]')];
function renderBlocks(){
  renderInfo();
  for(const b of blocks){
    const v=D[b.dataset.field],pre=b.querySelector('pre');
    pre.textContent=v||(isAdmin?'아직 작성하지 않았어요. 수정을 눌러 내용을 넣어 주세요.':'아직 공개된 기록이 없어요.');
    pre.classList.toggle('none',!v);
    if(b.querySelector('textarea').hidden)b.querySelector('.eb').hidden=!isAdmin;
  }
}
for(const b of blocks){
  const ta=b.querySelector('textarea'),pre=b.querySelector('pre'),eb=b.querySelector('.eb'),cb=b.querySelector('.cb'),sb=b.querySelector('.sb'),k=b.dataset.field;
  const mode=on=>{pre.hidden=on;ta.hidden=!on;eb.hidden=on||!isAdmin;cb.hidden=!on;sb.hidden=!on;if(on){ta.value=D[k]||'';ta.focus()}};
  eb.addEventListener('click',()=>mode(true));cb.addEventListener('click',()=>mode(false));
  sb.addEventListener('click',async()=>{sb.disabled=true;try{const v=ta.value.trim();await saveData(d=>(d[k]=v,d));mode(false)}catch(e){}sb.disabled=false});
}

/* ---------- ASSET ---------- */
function today(){const d=new Date();return String(d.getFullYear()).slice(2)+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0')}
const CAT_NAME={print:'개인출력',quote:'인용출력',sleeve:'소매넣기',prompt:'프롬프트',sc:'SC'};
const CAT_DESC={print:'직접 프롬프트를 넣어 출력한 결과물',quote:'다른 분의 프롬프트를 인용해 출력한 결과물',sleeve:'다른 분들이 강돌이로 만들어 주신 결과물',sc:'SC 사원 저장용 자료예요. 자료마다 공개/숨김을 고를 수 있어요',prompt:'직접 만든 프롬프트예요. 아래 복사 버튼으로 그대로 가져갈 수 있어요'};let cat='print',upOn=false;
const defTitle=()=>cat==='sleeve'?'by ':today()+' ';
const CHO=['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
const chos=s=>[...s].map(c=>{const n=c.charCodeAt(0)-0xAC00;return n>=0&&n<11172?CHO[Math.floor(n/588)]:c}).join('');
const isJamo=s=>/^[ㄱ-ㅎ\s]+$/.test(s);
const hit=(t,q)=>!q||t.toLowerCase().includes(q)||(isJamo(q)&&chos(t).replace(/\s/g,'').includes(q.replace(/\s/g,'')));
let curChar='gang';
const FIELDS=[['charP','캐릭터프롬프트','textarea'],['staffP','캐릭터사원복프롬프트','textarea'],['name','이름','input'],['rel','관계','input'],['fixed','고정설정 (500자 이내)','textarea',500],['trait','특성','textarea']];
function buildFieldInputs(host,prefix){
  host.textContent='';
  for(const [k,label,tag,max] of FIELDS){
    const w=document.createElement('label');w.className='fin';w.textContent=label;
    const el=document.createElement(tag);el.id=prefix+k;el.className='field';el.setAttribute('aria-label',label);
    if(max)el.maxLength=max;
    el.style.cssText=tag==='textarea'?'min-height:54px;resize:vertical;font-family:inherit;line-height:1.5;margin-top:4px;width:100%':'margin-top:4px;width:100%';
    w.append(el);
    if(max){const c=document.createElement('span');c.className='fcnt';c.id=prefix+k+'Cnt';c.textContent='0/'+max;w.append(c);el.addEventListener('input',()=>{c.textContent=el.value.length+'/'+max})}
    host.append(w);
  }
}
function readFields(prefix){const o={};for(const [k] of FIELDS)o[k]=($(prefix+k).value||'').trim();return o}
function fillFields(prefix,f){for(const [k,,,max] of FIELDS){const el=$(prefix+k);el.value=(f&&f[k])||'';const c=$(prefix+k+'Cnt');if(c)c.textContent=el.value.length+'/'+(max||500)}}
async function copyText(t){try{await navigator.clipboard.writeText(t);toast('복사했어요')}catch(e){toast('길게 눌러서 복사해 주세요')}}
function showFields(it){
  const box=$('mFieldsBox'),list=$('mFieldsList');list.textContent='';
  const rows=FIELDS.filter(([k])=>it.fields&&it.fields[k]);
  box.hidden=!rows.length;
  for(const [k,label] of rows){
    const r=document.createElement('div');r.className='frow';
    const l=document.createElement('div');l.className='flbl';l.textContent=label;
    const v=document.createElement('div');v.className='fval';v.textContent=it.fields[k];
    const bt=document.createElement('button');bt.className='ntog';bt.textContent='복사';
    bt.addEventListener('click',()=>copyText(it.fields[k]));
    r.append(l,v,bt);list.append(r);
  }
}
function syncScTab(){
  const btn=document.querySelector('.sg[data-cat=sc]');
  btn.hidden=!isAdmin&&!D.scTab;
  if(!isAdmin&&!D.scTab&&cat==='sc')cat='print';
  document.querySelectorAll('.sg').forEach(x=>x.setAttribute('aria-selected',String(x.dataset.cat===cat)));
  $('scTabBtn').hidden=!isAdmin;$('scTabBtn').textContent=D.scTab?'SC 버튼 숨기기':'SC 버튼 공개';
}
$('scTabBtn').addEventListener('click',()=>{saveData(d=>{d.scTab=!d.scTab;return d}).catch(()=>{})});
function syncChars(){
  const hideEtc=!!D.hideEtc&&!isAdmin;
  document.querySelector('.chb[data-char=etc]').hidden=hideEtc;
  if(hideEtc&&curChar==='etc')curChar='gang';
  document.querySelectorAll('.chb').forEach(x=>x.setAttribute('aria-selected',String(x.dataset.char===curChar)));
  $('hideEtcBtn').hidden=!isAdmin;$('hideEtcBtn').textContent=D.hideEtc?'기타캐릭터 버튼 보이기':'기타캐릭터 버튼 숨기기';
}
$('hideEtcBtn').addEventListener('click',()=>{saveData(d=>{d.hideEtc=!d.hideEtc;return d}).catch(()=>{})});
document.querySelectorAll('.chb').forEach(b=>b.addEventListener('click',()=>{curChar=b.dataset.char;renderGrid()}));
buildFieldInputs($('upFields'),'upF_');buildFieldInputs($('mFields'),'mF_');
$('upBtn').addEventListener('click',()=>{upOn=!upOn;renderGrid();if(upOn&&!$('title').value)$('title').value=defTitle()});
document.querySelectorAll('.sg').forEach(b=>b.addEventListener('click',()=>{
  cat=b.dataset.cat;document.querySelectorAll('.sg').forEach(x=>x.setAttribute('aria-selected',String(x===b)));
  const tv=$('title').value.trim();if(!tv||/^(\d{6}|by)$/.test(tv))$('title').value=defTitle();
  $('upCat').textContent=CAT_NAME[cat];$('segd').textContent=CAT_DESC[cat];renderGrid();
}));
$('search').addEventListener('input',()=>renderGrid());
function renderGrid(){
  syncChars();syncScTab();
  const g=$('grid');g.textContent='';if(!isAdmin)upOn=false;$('upBtn').hidden=!isAdmin;$('upBtn').classList.toggle('on',upOn);$('upPanel').hidden=!upOn;
  const q=($('search').value||'').trim().toLowerCase();
  const list=[...(D.assets||[])].filter(it=>(it.cat||'print')===cat&&(isAdmin||!it.hidden)&&(it.char||'gang')===curChar&&(!q||hit((it.title||'')+' '+(it.note||''),q))).sort((a,b)=>(!!b.pin-!!a.pin)||((b.at||0)-(a.at||0)));
  if(!list.length){const e=document.createElement('div');e.className='empty';e.textContent=q?'검색 결과가 없어요':CAT_NAME[cat]+' 자료가 아직 없어요';g.append(e);return}
  for(const it of list){
    if(!Array.isArray(it.images)||!it.images.length)continue;
    const b=document.createElement('button');b.className='it'+(it.hidden?' hid':'');
    const ph=document.createElement('div');ph.className='ph';
    const im=document.createElement('img');im.loading='lazy';im.alt=it.title||'자료';im.src=src(it.images[0]);ph.append(im);
    if(it.hidden){const h=document.createElement('span');h.className='hidtag';h.textContent='숨김';ph.append(h)}
    if(it.pin){const pn=document.createElement('span');pn.className='pintag';pn.textContent='고정';ph.append(pn)}
    if(it.images.length>1){const s=document.createElement('span');s.className='badge';s.textContent='+'+(it.images.length-1);ph.append(s)}
    const t=document.createElement('div');t.className='t';t.textContent=it.title||'제목 없음';
    b.append(ph,t);b.addEventListener('click',()=>openViewer({...it,urls:it.images.map(src)}));g.append(b);
  }
}
function setFiles(list){
  files=[...list].filter(f=>f.type.startsWith('image/'));const p=$('prev');p.textContent='';
  for(const f of files){const im=document.createElement('img');im.alt='';im.src=URL.createObjectURL(f);p.append(im)}
  $('upMsg').textContent=files.length?files.length+'장 선택됨':'';
  if(files.length&&!$('title').value)$('title').value=defTitle();
}
$('file').addEventListener('change',e=>setFiles(e.target.files));
const dr=$('drop');
dr.addEventListener('dragover',e=>{e.preventDefault();dr.classList.add('over')});
dr.addEventListener('dragleave',()=>dr.classList.remove('over'));
dr.addEventListener('drop',e=>{e.preventDefault();dr.classList.remove('over');setFiles(e.dataTransfer.files)});
$('upClear').addEventListener('click',()=>{setFiles([]);$('file').value=''});
$('upGo').addEventListener('click',async()=>{
  if(!files.length){$('upMsg').textContent='이미지를 먼저 골라 주세요';return}
  const btn=$('upGo');btn.disabled=true;
  try{
    const images=[];
    for(let i=0;i<files.length;i++){$('upMsg').textContent=`업로드 중 ${i+1}/${files.length}`;images.push(await uploadImage(files[i],i))}
    const item={id:'a'+Date.now().toString(36),title:$('title').value.trim()||(cat==='sleeve'?'by':today()),images,at:Date.now(),cat,hidden:$('upHid').checked,note:$('upNote').value.trim(),noteClr:$('upClr').value,fields:readFields('upF_'),char:$('upChar').value};
    await saveData(d=>(d.assets=[...(d.assets||[]),item],d));
    setFiles([]);$('file').value='';$('title').value='';$('upNote').value='';$('upClr').value='sky';fillFields('upF_',{});$('upChar').value=curChar;$('upHid').checked=false;$('upMsg').textContent='';
  }catch(e){$('upMsg').textContent='등록 실패: '+e.message}
  btn.disabled=false;
});

/* ---------- 뷰어 ---------- */
function openViewer(it,start=0){
  cur=it;const r=$('rail');r.textContent='';
  for(const u of it.urls){const s=document.createElement('div');s.className='slide';const im=document.createElement('img');im.src=u;im.alt=it.title||'';s.append(im);r.append(s)}
  $('mTitle').textContent=it.title||'이미지 보기';showNote(it);showFields(it);
  const many=it.urls.length>1;$('mPrev').hidden=!many;$('mNext').hidden=!many;
  $('mAdmin').hidden=!(isAdmin&&it.id);if(it.id){$('mEdit').value=it.title||'';$('mNote').value=it.note||'';$('mNoteClr').value=it.noteClr||'sky';$('mPin').checked=!!it.pin;fillFields('mF_',it.fields);$('mChar').value=it.char||'gang';$('mCat').value=it.cat||'print';$('mVis').value=it.hidden?'hid':'pub'}
  $('modal').hidden=false;document.body.style.overflow='hidden';r.scrollLeft=start*r.clientWidth;count();$('mClose').focus();
}
function closeViewer(){$('modal').hidden=true;document.body.style.overflow='';cur=null}
function showNote(it){
  const box=$('mNoteBox'),t=$('nText'),tg=$('nToggle');const txt=(it.note||'').trim();
  box.hidden=!txt;box.classList.remove('open');box.classList.toggle('dark',it.noteClr==='dark');tg.textContent='펼치기';tg.hidden=true;t.textContent=txt;
  if(txt)requestAnimationFrame(()=>{tg.hidden=t.scrollHeight<=t.clientHeight+2});
}
$('nCopy').addEventListener('click',async()=>{
  const t=$('nText').textContent;
  try{await navigator.clipboard.writeText(t);toast('복사했어요')}
  catch(e){const r=document.createRange();r.selectNodeContents($('nText'));const s=getSelection();s.removeAllRanges();s.addRange(r);try{document.execCommand('copy');toast('복사했어요')}catch(_){toast('길게 눌러서 복사해 주세요')}}
});
$('nToggle').addEventListener('click',()=>{const open=$('mNoteBox').classList.toggle('open');$('nToggle').textContent=open?'접기':'펼치기'});
function idx(){const r=$('rail');return Math.round(r.scrollLeft/Math.max(1,r.clientWidth))}
function count(){if(!cur)return;$('mCnt').textContent=cur.urls.length>1?(idx()+1)+' / '+cur.urls.length:'';if(cur.labels)$('mTitle').textContent=cur.labels[idx()]||cur.title}
function go(d){const r=$('rail');const n=Math.max(0,Math.min(cur.urls.length-1,idx()+d));r.children[n].scrollIntoView({behavior:'smooth',inline:'center',block:'nearest'})}
$('rail').addEventListener('scroll',count,{passive:true});
$('mPrev').addEventListener('click',()=>go(-1));$('mNext').addEventListener('click',()=>go(1));
$('mClose').addEventListener('click',closeViewer);
addEventListener('keydown',e=>{if(!$('login').hidden&&e.key==='Escape'){$('login').hidden=true;return}if($('modal').hidden)return;if(e.key==='Escape')closeViewer();if(e.key==='ArrowLeft')go(-1);if(e.key==='ArrowRight')go(1)});
$('mAddImg').addEventListener('click',()=>$('mAddFile').click());
async function setImages(newImgs,start){
  const id=cur&&cur.id;let all=null;
  await saveData(d=>{const a=(d.assets||[]).find(x=>x.id===id);if(a){a.images=newImgs;all=a.images}return d});
  if(all&&cur&&cur.id===id)openViewer({...cur,images:all,urls:all.map(src)},Math.min(start,all.length-1));
}
function moveImg(d){
  const imgs=[...(cur.images||[])],i=idx(),j=i+d;if(j<0||j>=imgs.length)return;
  [imgs[i],imgs[j]]=[imgs[j],imgs[i]];setImages(imgs,j).catch(()=>{});
}
$('mImgL').addEventListener('click',()=>moveImg(-1));$('mImgR').addEventListener('click',()=>moveImg(1));
let imgDelArm=false;
$('mImgDel').addEventListener('click',async()=>{
  if(!cur||!cur.id)return;const imgs=cur.images||[];
  if(imgs.length<=1){toast('사진이 한 장뿐이라 지울 수 없어요. 글을 삭제해 주세요');return}
  if(!imgDelArm){imgDelArm=true;$('mImgDel').textContent='한 번 더 누르면 삭제';setTimeout(()=>{imgDelArm=false;$('mImgDel').textContent='사진 삭제'},3000);return}
  imgDelArm=false;$('mImgDel').textContent='사진 삭제';
  const i=idx(),path=imgs[i];
  try{await setImages(imgs.filter((_,k)=>k!==i),i);await removeImage(path)}catch(e){}
});
$('mAddFile').addEventListener('change',async e=>{
  const fs=[...e.target.files].filter(f=>f.type.startsWith('image/'));e.target.value='';
  if(!fs.length||!cur||!cur.id)return;
  const id=cur.id,btn=$('mAddImg'),label=btn.textContent;btn.disabled=true;
  try{
    const added=[];
    for(let i=0;i<fs.length;i++){btn.textContent=`업로드 중 ${i+1}/${fs.length}`;added.push(await uploadImage(fs[i],i))}
    let all=null;
    await saveData(d=>{const a=(d.assets||[]).find(x=>x.id===id);if(a){a.images=[...(a.images||[]),...added];all=a.images}return d});
    if(all&&cur&&cur.id===id){const start=cur.urls.length;openViewer({...cur,images:all,urls:all.map(src)},start)}
  }catch(err){}
  btn.disabled=false;btn.textContent=label;
});
$('mSave').addEventListener('click',async()=>{const v=$('mEdit').value.trim(),c=$('mCat').value,hd=$('mVis').value==='hid',n=$('mNote').value.trim(),nc=$('mNoteClr').value,pn=$('mPin').checked,fl=readFields('mF_'),ch=$('mChar').value,id=cur&&cur.id;if(!v||!id)return;try{await saveData(d=>((d.assets||[]).forEach(a=>{if(a.id===id){a.title=v;a.cat=c;a.hidden=hd;a.note=n;a.noteClr=nc;a.pin=pn;a.fields=fl;a.char=ch}}),d));$('mTitle').textContent=v;cur.title=v;cur.cat=c;cur.hidden=hd;cur.note=n;cur.noteClr=nc;cur.pin=pn;cur.fields=fl;cur.char=ch;showNote(cur);showFields(cur);if(c!==cat||ch!==curChar)closeViewer()}catch(e){}});
let delArm=false;
$('mDel').addEventListener('click',async()=>{
  if(!delArm){delArm=true;$('mDel').textContent='한 번 더 누르면 삭제';setTimeout(()=>{delArm=false;$('mDel').textContent='삭제'},3000);return}
  const it=cur;try{await saveData(d=>(d.assets=(d.assets||[]).filter(a=>a.id!==it.id),d));closeViewer();for(const p of it.images)await removeImage(p)}catch(e){}
});

/* ---------- 관리자 로그인 ---------- */
function showAdminBtn(){$('adminBtn').hidden=!(isAdmin||location.hash==='#admin')}
function setAdmin(on){
  isAdmin=on;$('adminBtn').textContent=on?'로그아웃':'관리자';$('adminBtn').classList.toggle('on',on);showAdminBtn();renderAll();
}
function openLogin(){const c=cfg();$('lgOwner').value=c.owner;$('lgRepo').value=c.repo;$('lgToken').value='';$('lgMsg').textContent='';$('login').hidden=false;$('lgToken').focus()}
addEventListener('hashchange',()=>{showAdminBtn();if(location.hash==='#admin'&&!isAdmin)openLogin()});
$('adminBtn').addEventListener('click',()=>{
  if(isAdmin){store.set('gh_token',null);setAdmin(false);toast('로그아웃했어요');return}
  openLogin();
});
$('lgCancel').addEventListener('click',()=>$('login').hidden=true);
$('lgForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const owner=$('lgOwner').value.trim(),repo=$('lgRepo').value.trim(),token=$('lgToken').value.trim();
  if(!owner||!repo||!token){$('lgMsg').textContent='세 칸을 모두 채워 주세요';return}
  $('lgMsg').textContent='확인 중…';
  try{
    const r=await fetch(`https://api.github.com/repos/${owner}/${repo}`,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'}});
    if(!r.ok)throw new Error(r.status===404?'저장소를 찾을 수 없어요':'토큰을 확인해 주세요');
    const j=await r.json();if(!j.permissions||!j.permissions.push)throw new Error('이 토큰에는 쓰기 권한이 없어요');
    store.set('gh_owner',owner);store.set('gh_repo',repo);store.set('gh_token',token);
    $('login').hidden=true;setAdmin(true);toast('관리자 모드');
  }catch(err){$('lgMsg').textContent=err.message}
});

/* ---------- 시작 ---------- */
function renderAll(){renderCards();renderPrompt();renderBlocks();renderGrid()}
renderAll();
/* 최신 내용 불러오기: 저장소(GitHub API)에서 바로 읽고, 안 되면 사이트의 data.json으로 */
async function loadData(){
  const c=cfg();
  try{
    if(!c.owner||!c.repo)throw 0;
    const h={Accept:'application/vnd.github+json'};if(c.token)h.Authorization='Bearer '+c.token;
    const r=await fetch(`https://api.github.com/repos/${c.owner}/${c.repo}/contents/data.json?ref=main&t=${Date.now()}`,{headers:h,cache:'no-store'});
    if(!r.ok)throw 0;
    const f=await r.json();return JSON.parse(unb64(f.content));
  }catch(e){
    const r=await fetch('data.json?v='+Date.now(),{cache:'no-store'});return r.ok?r.json():null;
  }
}
loadData().then(j=>{if(j)D={...D,...j};renderAll()}).catch(()=>renderAll());
/* 방금 올린 사진이 사이트에 아직 없으면 저장소 원본 주소로 보여주기 */
document.addEventListener('error',e=>{
  const t=e.target;if(!t||t.tagName!=='IMG'||t.dataset.raw)return;
  const p=t.getAttribute('src')||'';if(!p.startsWith('images/'))return;
  const c=cfg();if(!c.owner||!c.repo)return;
  t.dataset.raw='1';t.src=`https://raw.githubusercontent.com/${c.owner}/${c.repo}/main/${p}`;
},true);
if(store.get('gh_token'))setAdmin(true);else{showAdminBtn();if(location.hash==='#admin')openLogin()}
}
