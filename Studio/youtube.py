"""YouTube Data API. Somente o canal do projeto pode ser vinculado."""
import base64, ctypes as ct, datetime as dt, hashlib, json, os, secrets, sqlite3, threading, time
from pathlib import Path
from urllib import request, parse, error

CHANNEL='UC3ljBqcAx39YJRP-aS94DWA'
API='https://www.googleapis.com/youtube/v3/'
TOKEN='https://oauth2.googleapis.com/token'
DIR=Path(os.environ.get('LOCALAPPDATA', os.environ.get('XDG_CACHE_HOME','/tmp')))/'LuzDeCadaDiaStudio'
FILE=DIR/'youtube.bin'
PENDING={}
LOCK=threading.Lock()

class Problem(Exception): pass

class Blob(ct.Structure):
    _fields_=[('size',ct.c_uint32),('data',ct.c_void_p)]

def crypt(data,protect):
    buf=ct.create_string_buffer(data)
    src=Blob(len(data),ct.addressof(buf))
    out=Blob()
    fn=ct.windll.crypt32.CryptProtectData if protect else ct.windll.crypt32.CryptUnprotectData
    if not fn(ct.byref(src),None,None,None,None,1,ct.byref(out)):
        raise Problem('Não foi possível acessar a proteção do Windows.')
    try:return ct.string_at(out.data,out.size)
    finally:ct.windll.kernel32.LocalFree(ct.c_void_p(out.data))

def store(values):
    DIR.mkdir(exist_ok=True,parents=True)
    temp=FILE.with_suffix('.tmp')
    temp.write_bytes(crypt(json.dumps(values).encode(),True))
    temp.replace(FILE)

def load():
    return json.loads(crypt(FILE.read_bytes(),False)) if FILE.exists() else {}

def call(url,token=None,body=None,mime='application/json'):
    headers={'Content-Type':mime}
    if token:headers['Authorization']='Bearer '+token
    if isinstance(body,dict):body=json.dumps(body).encode()
    try:
        with request.urlopen(request.Request(url,data=body,headers=headers),timeout=90) as r:
            return json.load(r)
    except error.HTTPError as e:
        try:
            problem=json.load(e)['error']
            reason=problem if isinstance(problem,str) else problem['errors'][0]['reason']
        except Exception:reason=str(e.code)
        raise Problem('Google recusou a operação ('+reason+'). Confira as permissões e a cota.')
    except (OSError,ValueError):
        raise Problem('Sem confirmação do Google. Atualize o canal antes de tentar novamente.')

def exchange(client,**fields):
    body=parse.urlencode(dict(client_id=client['id'],client_secret=client['secret'],**fields))
    return call(TOKEN,body=body.encode(),mime='application/x-www-form-urlencoded')

def get(token,resource,**params):
    return call(API+resource+'?'+parse.urlencode(params),token)

def identity(token):
    items=get(token,'channels',mine='true',part='snippet,contentDetails,statistics')['items']
    if not items or items[0]['id']!=CHANNEL:raise Problem('Conta incorreta. Escolha o canal LUZ DE CADA DIA.')
    return items[0]

def authorize(url):
    client=load()
    if not client:raise Problem('Importe o JSON de aplicativo para computador.')
    state=secrets.token_urlsafe(32)
    verifier=secrets.token_urlsafe(48)
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
    PENDING.clear()
    PENDING[state]=(time.time()+600,verifier)
    return 'https://accounts.google.com/o/oauth2/v2/auth?'+parse.urlencode(dict(
        client_id=client['id'],redirect_uri=url+'/callback',response_type='code',
        scope='https://www.googleapis.com/auth/youtube.force-ssl https://www.googleapis.com/auth/youtube.upload',
        access_type='offline',prompt='consent select_account',state=state,
        code_challenge=challenge,code_challenge_method='S256'))

def callback(path,url):
    args=dict(parse.parse_qsl(parse.urlsplit(path).query))
    until,verifier=PENDING.pop(args.get('state',''),(0,''))
    if time.time()>until or not args.get('code'):raise Problem('Autorização cancelada ou expirada.')
    client=load()
    tokens=exchange(client,code=args['code'],code_verifier=verifier,redirect_uri=url+'/callback',grant_type='authorization_code')
    channel=identity(tokens['access_token'])
    client.update(refresh=tokens['refresh_token'],name=channel['snippet']['title'])
    store(client)

def access(client):
    if not client.get('refresh'):raise Problem('Conecte o YouTube primeiro.')
    token=exchange(client,refresh_token=client['refresh'],grant_type='refresh_token')['access_token']
    return token,identity(token)

