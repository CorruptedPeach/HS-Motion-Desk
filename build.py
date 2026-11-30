"""src/ 의 조각을 합쳐 index.html(단일 파일 도구)과 version.json 을 만든다.  실행: python build.py
GitHub Actions 에서는 실행 번호(GITHUB_RUN_NUMBER)를 빌드 번호로 쓴다 — 내려받은 사본이 새 판을 알아보는 기준.
"""
import json, os, pathlib, re, sys, datetime

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / 'src'
read = lambda n: (SRC / n).read_text(encoding='utf-8')

version = (ROOT / 'VERSION').read_text(encoding='utf-8').strip()
site = (ROOT / 'SITE_URL').read_text(encoding='utf-8').strip().rstrip('/') + '/'
build = int(os.environ.get('GITHUB_RUN_NUMBER', '0'))
stamp = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).strftime('%Y-%m-%d %H:%M')
parts = {
    'PLAYER_CSS': read('player.css'),
    'PLAYER_JS': read('player.js'),
    'PROMPT': read('prompt.txt'),
    'DESIGN_PROMPT': read('design_prompt.txt'),
    'EXTRACT_JS': read('extract.js'),
    'DESIGN_JS': read('design.js'),
    'AI_JS': read('ai.js'),
    'APP_JS': read('app.js'),
    'VERSION': version,
    'BUILD': str(build),
    'SITE_URL': site,
}
for k, v in parts.items():
    if re.search(r'</script', v, re.I):
        sys.exit(f'오류: {k} 에 </script 가 있습니다')
html = read('tool.html')
for k, v in parts.items():
    html = html.replace('@' + k + '@', v)
left = re.findall(r'@[A-Z_]+@', html)
if left:
    sys.exit(f'오류: 채우지 못한 자리 {left}')
(ROOT / 'index.html').write_text(html, encoding='utf-8')
# 설치형 앱(desktop/)에도 같은 화면·버전·주소를 넣는다
desk = ROOT / 'desktop'
if desk.exists():
    (desk / 'web').mkdir(exist_ok=True)
    (desk / 'web' / 'index.html').write_text(html, encoding='utf-8')
    (desk / 'site.json').write_text(json.dumps({'site': site}), encoding='utf-8')
    pj = desk / 'package.json'
    pkg = json.loads(pj.read_text(encoding='utf-8'))
    if pkg.get('version') != version:
        pkg['version'] = version
        pj.write_text(json.dumps(pkg, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
(ROOT / 'version.json').write_text(json.dumps({'version': version, 'build': build, 'date': stamp}, ensure_ascii=False), encoding='utf-8')
print(f'index.html v{version} (build {build}) · {len(html.encode("utf-8")):,} bytes')
