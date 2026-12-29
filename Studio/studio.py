from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import json,sqlite3,datetime as dt,hashlib,subprocess,re,sys,webbrowser,threading,os

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import youtube
import networks
ROOT=HERE.parent
DB=HERE/'studio.sqlite'
PORT=int(os.environ.get('PORT','8766'))
URL=f'http://127.0.0.1:{PORT}'
PUBLIC_ORIGIN=os.environ.get('PUBLIC_ORIGIN','').rstrip('/')
PERIODS=['Bom Dia','Boa Tarde','Boa Noite']
FOLDERS=['Pendentes de Aprovacao','Aprovados','Publicados']
CACHE=HERE/'capas'
CACHE.mkdir(exist_ok=True)
MEDIA={}
LOCK=threading.Lock()
FF=next((ROOT/'Automacao/runtime').rglob('ffmpeg*.exe'),None)

def database():
    con=sqlite3.connect(DB)
    con.row_factory=sqlite3.Row
    con.execute('CREATE TABLE IF NOT EXISTS plans(day TEXT, period INTEGER, hour TEXT, caption TEXT, clip TEXT, PRIMARY KEY(day,period), UNIQUE(day,hour))')
    return con

def scan():
    clips=[]
    messages={}
    warnings=[]
    for f in (ROOT/'Calendario Editorial').glob('????-??-??.json'):
        try:
            content=json.loads(f.read_text('utf-8-sig'))
            for i,p in enumerate(PERIODS):
                if p in content:
                    messages[f.stem+str(i)]=' '.join(content[p])
        except (ValueError,TypeError,OSError):
            warnings.append(f.name)
    files={}
    for i,p in enumerate(PERIODS):
        for state,folder in enumerate(FOLDERS):
            for f in (ROOT/p/folder).rglob('*.mp4'):
                if not f.resolve().is_relative_to((ROOT/p/folder).resolve()): continue
                try:
                    date=dt.datetime.strptime(f.stem[:10],'%Y-%m-%d' if f.stem[4:5]=='-' else '%d-%m-%Y').date().isoformat()
                    stat=f.stat()
                except (ValueError,OSError):
                    warnings.append(f.name)
                    continue
                name=str(f.relative_to(ROOT))
                uid=hashlib.sha256((name+str(stat.st_mtime_ns)).encode()).hexdigest()[:24]
                files[uid]=f
                clips.append(dict(id=uid,day=date,period=i,state=state,name=name,size=stat.st_size,modified=stat.st_mtime))
    MEDIA.clear()
    MEDIA.update(files)
    with database() as db:
        plans=[dict(row) for row in db.execute('SELECT * FROM plans')]
    return dict(clips=sorted(clips,key=lambda c:(c['day'],-c['period'],c['state'],c['modified']),reverse=True),messages=messages,plans=plans,warnings=warnings,today=dt.date.today().isoformat())

