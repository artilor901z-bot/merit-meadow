"""把 src/ 下的 ES 模块打包成单个 HTML（dist/index.html），可直接双击打开。
每个模块包进各自的函数作用域，导入改写成解构，避免顶层变量重名。
用法：python build.py
"""
import re
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / 'src'
ORDER = ['i18n', 'core', 'perf', 'world', 'fx', 'grass', 'muyu', 'animals', 'items', 'life', 'audio', 'post', 'game', 'p2p', 'net', 'figure', 'figdefs', 'main']

IMPORT_LOCAL = re.compile(r"import\s*\{([^}]*)\}\s*from\s*'\./(\w+)\.js';", re.S)
IMPORT_EXT = re.compile(r"^import\s+.*?from\s+'(three[^']*)';\s*$", re.M)
EXPORT_DECL = re.compile(r"^export\s+(async\s+function|function|const|let|class)\s+(\w+)", re.M)


def convert(name, code, ext_imports):
    for m in IMPORT_EXT.finditer(code):
        ext_imports.setdefault(m.group(0).strip(), None)
    code = IMPORT_EXT.sub('', code)

    def local(m):
        parts = [p.strip() for p in m.group(1).replace('\n', ' ').split(',') if p.strip()]
        binds = [p.replace(' as ', ': ') for p in parts]
        return f"const {{ {', '.join(binds)} }} = __m.{m.group(2)};"

    code = IMPORT_LOCAL.sub(local, code)
    exports = [m.group(2) for m in EXPORT_DECL.finditer(code)]
    code = EXPORT_DECL.sub(lambda m: f"{m.group(1)} {m.group(2)}", code)
    assert 'export ' not in re.sub(r"//.*", '', code), f'unhandled export in {name}'
    ret = f"return {{ {', '.join(exports)} }};" if exports else ''
    return f"// ---- {name}.js ----\n__m.{name} = (() => {{\n{code}\n{ret}\n}})();\n"


def main():
    ext = {}
    bodies = [convert(n, (SRC / f'{n}.js').read_text(encoding='utf-8'), ext) for n in ORDER]
    script = '\n'.join(ext.keys()) + '\nconst __m = {};\n' + '\n'.join(bodies)
    html = (ROOT / 'index.html').read_text(encoding='utf-8')
    html = html.replace('<script type="module" src="./src/main.js"></script>', '<script type="module">\n' + script + '\n</script>')
    out = ROOT / 'dist' / 'index.html'
    out.parent.mkdir(exist_ok=True)
    out.write_text(html, encoding='utf-8')
    print(f'wrote {out} ({out.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
