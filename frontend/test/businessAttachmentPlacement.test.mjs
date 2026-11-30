import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const formPages = [
  'src/modules/requirement/pages/RequirementFormPage.tsx',
  'src/modules/project/pages/ProjectFormPage.tsx',
  'src/modules/task/pages/TaskFormPage.tsx',
  'src/modules/bug/pages/BugFormPage.tsx',
  'src/modules/work-order/pages/WorkOrderFormPage.tsx',
];

const detailPages = [
  'src/modules/requirement/pages/RequirementDetailPage.tsx',
  'src/modules/project/pages/ProjectDetailPage.tsx',
  'src/modules/task/pages/TaskDetailPage.tsx',
  'src/modules/bug/pages/BugDetailPage.tsx',
  'src/modules/work-order/pages/WorkOrderDetailPage.tsx',
];

test('六类主单据从共享操作布局获得分组并映射全部原生字段', () => {
  const shared = JSON.parse(readFileSync(new URL('../../shared/sidm-form-layouts.json', import.meta.url), 'utf8'));
  for (const [moduleName, page, formName] of [
    ['product', 'Product', 'product'],
    ['project', 'Project', 'project'],
    ['requirement', 'Requirement', 'requirement'],
    ['task', 'Task', 'task'],
    ['bug', 'Bug', 'bug'],
    ['work-order', 'WorkOrder', 'work_order'],
  ]) {
    const source = readFileSync(new URL(`../src/modules/${moduleName}/pages/${page}FormPage.tsx`, import.meta.url), 'utf8');
    assert.match(source, /import \{ getSidmFormLayout \} from '\.\.\/\.\.\/\.\.\/shared\/sidmFormLayouts'/);
    assert.match(source, /layout=\{getSidmFormLayout\(/);
    assert.ok(source.includes(`'${formName}_create'`) && source.includes(`'${formName}_update'`));
    assert.equal(shared.operations[`${formName}_create`], formName);
    assert.equal(shared.operations[`${formName}_update`], formName);
    const fieldMap = source.slice(source.indexOf('fields={{'));
    const mcpOnlyFields = formName === 'work_order' ? ['resolve_date', 'result_desc'] : [];
    for (const field of shared.forms[formName].sections.flatMap((section) => section.fields).filter((field) => !mcpOnlyFields.includes(field))) {
      assert.match(fieldMap, new RegExp(`\\b${field}:\\s`), `${page} 缺少原生字段 ${field}`);
    }
    for (const field of mcpOnlyFields) assert.doesNotMatch(fieldMap, new RegExp(`\\b${field}:\\s`), '工单 MCP 的已有结果参数不应新增到原生表单');
    assert.doesNotMatch(source, /<TemplateFormSection\b/, `${page} 不应重复维护分组`);
  }
});

test('五类业务表单把附件放在第一个分类块的最后一个字段', () => {
  for (const file of formPages) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.match(source, /layout=\{getSidmFormLayout\(/, `${file} 未接入共享布局`);
    assert.match(source, /fields=\{\{/);
    assert.match(source, /attachments:\s*<BusinessAttachmentField ref=\{attachmentRef\}/);
    assert.match(source, /attachmentRef\.current\?\.commit\(savedId\)/);
    const formName = file.split('/')[2].replaceAll('-', '_');
    const shared = JSON.parse(readFileSync(new URL('../../shared/sidm-form-layouts.json', import.meta.url), 'utf8'));
    assert.equal(shared.forms[formName].sections[0].fields.at(-1), 'attachments', `${file} 的附件不是第一组最后一项`);
    assert.doesNotMatch(source, /<TemplateFormSection title="附件">/);
  }
});

test('五类业务详情把附件放在基本信息的最后一个字段', () => {
  for (const file of detailPages) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const firstSectionStart = source.indexOf('<TemplateDetailSection title="基本信息"');
    const firstSectionEnd = source.indexOf('</TemplateDetailSection>', firstSectionStart);
    const firstSection = source.slice(firstSectionStart, firstSectionEnd);

    assert.ok(firstSectionStart >= 0, `${file} 缺少基本信息分类块`);
    const attachmentLabel = firstSection.match(/label:\s*['"]附件['"]/);
    assert.match(firstSection, /label:\s*['"]附件['"][\s\S]*?<BusinessAttachmentField\s+readOnly/, `${file} 的附件不在基本信息内`);
    assert.equal(firstSection.lastIndexOf('label:'), attachmentLabel?.index, `${file} 的附件不是基本信息最后一个字段`);
    assert.doesNotMatch(source, /<TemplateDetailSection title="附件"/);
  }
});