def save(x):
    day=x['day']
    i=x['period']
    if dt.date.fromisoformat(day).isoformat()!=day or type(i)!=int or i not in range(3): raise ValueError()
    with database() as db:
        if x.get('reset'):
            db.execute('DELETE FROM plans WHERE day=? AND period=?',(day,i))
            return
        hour=x['hour']
        if not re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d',hour) or len(x['caption'])>5000: raise ValueError()
        choices=[c for c in scan()['clips'] if c['day']==day and c['period']==i]
        if x['clip'] and x['clip'] not in [c['id'] for c in choices]: raise ValueError()
        db.execute('INSERT INTO plans VALUES(?,?,?,?,?) ON CONFLICT(day,period) DO UPDATE SET hour=excluded.hour,caption=excluded.caption,clip=excluded.clip',(day,i,hour,x['caption'],x['clip']))

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,data,mime='application/json',code=200):
        if not isinstance(data,bytes): data=json.dumps(data).encode()
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'self'; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        if self.path not in ('/plan','/youtube','/network') or self.headers.get('Host')!=URL[7:] or self.headers.get('Origin')!=URL:return self.send_error(403)
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<40000: raise ValueError()
            if self.path=='/network':
                with networks.guard,database() as db:
                    result=networks.run(json.loads(self.rfile.read(n)),scan,ROOT,db)
                return self.reply(result)
            if self.path=='/youtube':
                with youtube.LOCK,database() as db:
                    result=youtube.run(json.loads(self.rfile.read(n)),URL,scan,ROOT,db)
                return self.reply(result)
            with LOCK:
                save(json.loads(self.rfile.read(n)))
                self.reply(scan())
        except youtube.Problem as e:self.reply(str(e),code=400)
        except sqlite3.IntegrityError:self.reply('Já existe um plano nesse horário.',code=409)
        except (ValueError,KeyError,TypeError):self.reply('Confira a data, o horário e a versão escolhida.',code=400)
    def do_GET(self):
        if self.headers.get('Host') not in (URL[7:],PUBLIC_ORIGIN.replace('https://','').replace('http://','')):return self.send_error(403)
        path=self.path.split('?')[0]
        if path=='/callback':
            try:
                with youtube.LOCK:youtube.callback(self.path,URL)
            except youtube.Problem as e:return self.reply(str(e).encode(),'text/plain; charset=utf-8',400)
            self.send_response(303)
            self.send_header('Location','/#redes')
            self.send_header('Referrer-Policy','no-referrer')
            self.end_headers()
            return
        if path=='/social.js':return self.reply((HERE/'social.js').read_bytes(),'text/javascript; charset=utf-8')
        if path=='/data':
            with LOCK:self.reply(scan())
            return
        assets={'/':('index.html','text/html; charset=utf-8'),'/app.js':('app.js','text/javascript'),'/style.css':('style.css','text/css'),'/font.css':('.taste-skill/start/roster/font.css','text/css')}
        if path in assets:
            f,m=assets[path]
            return self.reply((HERE/f).read_bytes(),m)
        uid=path.split('/')[-1]
        f=MEDIA.get(uid)
        if not f or not f.exists():return self.send_error(404)
        if path.startswith('/cover/'):
            if FF is None:return self.send_error(404)
            dest=CACHE/(uid+'-v2.jpg')
            if not dest.exists():
                proc=subprocess.run([str(FF),'-loglevel','error','-ss','3','-i',str(f),'-frames:v','1','-vf','crop=1080:600:0:906,scale=720:400','-q:v','2','-f','mjpeg','pipe:1'],capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW)
                if not proc.stdout:return self.send_error(422)
                dest.write_bytes(proc.stdout)
            return self.reply(dest.read_bytes(),'image/jpeg')
        if path.startswith('/video/'):
            size=f.stat().st_size
            m=re.fullmatch(r'bytes=(\d+)-(\d*)',self.headers.get('Range',''))
            start,end=(int(m[1]),min(int(m[2] or size-1),size-1)) if m else (0,size-1)
            if start>end:return self.send_error(416)
            self.send_response(206 if m else 200)
            self.send_header('Content-Type','video/mp4')
            self.send_header('Accept-Ranges','bytes')
            if m:self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
            self.send_header('Content-Length',str(end-start+1))
            self.end_headers()
            with f.open('rb') as src:
                src.seek(start)
                try:self.wfile.write(src.read(end-start+1))
                except ConnectionError:pass
            return
        self.send_error(404)

if __name__=='__main__':
    ThreadingHTTPServer.allow_reuse_address=False
    if PUBLIC_ORIGIN:
        from cloud import hosted
        ThreadingHTTPServer(('0.0.0.0',PORT),hosted(Handler,HERE,PUBLIC_ORIGIN)).serve_forever()
        sys.exit()
    try:server=ThreadingHTTPServer(('127.0.0.1',PORT),Handler)
    except OSError:
        import urllib.request
        if 'clips' in json.load(urllib.request.urlopen(URL+'/data',timeout=3)):webbrowser.open(URL)
        sys.exit()
    threading.Thread(target=networks.worker,args=(database,ROOT,scan),daemon=True).start()
    if '--quiet' not in sys.argv:webbrowser.open(URL)
    server.serve_forever()
