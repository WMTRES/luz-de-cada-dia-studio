"""Hosted Studio. Credentials come exclusively from private server settings."""
import youtube
import json, os, urllib.request, urllib.error, hmac, time, secrets
from http.cookies import SimpleCookie, CookieError

from datetime import datetime, timezone
import base64, threading, hashlib
from zoneinfo import ZoneInfo
from urllib.parse import urlsplit

ORG = '6b31a095756b15cfa3c32212'
CHANNELS = {
    'youtube': '6b31a1d5ff36e1dda205e2ba',
    'instagram': '6b31a1b0ff36e1dda205e166',
    'tiktok': '6b31a1e8ff36e1dda205e711'
}


def query(key, document, variables=None):
    req = urllib.request.Request('https://api.buffer.com',
        json.dumps({'query': document,'variables':variables or {}}).encode(),
        {'Content-Type':'application/json','Authorization':'Bearer '+key})
    with urllib.request.urlopen(req,timeout=18) as response:
        result = json.load(response)
    if result.get('errors'):
        raise ValueError('API')
    return result['data']

def channels(key):
    rows = query(key, '{channels(input:{organizationId:"'+ORG+'"}){id name service isLocked isDisconnected}}')['channels']
    return {s: {'name':r['name'],'active':r['isDisconnected'] is False and r['isLocked'] is False}
            for r in rows for s,c in CHANNELS.items() if r['id']==c and r['service'].lower()==s}

def posts(key, service):
    doc = '{posts(first:30,input:{organizationId:"'+ORG+'",filter:{channelIds:["'+CHANNELS[service]+'"]}}){edges{node{id text status dueAt sentAt}}}}'
    return [edge['node'] for edge in query(key,doc)['posts']['edges']]

class Invalid(Exception): pass

def google_account():
    raw=os.environ.get('STUDIO_YOUTUBE_OAUTH','').strip()
    if not raw: raise Invalid('A conexão direta do YouTube ainda precisa de autorização.')
    try:
        client=json.loads(raw)
        if not all(isinstance(client[k],str) and client[k] for k in ('id','secret','refresh')):
            raise ValueError()
        return youtube.access(client)
    except (ValueError,TypeError,KeyError):
        raise Invalid('Confira a configuração do YouTube no Render.')

def network_status(key):
    rows={}
    try:
        token,channel=google_account()
        rows['youtube']=dict(name=channel['snippet']['title'],active=True)
    except (Invalid,youtube.Problem) as e:
        rows['youtube']=dict(name=str(e),active=False)
    if key:
        try:
            current=channels(key)
            rows.update({s:v for s,v in current.items() if s!='youtube'})
            rows['youtube']['legacy']=bool(current.get('youtube',{}).get('active'))
        except (OSError,ValueError,KeyError,AttributeError,TypeError):
            for service in ('instagram','tiktok'):
                rows[service]=dict(name='Buffer indisponível',active=False)
    return rows

def youtube_feed():
    token,channel=google_account()
    result=[]
    for video in youtube.videos(token,channel,{})['items']:
        status=video['status']
        snippet=video['snippet']
        state='scheduled' if status.get('publishAt') else status['privacyStatus']
        if status.get('uploadStatus') in ('failed','rejected','deleted'):state='error'
        result.append(dict(id=video['id'],status=state,dueAt=status.get('publishAt'),
                           sentAt=None if status.get('publishAt') else snippet.get('publishedAt'),
                           title=snippet['title'],text=snippet.get('description','')))
    return result

def youtube_metadata(body):
    title=body['title'].strip()
    caption=body['caption'].strip()
    if not 1<=len(title)<=100 or not caption or len(caption.encode())>5000 or any(c in title+caption for c in '<>'):
        raise Invalid('Confira título e legenda do YouTube. Evite os sinais < e >.')
    if type(body.get('kids')) is not bool or type(body.get('ai')) is not bool:
        raise Invalid('Confira o público e a declaração de IA.')
    status=dict(selfDeclaredMadeForKids=body['kids'],containsSyntheticMedia=body['ai'])
    if body['mode']=='later':
        status.update(privacyStatus='private',publishAt=schedule(body['when']))
    elif body['mode']=='now':status.update(privacyStatus='public')
    else:raise Invalid('Indique quando publicar.')
    return dict(snippet=dict(title=title,description=caption,categoryId='22'),status=status)

