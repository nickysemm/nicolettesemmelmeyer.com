"""Dependency-free static-site checks, deploy packaging, live smoke checks and restore check."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit, unquote
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from xml.etree import ElementTree
import argparse, hashlib, json, re, shutil, tempfile, zipfile

ROOT=Path(__file__).resolve().parent
PAGES=['index.html','about.html','services.html','portfolio.html','contact.html','privacy.html','terms.html','404.html','client-login.html']
PUBLIC_FILES=PAGES+['robots.txt','sitemap.xml','_headers','analytics.js','site-config.js','contact.js','checkout.js','site-foundation.css','portal.css','portal.js','portal-config.js','portal-supabase-2.119.0.js','portal-supabase-LICENSE.txt']
class Page(HTMLParser):
    def __init__(self,text):
        super().__init__(convert_charrefs=True);self.tags=[];self.current=None;self.json=[];self.headings=0;self.feed(text)
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs);self.tags.append((tag,attrs))
        if tag=='h1':self.headings+=1
        if tag=='script' and attrs.get('type')=='application/ld+json':self.current=''
    def handle_data(self,data):
        if self.current is not None:self.current+=data
    def handle_endtag(self,tag):
        if tag=='script' and self.current is not None:self.json.append(json.loads(self.current));self.current=None

def require(condition,message):
    if not condition:raise SystemExit(message)
def check(root=ROOT):
    for name in PUBLIC_FILES:require((root/name).is_file(),'Missing '+name)
    for name in PAGES:
        text=(root/name).read_text(encoding='utf-8');doc=Page(text)
        require(doc.headings==1,name+': expected exactly one h1')
        require(any(t=='main' and a.get('id')=='main-content' for t,a in doc.tags),name+': missing main landmark')
        require(any(t=='link' and a.get('rel')=='canonical' for t,a in doc.tags),name+': missing canonical')
        require(any(t=='meta' and a.get('property')=='og:image' for t,a in doc.tags),name+': missing social image')
        for tag,attrs in doc.tags:
            if tag=='img':require('alt' in attrs and 'width' in attrs and 'height' in attrs,name+': image missing alt/dimensions')
            for attr in ['src','href']:
                value=attrs.get(attr,'');url=urlsplit(value)
                require('\\' not in value,name+': URL must use forward slashes')
                if not value or url.scheme or url.netloc or value.startswith('#'):continue
                target=root/unquote(url.path.lstrip('/'))
                if url.path=='/':target=root/'index.html'
                if not target.suffix and not target.exists():target=target.with_suffix('.html')
                require(target.exists(),name+': broken local path '+value)
        if name=='client-login.html':
            require('/analytics.js' not in text,name+': private area must not load analytics')
            continue
        require('src="/analytics.js"' in text and 'src="/site-config.js"' in text,name+': analytics loader missing')
        require(any(t=='button' and 'data-privacy-choices' in a for t,a in doc.tags),name+': privacy settings unavailable')
    index=(root/'index.html').read_text(encoding='utf-8');doc=Page(index)
    testimonials=[a for t,a in doc.tags if t=='section' and a.get('class')=='testimonial-section']
    require(len(testimonials)==1 and 'hidden' not in testimonials[0],'Approved testimonials must be visible')
    require('Danielle Rosemeyer' in index and 'Skincare by Adele' in index,'Both approved client quotes are required')
    require('Approval pending' not in index,'Draft labels must not appear in production')
    require('January 31, 2027' in (root/'services.html').read_text(encoding='utf-8'),'Intro pricing deadline missing')
    config=(root/'site-config.js').read_text(encoding='utf-8')
    require(re.search(r'analyticsId:\s*"G-[A-Z0-9]+"',config),'A real GA4 measurement ID is required')
    ElementTree.parse(root/'sitemap.xml')
    # Scan source text for common private-key and token formats; never print a matching value.
    patterns=[r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'gh[pousr]_[A-Za-z0-9]{36,}',r'github_pat_[A-Za-z0-9_]{50,}',r'AKIA[0-9A-Z]{16}',r'(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}']
    for path in root.rglob('*'):
        if not path.is_file() or any(p in ['.git','dist','node_modules'] for p in path.relative_to(root).parts):continue
        if path.suffix not in ['.html','.js','.mjs','.css','.py','.md','.yml','.toml','.json']:continue
        text=path.read_text(encoding='utf-8',errors='ignore')
        require(not any(re.search(p,text) for p in patterns),'Possible secret detected in '+str(path.relative_to(root))+'; inspect locally before publishing')
    print('PASS: local links, page metadata, visible approved testimonials, configured GA4, JSON-LD, sitemap, and current-source secret scan.')

def build(preview=False):
    check();target=ROOT/'dist';target.mkdir(exist_ok=True)
    # The ignored build directory contains only generated public output.
    for child in target.iterdir():
        require(child.resolve().is_relative_to(target.resolve()),'Unsafe build path')
        if child.is_dir():shutil.rmtree(child)
        else:child.unlink()
    for name in PUBLIC_FILES:
        (target/name).parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(ROOT/name,target/name)
    for directory in ['styles','images']:shutil.copytree(ROOT/directory,target/directory)
    if preview:
        for path in target.glob('*.html'):
            text=path.read_text(encoding='utf-8').replace('</head>','<meta name="robots" content="noindex, nofollow"></head>')
            path.write_text(text,encoding='utf-8')
        (target/'site-config.js').write_text('window.NS_SITE = Object.freeze({ analyticsId: "" });\n',encoding='utf-8')
        (target/'portal-config.js').write_text('window.NS_PORTAL = null;\n',encoding='utf-8')
        with (target/'_headers').open('a',encoding='utf-8') as stream:stream.write('\n/*\n  X-Robots-Tag: noindex, nofollow\n')
    print('Built public output at dist/. Analytics is '+('disabled in this preview.' if preview else 'consent-gated in production.'))

def restore_check():
    require((ROOT/'dist/index.html').exists(),'Build the site before checking restoration')
    files=sorted(p for p in (ROOT/'dist').rglob('*') if p.is_file())
    with tempfile.TemporaryDirectory(prefix='ns-creative-restore-') as temporary:
        target=Path(temporary);archive=target/'backup.zip'
        with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as backup:
            for path in files:backup.write(path,path.relative_to(ROOT/'dist'))
        restored=target/'restored'
        with zipfile.ZipFile(archive) as backup:backup.extractall(restored)
        for path in files:require(hashlib.sha256(path.read_bytes()).digest()==hashlib.sha256((restored/path.relative_to(ROOT/'dist')).read_bytes()).digest(),'Restored file differs')
    print('PASS: built-site backup restored and every file hash matched. Supabase project data and private files need separate backups.')

def smoke(base):
    base=base.rstrip('/')
    for name in ['','services','portfolio','contact','privacy','robots.txt','sitemap.xml']:
        response=urlopen(Request(base+'/'+name,headers={'User-Agent':'NSCreativeSmoke/1.0'}),timeout=20)
        require(response.status==200,'Unexpected status for '+name)
        text=response.read().decode('utf-8')
        if name=='':
            doc=Page(text);sections=[a for t,a in doc.tags if t=='section' and a.get('class')=='testimonial-section']
            require(sections and 'hidden' not in sections[0],'Live testimonials are missing or hidden')
            require('G-K8C2Q0FCG1' in urlopen(base+'/site-config.js',timeout=20).read().decode(),'Live GA4 configuration missing')
        print('PASS: live route /'+name)
    try:urlopen(base+'/ns-creative-missing-page-check',timeout=20)
    except HTTPError as error:require(error.code==404,'Missing route should return 404')
    else:raise SystemExit('Missing route incorrectly returned success')
    print('PASS: missing route returns HTTP 404. No contact message was sent.')

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('command',choices=['check','build','restore','smoke']);parser.add_argument('--preview',action='store_true');parser.add_argument('--url',default='https://nicolettesemmelmeyer.com');args=parser.parse_args()
    if args.command=='check':check()
    elif args.command=='build':build(args.preview)
    elif args.command=='restore':restore_check()
    else:smoke(args.url)
