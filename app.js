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
  saving=saving.catch(()=>{}).then(async()=>{
    if(!isAdmin||!cfg().token)throw new Error('관리자 인증이 필요합니다');
    const f=await gh('data.json',{cache:'no-store'});const sha=f.sha,base=JSON.parse(unb64(f.content));
    if(!sha||!Array.isArray(base.assets))throw new Error('기존 데이터 확인 실패: 덮어쓰기를 중단했습니다');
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
  const path=`images/${Date.now().toString(36)}-${crypto.randomUUID()}-${i}.${ext}`;
  const data=await new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(String(fr.result).split(',')[1]);fr.readAsDataURL(blob)});
  await gh(path,{method:'PUT',body:JSON.stringify({message:'add image',content:data})});
  local[path]=URL.createObjectURL(blob);
  return path;
}
async function removeImage(path){
  // Safety: removing an entry or image link never deletes its file from the repository.
  return;
}

/* ---------- 알림 ---------- */
let tt;function toast(m){const t=$('toast');t.textContent=m;t.hidden=false;clearTimeout(tt);tt=setTimeout(()=>t.hidden=true,3500)}

/* ---------- 라우팅 ---------- */
let selectedCharacter='gang',activePage='profile',editingCharacter=null;
const GANG={id:'gang',name:'이강돌',code:'GANGDOL_LEE',dept:'기록관리실',role:'인턴',issued:'2026. 10. 25',status:'ACTIVE',cardFront:'card.webp',cardBack:'card-back.webp',profileImages:{male:'male.webp',female:'female.webp',past:'past.webp'}};
function allCharacters(data=D){return [{...GANG,...(data.gangProfile||{}),id:'gang',hidden:!!data.gangHidden},...(Array.isArray(data.characters)?data.characters:[])];}
function visibleCharacters(){return allCharacters().filter(c=>isAdmin||!c.hidden)}
function activeCharacter(){return visibleCharacters().find(c=>c.id===selectedCharacter)||null}
function characterData(){return selectedCharacter==='gang'?D:(D.characters||[]).find(c=>c.id===selectedCharacter)||{}}
function characterTarget(d,id){if(id==='gang')return d;const c=(d.characters||[]).find(c=>c.id===id);if(!c)throw new Error('인물을 찾을 수 없습니다');return c}
function updateCharacterData(mut){const id=selectedCharacter;return saveData(d=>{mut(characterTarget(d,id));return d})}
function resetEditors(){panels.forEach(p=>p._mode(false));oMode(false);infoMode(false);document.querySelectorAll('.blk[data-field]').forEach(b=>{if(b._mode)b._mode(false)});sel='male';osel=0;open=true;$('flip').classList.remove('on')}
function route(){
  const hash=location.hash;const v=hash==='#sc'&&(isAdmin||D.scTab)?'sc':hash==='#asset'?'asset':hash==='#story'?'story':'profile';
  const previous=activePage;activePage=v;document.body.classList.toggle('sc-mode',v==='sc');
  if(v==='sc'&&!['sc','scprompt'].includes(cat))cat='sc';
  if(v!=='sc'&&['sc','scprompt'].includes(cat))cat='print';
  if(previous!==v){upOn=false;$('search').value='';if(previous==='asset'||previous==='sc'){setFiles([]);$('file').value='';$('title').value='';$('upNote').value='';fillFields('upF_',{});$('upHid').checked=false;}}
  $('characterNav').hidden=!['profile','story'].includes(v);
  renderCharacterTabs();const c=activeCharacter();
  $('profileBoard').hidden=v!=='profile'||!c;$('v-story').hidden=v!=='story'||!c;$('v-asset').hidden=!['asset','sc'].includes(v);
  $('crumb').textContent=v.toUpperCase();
  $('assetTitle').textContent=v==='sc'?'SC':'ASSET';$('assetEyebrow').textContent=v==='sc'?'SC / SC ONLY ARCHIVE':'SC / INTERNAL ARCHIVE';$('assetSub').textContent=v==='sc'?'SC 사원 저장용 자료와 캐릭터 프롬프트':'개인 보관용 자료';
  $('assetChars').hidden=v==='sc';
  for(const [n,k] of [['nProfile','profile'],['nStory','story'],['nAsset','asset'],['nSc','sc']]){if(k===v)$(n).setAttribute('aria-current','page');else $(n).removeAttribute('aria-current')}
  if(c){renderIdentity(c);renderCards();renderPrompt();renderBlocks()}
  renderGrid();
}
addEventListener('hashchange',()=>{route();window.scrollTo(0,0)});

/* ---------- 사원증 ---------- */
$('flip').addEventListener('click',()=>{const c=activeCharacter();if(c&&c.cardBack)$('flip').classList.toggle('on')});

