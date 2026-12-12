import sys, os, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build import build, frames

BASE = 'file:///D:/Code/ai/misaki_mini/prototypes/'
CHROME = r'C:/Program Files/Google/Chrome/Application/chrome.exe'


def url(p):
    return 'file://' + os.path.abspath(p).replace('\\', '/')


def run(src, prefix, h=880, count=3):
    out = src.replace('.src.html', '.html')
    build(src, out)
    pages = frames(out, f'_render/{prefix}', None)
    for i, p in enumerate(pages, 1):
        s = open(p, encoding='utf-8').read().replace('<head>', '<head><base href="' + BASE + '">', 1)
        open(p, 'w', encoding='utf-8').write(s)
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars',
                        '--force-device-scale-factor=2', f'--window-size=392,{h}',
                        f'--screenshot={os.path.abspath(f"_render/{prefix}{i}.png")}', url(p)],
                       capture_output=True)
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars',
                    '--force-device-scale-factor=1', '--window-size=1290,920',
                    f'--screenshot={os.path.abspath(f"_render/{prefix}_all.png")}', url(out)],
                   capture_output=True)
    print('ok', prefix)


if __name__ == '__main__':
    run(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 880)
