import os,re,sys,glob
ICON_DIR=os.path.join(os.path.dirname(os.path.abspath(__file__)),'icons')
_cache={}
def _raw(name):
    if name not in _cache:
        p=os.path.join(ICON_DIR,name+'.svg')
        s=open(p,encoding='utf-8').read()
        _cache[name]=s[s.index('>')+1:s.rindex('</svg>')].strip()
    return _cache[name]
def icon(name,size=20,sw=1.8):
    return (f'<svg viewBox="0 0 24 24" width="{size}" height="{size}" fill="none" stroke="currentColor" '
            f'stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{_raw(name)}</svg>')
def build(path,out=None,sheet=None):
    h=open(path,encoding='utf-8').read()
    h=re.sub(r'\{\{icon:([a-z0-9\-]+)[ ]?([0-9.]*)\}\}',lambda m:icon(m.group(1),int(float(m.group(2))) if m.group(2) else 20),h)
    if out is None:
        out=path.replace('.src.html','.html')
    open(out,'w',encoding='utf-8').write(h)
    return out
if __name__=='__main__':
    print(build(sys.argv[1], sys.argv[2] if len(sys.argv)>2 else None))

def frames(path,out_prefix,body_extra):
    """Write single-screen frames: hide all units except index N."""
    base=open(path,encoding='utf-8').read()
    outs=[]
    for i in range(1,4):
        css=f"<style>body{{padding:0!important;background:#e9e1e5!important}} .stage{{padding:0!important;gap:0!important}} .unit{{display:none!important}} .unit:nth-child({i}){{display:block!important;margin:0!important}} .unit-label{{display:none!important}} .stage{{justify-content:flex-start!important}}</style>"
        h=base.replace('</head>',css+'</head>')
        p=f'{out_prefix}{i}.html'
        open(p,'w',encoding='utf-8').write(h)
        outs.append(p)
    return outs