/* ---------- Prompt 카드 ---------- */
const CARD_TYPES=[{k:'male',name:'Male'},{k:'female',name:'Female'},{k:'past',name:'Past'}];
const cards=()=>CARD_TYPES.map(c=>({...c,img:(activeCharacter()?.profileImages||{})[c.k]||''}));
let sel='male',open=true;
const KINDS={prompts:'프롬프트'};
const panels=[...document.querySelectorAll('#pPanels .prompt[data-kind]')];
function renderCards(){
  const box=$('pcards');box.textContent='';
  cards().forEach((c,i)=>{
    const on=open&&c.k===sel;
    const w=document.createElement('div');w.className='pc'+(on?' on':'');
    const im=document.createElement('button');im.className='im';im.setAttribute('aria-label',c.name+' 사진 크게 보기');
    if(c.img){const img=document.createElement('img');img.src=src(c.img);img.alt=c.name;im.append(img);
      im.addEventListener('click',()=>{const list=cards().filter(x=>x.img);openViewer({title:'Prompt',urls:list.map(x=>src(x.img)),labels:list.map(x=>x.name)},list.findIndex(x=>x.k===c.k))});
    }else{const empty=document.createElement('span');empty.className='empty-image';empty.textContent='사진 미등록';im.append(empty);im.disabled=true;}
    const lb=document.createElement('button');lb.className='lb';lb.setAttribute('aria-pressed',String(on));lb.setAttribute('aria-expanded',String(on));
    const t=document.createElement('span');t.textContent=c.name;const ic=document.createElement('i');ic.textContent=on?'−':'+';lb.append(t,ic);
    lb.addEventListener('click',()=>{panels.forEach(p=>p._mode&&p._mode(false));oMode(false);if(c.k===sel)open=!open;else{sel=c.k;open=true;osel=0}renderCards();renderPrompt()});
    w.append(im,lb);box.append(w);
  });
}
function renderPrompt(){
  $('pPanels').hidden=!open;
  const c=cards().find(x=>x.k===sel);
  for(const p of panels){
    const kind=p.dataset.kind,v=(characterData()[kind]||{})[sel]||'',pre=p.querySelector('pre');
    p.querySelector('.pt').textContent=c.name+' '+p.dataset.label;
    pre.textContent=v||(isAdmin?'아직 비어 있어요. 수정을 눌러 '+KINDS[kind]+'를 넣어 주세요.':'아직 등록된 '+KINDS[kind]+'가 없어요.');
    pre.classList.toggle('none',!v);p.querySelector('.pcp').disabled=!v;
    if(p.querySelector('textarea').hidden)p.querySelector('.pe').hidden=!isAdmin;
  }
  renderOutfit();
}
for(const p of panels){
  const kind=p.dataset.kind,ta=p.querySelector('textarea'),box=p.querySelector('.pbox'),pe=p.querySelector('.pe'),pcan=p.querySelector('.pcan'),psv=p.querySelector('.psv'),pcp=p.querySelector('.pcp');
  p._mode=on=>{box.hidden=on;ta.hidden=!on;pe.hidden=on||!isAdmin;psv.hidden=!on;pcan.hidden=!on;pcp.hidden=on;if(on){ta.value=(characterData()[kind]||{})[sel]||'';ta.focus()}};
  pcp.addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText((characterData()[kind]||{})[sel]||'');pcp.textContent='복사됨'}catch(e){pcp.textContent='복사 실패'}
    setTimeout(()=>pcp.textContent='복사',1500);
  });
  pe.addEventListener('click',()=>p._mode(true));
  pcan.addEventListener('click',()=>p._mode(false));
  psv.addEventListener('click',async()=>{const v=ta.value.trim(),k=sel;psv.disabled=true;try{await updateCharacterData(d=>{d[kind]={...(d[kind]||{}),[k]:v}});p._mode(false)}catch(e){}psv.disabled=false});
}


/* 복장: 카드마다 여러 벌 (이름 + 프롬프트) */
let osel=0,oNew=false,oEditing=false;
function outfitList(k){const v=(characterData().outfits||{})[k];if(Array.isArray(v))return v;if(typeof v==='string'&&v)return [{name:'기본',text:v}];return []}
function renderOutfit(){
  if(oEditing)return;
  const c=cards().find(x=>x.k===sel),list=outfitList(sel);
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
    await updateCharacterData(d=>{const all={...(d.outfits||{})};let l=Array.isArray(all[k])?[...all[k]]:(typeof all[k]==='string'&&all[k]?[{name:'기본',text:all[k]}]:[]);
      if(isNew)l.push({name,text});else l[idx]={name,text};all[k]=l;d.outfits=all;return d});
    if(isNew)osel=outfitList(k).length-1;oMode(false);
  }catch(e){}
  $('oSave').disabled=false;
});
let oArm=false;
$('oDel').addEventListener('click',async()=>{
  if(!oArm){oArm=true;$('oDel').textContent='한 번 더 누르면 삭제';setTimeout(()=>{oArm=false;$('oDel').textContent='삭제'},3000);return}
  oArm=false;$('oDel').textContent='삭제';const k=sel,idx=osel;
  try{await updateCharacterData(d=>{const all={...(d.outfits||{})};let l=Array.isArray(all[k])?[...all[k]]:(typeof all[k]==='string'&&all[k]?[{name:'기본',text:all[k]}]:[]);l.splice(idx,1);all[k]=l;d.outfits=all;return d});osel=Math.max(0,idx-1);renderOutfit()}catch(e){}
});
$('oCopy').addEventListener('click',async()=>{
  const cur=outfitList(sel)[osel];
  try{await navigator.clipboard.writeText(cur&&cur.text||'');$('oCopy').textContent='복사됨'}catch(e){$('oCopy').textContent='복사 실패'}
  setTimeout(()=>$('oCopy').textContent='복사',1500);
});

/* 인물 정보 */
const DEF_INFO=[{k:'직장',v:'SAJANG COMPANY 기록관리실 2기'},{k:'좋아하는 것',v:''},{k:'싫어하는 것',v:''},{k:'액세서리',v:''},{k:'정체',v:'도깨비'}];
let infoEditing=false;
const infoRows=()=>{const d=characterData();return Array.isArray(d.info)?d.info:selectedCharacter==='gang'?DEF_INFO:[]};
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
$('infoPhoto').addEventListener('click',()=>{const c=activeCharacter(),p=c&&(c.profileImages?.male||c.cardFront||c.profileImages?.female||c.profileImages?.past);if(p)openViewer({title:c.name,urls:[src(p)]})});
$('iEdit').addEventListener('click',()=>infoMode(true));
$('iCancel').addEventListener('click',()=>infoMode(false));
$('iAdd').addEventListener('click',()=>addRow().focus());
$('iSave').addEventListener('click',async()=>{
  const rows=[...$('infoEdit').querySelectorAll('.irow')].map(w=>{const k=w.querySelector('input'),v=w.querySelector('textarea');return {k:k.value.trim(),v:v.value.trim()}}).filter(r=>r.k||r.v);
  $('iSave').disabled=true;
  try{await updateCharacterData(d=>{d.info=rows});infoMode(false)}catch(e){$('iSave').textContent='저장 실패';setTimeout(()=>$('iSave').textContent='저장',1500)}
  $('iSave').disabled=false;
});

