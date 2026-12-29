"""Hosted Studio. Never use desktop secrets or a shared database."""
import json, re, urllib.request, urllib.error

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
    class Hosted(base):
        def end_headers(self):
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Referrer-Policy','no-referrer')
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

        def do_POST(self):
            self.send_error(403)
    return Hosted
