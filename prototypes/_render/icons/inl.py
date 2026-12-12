import os,re,sys
d=os.path.dirname(os.path.abspath(__file__))
def icon(name,size=20,sw=1.8):
    p=os.path.join(d,name+'.svg')
    s=open(p,encoding='utf-8').read()
    inner=s[s.index('>')+1:s.rindex('</svg>')]
    inner=re.sub(r'<path\s*/>','',inner)
    return f'<svg viewBox="0 0 24 24" width="{size}" height="{size}" fill="none" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{inner.strip()}</svg>'
if __name__=='__main__':
    print(icon(sys.argv[1], int(sys.argv[2]) if len(sys.argv)>2 else 20))
