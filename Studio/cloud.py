"""Hosted Studio. Never use desktop secrets or a shared database."""
import json, os, urllib.request, urllib.error, hmac, time, secrets
from http.cookies import SimpleCookie, CookieError

from datetime import datetime
from zoneinfo import ZoneInfo
from urllib.parse import urlsplit

ORG = '6b31a095756b15cfa3c32212'
CHANNELS = {
    'youtube': '6b31a1d5ff36e1dda205e2ba',
    'instagram': '6b31a1b0ff36e1dda205e166',
    'tiktok': '6b31a1e8ff36e1dda205e711'
}


def query(key, document):
    req = urllib.request.Request('https://api.buffer.com',
        json.dumps({'query': document}).encode(),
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

        def do_POST(self):
            try:
                n=int(self.headers.get('Content-Length',0))
                if not 0<n<=2048:raise ValueError()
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
            if len(password)<24 or not key:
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
                if op=='status':return self.reply(channels(key))
                service=body.get('service')
                if op=='posts' and isinstance(service,str) and service in CHANNELS:
                    return self.reply(posts(key,service))
                return self.reply('Operação inválida.',code=400)
            except urllib.error.HTTPError as error:
                return self.reply(f'Buffer retornou {error.code}. Verifique o acesso e os limites.',code=502)
            except (OSError,ValueError,KeyError,TypeError,AttributeError):
                return self.reply('Não foi possível consultar o Buffer. Tente novamente.',code=502)
    return Hosted
