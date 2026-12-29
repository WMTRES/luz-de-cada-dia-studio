"""Hosted Studio. Never use desktop secrets or a shared database."""
import json, re, urllib.request, urllib.error
from http.cookies import SimpleCookie
from datetime import datetime
from zoneinfo import ZoneInfo
from urllib.parse import urlsplit

ORG = '6b31a095756b15cfa3c32212'
CHANNELS = {
    'youtube': '6b31a1d5ff36e1dda205e2ba',
    'instagram': '6b31a1b0ff36e1dda205e166',
    'tiktok': '6b31a1e8ff36e1dda205e711'
}
COOKIE = '__Host-studio'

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
    class Hosted(base):
        def end_headers(self):
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Referrer-Policy','no-referrer')
            if hasattr(self,'credential'):
                age=2592000 if self.credential else 0
                self.send_header('Set-Cookie',f'{COOKIE}={self.credential}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age={age}')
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
            if path in ('/app.js','/style.css'):return super().do_GET()
            self.send_error(404)

        def do_POST(self):
            if (self.path!='/network' or self.headers.get('Origin')!=origin or
                self.headers.get('Host')!=urlsplit(origin).netloc or
                self.headers.get_content_type()!='application/json'):
                return self.send_error(403)
            try:
                n=int(self.headers.get('Content-Length',0))
                if not 0<n<4096:return self.send_error(400)
                body=json.loads(self.rfile.read(n))
                op=body['op']
                if op=='logout':
                    self.credential=''
                    return self.reply({})
                jar=SimpleCookie(self.headers.get('Cookie',''))
                key=body['key'].strip() if op=='login' else (jar[COOKIE].value if COOKIE in jar else '')
                if not key:return self.reply({})
                if not re.fullmatch(r'[A-Za-z0-9._~-]{20,512}',key):
                    return self.reply('Confira a chave do Buffer.',code=400)
                if op=='posts':return self.reply(posts(key,body['service']))
                if op not in ('login','status'):return self.send_error(400)
                rows=channels(key)
                if not rows:return self.reply('Nenhum canal do projeto nesta conta.',code=403)
                if op=='login':self.credential=key
                self.reply(rows)
            except urllib.error.HTTPError as error:
                self.reply(f'Buffer retornou {error.code}. Confira a chave e as permissões.',code=502)
            except (OSError,ValueError,TypeError,AttributeError,KeyError):
                self.reply('Falha ao consultar o Buffer. Tente atualizar.',code=502)
    return Hosted