/* ---------- STORY ---------- */
const blocks=[...document.querySelectorAll('.blk[data-field]')];
function renderBlocks(){
  renderInfo();
  for(const b of blocks){
    const v=characterData()[b.dataset.field],pre=b.querySelector('pre');
    pre.textContent=v||(isAdmin?'아직 작성하지 않았어요. 수정을 눌러 내용을 넣어 주세요.':'아직 공개된 기록이 없어요.');
    pre.classList.toggle('none',!v);
    if(b.querySelector('textarea').hidden)b.querySelector('.eb').hidden=!isAdmin;
  }
}
for(const b of blocks){
  const ta=b.querySelector('textarea'),pre=b.querySelector('pre'),eb=b.querySelector('.eb'),cb=b.querySelector('.cb'),sb=b.querySelector('.sb'),k=b.dataset.field;
  const mode=on=>{pre.hidden=on;ta.hidden=!on;eb.hidden=on||!isAdmin;cb.hidden=!on;sb.hidden=!on;if(on){ta.value=characterData()[k]||'';ta.focus()}};
  b._mode=mode;eb.addEventListener('click',()=>mode(true));cb.addEventListener('click',()=>mode(false));
  sb.addEventListener('click',async()=>{sb.disabled=true;try{const v=ta.value.trim();await updateCharacterData(d=>{d[k]=v});mode(false)}catch(e){}sb.disabled=false});
}