def youtube_send(body,data):
    if body.get('approved') is not True or body.get('targets')!=['youtube']:
        raise Invalid('Confirme o envio ao YouTube.')
    if len(data)<12 or len(data)>104857600 or data[4:8]!=b'ftyp':
        raise Invalid('MP4 incompleto ou inválido.')
    meta=youtube_metadata(body)
    token,channel=google_account()
    due=meta['status'].get('publishAt')
    ident=(hashlib.sha256(data).hexdigest(),'youtube')
    with youtube.LOCK:
        if history.get(ident,0)>time.time():raise Invalid('Este vídeo já teve um envio recente. Confira o canal.')
        for video in youtube.videos(token,channel,{})['items']:
            snippet=video['snippet']
            if due and video['status'].get('publishAt')==due:
                raise Invalid('Já existe um vídeo do canal nesse horário.')
            if snippet['title']==meta['snippet']['title'] and snippet.get('description')==meta['snippet']['description']:
                raise Invalid('Já existe um vídeo com esse título e essa legenda.')
        if due:schedule(body['when'])
        boundary=secrets.token_hex(24)
        prefix=('--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+json.dumps(meta)+'\r\n--'+boundary+'\r\nContent-Type: video/mp4\r\n\r\n').encode()
        payload=prefix+data+('\r\n--'+boundary+'--\r\n').encode()
        history[ident]=time.time()+86400
        try:
            saved=youtube.call('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status',
                               token,payload,'multipart/related; boundary='+boundary)
        except youtube.Problem as exc:
            if str(exc).startswith('Google recusou'):history.pop(ident,None)
            raise
        state=saved['status']
        ok=(state.get('publishAt')==due and state.get('privacyStatus')==meta['status']['privacyStatus']
            and state.get('uploadStatus') not in ('failed','rejected'))
        if not ok:return dict(error='Envio recebido sem confirmação do horário. Confira o vídeo '+saved['id'])
        return dict(id=saved['id'],status='scheduled' if due else 'accepted',dueAt=due)

def schedule_draft(key,body):
    service=body.get('service')
    if service not in ('instagram','tiktok') or body.get('approved') is not True:
        raise Invalid('Confirme a rede e o agendamento.')
    with guard:
        rows=posts(key,service)
        row=next((p for p in rows if p['id']==body.get('id')),None)
        if not row or row['status']!='draft' or not row.get('dueAt') or row['dueAt']!=body.get('dueAt') or row['text']!=body.get('text'):
            raise Invalid('Rascunho alterado. Atualize o histórico antes de continuar.')
        due=datetime.fromisoformat(row['dueAt'].replace('Z','+00:00'))
        if not due.tzinfo or due.timestamp()<=time.time()+60:
            raise Invalid('O horário precisa estar no futuro.')
        if any(p['status']!='draft' and p['dueAt']==row['dueAt'] for p in rows):
            raise Invalid('Já existe um envio nesse horário.')
        change=dict(id=row['id'],mode='customScheduled',dueAt=row['dueAt'],saveToDraft=False,schedulingType='automatic')
        result=query(key,"""mutation ScheduleDraft($input:EditPostInput!){
          editPost(input:$input){... on PostActionSuccess{post{id status dueAt}}
          ... on MutationError{message}}}""",{'input':change})['editPost']
        if result.get('message'):raise Invalid(result['message'][:400].replace(key,'***'))
        return result['post']

def upload(key, data):
    def enc(s):return base64.b64encode(s.encode()).decode()
    headers={'Authorization':'Bearer '+key,'Tus-Resumable':'1.0.0',
             'Content-Type':'application/offset+octet-stream','Upload-Length':str(len(data)),
             'Upload-Metadata':'filename '+enc('studio.mp4')+',organizationId '+enc(ORG)}
    with urllib.request.urlopen(urllib.request.Request('https://uploads.buffer.com/uploads',data,headers),timeout=90) as r:
        asset=json.load(r)
    if asset.get('type')!='video' or asset.get('status')!='ready' or not asset.get('id'):
        raise Invalid('O Buffer não confirmou o processamento do MP4. Confira o formato.')
    return asset['id']

def schedule(value):
    try:
        local=datetime.strptime(value,'%Y-%m-%dT%H:%M')
    except (ValueError,TypeError):
        raise Invalid('Informe a data e hora de Lisboa.')
    zone=ZoneInfo('Europe/Lisbon')
    aware=local.replace(tzinfo=zone)
    if aware.utcoffset()!=aware.replace(fold=1).utcoffset():
        raise Invalid('Horário ambíguo ou inexistente na mudança de hora em Lisboa.')
    utc=aware.astimezone(timezone.utc)
    if utc.timestamp()<=time.time()+60:raise Invalid('Escolha um horário com mais de um minuto de antecedência.')
    return utc.strftime('%Y-%m-%dT%H:%M:%SZ')

def inputs(body,asset):
    targets=body.get('targets')
    mode=body.get('mode')
    if not isinstance(targets,list) or not 1<=len(targets)<=2 or any(s not in ('instagram','tiktok') for s in targets) or len(set(targets))!=len(targets):
        raise Invalid('Selecione as redes do projeto.')
    if mode not in ('now','later'):raise Invalid('Escolha publicar agora ou agendar.')
    text=body.get('caption','').strip()
    title=body.get('title','').strip()
    if not 1<=len(text)<=2200:raise Invalid('Confira a legenda.')
    if 'youtube' in targets and (not 1<=len(title)<=100 or '<' in title or '>' in title or type(body.get('kids')) is not bool):
        raise Invalid('Confira o título e o público do YouTube.')
    ai=body.get('ai') is True
    meta={'youtube':dict(type='short',categoryId='22',title=title,privacy='public',madeForKids=body.get('kids'),isAiGenerated=ai),
          'instagram':dict(type='reel',shouldShareToFeed=True,isAiGenerated=ai),
          'tiktok':dict(isAiGenerated=ai)}
    common=dict(text=text,schedulingType='automatic',mode='customScheduled' if mode=='later' else 'shareNow',
                assets=[dict(video=dict(id=asset))],saveToDraft=False,needsApproval=False)
    if mode=='later':common['dueAt']=schedule(body.get('when'))
    return {s:dict(common,channelId=CHANNELS[s],metadata={s:meta[s]}) for s in targets}

MUTATION="""mutation Studio($post:CreatePostInput!,$test:Boolean!){
 createPost(input:$post) @skip(if:$test){
 __typename ... on PostActionSuccess{post{id status dueAt}} ... on MutationError{message}
 }}"""
guard=threading.Lock()
history={}

def submit(key,body,asset,digest):
    test=body['op']=='validate'
    if not test and (body['op']!='send' or body.get('approved') is not True):
        raise Invalid('Confirme o envio antes de continuar.')
    jobs=inputs(body,asset)
    active=channels(key)
    if any(not active.get(s,{}).get('active') for s in jobs):
        raise Invalid('Uma das redes está desconectada. Atualize as contas.')
    results={}
    for service,post in jobs.items():
        identity=(digest,service)
        if not test:
            with guard:
                now=time.time()
                for k in list(history):
                    if history[k]<now:del history[k]
                if identity in history:
                    results[service]={'error':'Envio recente deste vídeo. Confira o histórico antes de repetir.'}
                    continue
                history[identity]=now+86400
        try:
            data=query(key,MUTATION,dict(post=post,test=test))
            if test:
                if data!={}:raise ValueError()
                results[service]={'status':'validated'}
                continue
            result=data['createPost']
            if result.get('post',{}).get('id'):
                results[service]=result['post']
            elif result.get('message'):
                with guard:history.pop(identity,None)
                results[service]={'error':str(result['message'])[:400].replace(key,'***')}
            else:raise ValueError()
        except (OSError,ValueError,KeyError,AttributeError,TypeError):
            results[service]={'error':'Falha ao validar a solicitação.' if test else 'Sem confirmação. Confira a rede antes de reenviar.'}
    return results

def hosted(base, root, origin):
    if not origin.startswith('https://'):
        raise ValueError('PUBLIC_ORIGIN precisa de HTTPS')
    key=os.environ.get('BUFFER_API_KEY','').strip()
    password=os.environ.get('STUDIO_ACCESS_CODE','').strip().encode()
    cookie='__Host-luz'
    lifetime=7*86400

    def sign(value):
        return hmac.digest(password,('studio-session:'+value).encode(),'sha256').hex()

    class Hosted(base):
        def send_header(self, keyword, value):
            if keyword.lower()=='content-security-policy':
                value+="; media-src 'self' blob:; base-uri 'none'; form-action 'self'"
            super().send_header(keyword,value)

        def end_headers(self):
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Referrer-Policy','no-referrer')
            if hasattr(self,'session'):
                age=lifetime if self.session else 0
                self.send_header('Set-Cookie',f'{cookie}={self.session}; Path=/; Max-Age={age}; Secure; HttpOnly; SameSite=Strict')
            super().end_headers()

        def do_GET(self):
            if self.headers.get('Host')!=urlsplit(origin).netloc:
                return self.send_error(403)
            path=self.path.partition('?')[0]
            if path=='/privacy':
                return self.reply((root/'privacy.html').read_bytes(),'text/html; charset=utf-8')
            if path=='/':
                html=(root/'index.html').read_text(encoding='utf-8-sig')
                html=html.replace('Studio local','Studio online').replace('Dados neste computador','Planos neste navegador').replace('/social.js','/cloud.js')
                return self.reply(html.encode(),'text/html; charset=utf-8')
            if path=='/font.css':return self.reply(b'','text/css')
            if path=='/cloud.js':return self.reply((root/'cloud.js').read_bytes(),'text/javascript; charset=utf-8')
            if path=='/data':
                return self.reply(dict(today=datetime.now(ZoneInfo('Europe/Lisbon')).date().isoformat(),
                                       plans=[], clips=[], warnings=[], messages={}))
            if path=='/app.js':
                js=(root/'app.js').read_text(encoding='utf-8-sig')
                js=js.replace("fetch('/data'", "studioFetch('/data'").replace("fetch('/plan'", "studioFetch('/plan'")
                return self.reply(js.encode(),'text/javascript; charset=utf-8')
            if path=='/style.css':return super().do_GET()
            self.send_error(404)

        def authenticated(self):
            try:
                token=SimpleCookie(self.headers.get('Cookie',''))[cookie].value
                value,signature=token.rsplit('.',1)
                return hmac.compare_digest(sign(value),signature) and int(value.split('.')[0])>time.time()
            except (KeyError,ValueError,TypeError,CookieError):
                return False

        def direct_video(self):
            if (self.headers.get('Origin')!=origin or self.headers.get('Host')!=urlsplit(origin).netloc or
                self.headers.get_content_type()!='application/octet-stream' or len(password)<24 or not self.authenticated()):
                return self.reply('Entre novamente no Studio.',code=401)
            try:
                n=int(self.headers.get('Content-Length',0))
                if not 12<n<=104857600+32768:raise Invalid('Use MP4 de até 100 MB.')
                line=self.rfile.readline(min(n,32768))
                if not line.endswith(b'\n'):raise Invalid('Dados incompletos.')
                data=self.rfile.read(n-len(line))
                if len(data)!=n-len(line):raise Invalid('Envio incompleto.')
                return self.reply(youtube_send(json.loads(line),data))
            except (Invalid,youtube.Problem) as exc:return self.reply(str(exc),code=400)
            except (ValueError,TypeError,KeyError,AttributeError,OSError):
                return self.reply('Sem confirmação. Confira o canal antes de repetir.',code=502)

        def receive_video(self):
            if (self.headers.get('Origin')!=origin or self.headers.get('Host')!=urlsplit(origin).netloc or
                self.headers.get_content_type()!='video/mp4' or len(password)<24 or not key or not self.authenticated()):
                return self.reply('Entre novamente no Studio.',code=401)
            try:
                n=int(self.headers.get('Content-Length',0))
                if not 12<=n<=100*1024*1024:raise Invalid('Use MP4 de até 100 MB.')
                data=self.rfile.read(n)
                if len(data)!=n or data[4:8]!=b'ftyp':raise Invalid('MP4 incompleto ou inválido.')
                digest=hashlib.sha256(data).hexdigest()
                asset=upload(key,data)
                ticket=asset+':'+digest+':'+str(int(time.time())+3600)
                return self.reply({'video':ticket+':'+sign(ticket)})
            except Invalid as exc:return self.reply(str(exc),code=400)
            except (OSError,ValueError,TypeError,KeyError,AttributeError):
                return self.reply('Falha ao transferir o vídeo. Nenhuma publicação criada.',code=502)

        def do_POST(self):
            if self.path=='/youtube-upload':return self.direct_video()
            if self.path=='/upload':return self.receive_video()
            try:
                n=int(self.headers.get('Content-Length',0))
                if not 0<n<=32768:raise ValueError()
                raw=self.rfile.read(n)
                if (self.path!='/network' or self.headers.get('Origin')!=origin or
                    self.headers.get('Host')!=urlsplit(origin).netloc or
                    self.headers.get_content_type()!='application/json'):
                    return self.send_error(403)
                body=json.loads(raw)
                op=body['op']
            except (ValueError,TypeError,KeyError):
                return self.reply('Pedido inválido.',code=400)
            if op=='logout':
                self.session=''
                return self.reply({})
            if len(password)<24:
                return self.reply('Configuração pendente no Render.',code=503)
            if op=='login':
                if not hmac.compare_digest(str(body.get('code','')).strip().encode(),password):
                    return self.reply('Código de acesso incorreto.',code=401)
                value=str(int(time.time())+lifetime)+'.'+secrets.token_urlsafe(24)
                self.session=value+'.'+sign(value)
                return self.reply({})
            if not self.authenticated():
                return self.reply('Entre para consultar as contas.',code=401)
            try:
                if op=='status':return self.reply(network_status(key))
                if op=='checkYouTube':
                    meta=youtube_metadata(body)
                    google_account()
                    return self.reply(dict(status='checked',dueAt=meta['status'].get('publishAt')))
                if op=='posts' and body.get('service')=='youtube':return self.reply(youtube_feed())
                if not key:raise Invalid('Buffer indisponível.')
                if op=='posts' and body.get('service')=='legacy':
                    return self.reply(posts(key,'youtube'))
                if op=='scheduleDraft':return self.reply(schedule_draft(key,body))
                if op in ('validate','send'):
                    ticket,signature=body.get('video','').rsplit(':',1)
                    if not hmac.compare_digest(sign(ticket),signature):raise Invalid('Vídeo inválido.')
                    asset,digest,deadline=ticket.split(':')
                    if int(deadline)<=time.time():raise Invalid('O envio expirou. Selecione novamente o vídeo.')
                    return self.reply(submit(key,body,asset,digest))
                service=body.get('service')
                if op=='posts' and isinstance(service,str) and service in CHANNELS:
                    return self.reply(posts(key,service))
                return self.reply('Operação inválida.',code=400)
            except (Invalid,youtube.Problem) as exc:return self.reply(str(exc),code=400)
            except urllib.error.HTTPError as error:
                return self.reply(f'Buffer retornou {error.code}. Verifique o acesso e os limites.',code=502)
            except (OSError,ValueError,KeyError,TypeError,AttributeError):
                return self.reply('Não foi possível consultar o Buffer. Tente novamente.',code=502)
    return Hosted