def page(t,resource,params,x):
    if x.get('cursor'):params['pageToken']=x['cursor']
    return get(t,resource,**params)

def videos(t,ch,x):
    uploads=ch['contentDetails']['relatedPlaylists']['uploads']
    result=page(t,'playlistItems',dict(playlistId=uploads,part='contentDetails',maxResults=50),x)
    ids=','.join(i['contentDetails']['videoId'] for i in result['items'])
    rows=get(t,'videos',part='snippet,status,statistics',id=ids)['items'] if ids else []
    return dict(items=[r for r in rows if r['snippet']['channelId']==CHANNEL],cursor=result.get('nextPageToken'),stats=ch['statistics'])

def upload(t,x,scan,root,db):
    clip=next((c for c in scan()['clips'] if c['id']==x['clip'] and c['state']==1),None)
    if not clip:raise Problem('Escolha um vídeo da pasta Aprovados.')
    title=x['title'].strip()
    if not 0<len(title)<=100 or len(x['caption'].encode())>5000:raise Problem('Confira o título e o tamanho da descrição.')
    status={'privacyStatus':{'schedule':'private','private':'private','public':'public'}[x['mode']]}
    if x['mode']=='schedule':
        date=dt.datetime.fromisoformat(x['when'])
        if not date.tzinfo or date<=dt.datetime.now(dt.timezone.utc):raise Problem('Escolha um horário futuro.')
        status['publishAt']=x['when']
    content=(root/clip['name']).read_bytes()
    key=hashlib.sha256(content).hexdigest()
    try:
        with db:db.execute('INSERT INTO sends VALUES(?,?,?,?)',(key,clip['name'],'Verificar no canal',''))
    except sqlite3.IntegrityError:raise Problem('Já houve uma tentativa com este vídeo. Confira o canal antes de repetir.')
    boundary=secrets.token_hex(18)
    meta=json.dumps(dict(snippet=dict(title=title,description=x['caption']),status=status))
    body=(f'--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{boundary}\r\nContent-Type: video/mp4\r\n\r\n'.encode()+content+f'\r\n--{boundary}--\r\n'.encode())
    result=call('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status',t,body,'multipart/related; boundary='+boundary)
    state=result['status']
    label=state.get('publishAt') or {'private':'Privado','public':'Público','unlisted':'Não listado'}.get(state['privacyStatus'],'Verificar')
    with db:db.execute('UPDATE sends SET result=?,remote=? WHERE hash=?',(label,result['id'],key))
    return dict(label=label)

def run(x,url,scan,root,db):
    db.execute('CREATE TABLE IF NOT EXISTS sends(hash TEXT PRIMARY KEY,filename TEXT,result TEXT,remote TEXT)')
    op=x['op']
    client=load()
    if op=='status':
        return dict(configured=bool(client),name=client.get('name'),history=[dict(r) for r in db.execute('SELECT filename,result,remote FROM sends ORDER BY rowid DESC')])
    if op=='setup':
        settings=x['client']['installed']
        if not settings['client_id'].endswith('.apps.googleusercontent.com') or not settings['client_secret']:raise Problem('Cliente OAuth inválido.')
        PENDING.clear()
        store(dict(id=settings['client_id'],secret=settings['client_secret']))
        return {}
    if op=='disconnect':
        PENDING.clear()
        if client:store(dict(id=client['id'],secret=client['secret']))
        return {}
    if op=='connect':return dict(url=authorize(url))
    t,ch=access(client)
    if op=='list':return videos(t,ch,x)
    if op=='upload':return upload(t,x,scan,root,db)
    if op in ('comments','reply'):
        items=get(t,'videos',id=x['video'],part='snippet')['items']
        if len(items)!=1 or items[0]['snippet']['channelId']!=CHANNEL:raise Problem('Vídeo fora do canal.')
        if op=='comments':
            result=page(t,'commentThreads',dict(videoId=x['video'],part='snippet,replies',textFormat='plainText',maxResults=50),x)
            return dict(items=result['items'],cursor=result.get('nextPageToken'))
        parent=get(t,'comments',part='snippet',id=x['parent'])['items'][0]['snippet']
        if parent.get('videoId')!=x['video'] or not x['text'].strip():raise Problem('Resposta inválida.')
        return call(API+'comments?part=snippet',t,dict(snippet=dict(parentId=x['parent'],textOriginal=x['text'].strip())))
    raise Problem('Operação inválida.')


