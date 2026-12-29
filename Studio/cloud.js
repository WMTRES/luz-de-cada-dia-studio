async function studioFetch(path,opts){
 if(path==='/data'){
  const initialData=await (await fetch(path)).json()
  initialData.plans=JSON.parse(localStorage.getItem('studioPlans')||'[]')
  return Response.json(initialData)
 }
 if(path==='/plan'){
  const entry=JSON.parse(opts.body)
  const plans=data.plans.filter(p=>p.day!==entry.day||p.period!==entry.period)
  if(!entry.reset)plans.push(entry)
  localStorage.setItem('studioPlans',JSON.stringify(plans))
  return Response.json({...data,plans})
 }
 throw Error('Rota desconhecida')
}
const channelNames={youtube:'YouTube',instagram:'Instagram',tiktok:'TikTok'}
let cloudRevision=0
async function fromStudio(op,fields={}){
 const response=await fetch('/network',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,...fields})})
 const result=await response.json()
 if(!response.ok)throw Object.assign(new Error(result),{status:response.status})
 return result
}
function accessForm(message=''){
 div.innerHTML='<form class="box" id="access"><h2>Acesso ao Studio</h2><p>Use o código STUDIO_ACCESS_CODE disponível em Environment no Render. O acesso dura sete dias neste navegador.</p><label>Código de acesso<input type="password" id="code" autocomplete="current-password" required></label><p role="alert">'+esc(message)+'</p><button class="primary">Entrar</button></form>'
 $('#access').onsubmit=async e=>{
  e.preventDefault()
  const form=e.target
  form.querySelector('button').disabled=true
  try{await fromStudio('login',{code:$('#code').value});if(page===3)social()}
  catch(error){if(form.isConnected)accessForm(error.message)}
 }
}
async function social(){
 const rev=++cloudRevision
 $('#subtitle').textContent='YouTube direto · Instagram e TikTok pelo Buffer'
 div.innerHTML='<p role="status">Conferindo as contas…</p>'
 try{
  const result=await fromStudio('status')
  if(rev!==cloudRevision||page!==3)return
  div.innerHTML=`<div class="net"><div class="line"><h2>Contas do projeto</h2><button id="logout">Sair</button></div>
   <div class="box">${Object.entries(channelNames).map(([id,title])=>{
    const row=result[id]
    return `<div class="line"><p><b>${title}</b> · ${esc(row?.name||'Conta ausente')} · ${row?.active?(id==='youtube'?'Conexão direta':'Conectado'):'Verificar acesso'}</p><button data-feed="${id}" ${row?.active?'':'disabled'}>Ver ${title}</button></div>`
   }).join('')}<p><button class="primary" id="compose">Publicar ou agendar vídeo</button></p></div>
   <div id="composeArea"></div>
   ${result.youtube?.legacy?'<p><button data-feed="legacy">Fila anterior do YouTube no Buffer</button></p>':''}
   <section id="feed"><p>O YouTube mostra os vídeos do canal, incluindo agendamentos diretos. Consulte a fila anterior antes de reenviar um vídeo.</p></section></div>`
  $('#logout').onclick=async()=>{try{await fromStudio('logout');if(page===3)accessForm()}catch{notify('Falha ao sair. Tente novamente.')}}
  $('#compose').onclick=()=>{$('#compose').disabled=true;composeVideo(result)}
  for(const button of div.querySelectorAll('[data-feed]'))button.onclick=()=>loadFeed(button.dataset.feed)
 }catch(error){
  if(page!==3||rev!==cloudRevision)return
  if(error.status===401)accessForm()
  else div.innerHTML='<p role="alert">'+esc(error.message)+'</p><button data-act="refresh">Tentar novamente</button>'
 }
}
async function loadFeed(service){
 const rev=++cloudRevision,feed=$('#feed')
 feed.innerHTML='<p>Consultando…</p>'
 for(const el of div.querySelectorAll('[data-feed]'))el.setAttribute('aria-pressed',String(el.dataset.feed===service))
 try{
  const items=await fromStudio('posts',{service})
  if(rev!==cloudRevision||!feed.isConnected)return
  const labels={public:'Publicado',private:'Privado',unlisted:'Não listado',sent:'Publicado',scheduled:'Agendado',draft:'Rascunho',pending:'Pendente',error:'Erro',failed:'Falha'}
  feed.innerHTML='<h2>'+(service==='legacy'?'YouTube no Buffer · somente leitura':channelNames[service])+' · Horários de Lisboa</h2>'+(items.map((p,index)=>{
   const t=p.sentAt||p.dueAt
   const action=service!=='legacy'&&p.status==='draft'&&Date.parse(p.dueAt)>Date.now()+60000?'<button data-draft="'+index+'">Agendar neste horário</button>':''
   const title=p.title?'<h3>'+esc(p.title)+'</h3>':''
   return '<article class="box"><b>'+esc(labels[p.status]||p.status)+'</b> '+(t?new Date(t).toLocaleString('pt-BR',{timeZone:'Europe/Lisbon'}):'')+title+'<p>'+esc(p.text)+'</p>'+action+'</article>'
  }).join('')||'<p>Nenhuma publicação encontrada.</p>')
  for(const button of feed.querySelectorAll('[data-draft]')){
   const {id,dueAt,text}=items[button.dataset.draft]
   button.onclick=()=>{
    button.textContent='Confirmar agendamento no '+channelNames[service]+' · '+new Date(dueAt).toLocaleString('pt-BR',{timeZone:'Europe/Lisbon'})+' (Lisboa)'
    button.onclick=async()=>{
     button.disabled=true
     button.textContent='Agendando…'
     try{
      const saved=await fromStudio('scheduleDraft',{service,id,dueAt,text,approved:true})
      if(saved.id===id&&saved.status==='scheduled'&&Date.parse(saved.dueAt)===Date.parse(dueAt)){
       button.closest('article').querySelector('b').textContent='Agendado'
       button.remove()
      }else button.textContent='Confira o estado atualizado na rede.'
     }catch(err){button.textContent=err.message}
    }
   }
  }
 }catch(error){
  if(!feed.isConnected||rev!==cloudRevision)return
  if(error.status===401)accessForm()
  else feed.textContent=error.message
 }
}

