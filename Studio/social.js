let network='YouTube',sub='Planos locais',remote=[],cursor,stats,selectedClip,session,revision=0
const networks=['YouTube','Instagram','TikTok','Buffer']
const btn=(a,t,id='')=>`<button type="button" data-social="${a}" data-id="${esc(id)}">${esc(t)}</button>`
async function api(op,args={}){
 const res=await fetch(network==='YouTube'?'/youtube':'/network',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({network,op,...args})})
 const v=await res.json()
 if(!res.ok)throw Error(v)
 return v
}
const lisbon=iso=>new Date(iso).toLocaleString('pt-BR',{timeZone:'Europe/Lisbon',dateStyle:'short',timeStyle:'short'})
function utc(d,h){
 const local=d+'T'+h
 const values=[0,1].map(offset=>new Date(Date.parse(local+':00Z')-offset*3600000)).filter(t=>t.toLocaleString('sv-SE',{timeZone:'Europe/Lisbon'}).replace(' ','T').slice(0,16)===local)
 if(values.length!==1)throw Error('Horário inválido ou ambíguo na mudança de hora em Lisboa.')
 return values[0].toISOString()
}
function setup(){
 return `<div class="box"><h2>Conectar o YouTube</h2><p>Use uma conta que administre o canal LUZ DE CADA DIA. O acesso fica protegido pelo Windows neste computador.</p>
 <ol><li>Ative a <a target="_blank" rel="noreferrer" href="https://console.cloud.google.com/apis/library/youtube.googleapis.com">YouTube Data API v3</a> no seu projeto Google Cloud.</li>
 <li>Em <a target="_blank" rel="noreferrer" href="https://console.cloud.google.com/auth/clients">Clientes OAuth</a>, escolha Aplicativo para computador e baixe o JSON.</li>
 <li>Importe o arquivo abaixo e autorize o acesso pelo Google.</li></ol>
 <label>Arquivo JSON do cliente OAuth<input type="file" id="oauth" accept=".json"></label>
 ${session.configured?btn('connect','Autorizar no Google'):'<small>Aguardando configuração do cliente.</small>'}</div>`
}
function bufferSetup(){return `<div class="box"><h2>Conectar o Buffer</h2><p>A chave fica protegida neste computador e nunca é exibida novamente.</p><label>Chave pessoal do Buffer<input id="bufferKey" type="password" autocomplete="off" placeholder="Cole a chave copiada no Buffer"></label><p><small>Permissões necessárias: account:read, posts:read/write e assets:read/write.</small></p>${btn('bufferSave','Salvar e validar')}</div>`}
function plans(){
 const list=data.plans.slice().sort((a,b)=>(a.day+a.hour).localeCompare(b.day+b.hour))
 return '<div class="box"><h2>Planos locais</h2><p>Compartilhados entre as redes. Cada envio requer confirmação. Um plano salvo não reserva horário na rede.</p>'+
 (list.length?list.map(p=>{const c=slot(p.day,p.period).clip;return `<article><div><b>${periods[p.period]} · ${short(p.day)} às ${p.hour}</b><p>${esc(p.caption)}</p><small>${c?states[c.state]:'Sem vídeo'}</small></div><div class="actions"><button data-act="edit" data-date="${p.day}" data-i="${p.period}">Editar</button>${c?.state===1&&network!=='TikTok'&&session.name?btn('compose','Preparar envio',c.id):''}</div></article>`}).join(''):'<p>Não há planos salvos. Use Novo plano para começar.</p>')+'</div>'
}
function compose(){
 const list=data.clips.filter(c=>c.state===1)
 if(!list.length)return '<p>Nenhum vídeo aprovado.</p>'
 const c=list.find(c=>c.id===selectedClip)||list[0],s=slot(c.day,c.period)
 selectedClip=c.id
 return `<div class="box"><h2>Enviar para ${network}</h2><p>Destino · ${esc(session.name)}</p><div class="split"><video controls playsinline src="/video/${c.id}#t=0.1"></video><div>
 <label>Vídeo aprovado<select id="approved">${list.map(v=>'<option value="'+v.id+'" '+(v===c?'selected':'')+'>'+esc(v.name)+'</option>').join('')}</select></label>
 <label>Título<input id="ytTitle" maxlength="100" value="${periods[c.period]} · ${short(c.day)} | Luz de Cada Dia"></label>
 <label>Descrição<textarea id="ytCaption" rows="4">${esc(s.p?.caption??s.message)}</textarea></label>
 <label>Visibilidade<select id="mode"><option value="private">Enviar como privado</option><option value="schedule">Agendar publicação pública</option><option value="public">Publicar agora</option></select></label>
 <div id="timing" hidden><label>Data e hora em Lisboa<input type="datetime-local" id="when" value="${c.day}T${s.hour}"></label></div>
 <p>Confira se o vídeo já está no canal ou em outra fila. Projetos sem auditoria podem ficar restritos a vídeos privados.</p>${btn('upload','Revisar envio')}</div></div></div>`
}
const metric=v=>v==null?'—':Number(v).toLocaleString('pt-BR')
function renderList(){
 const filter=$('#visibility').value
 let sum=0,likes=0,comments=0
 const rows=remote.filter(v=>!filter||visibility(v)===filter)
 $('#results').innerHTML=rows.map(v=>{
 const s=v.snippet,n=v.statistics||{}
 sum+=Number(n.viewCount||0);likes+=Number(n.likeCount||0);comments+=Number(n.commentCount||0)
 return `<article><div><small>${visibility(v)} · ${lisbon(v.status.publishAt||s.publishedAt)}</small><h3><a href="https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}" rel="noreferrer" target="_blank">${esc(s.title)}</a></h3><p>${metric(n.viewCount)} visualizações · ${metric(n.likeCount)} curtidas · ${metric(n.commentCount)} comentários</p></div>${btn('comments','Comentários',v.id)}</article>`
 }).join('')||'<p>Nenhum vídeo nesta seleção.</p>'
 $('#totals').textContent=rows.length+' vídeos carregados · '+metric(sum)+' visualizações · '+metric(likes)+' curtidas · '+metric(comments)+' comentários (dados disponíveis)'
}
function visibility(v){return v.status.publishAt?'Agendado':({public:'Público',private:'Privado',unlisted:'Não listado'})[v.status.privacyStatus]||'Em análise'}
async function social(more=false){
 const version=++revision
 div.innerHTML='<p>Consultando o Studio…</p>'
 try{
 const state=await api('status')
 if(version!==revision||page!==3)return
 session=state
 const yt=network==='YouTube',online=state.name
 const views=online?['Planos locais','No canal',...(network==='TikTok'?[]:['Enviar','Histórico'])]:['Planos locais']
 if(!views.includes(sub))sub=views[0]
 div.innerHTML=`<div class="net"><div class="actions">${networks.map(n=>btn('net',n,n)).join('')}</div>
 <div class="line"><strong>${online?esc(state.name):yt?'YouTube não conectado':network+' não conectado'}</strong>${online?btn('disconnect','Desconectar'):''}</div>
 ${online?'<div class="actions">'+views.map(n=>btn('tab',n,n)).join('')+'</div>':''}
 <div id="socialError" role="alert"></div><div id="panel"></div></div>`
 div.querySelectorAll('[data-social=net],[data-social=tab]').forEach(b=>b.setAttribute('aria-pressed',String([network,sub].includes(b.dataset.id))))
 const panel=$('#panel')
 if(network==='Buffer' && !online){panel.innerHTML=bufferSetup();return}
 if(network==='Buffer' && online){panel.innerHTML='<div class="box"><h2>Buffer conectado</h2><p>A chave está protegida localmente.</p>'+btn('disconnect','Desconectar')+'</div>';return}
 if(network==='TikTok' && (!online || sub==='Planos locais')){
   panel.innerHTML='<section class="box" id="ttPrepare"></section>'+plans()+(online?'':otherSetup())
   prepareTikTok()
   return
 }
 if(!online){panel.innerHTML=(yt?setup():otherSetup())+plans();return}
 if(sub==='Planos locais')panel.innerHTML=plans()
 if(sub==='Enviar')prepare()
 if(!yt&&sub==='Histórico'){panel.innerHTML=jobHistory(state.jobs);return}
 if(sub==='Histórico')panel.innerHTML='<div class="box"><h2>Retorno no momento do envio</h2>'+(state.history.map(h=>'<article>'+esc(h.filename)+' · '+esc(h.result)+'</article>').join('')||'<p>Sem envios pelo Studio.</p>')+'</div>'
 if(sub==='No canal'){
 panel.innerHTML='<p>Consultando o YouTube…</p>'
 const result=await api('list',{cursor:more?cursor:null})
 if(version!==revision||page!==3)return
 remote=more?remote.concat(result.items):result.items;cursor=result.cursor;stats=result.stats
 if(!yt){panel.innerHTML=otherList();return}
 panel.innerHTML='<div class="box"><div class="line"><h2>Vídeos do canal</h2><select aria-label="Visibilidade" id="visibility"><option value="">Todas as visibilidades</option><option>Agendado</option><option>Público</option><option>Privado</option><option>Não listado</option></select></div><p>'+metric(stats.subscriberCount)+' inscritos · Horários de Lisboa</p><p id="totals"></p><div id="results"></div>'+(cursor?btn('more','Carregar mais'):'')+'</div>'
 renderList()
 }
 }catch(e){if(version===revision&&page===3)($('#socialError')||div).textContent=e.message}
}
async function thread(id,next){
 const res=await api('comments',{video:id,cursor:next})
 if(!next){$('#editor').innerHTML='<div class="line"><h2>Comentários</h2><button type="button" data-act="close">Fechar</button></div><p id="replyError" role="alert"></p><div id="threads"></div>';modal.showModal()}
 const top=$('#threads')
 if(!top)return
 top.querySelector('[data-social=next]')?.remove()
 const show=s=>'<p><b>'+esc(s.authorDisplayName)+'</b> · '+metric(s.likeCount)+' curtidas</p><p>'+esc(s.textDisplay)+'</p>'
 top.insertAdjacentHTML('beforeend',res.items.map(v=>{
 const t=v.snippet.topLevelComment
 return '<section>'+show(t.snippet)+'<blockquote>'+(v.replies?.comments||[]).map(c=>show(c.snippet)).join('')+'</blockquote><small>'+v.snippet.totalReplyCount+' respostas · prévia</small><textarea aria-label="Resposta" placeholder="Responder como Luz de Cada Dia"></textarea>'+btn('reply','Responder',t.id)+'</section>'
 }).join('')||'<p>Nenhum comentário.</p>')
 top.dataset.video=id;top.dataset.next=res.cursor||''
 if(res.cursor)top.insertAdjacentHTML('beforeend',btn('next','Mais comentários'))
}
document.addEventListener('change',async e=>{
 const el=e.target
 if(el.id==='visibility')renderList()
 if(el.id==='approved'){selectedClip=el.value;prepare()}
 if(el.id==='mode')$('#timing').hidden=el.value!=='schedule'
 if(el.id==='accessFile'&&el.files[0]){try{const token=JSON.parse(await el.files[0].text()).access_token;if(!token)throw Error('Arquivo sem access_token.');await api('setup',{token});await social()}catch(e){$('#socialError').textContent=e.message;el.value=''}return}
 if(el.id==='oauth'&&el.files[0]){
 try{const client=JSON.parse(await el.files[0].text());if(!client.installed)throw Error('Selecione um cliente de computador.');await api('setup',{client});await social()}
 catch{$('#socialError').textContent='Não foi possível importar. Confira o JSON do cliente de computador.'}
 }
})
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-social]');if(!b)return
 e.preventDefault();const {social:action,id}=b.dataset
 if(action==='bufferSave'){
  try{await api('setup',{network:'Buffer',token:$('#bufferKey').value});network='Buffer';await social()}
  catch(err){($('#socialError')||div).textContent=err.message}
  return
 }
 b.disabled=true
 try{
 if(action==='cancelJob'&&confirm('Cancelar este agendamento local do Instagram?')){await api('cancel',{digest:id});return await social()}
 if(action==='net'){network=id;sub='Planos locais';return await social()}
 if(action==='tab'){sub=id;return await social()}
 if(action==='compose'){selectedClip=id;sub='Enviar';return await social()}
 if(action==='connect'){location.href=(await api('connect')).url;return}
 if(action==='disconnect'&&confirm('Desconectar neste computador? Os posts já enviados serão mantidos.')){await api('disconnect');remote=[];await social()}
 if(action==='more')await social(true)
 if(action==='comments')await thread(id)
 if(action==='next')await thread($('#threads').dataset.video,$('#threads').dataset.next)
 if(action==='reply'){
 const text=b.previousElementSibling.value.trim()
 if(!text||!confirm('Responder publicamente como '+session.name+' no '+network+'?\n\n'+text))return
 await api('reply',{text,parent:id,video:$('#threads').dataset.video})
 b.previousElementSibling.replaceWith(document.createTextNode('Resposta enviada · '+text));b.remove()
 }
 if(action==='upload'){
 const mode=$('#mode').value,title=$('#ytTitle').value.trim(),caption=$('#ytCaption').value
 const when=mode==='schedule'?utc(...$('#when').value.split('T')):null
 if(when&&Date.parse(when)<=Date.now())throw Error('Escolha uma data futura.')
 if(network==='YouTube'&&!title)throw Error('Informe um título.')
 if(!confirm(network+' · '+session.name+'\n'+$('#mode').selectedOptions[0].text+(when?' · '+lisbon(when):'')+'\n'+$('#approved').selectedOptions[0].text+'\n'+title+'\n'+caption+'\n\nConfirmar envio?'))return
 const result=await api('upload',{clip:selectedClip,mode,title,caption,when})
 sub='Histórico';await social();notify(network+' · '+result.label)
 }
 }catch(e){const target=$('#replyError')||$('#socialError');if(target)target.textContent=e.message;else notify(e.message)}
 finally{b.disabled=false}
})

