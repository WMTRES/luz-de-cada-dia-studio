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
function social(){
 $('#subtitle').textContent='YouTube, Instagram e TikTok'
 div.innerHTML='<div class="box"><h2>Contas do projeto</h2><p>As conexões e os vídeos ficam protegidos no seu computador. Abra o Studio no Windows para consultar os canais.</p><p><a href="http://127.0.0.1:8788/#redes" target="_blank" rel="noopener">Abrir Studio no computador ↗</a></p><p>Se o Studio estiver fechado, execute Abrir Studio.cmd na pasta Luz de Cada Dia.</p><p><a href="https://publish.buffer.com/" target="_blank" rel="noopener">Abrir Buffer online ↗</a></p></div>'
}