/* ---------- ASSET ---------- */
function today(){const d=new Date();return String(d.getFullYear()).slice(2)+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0')}
const CAT_NAME={scprompt:'캐릭터 프롬프트',print:'개인출력',quote:'인용출력',sleeve:'소매넣기',prompt:'프롬프트',sc:'사원 저장용'};
const CAT_DESC={scprompt:'SC 캐릭터 이미지와 프롬프트를 보관합니다',print:'직접 프롬프트를 넣어 출력한 결과물',quote:'다른 분의 프롬프트를 인용해 출력한 결과물',sleeve:'다른 분들이 강돌이로 만들어 주신 결과물',sc:'SC 사원 저장용 자료예요. 자료마다 공개/숨김을 고를 수 있어요',prompt:'직접 만든 프롬프트예요. 아래 복사 버튼으로 그대로 가져갈 수 있어요'};let cat='print',upOn=false;
const isScCategory=c=>c==='sc'||c==='scprompt';
const isTextCategory=c=>c==='prompt'||isScCategory(c);
const defTitle=()=>isTextCategory(cat)?'':cat==='sleeve'?'by ':today()+' ';
const CHO=['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
const chos=s=>[...s].map(c=>{const n=c.charCodeAt(0)-0xAC00;return n>=0&&n<11172?CHO[Math.floor(n/588)]:c}).join('');
const isJamo=s=>/^[ㄱ-ㅎ\s]+$/.test(s);
const hit=(t,q)=>!q||t.toLowerCase().includes(q)||(isJamo(q)&&chos(t).replace(/\s/g,'').includes(q.replace(/\s/g,'')));
let curChar='gang';
const FIELDS=[['charP','캐릭터 프롬프트','textarea'],['staffP','캐릭터 사원복 프롬프트','textarea'],['name','이름','input'],['rel','관계','input'],['fixed','고정설정 (500자 이내)','textarea',500],['trait','특성','textarea']];
const PROMPT_FIELDS=[['promptGroup','분류','select'],['mainP','메인 프롬프트','textarea'],['outfit1','복장 예시 1','textarea'],['outfit2','복장 예시 2','textarea'],['negativeP','네거티브 프롬프트','textarea'],['optionsP','추가 옵션','textarea'],['memo','메모','textarea']];
const CHAR_FIELDS=[FIELDS[0],['staffP','의상 프롬프트','textarea'],PROMPT_FIELDS[4]];
const GROUPS=['솔로','투샷','단체','범용','페어포즈','외형','복장','헤어','외형·복장·헤어','기타','부록'];
const schemas={prompt:PROMPT_FIELDS,scprompt:CHAR_FIELDS,sc:FIELDS};
const schema=c=>schemas[c]||[];
const ALL_FIELDS=[...FIELDS,...PROMPT_FIELDS];
const fieldSet=prefix=>prefix==='guestF_'?FIELDS:ALL_FIELDS;
function buildFieldInputs(host,prefix){
  host.textContent='';
  for(const [k,label,tag,max] of fieldSet(prefix)){
    const w=document.createElement('div');w.className='fin';w.id=prefix+k+'Wrap';
    const l=document.createElement('label');l.htmlFor=prefix+k;l.id=prefix+k+'Label';l.textContent=label;
    const el=document.createElement(tag);el.id=prefix+k;el.className='field';el.setAttribute('aria-label',label);
    if(tag==='select'){for(const v of ['',...GROUPS]){const op=document.createElement('option');op.value=v;op.textContent=v||'분류 선택 (선택 사항)';el.append(op)}}
    if(max)el.maxLength=max;
    el.style.cssText=tag==='textarea'?'min-height:86px;resize:vertical;font-family:inherit;line-height:1.5;margin-top:4px;width:100%':'margin-top:4px;width:100%';
    w.append(l,el);
    if(max){const c=document.createElement('span');c.className='fcnt';c.id=prefix+k+'Cnt';c.textContent='0/'+max;w.append(c);el.addEventListener('input',()=>{c.textContent=el.value.length+'/'+max})}
    host.append(w);
  }
}
function syncFieldInputs(prefix,c){
  const rows=prefix==='guestF_'?FIELDS:schema(c),labels=new Map(rows.map(([k,l])=>[k,l]));
  for(const [k] of fieldSet(prefix)){const w=$(prefix+k+'Wrap');w.hidden=!labels.has(k);if(labels.has(k)){$(prefix+k+'Label').textContent=labels.get(k);$(prefix+k).setAttribute('aria-label',labels.get(k))}}
  if(prefix!=='guestF_'){const det=$(prefix==='upF_'?'upDetails':'mDetails');det.hidden=!rows.length;if(rows.length)det.open=true;det.querySelector('summary').textContent=CAT_NAME[c]+' · 글 양식'}
}
function readFields(prefix,c=prefix==='guestF_'?'sc':cat){const o={};for(const [k,,,max] of (prefix==='guestF_'?FIELDS:schema(c))){const value=$(prefix+k).value||'';if(max&&value.length>max)throw new Error('고정설정은 500자 이내로 입력해 주세요');o[k]=value}return o}
function fillFields(prefix,f){for(const [k,,,max] of fieldSet(prefix)){const el=$(prefix+k);const value=(f&&f[k])||'';if(el.tagName==='SELECT'&&value&&!Array.from(el.options).some(o=>o.value===value)){const op=document.createElement('option');op.value=value;op.textContent=value;el.append(op)}el.value=value;const c=$(prefix+k+'Cnt');if(c)c.textContent=el.value.length+'/'+(max||500)}}
// Read legacy data without changing the original data.json or image links.
function displayFields(it){
  const f={...(it.fields||{})},has=k=>Object.prototype.hasOwnProperty.call(f,k);
  if(it.cat==='prompt'){
    if(!has('mainP')&&it.note)f.mainP=it.note;
    if(!has('memo')&&f.trait)f.memo=f.trait;
    if(!has('promptGroup')){const group=(it.title||'').match(/^\[([^\]]+)\]/)?.[1];if(group)f.promptGroup=group}
  }else if(it.cat==='scprompt'&&!has('charP')&&it.note)f.charP=it.note;
  return f;
}
async function copyText(t){
  if(!t)return;
  try{await navigator.clipboard.writeText(t);toast('복사했어요');return}catch(e){}
  const ta=document.createElement('textarea');ta.value=t;ta.style.cssText='position:fixed;left:0;top:0;opacity:0;pointer-events:none';document.body.append(ta);ta.select();ta.setSelectionRange(0,ta.value.length);
  try{if(!document.execCommand('copy'))throw Error();toast('복사했어요')}catch(e){toast('텍스트를 선택해 복사해 주세요')}finally{ta.remove()}
}
function showFields(it){
  const box=$('mFieldsBox'),list=$('mFieldsList');list.textContent='';
  const f=displayFields(it),rows=schema(it.cat),copy=isTextCategory(it.cat);
  function add(label,value){
    if(value===undefined||value===null||String(value)==='')return;
    const r=document.createElement('div');r.className='frow';
    const head=document.createElement('div');head.className='field-head';
    const l=document.createElement('div');l.className='flbl';l.textContent=label;head.append(l);
    const v=document.createElement('div');v.className='fval';v.textContent=String(value);
    if(copy){const bt=document.createElement('button');bt.type='button';bt.className='ntog';bt.textContent='복사';bt.setAttribute('aria-label',label+' 복사');bt.addEventListener('click',()=>copyText(String(value)));head.append(bt)}
    r.append(head,v);list.append(r);
  }
  if(copy)add('메인 제목',it.title);
  for(const [k,label] of rows)add(label,f[k]);
  // Old optional fields remain accessible; no hidden data is erased on save.
  const keys=new Set(rows.map(([k])=>k));
  for(const [k,label] of ALL_FIELDS){if(!keys.has(k)&&f[k]&&!(it.cat==='prompt'&&k==='trait'&&f[k]===f.memo))add('기존 · '+label,f[k])}
  if(copy&&it.note&&!(it.cat==='prompt'&&(!Object.hasOwn(it.fields||{},'mainP')||it.note===f.mainP))&&!(it.cat==='scprompt'&&(!Object.hasOwn(it.fields||{},'charP')||it.note===f.charP)))add('기존 추가 노트',it.note);
  box.hidden=!list.childElementCount;
}
function syncScTab(){
  $('nSc').hidden=!isAdmin&&!D.scTab;
  const sc=activePage==='sc';
  document.querySelectorAll('.sg').forEach(x=>{x.hidden=sc!==['sc','scprompt'].includes(x.dataset.cat);x.setAttribute('aria-selected',String(x.dataset.cat===cat))});
  $('scTabBtn').hidden=!isAdmin;$('scTabBtn').textContent=D.scTab?'SC 메뉴 숨김':'SC 메뉴 공개';
  $('upCat').textContent=CAT_NAME[cat];$('segd').textContent=CAT_DESC[cat];$('upChar').hidden=sc;
  const text=isTextCategory(cat);$('upNote').hidden=text;$('upClr').hidden=text;syncFieldInputs('upF_',cat);
  $('upPhotoLabel').textContent=text?'사진 선택 (선택 사항)':'이미지를 선택하거나 끌어다 놓기';
  $('upPhotoHint').textContent=text?'사진 없이도 등록할 수 있어요':'여러 장이면 첫 장이 대표 사진이 돼요';
  $('title').placeholder=text?'메인 제목':'제목 (예: 261206 @작가명)';
}
$('scTabBtn').addEventListener('click',()=>{saveData(d=>{d.scTab=!d.scTab;return d}).catch(()=>{})});
function syncChars(){
  const hideEtc=!!D.hideEtc&&!isAdmin;
  document.querySelector('.chb[data-char=etc]').hidden=hideEtc;
  if(hideEtc&&curChar==='etc')curChar='gang';
  document.querySelectorAll('.chb').forEach(x=>x.setAttribute('aria-selected',String(x.dataset.char===curChar)));
  $('hideEtcBtn').hidden=!isAdmin;$('hideEtcBtn').textContent='기타캐릭터 '+(D.hideEtc?'OFF':'ON');$('hideEtcBtn').setAttribute('aria-pressed',String(!D.hideEtc));$('hideEtcBtn').title='방문자에게 기타캐릭터 메뉴 공개/숨김';
}
$('hideEtcBtn').addEventListener('click',()=>{saveData(d=>{d.hideEtc=!d.hideEtc;return d}).catch(()=>{})});
document.querySelectorAll('.chb').forEach(b=>b.addEventListener('click',()=>{curChar=b.dataset.char;renderGrid()}));
buildFieldInputs($('upFields'),'upF_');buildFieldInputs($('mFields'),'mF_');
/* ---------- SC guestbook: independent of admin upload and GitHub token ---------- */
const guestLimits={name:100,rel:200,charP:6000,staffP:6000,fixed:500,trait:2000};
let guestOpen=false,guestBusy=false,guestRequestId=null,guestPayloadKey='';
function guestURL(raw){
  if(!raw||typeof raw!=='string')return '';
  try{const u=new URL(raw.trim());if(u.protocol!=='https:'||!u.hostname.endsWith('.workers.dev')||u.username||u.password||u.port||u.search||u.hash||!['','/','/sc-guest','/sc-guest/'].includes(u.pathname))return '';return u.origin+'/sc-guest'}catch{return ''}
}
function guestAllowed(){return !isAdmin&&activePage==='sc'&&cat==='sc'&&D.scTab===true&&!!guestURL(D.scGuestEndpoint)}
function syncGuest(){
  const allowed=guestAllowed(),manage=isAdmin&&activePage==='sc'&&cat==='sc';
  $('guestBtn').hidden=!allowed;$('guestBtn').setAttribute('aria-expanded',String(allowed&&guestOpen));
  if(!allowed)guestOpen=false;
  $('guestForm').hidden=!(allowed&&guestOpen);
  $('guestSettings').hidden=!manage;
  if(!manage)$('guestSettings').open=false;
  $('guestStatus').textContent=guestURL(D.scGuestEndpoint)?(D.scTab?'서버 설정됨 · SC 공개 중':'서버 설정됨 · 방문자 글쓰기 잠김'):'아직 저장 서버 미연결 · 일반 방문자 등록 불가';
}
buildFieldInputs($('guestFields'),'guestF_');
for(const [k,max] of Object.entries(guestLimits))$('guestF_'+k).maxLength=max;
$('guestF_name').required=true;
$('guestBtn').addEventListener('click',()=>{if(!guestAllowed())return;guestOpen=!guestOpen;syncGuest();if(guestOpen)$('guestForm').scrollIntoView({block:'nearest',behavior:'smooth'})});
$('guestCancel').addEventListener('click',()=>{guestOpen=false;syncGuest()});
$('guestSettings').addEventListener('toggle',()=>{if($('guestSettings').open&&isAdmin)$('guestEndpoint').value=D.scGuestEndpoint||''});
$('guestSettingsSave').addEventListener('click',async()=>{
  if(!isAdmin||activePage!=='sc'||cat!=='sc')return;
  const raw=$('guestEndpoint').value.trim(),url=guestURL(raw),msg=$('guestSettingsMsg');
  if(raw&&!url){msg.textContent='Cloudflare Worker의 HTTPS workers.dev 주소를 입력해 주세요.';return}
  $('guestSettingsSave').disabled=true;
  try{await saveData(d=>{if(url)d.scGuestEndpoint=url;else delete d.scGuestEndpoint;return d});msg.textContent=url?'저장 서버 주소를 설정했어요. 연결 확인을 눌러 주세요.':'방문자 글쓰기 연결을 해제했어요.';}catch{msg.textContent='설정 저장 실패'}finally{$('guestSettingsSave').disabled=false}
});
$('guestCheck').addEventListener('click',async()=>{
  if(!isAdmin||activePage!=='sc'||cat!=='sc')return;
  const url=guestURL($('guestEndpoint').value),msg=$('guestSettingsMsg');if(!url){msg.textContent='유효한 서버 주소를 입력해 주세요.';return}
  $('guestCheck').disabled=true;msg.textContent='연결 확인 중…';
  try{const r=await fetch(url,{method:'GET',cache:'no-store',signal:AbortSignal.timeout(12000)});const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||'서버 응답 오류');msg.textContent=j.open?'연결 정상 · 방문자 글쓰기 가능':'연결 정상 · SC 숨김으로 글쓰기 잠김';}catch(e){msg.textContent='연결 실패: '+e.message}finally{$('guestCheck').disabled=false}
});
$('guestForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!guestAllowed()||guestBusy)return;
  const msg=$('guestMsg'),btn=$('guestSubmit');let fields;
  try{fields=readFields('guestF_');if(!fields.name)throw new Error('이름을 입력해 주세요.');}catch(err){msg.textContent=err.message;return}
  const title=$('guestTitle').value.trim(),key=JSON.stringify({fields,title});
  if(!guestRequestId||guestPayloadKey!==key){guestRequestId=crypto.randomUUID();guestPayloadKey=key}
  guestBusy=true;btn.disabled=true;msg.textContent='등록 중…';
  try{
    const r=await fetch(guestURL(D.scGuestEndpoint),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:guestRequestId,fields,title}),signal:AbortSignal.timeout(30000)});
    const j=await r.json();if(!r.ok||!j.ok||!j.item||j.item.cat!=='sc')throw new Error(j.error||'등록 실패');
    if(!(D.assets||[]).some(a=>a.id===j.item.id))D.assets=[...(D.assets||[]),j.item];
    fillFields('guestF_',{});$('guestTitle').value='';guestRequestId=null;guestPayloadKey='';msg.textContent='등록했어요!';guestOpen=false;renderGrid();toast('사원 저장용에 등록했어요');
  }catch(err){msg.textContent='등록 실패: '+err.message+' (입력 내용은 남아 있어요)'}finally{guestBusy=false;btn.disabled=false}
});