function prepare(){
 $('#panel').innerHTML=compose()
 if(network==='Instagram'&&$('#mode')){
 $('#ytTitle').parentElement.hidden=true
 $('#ytTitle').value=''
 $('#ytTitle').parentElement.style.display='none'
 $('#mode').innerHTML='<option value="schedule">Agendar no Studio</option><option value="public">Enviar agora para publicação</option>'
 $('#timing').hidden=false
 $('#ytCaption').maxLength=2200
 $('#panel .split p').textContent='Fila local do Instagram. Mantenha o Studio aberto, com internet e o computador ligado. Se o atraso ultrapassar 15 minutos, o envio será suspenso. Confira outras filas antes de confirmar.'
 }
}
function prepareTikTok(){
 const box=$('#ttPrepare')
 const clips=data.clips.filter(c=>c.state===1)
 box.innerHTML='<h2>Preparar para o TikTok</h2>'
 if(!clips.length){
   box.insertAdjacentHTML('beforeend','<p>Aguardando um vídeo aprovado.</p>')
   return
 }
 box.insertAdjacentHTML('beforeend',`
   <label>Vídeo aprovado<select id="ttClip">${clips.map((clip,i)=>
     '<option value="'+i+'">'+esc(clip.name)+'</option>').join('')}</select></label>
   <div class="split"><video controls playsinline preload="metadata"></video><div>
   <p id="ttTime"></p>
   <label>Legenda para copiar<textarea rows="5" id="ttCaption"></textarea></label>
   <div class="actions"><button type="button" id="ttCopy">Copiar legenda</button>
   <a id="ttFile">Baixar MP4</a></div>
   <p>Confira a conta @somosaluzdecadadia e os vídeos já agendados. Selecione o MP4, cole a legenda e confirme o horário no TikTok.</p>
   <a href="https://www.tiktok.com/tiktokstudio/upload" target="_blank" rel="noopener noreferrer">Abrir TikTok Studio ↗</a>
   </div></div>`)
 const select=$('#ttClip')
 const caption=$('#ttCaption')
 select.onchange=()=>{
   const clip=clips[Number(select.value)]
   const {p,hour,message}=slot(clip.day,clip.period)
   const same=!p?.clip || p.clip===clip.id
   caption.value=(same && p?.caption) || message || ''
   $('#ttTime').textContent=periods[clip.period]+' · '+short(clip.day)+' · '+(same?hour:hours[clip.period])+' (Lisboa) · '+(same && p?'Plano local':'Sugestão')
   const url='/video/'+encodeURIComponent(clip.id)
   box.querySelector('video').src=url+'#t=0.1'
   $('#ttFile').href=url
   $('#ttFile').download=clip.name.split(/[\\/]/).pop()
 }
 select.onchange()
 $('#ttCopy').onclick=async()=>{
   if(!caption.value.trim())return notify('Preencha a legenda.')
   try{
     await navigator.clipboard.writeText(caption.value)
     notify('Legenda copiada')
   }catch{
     caption.select()
     notify('Pressione Ctrl+C para copiar')
   }
 }
}

