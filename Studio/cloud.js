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
 $('#subtitle').textContent='YouTube, Instagram e TikTok pelo Buffer'
 div.innerHTML='<p role="status">Conferindo as contas…</p>'
 try{
  const result=await fromStudio('status')
  if(rev!==cloudRevision||page!==3)return
  div.innerHTML=`<div class="net"><div class="line"><h2>Contas do projeto</h2><button id="logout">Sair</button></div>
   <div class="box">${Object.entries(channelNames).map(([id,title])=>{
    const row=result[id]
    return `<div class="line"><p><b>${title}</b> · ${esc(row?.name||'Conta ausente')} · ${row?.active?'Conectado':'Verificar no Buffer'}</p><button data-feed="${id}" ${row?.active?'':'disabled'}>Ver ${title}</button></div>`
   }).join('')}<p><a href="https://publish.buffer.com/" target="_blank" rel="noopener">Publicar ou agendar no Buffer ↗</a></p></div>
   <section id="feed"><p>Escolha uma rede para ver até 30 publicações e agendamentos do Buffer.</p></section></div>`
  $('#logout').onclick=async()=>{try{await fromStudio('logout');if(page===3)accessForm()}catch{notify('Falha ao sair. Tente novamente.')}}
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
  const labels={sent:'Publicado',scheduled:'Agendado',draft:'Rascunho',pending:'Pendente',error:'Erro',failed:'Falha'}
  feed.innerHTML='<h2>'+channelNames[service]+' · Horários de Lisboa</h2>'+(items.map(p=>{
   const t=p.sentAt||p.dueAt
   return '<article class="box"><b>'+esc(labels[p.status]||p.status)+'</b> '+(t?new Date(t).toLocaleString('pt-BR',{timeZone:'Europe/Lisbon'}):'')+'<p>'+esc(p.text)+'</p></article>'
  }).join('')||'<p>Nenhuma publicação encontrada no Buffer.</p>')
 }catch(error){
  if(!feed.isConnected||rev!==cloudRevision)return
  if(error.status===401)accessForm()
  else feed.textContent=error.message
 }
}