let previewUrl=''
function composeVideo(rows){
 const host=$('#composeArea')
 host.innerHTML=`<form class="box" id="videoForm">
 <div class="line"><h2>Novo vídeo</h2><button type="button" id="cancelVideo">Fechar</button></div>
 <fieldset style="border:0;padding:0;min-width:0">
 <label>Vídeo MP4 · até 100 MB<input id="videoFile" type="file" accept=".mp4,video/mp4" required></label>
 <video id="watch" controls muted playsinline hidden style="max-height:300px;max-width:100%;margin:12px auto"></video>
 <h3>Onde publicar</h3>
 ${Object.entries(channelNames).map(([id,title])=>`<label style="display:flex;align-items:center;gap:8px;margin:10px 0"><input type="checkbox" name="dest" value="${id}" style="width:auto" ${rows[id]?.active?'checked':'disabled'}>${title} · ${esc(rows[id]?.name)}</label>`).join('')}
 <div id="youtubeOptions"><label>Título do Short<input maxlength="100" id="videoTitle" required></label>
 <label>Público do YouTube<select required id="audience"><option value="">Escolher público</option><option value="general">Não é feito para crianças</option><option value="kids">Feito para crianças</option></select></label></div>
 <label>Legenda para as redes<textarea id="videoCaption" rows="4" required maxlength="2200"></textarea></label>
 <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="generated" style="width:auto">Declarar conteúdo gerado por IA</label>
 <label>Quando publicar<select id="publishMode"><option value="later">Agendar</option><option value="now">Publicar agora</option></select></label>
 <label id="timeLabel">Data e hora de Lisboa<input id="publishTime" type="datetime-local" required></label>
 <p>O YouTube recebe o vídeo diretamente após a confirmação. Para Instagram e TikTok, a validação envia uma cópia ao Buffer.</p>
 <button type="submit" class="primary">Validar e revisar</button>
 </fieldset><div id="report" role="status"></div></form>`
 const form=$('#videoForm'), fields=form.querySelector('fieldset'), report=$('#report'), file=$('#videoFile'), player=$('#watch')
 let ticket='', busy=false
 const checked=()=>Array.from(form.querySelectorAll('input[name=dest]:checked'),e=>e.value)
 const release=()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=''}
 $('#cancelVideo').onclick=()=>{if(!busy){release();host.replaceChildren();$('#compose').disabled=false}}
 file.onchange=()=>{
  ticket='';release();player.hidden=true
  if(file.files[0]){previewUrl=URL.createObjectURL(file.files[0]);player.src=previewUrl;player.hidden=false}
 }
 function update(){
  const yt=checked().includes('youtube'),later=$('#publishMode').value==='later'
  $('#youtubeOptions').hidden=!yt
  $('#videoTitle').required=$('#audience').required=yt
  $('#timeLabel').hidden=!later
  $('#publishTime').required=later
  $('#publishTime').disabled=!later
  report.replaceChildren()
 }
 form.oninput=update
 update()
 const lock=value=>{busy=value;fields.disabled=value;$('#cancelVideo').disabled=value}
 const display=results=>Object.entries(results).map(([id,r])=>{
  const label={checked:'Canal e dados conferidos · envio direto',accepted:'Recebido pelo YouTube',validated:'Formato validado',scheduled:'Agendado',sent:'Publicado',draft:'Rascunho',pending:'Pendente',buffer:'Na fila'}[r.status]||r.status
  return `<p><b>${channelNames[id]}</b> · ${esc(r.error||label)} ${r.id?'· '+esc(r.id):''}</p>`
 }).join('')
 form.onsubmit=async e=>{
  e.preventDefault()
  if(busy||fields.disabled)return
  const f=file.files[0],targets=checked()
  if(!targets.length){report.textContent='Escolha ao menos uma rede.';return}
  if(!f||f.size>104857600||!f.name.toLowerCase().endsWith('.mp4')||!player.videoWidth){report.textContent='Confira se o MP4 abre na prévia e tem até 100 MB.';return}
  const job={targets,title:$('#videoTitle').value.trim(),caption:$('#videoCaption').value.trim(),mode:$('#publishMode').value,when:$('#publishTime').value,kids:$('#audience').value==='kids',ai:$('#generated').checked}
  if(!job.caption){report.textContent='Escreva a legenda.';return}
  try{
   lock(true)
   const direct=targets.includes('youtube'),others=targets.filter(t=>t!=='youtube')
   const checks={}
   if(direct){
    report.textContent='Conferindo o canal no YouTube…'
    checks.youtube=await fromStudio('checkYouTube',job)
   }
   if(others.length&&!ticket){
    report.textContent='Enviando MP4 para validação…'
    const response=await fetch('/upload',{method:'POST',headers:{'Content-Type':'video/mp4'},body:f})
    const data=await response.json()
    if(!response.ok)throw Error(data)
    ticket=data.video
   }
   job.video=ticket
   report.textContent='Validando o pedido nas redes selecionadas…'
   if(others.length)Object.assign(checks,await fromStudio('validate',{...job,targets:others}))
   if(Object.values(checks).some(r=>r.error)){lock(false);report.innerHTML=display(checks);return}
   const action=job.mode==='later'?'Agendar para '+job.when.split('T')[0].split('-').reverse().join('/')+' às '+job.when.split('T')[1]+' (Lisboa)':'Publicar agora'
   busy=false;$('#cancelVideo').disabled=false
   report.innerHTML=display(checks)+`<h3>${action}</h3><p>${esc(f.name)} · ${targets.map(id=>channelNames[id]).join(', ')}</p><p style="white-space:pre-wrap">${esc(job.caption)}</p><p>Nenhuma publicação criada ainda. A rede pode aplicar limites no envio.</p><div class="actions"><button type="button" id="change">Editar</button><button type="button" id="approveVideo" class="primary">Confirmar e ${action.toLowerCase()}</button></div>`
   $('#change').onclick=()=>{lock(false);update()}
   $('#approveVideo').onclick=async()=>{
    if(busy)return
    lock(true);report.textContent='Enviando… Aguarde sem fechar esta página.'
    try{
     const results={}
     if(direct){
      try{
       const meta=JSON.stringify({...job,video:undefined,targets:['youtube'],approved:true})
       const response=await fetch('/youtube-upload',{method:'POST',body:new Blob([meta+'\n',f],{type:'application/octet-stream'})})
       const result=await response.json()
       results.youtube=response.ok?result:{error:result}
      }catch{results.youtube={error:'Sem confirmação. Confira o canal antes de repetir.'}}
     }
     if(others.length){
      try{Object.assign(results,await fromStudio('send',{...job,targets:others,approved:true}))}
      catch{for(const t of others)results[t]={error:'Sem confirmação. Confira a rede antes de repetir.'}}
     }
     report.innerHTML='<h3>Resultado por rede</h3>'+display(results)+'<p>Consulte o histórico antes de repetir qualquer envio.</p>'
    }catch{report.textContent='Sem confirmação. Confira cada rede antes de reenviar.'}
    busy=false;$('#cancelVideo').disabled=false
   }
  }catch(err){lock(false);report.textContent=err.message}
 }
 host.scrollIntoView({block:'start'})
}
