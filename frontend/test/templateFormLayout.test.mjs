import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement as h, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router-dom/server.js';
import { createServer } from 'vite';

let server;
let TemplateFormPage;

before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  ({ TemplateFormPage } = await server.ssrLoadModule('/src/components/admin/TemplateFormPage/index.tsx'));
});

after(async () => server?.close());

async function renderForm(props, children) {
  const routes = [{
    path: '/',
    element: h(TemplateFormPage, {
      title: '测试表单', formId: 'layout-test', onSubmit() {}, onCancel() {}, ...props
    }, children)
  }];
  const handler = createStaticHandler(routes);
  const context = await handler.query(new Request('http://localhost/'));
  const router = createStaticRouter(handler.dataRoutes, context);
  return renderToStaticMarkup(h(StaticRouterProvider, { router, context, hydrate: false }));
}

test('共享布局按声明顺序渲染调用方字段，整行插槽不增加包装节点', async () => {
  const html = await renderForm({
    layout: { sections: [{ title: '基本信息', fields: ['second', 'first'] }] },
    fields: {
      first: h('div', { 'data-field': 'first' }, '字段一'),
      second: h('div', { className: 'admin-template-form-page__field is-full', 'data-field': 'second' }, '整行插槽')
    }
  });
  assert.match(html, /基本信息/);
  assert.match(html, /class="admin-template-form-page__grid"><div class="admin-template-form-page__field is-full" data-field="second"/);
  assert.ok(html.indexOf('字段一') > html.indexOf('整行插槽'));
});

test('重复字段只挂载一次，未列入布局的真实字段保留在其他信息', async () => {
  let renders = 0;
  const Field = () => { renders += 1; return h('span', null, '唯一字段'); };
  const html = await renderForm({
    layout: { sections: [
      { title: '第一组', fields: ['shared', 'shared', 'missing'] },
      { title: '重复空组', fields: ['shared'] }
    ] },
    fields: { shared: h(Field), extra: h('span', null, '兜底字段') }
  });
  assert.equal(renders, 1);
  assert.doesNotMatch(html, /重复空组/);
  assert.match(html, /其他信息/);
  assert.ok(html.indexOf('兜底字段') > html.indexOf('其他信息'));
});

test('跳过空条件字段和空分组，保留数值零且字段名不做猜测', async () => {
  const html = await renderForm({
    layout: { sections: [
      { title: '空条件组', fields: ['hidden', 'unset', 'blank', 'emptyArray', 'emptyFragment'] },
      { title: '真实内容', fields: ['parent_id', 'zero'] }
    ] },
    fields: {
      hidden: false, unset: null, blank: '', emptyArray: [false, null],
      emptyFragment: h(Fragment, null, false, null),
      parentId: h('span', null, '未做命名转换的字段'), zero: 0
    }
  });
  assert.doesNotMatch(html, /空条件组/);
  assert.match(html, /真实内容/);
  assert.match(html, /class="admin-template-form-page__grid">0<\/div>/);
  assert.match(html, /其他信息/);
  assert.match(html, /未做命名转换的字段/);
});

test('旧 children 模式及布局模式的额外 children 插槽继续展示', async () => {
  const child = h('span', null, '既有内容插槽');
  const legacy = await renderForm({ titleExtra: h('span', null, '既有标题插槽') }, child);
  assert.match(legacy, /既有标题插槽/);
  assert.match(legacy, /既有内容插槽/);
  const layout = await renderForm({ layout: { sections: [] }, fields: {} }, child);
  assert.match(layout, /既有内容插槽/);
});

test('前置条件分组出现或消失时，后续分组与兜底分组保持同一 key', async () => {
  const { resolveFormLayout } = await server.ssrLoadModule('/src/components/admin/TemplateFormPage/formLayout.ts');
  const layout = { sections: [
    { title: '条件信息', fields: ['conditional'] },
    { title: '处理信息', fields: ['owner'] }
  ] };
  const fields = { owner: h('span', null, '负责人'), extra: h('span', null, '其他字段') };
  const hidden = resolveFormLayout(layout, { ...fields, conditional: null });
  const shown = resolveFormLayout(layout, { ...fields, conditional: h('span', null, '条件字段') });
  const hiddenAgain = resolveFormLayout(layout, { ...fields, conditional: false });
  assert.deepEqual(hidden.map((section) => section.title), ['处理信息', '其他信息']);
  assert.deepEqual(shown.map((section) => section.title), ['条件信息', '处理信息', '其他信息']);
  assert.ok(hidden.every((section) => typeof section.key === 'string' && section.key.length > 0));
  assert.deepEqual(hidden.map((section) => section.key), shown.slice(1).map((section) => section.key));
  assert.deepEqual(hiddenAgain.map((section) => section.key), hidden.map((section) => section.key));
  assert.equal(new Set(shown.map((section) => section.key)).size, shown.length);
});
