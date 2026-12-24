# -*- coding: utf-8 -*-
"""build_bundle.py：把 index.html 里的 14 个首屏核心 JS 按加载顺序合并为
js/app.bundle.js，减少手机端首屏请求数。源文件保留，方便以后开发维护。
用法：python tools/build_bundle.py（在项目任意位置运行均可）"""
import re
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
HTML = ROOT / 'index.html'
OUT = ROOT / 'js' / 'app.bundle.js'

# index.html 当前的严格加载顺序（解析失败时的兜底）
FALLBACK_ORDER = [
    'js/cloud.js', 'js/storage.js', 'js/app.js', 'js/auth-modal.js',
    'js/home.js', 'js/words.js', 'js/srs.js', 'js/speech.js',
    'js/search.js', 'js/translate.js', 'js/portal.js', 'js/review.js',
    'js/study-setup.js', 'js/study.js',
]


def collect_order():
    html = HTML.read_text(encoding='utf-8')
    srcs = re.findall(r'<script src="(js/[^"?]+\.js)(?:\?[^"]*)?"></script>', html)
    # index.html 现只引 app.bundle.js 与单独加载的 sky-theme.js，
    # 二者都不进 bundle；解析不到核心脚本时回退到固定顺序
    order = [s for s in srcs if s not in ('js/app.bundle.js', 'js/sky-theme.js')]
    return order if order else FALLBACK_ORDER


def main():
    order = collect_order()
    parts = ['/* app.bundle.js：由 tools/build_bundle.py 自动生成，请勿手改。\n'
             '   合并顺序（与 index.html 原 <script> 顺序一致）：\n']
    for i, f in enumerate(order, 1):
        parts.append('   %2d. %s\n' % (i, f))
    parts.append('   */\n')
    for f in order:
        src = ROOT / f
        parts.append('\n/* ===== %s ===== */\n' % f)
        parts.append(src.read_text(encoding='utf-8'))
        if not parts[-1].endswith('\n'):
            parts.append('\n')
    OUT.write_text(''.join(parts), encoding='utf-8')
    print('OK: %s (%d files, %d bytes)' % (OUT, len(order), OUT.stat().st_size))


if __name__ == '__main__':
    main()