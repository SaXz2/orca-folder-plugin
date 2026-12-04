# -*- coding: utf-8 -*-
"""
修复：dragstart / drop 事件里 e.target 不是 Element（文本节点、Document）时
调用 .closest() 抛 "Uncaught TypeError: t.closest is not a function"。

幂等：重复运行不会重复插入。
"""
import io
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

HELPER = '''/**
 * 把事件 target 归一化成 Element。
 * 拖拽文本选区时 dragstart 的 target 可能是 Text 节点（没有 closest 方法），
 * 拖整篇文档时还可能是 Document，直接调用 closest 会抛 TypeError。
 */
function resolveEventElement(target: EventTarget | null | undefined): Element | null {
  if (!target) return null;
  const node = target as Node;
  const nodeType = (node as any).nodeType;

  if (nodeType === 1) return node as Element;

  // 文本节点 / 文档片段：取父元素
  if (nodeType === 3 || nodeType === 11) {
    const parent = (node as any).parentElement;
    return parent && parent.nodeType === 1 ? parent : null;
  }

  // Document：退回到 body
  if (nodeType === 9) {
    return (node as Document).body ?? null;
  }

  return null;
}

'''

TARGET_OLD = "const target = e.target as HTMLElement;"
TARGET_NEW = ("const target = resolveEventElement(e.target); "
              "// e.target 可能是 Text 节点或 Document\n"
              "      if (!target) return;")

DROP_OLD = "const dropTargetEl = (e.target as HTMLElement)?.closest('.folder-tree-item') as HTMLElement | null;"
DROP_NEW = "const dropTargetEl = resolveEventElement(e.target)?.closest('.folder-tree-item') as HTMLElement | null;"


def patch(path, patches):
    with io.open(path, "r", encoding="utf-8", newline="") as f:
        raw = f.read()
    crlf = "\r\n" in raw
    text = raw.replace("\r\n", "\n")
    original = text
    applied = []
    for old, new, expect in patches:
        cnt = text.count(old)
        if cnt == 0:
            applied.append("skip(0) %s" % old[:48])
            continue
        text = text.replace(old, new)
        applied.append("ok(%d) %s" % (cnt, old[:48]))
    if text == original:
        print("no change: %s" % path)
        return False
    if crlf:
        text = text.replace("\n", "\r\n")
    with io.open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    print("patched: %s (crlf=%s)" % (path, crlf))
    for a in applied:
        print("  " + a)
    return True


def main():
    renderer = os.path.join(ROOT, "src", "folder-tree-renderer.ts")
    with io.open(renderer, "r", encoding="utf-8", newline="") as f:
        head = f.read()
    anchor = "\nclass FolderTreeRenderer {"
    if "function resolveEventElement" not in head:
        head = head.replace(anchor, "\n" + HELPER + "class FolderTreeRenderer {", 1)
        with io.open(renderer, "w", encoding="utf-8", newline="") as f:
            f.write(head)
        print("helper inserted")

    patch(renderer, [
        (TARGET_OLD, TARGET_NEW, 2),
        (DROP_OLD, DROP_NEW, 1),
    ])

    container = os.path.join(ROOT, "src", "folder-tree-container.js")
    patch(container, [
        ("if (e.target.classList.contains('plugin-folder-tree-tab-option')) {",
         "if (e.target instanceof Element && e.target.classList.contains('plugin-folder-tree-tab-option')) {",
         1),
    ])


if __name__ == "__main__":
    main()