$('upBtn').addEventListener('click',()=>{upOn=!upOn;$('upChar').value=curChar;if(upOn&&cat==='prompt'&&!$('title').value)$('upHid').checked=true;renderGrid();if(upOn&&!$('title').value)$('title').value=defTitle()});
document.querySelectorAll('.sg').forEach(b=>b.addEventListener('click',()=>{
  const oldCat=cat;cat=b.dataset.cat;if(oldCat!==cat&&cat==='prompt')$('upHid').checked=true;document.querySelectorAll('.sg').forEach(x=>x.setAttribute('aria-selected',String(x===b)));
  const tv=$('title').value.trim();if(!tv||/^(\d{6}|by)$/.test(tv))$('title').value=defTitle();
  $('upCat').textContent=CAT_NAME[cat];$('segd').textContent=CAT_DESC[cat];renderGrid();
}));
$('search').addEventListener('input',()=>renderGrid());
function renderGrid(){
  syncChars();syncScTab();syncGuest();
  const g=$('grid');g.textContent='';if(!isAdmin)upOn=false;$('upBtn').hidden=!isAdmin;$('upBtn').classList.toggle('on',upOn);$('upPanel').hidden=!upOn;
  const q=($('search').value||'').trim().toLowerCase();
  const sc=activePage==='sc';
  const list=[...(D.assets||[])].filter(it=>(it.cat||'print')===cat&&(isAdmin||!it.hidden)&&(sc||(it.char||'gang')===curChar)&&(!q||hit([it.title,it.note,...Object.values(it.fields||{})].filter(Boolean).join(' '),q))).sort((a,b)=>(!!b.pin-!!a.pin)||((b.at||0)-(a.at||0)));
  $('galleryStatus').textContent=`${CAT_NAME[cat]} · ${list.length}개 자료`+(q?' · 검색 결과':'');
  if(!list.length){const e=document.createElement('div');e.className='empty';e.textContent=q?'검색 결과가 없어요':CAT_NAME[cat]+' 자료가 아직 없어요';g.append(e);return}
  for(const it of list){
    const imgs=Array.isArray(it.images)?it.images:[];
    const b=document.createElement('button');b.className='it'+(it.hidden?' hid':'')+(isTextCategory(it.cat)&&!imgs.length?' text-record':'');
    const ph=document.createElement('div');ph.className='ph';
    if(imgs.length){const im=document.createElement('img');im.loading='lazy';im.alt=it.title||'자료';im.src=src(imgs[0]);ph.append(im)}else{ph.classList.add('no-photo');const mark=document.createElement('span');mark.className='text-mark';mark.textContent=isTextCategory(it.cat)?'텍스트 자료':'사진 없음';ph.append(mark)}
    if(it.hidden){const h=document.createElement('span');h.className='hidtag';h.textContent='숨김';ph.append(h)}
    if(it.pin){const pn=document.createElement('span');pn.className='pintag';pn.textContent='고정';ph.append(pn)}
    if(imgs.length>1){const s=document.createElement('span');s.className='badge';s.textContent='+'+(imgs.length-1);ph.append(s)}
    const t=document.createElement('div');t.className='t';t.textContent=it.title||'제목 없음';
    if(sc&&!it.title&&it.fields?.name)t.textContent=it.fields.name;
    b.append(ph,t);if(it.cat==='prompt'&&displayFields(it).promptGroup){const sub=document.createElement('div');sub.className='sc-line';sub.textContent=displayFields(it).promptGroup;b.append(sub)}if(sc&&it.fields?.rel){const sub=document.createElement('div');sub.className='sc-line';sub.textContent=it.fields.rel;b.append(sub)}
    b.addEventListener('click',()=>openViewer({...it,images:imgs,urls:imgs.map(src)}));g.append(b);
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
  if(!isAdmin)return;
  if(!files.length&&!isTextCategory(cat)){$('upMsg').textContent='이미지를 먼저 골라 주세요';return}
  const btn=$('upGo');btn.disabled=true;
  try{
    const chosen=[...files], targetCat=cat, targetChar=activePage==='sc'?'gang':$('upChar').value, fields=readFields('upF_',targetCat),title=$('title').value.trim(),note=isTextCategory(targetCat)?'':$('upNote').value.trim(),hidden=$('upHid').checked,noteClr=isTextCategory(targetCat)?'sky':$('upClr').value;
    if(isTextCategory(targetCat)&&!title&&!fields.name)throw new Error('메인 제목을 입력해 주세요');
    const images=[];
    for(let i=0;i<chosen.length;i++){$('upMsg').textContent=`업로드 중 ${i+1}/${chosen.length}`;images.push(await uploadImage(chosen[i],i))}
    const item={id:'a'+Date.now().toString(36),title:title||fields.name||(targetCat==='sleeve'?'by':today()),images,at:Date.now(),cat:targetCat,hidden,note,noteClr,fields,char:targetChar};
    await saveData(d=>(d.assets=[...(d.assets||[]),item],d));
    setFiles([]);$('file').value='';$('title').value='';$('upNote').value='';$('upClr').value='sky';fillFields('upF_',{});$('upChar').value=curChar;$('upHid').checked=cat==='prompt';$('upMsg').textContent='';
  }catch(e){$('upMsg').textContent='등록 실패: '+e.message}
  btn.disabled=false;
});