function otherSetup(){
 const ig=network==='Instagram'
 return `<div class="box"><h2>Conectar ${network}</h2><p>${ig?'Perfil @luzde.cadadia · Reels, fila local, publicações, curtidas e comentários. Requer Facebook Login for Business com a página Luz de Cada Dia vinculada ao Instagram profissional.':'Perfil @somosaluzdecadadia · Consulta de vídeos públicos, curtidas, visualizações, compartilhamentos e contagens de comentários. A API Direct Post não admite ferramentas internas de publicação da própria equipe.'}</p>
 <details><summary>Configuração avançada</summary><p>Importe um JSON de autorização oficial com o campo access_token. O Studio verifica o perfil antes de guardar o token com a proteção do Windows. Reimporte quando expirar. Não envie o arquivo pelo chat.</p><p>${ig?'Permissões do aplicativo Meta · instagram_basic, pages_show_list, pages_read_engagement, instagram_content_publish e instagram_manage_comments.':'Display API · user.info.basic, user.info.profile e video.list.'}</p><label>Autorização de ${network}<input type="file" id="accessFile" accept=".json"></label></details></div>`
}
function jobHistory(jobs){
 return '<div class="box"><h2>Fila e histórico do Instagram</h2><p>Horários de Lisboa. Atualize para conferir o processamento.</p>'+ (jobs.map(j=>'<article><div><b>'+esc(j.stage)+' · '+lisbon(j.due*1000)+'</b><p>'+esc(j.filename)+'</p><p>'+esc(j.caption)+'</p><small>'+esc(j.result)+'</small></div>'+(j.stage==='Na fila'?btn('cancelJob','Cancelar envio',j.digest):'')+'</article>').join('')||'<p>Nenhum envio pelo Studio.</p>')+'</div>'
}
function otherList(){
 const ig=network==='Instagram'
 return '<div class="box"><h2>Publicações de '+esc(session.name)+'</h2><p>'+remote.length+' publicações carregadas · Horário de Lisboa</p>'+remote.map(v=>{
 const valid=/^https:\/\/(www\.)?(instagram|tiktok)\.com\//.test(v.url)
 return '<article><div><small>'+lisbon(v.date)+'</small><p>'+esc(v.title)+'</p><p>'+metric(v.likes)+' curtidas · '+metric(v.comments)+' comentários'+(ig?'':' · '+metric(v.views)+' visualizações · '+metric(v.shares)+' compartilhamentos')+'</p>'+(valid?'<a target="_blank" rel="noreferrer" href="'+esc(v.url)+'">Abrir na rede</a>':'')+'</div>'+(ig?btn('comments','Comentários',v.id):'')+'</article>'
 }).join('')+(cursor?btn('more','Carregar mais'):'')+'</div>'
}
