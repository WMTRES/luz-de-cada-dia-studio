const $=s=>document.querySelector(s), periods=['Bom Dia','Boa Tarde','Boa Noite'],hours=['07:00','15:00','20:00'],states=['Pendente','Aprovado','Publicado'],pages=['Visão geral','Biblioteca','Calendário','Publicações'],days=['Seg','Ter','Qua','Qui','Sex','Sáb','Dom']
const paths={
 home:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 library:'M2 7h20v14H2z M5 3h14 M10 11l5 3-5 3z',
 calendar:'M3 5h18v16H3z M7 3v4m10-4v4M3 10h18M8 14h1m5 0h1m-7 3h1',
 refresh:'M20 6v5h-5M4 18v-5h5M5 8a8 8 0 0115 3M4 13a8 8 0 0015 3',
 clock:'M12 3a9 9 0 100 18 9 9 0 000-18M12 7v5l3 2',
 check:'M12 3a9 9 0 100 18 9 9 0 000-18M8 12l3 3 5-6',
 send:'M3 10L21 3l-7 18-3-8zM11 13L21 3',
 left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',play:'M8 5l11 7-11 7z',x:'M6 6l12 12M6 18L18 6'}
const icon=n=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[n]+'"/></svg>'
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const date=d=>new Date(d+'T12:00:00'), iso=t=>[t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-')
function add(d,i){let t=date(d);t.setDate(t.getDate()+i);return iso(t)}
const fmt=(d,o={day:'numeric',month:'long'})=>date(d).toLocaleDateString('pt-BR',o),monday=d=>add(d,-((date(d).getDay()+6)%7)),short=d=>d.split('-').reverse().join('/')
let data,day,page=location.hash==='#redes'?3:0,state='',period='',search='',timer,initial
const div=$('#workspace'),modal=$('dialog')
function notify(t){$('#toast').textContent=t;clearTimeout(timer);timer=setTimeout(()=>$('#toast').textContent='',3500)}
async function load(msg=false){
 try{const response=await fetch('/data');data=await response.json();day??=data.today;render();if(msg)notify('Biblioteca atualizada')}
 catch(e){notify('Não foi possível atualizar. Confira o servidor local.');console.error(e)}
}
function slot(d,i){
 const list=data.clips.filter(c=>c.day===d&&c.period===i),p=data.plans.find(c=>c.day===d&&c.period===i),clip=p?.clip?list.find(c=>c.id===p.clip):list[0]
 return {list,p,clip,hour:p?.hour||hours[i],message:data.messages[d+i],missing:p?.clip&&!clip}
}
const opts=(items,val)=>items.map((s,i)=>'<option value="'+i+'" '+(String(i)===String(val)?'selected':'')+'>'+s+'</option>').join('')
function card(d,i,c,lib=false){
 const s=slot(d,i)
 let label=c?states[c.state]:s.missing?'Indisponível':s.p?'Planejado':'Sem vídeo'
 return `<button class="card" data-act="edit" data-date="${d}" data-i="${i}" data-id="${c?.id||''}">
 <div class="image">${c?'<img alt="" src="/cover/'+c.id+'"><span>'+icon('play')+'</span>':icon('calendar')}</div>
 <div class="info"><div class="line"><strong>${periods[i]}</strong><small class="tag s${c?.state}">${label}</small></div>
 <div class="meta">${icon(lib?'calendar':'clock')}${lib?short(d):s.hour+(s.p?' · Planejado':' · Sugestão')}</div>
 <p>${esc(lib?c.name.split('\\').slice(2).join(' / '):s.missing?'Selecione outra versão.':s.p?.caption||s.message||'Adicionar legenda')}</p></div></button>`
}
function gallery(){
 const items=data.clips.filter(c=>(state===''||c.state==state)&&(period===''||c.period==period)&&[c.name,short(c.day),data.messages[c.day+c.period]].join(' ').toLowerCase().includes(search.toLowerCase()))
 $('#count').textContent=items.length+' de '+data.clips.length+' vídeos'
 $('#gallery').innerHTML=items.map(c=>card(c.day,c.period,c,true)).join('')||'<p>Nenhum vídeo encontrado.</p>'
}
function arrows(){return '<div class="actions"><button data-act="prev" aria-label="Anterior">'+icon('left')+'</button><button data-act="today">Hoje</button><button data-act="next" aria-label="Próximo">'+icon('right')+'</button></div>'}
function render(){
 $('nav').innerHTML=pages.map((p,i)=>`<button data-act="nav" data-i="${i}" class="${i===page?'active':''}">${icon(['home','library','calendar','send'][i])}${p}</button>`).join('')
 $('h1').textContent=pages[page]
 $('#subtitle').textContent=[fmt(data.today,{dateStyle:'full'}),'Todos os arquivos das pastas do projeto','Planejamento local · Horário de Lisboa','Publicações, comentários e desempenho'][page]
 $('#warning').textContent=data.warnings.length?'Arquivos não reconhecidos: '+data.warnings.join(', '):''
 if(page===3){social();return}
 if(page===1){
 div.innerHTML=`<div class="filters"><input aria-label="Buscar" id="search" placeholder="Buscar por data, nome ou mensagem" value="${esc(search)}"><select aria-label="Período" id="period"><option value="">Todos os períodos</option>${opts(periods,period)}</select><select id="state" aria-label="Status"><option value="">Todos os status</option>${opts(states,state)}</select><span id="count"></span></div><div class="grid" id="gallery"></div>`
 $('#search').oninput=e=>{search=e.target.value;gallery()};$('#period').onchange=e=>{period=e.target.value;gallery()};$('#state').onchange=e=>{state=e.target.value;gallery()};gallery();return
 }
 const start=monday(page?day.slice(0,8)+'01':day)
 const stats=['Vídeos na biblioteca','Pendentes','Aprovados','Publicados'].map((l,i)=>`<button data-act="filter" data-i="${i}" class="stat"><span>${icon(['library','clock','check','send'][i])}</span><div>${l}<b>${i?data.clips.filter(c=>c.state===i-1).length:data.clips.length}</b></div></button>`).join('')
 const cells=Array.from({length:page?42:7},(_,n)=>{
 let d=add(start,n),slots=periods.map((_,i)=>slot(d,i))
 return `<button data-act="day" data-date="${d}" aria-label="${short(d)}" aria-pressed="${day===d}" class="cell ${day===d?'chosen':''} ${d===data.today?'now':''} ${page&&day.slice(0,7)!==d.slice(0,7)?'muted':''}">${page?'':days[n]}<b>${Number(d.slice(-2))}</b><div>${slots.map((s,i)=>s.clip||s.p||s.message?'<em class="s'+(s.clip?.state??'none')+'">'+(page?s.hour+' '+periods[i]:'')+'</em>':'').join('')}</div></button>`
 }).join('')
 div.innerHTML=(page?'':'<div class="stats">'+stats+'</div>')+`<div class="line heading"><h2>${page?fmt(day,{month:'long',year:'numeric'}):'Agenda da semana'}</h2>${arrows()}</div><div class="dates ${page?'month':''}">${page?days.map(d=>'<center>'+d+'</center>').join(''):''}${cells}</div>
 <div class="line heading"><h2>${fmt(day,{weekday:'long',day:'numeric',month:'long'})}</h2>${page?'<span>Horário de Lisboa</span>':'<button class="link" data-act="nav" data-i="2">Ver calendário '+icon('right')+'</button>'}</div>
 <div class="grid">${periods.map((_,i)=>card(day,i,slot(day,i).clip)).join('')}</div><footer>Horários de Lisboa · O planejamento local não agenda publicações nas redes.</footer>`
}
function edit(d,i,id){
 $('#editor').innerHTML=`<div class="line"><h2>Plano editorial</h2><button type="button" aria-label="Fechar" data-act="close">${icon('x')}</button></div><div class="split"><div id="preview"></div><div><div class="pair"><label>Data<input id="date" type="date" required value="${d}"></label><label>Período<select id="which">${opts(periods,i)}</select></label></div><div id="fields"></div></div></div><p id="error" role="alert"></p><div class="line"><button type="button" data-act="close">Cancelar</button><button class="primary" type="submit">Salvar plano</button></div>`
 function fields(id){
 const d=$('#date').value,i=+$('#which').value;if(!d)return
 const s=slot(d,i),selected=id||s.p?.clip||''
 $('#fields').innerHTML=`<label>Versão do vídeo<select id="clip"><option value="">Automática · priorizar publicado ou aprovado</option>${s.list.map(c=>'<option value="'+c.id+'" '+(c.id===selected?'selected':'')+'>'+states[c.state]+' · '+esc(c.name.split('\\').slice(2).join(' / '))+'</option>').join('')}</select></label><label>Horário de Lisboa<input id="hour" type="time" required value="${s.hour}"></label><label>Legenda<textarea id="caption" rows="4" maxlength="5000" placeholder="Escreva sua mensagem…">${esc(s.p?.caption??s.message)}</textarea></label><small>Salvo neste computador. Nenhum envio às redes.</small>${s.p?'<button type="button" class="link" data-act="reset">Remover plano local</button>':''}`
 function preview(){
 const c=s.list.find(c=>c.id===$('#clip').value)||s.list[0]
 $('#preview').innerHTML=c?'<video controls loop playsinline preload="metadata" src="/video/'+c.id+'#t=0.1"></video><small>'+esc(c.name)+'</small>':'Sem vídeo para este período'
 }
 $('#clip').onchange=preview;preview();initial=[d,i]
 }
 fields(id)
 for(const el of [$('#date'),$('#which')])el.onchange=()=>{if($('#date').value)fields()}
 modal.showModal()
}
async function save(reset){
 const d=$('#date').value,i=+$('#which').value,h=$('#hour').value
 if(!d||d!==initial[0]||i!==initial[1])return
 if(!reset&&periods.some((_,j)=>{const s=slot(d,j);return j!==i&&(s.p||s.clip||s.message)&&s.hour===h})){$('#error').textContent='Outro período já ocupa esse horário.';return}
 if(reset&&!confirm('Remover o horário e a legenda deste plano? Os arquivos serão preservados.'))return
 let btn=$('[type=submit]');btn.disabled=true
 try{
 const res=await fetch('/plan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({day:d,period:i,hour:h,caption:$('#caption').value,clip:$('#clip').value,reset})})
 const result=await res.json();if(!res.ok){$('#error').textContent=result;return}
 data=result;day=d;modal.close();render();notify(reset?'Plano removido':'Plano salvo no Studio')
 }catch{$('#error').textContent='Falha ao salvar. Confira o servidor local.'}finally{btn.disabled=false}
}
$('#form').onsubmit=e=>{e.preventDefault();save(false)}
modal.onclose=()=>$('#editor').replaceChildren()
$('[data-act=refresh]').innerHTML=icon('refresh')
document.onclick=e=>{
 const b=e.target.closest('button[data-act]');if(!b)return
 const {act,i,date:d,id}=b.dataset
 switch(act){
 case 'edit':return edit(d,+i,id)
 case 'new':{let j=periods.findIndex((_,j)=>!slot(day,j).p);return edit(j<0?add(day,1):day,Math.max(j,0))}
 case 'close':return modal.close()
 case 'reset':return save(true)
 case 'refresh':return load(true)
 case 'filter':state=+i?String(i-1):'';period=search='';page=1;break
 case 'nav':page=+i;history.replaceState(null,'',page===3?'#redes':'/');state=period=search='';break
 case 'day':day=d;break
 case 'today':day=data.today;break
 default:{let sign=act==='prev'?-1:1;if(page===2){let t=date(day);t.setDate(1);t.setMonth(t.getMonth()+sign);day=iso(t)}else day=add(day,7*sign)}
 }
 render()
}
load()