/* ---------- 뷰어 ---------- */
function openViewer(it,start=0){
  cur=it;const r=$('rail');r.textContent='';
  $('modal').classList.toggle('sc-view',isTextCategory(it.cat));r.hidden=!it.urls.length;
  for(const u of it.urls){const s=document.createElement('div');s.className='slide';const im=document.createElement('img');im.src=u;im.alt=it.title||'';s.append(im);r.append(s)}
  $('mTitle').textContent=it.title||it.fields?.name||'이미지 보기';showNote(it);showFields(it);
  const many=it.urls.length>1;$('mPrev').hidden=!many;$('mNext').hidden=!many;
  $('mAdmin').hidden=!(isAdmin&&it.id);if(it.id){$('mEdit').value=it.title||'';$('mNote').value=it.note||'';$('mNoteClr').value=it.noteClr||'sky';$('mPin').checked=!!it.pin;fillFields('mF_',displayFields(it));$('mChar').value=it.char||'gang';$('mCat').value=it.cat||'print';$('mVis').value=it.hidden?'hid':'pub'}
  syncViewerForm();$('modal').hidden=false;$('modal').scrollTop=0;document.body.style.overflow='hidden';r.scrollLeft=Math.max(0,start)*r.clientWidth;count();$('mClose').focus({preventScroll:true});
}
function syncViewerForm(){
  const c=$('mCat').value,text=isTextCategory(c), count=cur?.urls?.length||0;
  $('mNote').hidden=text;$('mNoteClr').hidden=text;$('mChar').hidden=isScCategory(c);syncFieldInputs('mF_',c);
  $('mImgL').hidden=count<2;$('mImgR').hidden=count<2;$('mImgDel').hidden=count===0;
}
$('mCat').addEventListener('change',syncViewerForm);
function closeViewer(){$('modal').hidden=true;document.body.style.overflow='';cur=null}
function showNote(it){
  const box=$('mNoteBox'),t=$('nText'),tg=$('nToggle');const txt=(it.note||'').trim();
  box.hidden=!txt||isTextCategory(it.cat);$('nCopy').hidden=true;box.classList.remove('open');box.classList.toggle('dark',it.noteClr==='dark');tg.textContent='펼치기';tg.hidden=true;t.textContent=txt;
  if(txt&&!isTextCategory(it.cat))requestAnimationFrame(()=>{tg.hidden=t.scrollHeight<=t.clientHeight+2});
}
$('nCopy').addEventListener('click',async()=>{
  const t=$('nText').textContent;
  try{await navigator.clipboard.writeText(t);toast('복사했어요')}
  catch(e){const r=document.createRange();r.selectNodeContents($('nText'));const s=getSelection();s.removeAllRanges();s.addRange(r);try{document.execCommand('copy');toast('복사했어요')}catch(_){toast('길게 눌러서 복사해 주세요')}}
});
$('nToggle').addEventListener('click',()=>{const open=$('mNoteBox').classList.toggle('open');$('nToggle').textContent=open?'접기':'펼치기'});
function idx(){const r=$('rail');return Math.round(r.scrollLeft/Math.max(1,r.clientWidth))}
function count(){if(!cur)return;$('mCnt').textContent=cur.urls.length>1?(idx()+1)+' / '+cur.urls.length:'';if(cur.labels)$('mTitle').textContent=cur.labels[idx()]||cur.title}
function go(d){if(!cur||!cur.urls.length)return;const r=$('rail');const n=Math.max(0,Math.min(cur.urls.length-1,idx()+d));r.children[n].scrollIntoView({behavior:'smooth',inline:'center',block:'nearest'})}
$('rail').addEventListener('scroll',count,{passive:true});
$('mPrev').addEventListener('click',()=>go(-1));$('mNext').addEventListener('click',()=>go(1));
$('mClose').addEventListener('click',closeViewer);
addEventListener('keydown',e=>{if(!$('login').hidden&&e.key==='Escape'){$('login').hidden=true;return}if($('modal').hidden)return;if(e.key==='Escape')closeViewer();if(!/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)){if(e.key==='ArrowLeft')go(-1);if(e.key==='ArrowRight')go(1)}});
$('mAddImg').addEventListener('click',()=>$('mAddFile').click());
async function setImages(newImgs,start){
  const id=cur&&cur.id;let all=null;
  await saveData(d=>{const a=(d.assets||[]).find(x=>x.id===id);if(a){a.images=newImgs;all=a.images}return d});
  if(all&&cur&&cur.id===id)openViewer({...cur,images:all,urls:all.map(src)},Math.max(0,Math.min(start,all.length-1)));
}
function moveImg(d){
  const imgs=[...(cur.images||[])],i=idx(),j=i+d;if(j<0||j>=imgs.length)return;
  [imgs[i],imgs[j]]=[imgs[j],imgs[i]];setImages(imgs,j).catch(()=>{});
}
$('mImgL').addEventListener('click',()=>moveImg(-1));$('mImgR').addEventListener('click',()=>moveImg(1));
let imgDelArm=false;
$('mImgDel').addEventListener('click',async()=>{
  if(!cur||!cur.id)return;const imgs=cur.images||[];
  if(!imgs.length)return;
  if(imgs.length===1&&!isTextCategory(cur.cat)){toast('사진이 한 장뿐이라 연결을 해제할 수 없어요. 게시물을 삭제하면 원본 사진 파일은 남습니다.');return}
  if(!imgDelArm){imgDelArm=true;$('mImgDel').textContent='다시 누르면 연결 해제';setTimeout(()=>{imgDelArm=false;$('mImgDel').textContent='사진 연결 해제'},3000);return}
  imgDelArm=false;$('mImgDel').textContent='사진 연결 해제';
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
$('mSave').addEventListener('click',async()=>{
  const v=$('mEdit').value.trim(),c=$('mCat').value,hd=$('mVis').value==='hid',pn=$('mPin').checked,ch=$('mChar').value,id=cur&&cur.id;if(!v||!id)return;
  if(!isTextCategory(c)&&!(cur.images||[]).length){toast('ASSET으로 이동하려면 먼저 사진을 추가해 주세요');return}
  try{
    const edits=readFields('mF_',c),fl={...(cur.fields||{}),...edits};
    const n=$('mNote').value.trim(),nc=$('mNoteClr').value;
    await saveData(d=>{const a=(d.assets||[]).find(a=>a.id===id);if(!a)throw new Error('게시물을 찾을 수 없어요');Object.assign(a,{title:v,cat:c,hidden:hd,pin:pn,fields:{...(a.fields||{}),...edits},char:ch});if(!isTextCategory(c)){a.note=n;a.noteClr=nc}return d});
    Object.assign(cur,{title:v,cat:c,hidden:hd,pin:pn,fields:fl,char:ch});if(!isTextCategory(c)){cur.note=n;cur.noteClr=nc}
    $('mTitle').textContent=v;showNote(cur);showFields(cur);if(c!==cat||(activePage!=='sc'&&ch!==curChar))closeViewer();
  }catch(e){toast(e.message)}
});
let delArm=false;
$('mDel').addEventListener('click',async()=>{
  if(!delArm){delArm=true;$('mDel').textContent='다시 누르면 게시물 삭제';setTimeout(()=>{delArm=false;$('mDel').textContent='게시물 삭제'},3000);return}
  const it=cur;try{await saveData(d=>(d.assets=(d.assets||[]).filter(a=>a.id!==it.id),d));closeViewer();for(const p of (it.images||[]))await removeImage(p)}catch(e){}
});

/* ---------- 관리자 로그인 ---------- */
function showAdminBtn(){$('adminBtn').hidden=!(isAdmin||location.hash==='#admin')}
function setAdmin(on){
  isAdmin=on;if(!on){closeViewer();if($('characterEditor').open)$('characterEditor').close();resetEditors();} $('adminBtn').textContent=on?'로그아웃':'관리자';$('adminBtn').classList.toggle('on',on);showAdminBtn();renderAll();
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
function renderIdentity(c){
  $('profileEyebrow').textContent=c.code||'CHARACTER PROFILE';$('profileTitle').textContent=c.id==='gang'?'개인프로필':c.name;$('profileSub').textContent=c.name+' · 캐릭터 아카이브';
  const front=c.cardFront||c.profileImages?.male||c.profileImages?.female||c.profileImages?.past||'';
  $('cardStage').hidden=!front;$('cardEmpty').hidden=!!front;
  if(front){$('cardFront').src=src(front);$('cardFront').alt=c.name+' 사원증 또는 대표 이미지';$('cardBack').src=src(c.cardBack||front);$('cardBack').alt=c.name+' 사원증 뒷면';}
  $('flip').disabled=!c.cardBack;$('v-profile').querySelector('.sech span').textContent=c.cardBack?'카드를 탭하면 뒤집기':'대표 이미지';
  const photo=c.profileImages?.male||c.cardFront||c.profileImages?.female||c.profileImages?.past||'';
  $('infoPhoto').hidden=!photo;if(photo){$('storyPhoto').src=src(photo);$('storyPhoto').alt=c.name;}
  for(const [id,key] of [['storyName','name'],['storyId','code'],['storyDept','dept'],['storyRole','role'],['storyIssued','issued'],['storyStatus','status']])$(id).textContent=c[key]||'—';
}
function renderCharacterTabs(){
  const list=visibleCharacters();if(!list.some(c=>c.id===selectedCharacter)){selectedCharacter=list[0]?.id||'gang';resetEditors()}
  const host=$('characterTabs');host.replaceChildren();
  for(const c of list){const b=document.createElement('button');b.type='button';b.className='character-tab';b.setAttribute('aria-selected',String(c.id===selectedCharacter));
    const name=document.createElement('span');name.textContent=c.name;b.append(name);if(c.hidden){const tag=document.createElement('small');tag.textContent='숨김';b.append(tag)}
    b.onclick=()=>{if(selectedCharacter!==c.id){selectedCharacter=c.id;resetEditors();route()}};host.append(b)}
  $('characterEmpty').hidden=!!list.length;$('addCharacter').hidden=!isAdmin;$('editCharacter').hidden=!isAdmin||!activeCharacter();
}
const PHOTO_FIELDS=[['cardFront','사원증 앞면'],['cardBack','사원증 뒷면'],['male','Male / 대표 인물 사진'],['female','Female 인물 사진'],['past','Past 인물 사진']];
const META_FIELDS=[['chName','name'],['chCode','code'],['chDept','dept'],['chRole','role'],['chIssued','issued'],['chStatus','status']];
function openCharacterEditor(isNew){
  if(!isAdmin)return;const c=isNew?{profileImages:{}}:activeCharacter();if(!c)return;editingCharacter=isNew?null:c.id;
  $('characterFormTitle').textContent=isNew?'인물 추가':'인물 관리';for(const [id,k] of META_FIELDS)$(id).value=c[k]||'';$('chHidden').checked=!!c.hidden;$('characterMsg').textContent='';
  const host=$('characterPhotos');host.replaceChildren();for(const [k,label] of PHOTO_FIELDS){const l=document.createElement('label');const path=k.startsWith('card')?c[k]:c.profileImages?.[k];if(path){const im=document.createElement('img');im.src=src(path);im.alt=label;l.append(im)}else{const ph=document.createElement('span');ph.className='placeholder';l.append(ph)}const name=document.createElement('span');name.textContent=label;l.append(name);const f=document.createElement('input');f.type='file';f.accept='image/*';f.id='photo_'+k;f.setAttribute('aria-label',label);l.append(f);host.append(l)}
  $('characterEditor').showModal();
}
$('addCharacter').onclick=()=>openCharacterEditor(true);$('editCharacter').onclick=()=>openCharacterEditor(false);$('characterCancel').onclick=()=>{$('characterEditor').close()};
$('characterForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!isAdmin)return;const existing=editingCharacter,id=existing||'c'+crypto.randomUUID();const meta=Object.fromEntries(META_FIELDS.map(([el,k])=>[k,$(el).value.trim()]));if(!meta.name)return;
  const hidden=$('chHidden').checked,files=PHOTO_FIELDS.map(([k])=>[k,$('photo_'+k).files[0]]).filter(([,f])=>f);const btn=$('characterSave');btn.disabled=true;$('characterCancel').disabled=true;
  try{const added={};for(const [k,file] of files){$('characterMsg').textContent='사진 업로드 중…';added[k]=await uploadImage(file)}
    await saveData(d=>{let target;if(id==='gang'){target=d.gangProfile||(d.gangProfile={});d.gangHidden=hidden}else{if(!existing){d.characters=[...(d.characters||[]),{id,prompts:{},outfits:{},info:[],story:''}]}target=characterTarget(d,id);target.hidden=hidden}Object.assign(target,meta);if(Object.keys(added).length){target.profileImages={...(id==='gang'?GANG.profileImages:{}),...(target.profileImages||{})};for(const [k,path] of Object.entries(added)){if(k.startsWith('card'))target[k]=path;else target.profileImages[k]=path}}return d});selectedCharacter=id;resetEditors();route();$('characterEditor').close();
  }catch(err){$('characterMsg').textContent='저장 실패: '+err.message}finally{btn.disabled=false;$('characterCancel').disabled=false}
});
function renderAll(){route()}
document.querySelector('.top').after(document.querySelector('.nav'));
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
loadData().then(j=>{if(j){D={...D,...j};renderAll()}else toast('자료를 불러오지 못했습니다. 새로고침해 주세요')}).catch(()=>toast('자료를 불러오지 못했습니다. 새로고침해 주세요'));
/* 방금 올린 사진이 사이트에 아직 없으면 저장소 원본 주소로 보여주기 */
document.addEventListener('error',e=>{
  const t=e.target;if(!t||t.tagName!=='IMG'||t.dataset.raw)return;
  const p=t.getAttribute('src')||'';if(!p.startsWith('images/'))return;
  const c=cfg();if(!c.owner||!c.repo)return;
  t.dataset.raw='1';t.src=`https://raw.githubusercontent.com/${c.owner}/${c.repo}/main/${p}`;
},true);
if(store.get('gh_token'))setAdmin(true);else{showAdminBtn();if(location.hash==='#admin')openLogin()}
}
