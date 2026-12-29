// Node.js 24: node --test tests/block-drop.test.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// 仅为源码中的两个无扩展名导入补上 .ts，无需启动 Orca 或安装测试依赖。
const hooks = registerHooks({
  resolve(id, context, next) {
    return next(['./folder-tree-core', './folder-tree-persistence'].includes(id) ? id + '.ts' : id, context);
  }
});
globalThis.window = {};
globalThis.document = { addEventListener() {}, querySelectorAll: () => [] };
const { FolderTreeCore } = await import('../src/folder-tree-core.ts');
await import('../src/folder-tree-renderer.ts');
hooks.deregister();

async function setup(t) {
  t.mock.method(console, 'log', () => {});
  let data;
  globalThis.orca = window.orca = {
    plugins: {
      getData: async () => data,
      setData: async (_plugin, _key, value) => { data = value; }
    },
    invokeBackend: async (_method, id) => ({ id, text: id }),
    notify() {}
  };
  const core = new FolderTreeCore();
  await core.initialize();
  const renderer = new window.FolderTreeRenderer(core);
  const book = await core.createItem('笔记本', 'notebook');
  const doc = await core.createDocument('文档', '10', null);
  const folder = await core.createItem('文件夹', 'folder');
  const child = await core.createDocument('子文档', '20', folder.id);
  await core.createItem('子文件夹', 'folder', null, folder.id);

  async function drop(target, intent, blocks) {
    const dataTransfer = Array.isArray(blocks)
      ? { types: ['orca/test'], getData: type => type === 'orca/test' ? JSON.stringify({ blocks }) : '' }
      : { types: ['text/plain'], getData: () => blocks };
    await renderer.handleDrop({ dataTransfer }, target.id, target.type, intent);
  }
  // 直接检查持久化内容，避免初始化自动去重掩盖重复导入。
  const names = parent => JSON.parse(data).items
    .filter(item => item.parentId === (parent?.id ?? null))
    .sort((a, b) => a.order - b.order)
    .map(item => item.name);
  return { core, book, doc, folder, child, drop, names };
}

test('根文档上方插入多个块，已存在的块保持原位', async t => {
  const { doc, drop, names } = await setup(t);
  await drop(doc, 'before', [30, 10, 40, 30]);
  assert.deepEqual(names(), ['笔记本', '30', '40', '文档', '文件夹']);
});

test('根文档下方按拖入顺序插入，文件夹上沿也是同级落点', async t => {
  const { doc, folder, drop, names } = await setup(t);
  await drop(doc, 'after', [30, 40]);
  assert.deepEqual(names(), ['笔记本', '文档', '30', '40', '文件夹']);
  await drop(folder, 'before', [50]);
  assert.deepEqual(names(), ['笔记本', '文档', '30', '40', '50', '文件夹']);
  assert.deepEqual(names(folder), ['子文档', '子文件夹']);
});

test('子文档下沿按同级插入，中间仍可嵌入到文档', async t => {
  const { folder, child, drop, names } = await setup(t);
  await drop(child, 'after', [30, 40]);
  assert.deepEqual(names(folder), ['子文档', '30', '40', '子文件夹']);
  await drop(child, undefined, [50]);
  assert.deepEqual(names(child), ['50']);
});

test('目标文档未能转成文件夹时，停止导入子文档', async t => {
  const { core, doc, drop, names } = await setup(t);
  t.mock.method(core, 'ensureFolder', async () => false);
  await drop(doc, undefined, [30]);
  assert.deepEqual(names(doc), []);
});

test('笔记本上沿在内部置顶，重复块不移位', async t => {
  const { book, drop, names } = await setup(t);
  await drop(book, undefined, [10, 20]);
  await drop(book, 'before', [30, 20, 40]);
  assert.deepEqual(names(book), ['30', '40', '10', '20']);
});

test('树内项目从上向下拖时，移除原位置后再计算插入点', async t => {
  const { doc, folder, drop, names } = await setup(t);
  await drop(folder, 'before', doc.id);
  assert.deepEqual(names(), ['笔记本', '文档', '文件夹']);
  await drop(folder, 'after', doc.id);
  assert.deepEqual(names(), ['笔记本', '文件夹', '文档']);
});
