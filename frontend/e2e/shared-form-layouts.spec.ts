import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test as base, type Locator, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);
const evidenceRoot = process.env.SIDM_FORM_LAYOUT_EVIDENCE_ROOT || '/tmp/sidm-form-layout-20261130';
type Records = {
  db: any;
  prefix: string;
  userId: number;
  userName: string;
  productId: number;
  emptyProductId: number;
  requirementId: number;
  requirementName: string;
  projectId: number;
  emptyProjectId: number;
  taskId: number;
  taskName: string;
  subtaskId: number;
  bugId: number;
  workOrderId: number;
  maintenanceId: number;
  track: (table: string, id: number) => void;
};

const test = base.extend<{ records: Records }>({
  records: async ({ page }, use, testInfo) => {
    expect(process.env.INTEGRATION_DB_ISOLATED).toBe('1');
    expect(Number(process.env.DB_PORT)).not.toBe(5433);
    expect(['localhost', '127.0.0.1', '::1']).toContain(process.env.DB_HOST);
    const disposableCI = ['1', 'true'].includes(process.env.CI || '') && Number(process.env.DB_PORT) === 5432;
    if (!disposableCI) expect(Number(process.env.DB_PORT)).toBe(54403);
    const { Pool } = require('../../backend/node_modules/pg');
    const db = new Pool({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, options: process.env.DB_OPTIONS });
    const schema = (await db.query('SELECT current_schema() AS name')).rows[0].name;
    if (!disposableCI) {
      expect(schema).not.toBe('public');
      expect(schema).toMatch(/^sidm_focus_browser_[a-f0-9]+$/);
    }
    const prefix = `layout-e2e-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const created: Array<{ table: string; id: number }> = [];
    const track = (table: string, id: number) => { created.push({ table, id }); };
    const insert = async (table: string, values: Record<string, unknown>) => {
      const columns = Object.keys(values);
      const result = await db.query(`INSERT INTO ${table}(${columns.join(',')})VALUES(${columns.map((_, index) => `$${index + 1}`).join(',')})RETURNING id`, Object.values(values));
      const id = Number(result.rows[0].id);
      track(table, id);
      return id;
    };
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const consoleWarnings: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') consoleErrors.push(message.text());
      if (message.type() === 'warning') consoleWarnings.push(message.text());
    });
    let auth: any;
    let userId: number | undefined;
    try {
      const userName = `共享布局验收${prefix.slice(-8)}`;
      const password = await require('../../backend/node_modules/bcryptjs').hash('vv123456', 4);
      userId = await insert('pms_user', { employee_no: prefix, real_name: userName, phone: `139${String(Date.now()).slice(-8)}`, password, status: 1, first_login: 0 });
      const role = (await db.query("SELECT id FROM pms_role WHERE code='admin' AND is_deleted=0")).rows[0];
      expect(role).toBeTruthy();
      await db.query('INSERT INTO pms_user_role(user_id,role_id)VALUES($1,$2)', [userId, role.id]);
      const archiveIds: Record<string, number> = {};
      for (const name of ['任务类型', 'Bug类型', '问题类型', '供应商']) {
        const type = (await db.query('SELECT id FROM pms_archive_type WHERE name=$1 AND is_deleted=0', [name])).rows[0];
        expect(type).toBeTruthy();
        archiveIds[name] = await insert('pms_archive', { code: `${prefix}-${type.id}`, name: `${prefix}-${name}`, archive_type_id: type.id });
      }
      const productId = await insert('pms_product', { name: `${prefix}-product`, owner_id: userId, creator_id: userId, status: 1 });
      const emptyProductId = await insert('pms_product', { name: `${prefix}-empty-product`, owner_id: userId, creator_id: userId, status: 1 });
      const requirementName = `${prefix}-available-requirement`;
      const requirementValues = { requirement_type: 4, product_id: productId, owner_id: userId, submitter_name: userName, submit_date: '2026-01-01', expected_end_date: '2099-12-31', creator_id: userId };
      const requirementId = await insert('pms_requirement', { ...requirementValues, title: requirementName, status: 30 });
      const originalRequirementId = await insert('pms_requirement', { ...requirementValues, title: `${prefix}-linked-requirement`, status: 36 });
      const projectValues = { product_id: productId, owner_id: userId, expected_end_date: '2099-12-31', creator_id: userId };
      const projectId = await insert('pms_project', { ...projectValues, name: `${prefix}-project`, requirement_id: originalRequirementId });
      const emptyProjectId = await insert('pms_project', { ...projectValues, name: `${prefix}-empty-project` });
      const taskName = `${prefix}-parent-task`;
      const taskValues = { source_type: 1, project_id: projectId, task_type: archiveIds['任务类型'], expected_end_date: '2099-12-31', creator_id: userId };
      const taskId = await insert('pms_task', { ...taskValues, name: taskName });
      const subtaskId = await insert('pms_task', { ...taskValues, name: `${prefix}-child-task`, parent_task_id: taskId });
      for (const id of [taskId, subtaskId]) await db.query('INSERT INTO pms_task_owner(task_id,user_id)VALUES($1,$2)', [id, userId]);
      const bugId = await insert('pms_bug', { title: `${prefix}-bug`, source_type: 1, project_id: projectId, bug_type_id: archiveIds['Bug类型'], severity: 2, assignee_id: userId, creator_id: userId });
      const workOrderId = await insert('pms_work_order', { product_id: productId, problem_type: archiveIds['问题类型'], problem_desc: `${prefix}-work-order`, follower_id: userId, submitter_name: userName, submitter_dept: '隔离验收', submit_time: '2026-01-01', expected_resolve_date: '2099-12-31', creator_id: userId });
      const contractId = await insert('pms_project_contract', { project_id: projectId, contract_code: `${prefix}-project-contract`, contract_name: '共享布局项目合同', supplier_id: archiveIds['供应商'], signed_date: '2026-01-01', contract_amount: 1000, creator_id: userId });
      await insert('pms_project_payment_stage', { contract_id: contractId, stage_name: '验收付款', planned_amount: 1000, creator_id: userId });
      const maintenanceId = await insert('pms_product_maintenance_contract', { product_id: productId, contract_code: `${prefix}-maintenance-contract`, contract_name: '共享布局运维合同', supplier_id: archiveIds['供应商'], signed_date: '2026-01-01', service_start_date: '2026-01-01', service_end_date: '2099-12-31', contract_amount: 1000, creator_id: userId });
      const captcha = (await (await page.request.get('/api/auth/captcha')).json()).data;
      const login = await page.request.post('/api/auth/login', { data: { account: prefix, password: 'vv123456', captcha_id: captcha.captcha_id, captcha_code: '22222' } });
      expect(login.ok()).toBeTruthy();
      auth = (await login.json()).data;
      expect(auth.token).toBeTruthy();
      await page.addInitScript(session => {
        localStorage.setItem('access_token', session.token);
        localStorage.setItem('user_info', JSON.stringify(session.user));
        localStorage.setItem('user_menus', JSON.stringify(session.menus));
        localStorage.setItem('user_permissions', JSON.stringify([...new Set(session.menus.flatMap((menu: { code?: string; path?: string }) => [menu.code, menu.path].filter(Boolean)))]));
        localStorage.setItem('access_session_id', session.access_session_id || '');
        localStorage.setItem('must_change_password', '0');
      }, auth);
      await page.setViewportSize({ width: 1920, height: 1080 });
      page.setDefaultTimeout(10_000);
      await use({ db, prefix, userId, userName, productId, emptyProductId, requirementId, requirementName, projectId, emptyProjectId, taskId, taskName, subtaskId, bugId, workOrderId, maintenanceId, track });
      expect(pageErrors).toEqual([]);
      if (testInfo.title === '项目更换需求时恢复分组保持位置及状态条件字段') {
        // HEAD ade4edd8 reproduced one rc-util warning before this change (2026-11-30).
        // Evidence: /tmp/sidm-form-layout-20261130/baseline/browser-events and baseline/trace.
        const baselineWarning = 'Warning: Warning: There may be circular references';
        expect(consoleErrors.filter(message => message !== baselineWarning)).toEqual([]);
        expect(consoleErrors.filter(message => message === baselineWarning).length).toBeLessThanOrEqual(1);
      } else expect(consoleErrors).toEqual([]);
    } finally {
      mkdirSync(`${evidenceRoot}/browser-events`, { recursive: true });
      writeFileSync(`${evidenceRoot}/browser-events/${testInfo.title.replace(/[^\p{L}\p{N}-]+/gu, '-')}.json`, JSON.stringify({ title: testInfo.title, schema, pageErrors, consoleErrors, consoleWarnings }, null, 2));
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      if (auth) await page.request.post('/api/auth/logout', { headers: { Authorization: `Bearer ${auth.token}` }, data: { session_id: auth.access_session_id } }).catch(() => undefined);
      if (userId) {
        await db.query('DELETE FROM pms_op_log WHERE user_id=$1', [userId]);
        await db.query('DELETE FROM pms_access_log WHERE user_id=$1', [userId]);
        await db.query('DELETE FROM pms_user_role WHERE user_id=$1', [userId]);
      }
      for (const record of created.reverse()) await db.query(`DELETE FROM ${record.table} WHERE id=$1`, [record.id]);
      await db.end();
    }
  }
});

type Section = { title: string; labels: string[] };
async function expectSections(scope: Locator, sections: Section[]) {
  const panels = scope.locator('.admin-template-form-page__panel');
  await expect(panels.locator('.admin-section-title__text > span:first-child')).toHaveText(sections.map(section => section.title));
  for (const [index, section] of sections.entries()) {
    await expect(panels.nth(index).locator('.ant-form-item-label > label')).toHaveText(section.labels);
  }
}
async function openForm(page: Page, url: string, title: string) {
  await page.goto(url);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.locator('.page-shell__body .ant-spin-spinning')).toHaveCount(0);
  await expect(page.locator('.page-shell__body > .ant-spin-nested-loading > .ant-spin-container')).toHaveCSS('opacity', '1');
  await expect(page.locator('vite-error-overlay')).toHaveCount(0);
  return page.locator('form');
}
async function choose(page: Page, label: string, option: string) {
  await page.getByLabel(label).press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByText(option, { exact: true }).click();
}
async function fullWidth(field: Locator) {
  await expect(field).toBeVisible();
  const width = await field.evaluate(element => {
    const grid = element.closest('.admin-template-form-page__grid');
    return { field: element.getBoundingClientRect().width, grid: grid?.getBoundingClientRect().width || 0, columns: getComputedStyle(element).gridColumn };
  });
  expect(width.columns).toBe('1 / -1');
  expect(width.grid).toBeGreaterThan(0);
  expect(width.field).toBeGreaterThan(width.grid * 0.97);
}
async function screenshot(page: Page, file: string) {
  mkdirSync(`${evidenceRoot}/screenshots`, { recursive: true });
  await page.screenshot({ path: `${evidenceRoot}/screenshots/${file}.png`, fullPage: true });
}

// Literal expectations come from the native pages; MCP schema order is not an oracle.
const nativeForms: Array<{ name: string; paths: (records: Records) => [string, string]; sections: Section[]; screenshot?: string }> = [
  { name: '产品', paths: records => ['/products/new', `/products/${records.productId}/edit`], sections: [{ title: '基本信息', labels: ['产品名称', '负责人', '产品描述'] }], screenshot: 'product' },
  { name: '项目', paths: records => ['/projects/new', `/projects/${records.projectId}/edit`], sections: [{ title: '基本信息', labels: ['项目名称', '所属产品', '所属需求', '负责人', '优先级', '启动时间', '预计完成时间', '项目成员', '项目描述', '附件'] }, { title: '进展与风险', labels: ['进度记录', '风险记录'] }] },
  { name: '需求', paths: records => ['/requirements/new', `/requirements/${records.requirementId}/edit`], sections: [{ title: '基本信息', labels: ['需求标题', '需求描述', '需求路径', '所属产品', '优先级', '附件'] }, { title: '处理信息', labels: ['负责人', '提出人', '提出组织', '提出时间', '启动时间', '预计完成时间'] }] },
  { name: '任务', paths: records => ['/tasks/new', `/tasks/${records.taskId}/edit`], sections: [{ title: '基本信息', labels: ['任务名称', '任务描述', '关联类型', '关联项目', '任务类型', '优先级', '附件'] }, { title: '处理信息', labels: ['负责人', '启动时间', '预计完成时间'] }] },
  { name: 'BUG', paths: records => ['/bugs/new', `/bugs/${records.bugId}/edit`], sections: [{ title: '基本信息', labels: ['Bug标题', 'Bug描述', '关联类型', '关联项目', 'Bug类型', '严重程度', '附件'] }, { title: '处理信息', labels: ['指派给'] }] },
  { name: '工单', paths: records => ['/work-orders/new', `/work-orders/${records.workOrderId}/edit`], sections: [{ title: '基本信息', labels: ['问题描述', '所属产品', '问题类型', '紧急程度', '跟进人', '附件'] }, { title: '提出信息', labels: ['提出人', '提出组织', '提出时间', '预计完成时间'] }] },
  { name: '项目合同', paths: records => [`/projects/${records.emptyProjectId}/contract`, `/projects/${records.projectId}/contract`], sections: [{ title: '合同信息', labels: ['合同编码', '合同名称', '供应商', '签订时间', '合同金额（元）', '备注', '合同附件'] }, { title: '付款阶段', labels: [] }], screenshot: 'project-contract' },
  { name: '运维合同', paths: records => [`/products/${records.emptyProductId}/maintenance-contracts/new`, `/products/${records.productId}/maintenance-contracts/${records.maintenanceId}/edit`], sections: [{ title: '合同信息', labels: ['合同编号', '合同名称', '供应商', '签订时间', '服务开始时间', '服务结束时间', '合同金额（元）', '备注', '合同附件'] }], screenshot: 'maintenance-contract' }
];

for (const config of nativeForms) {
  test(`${config.name}新增和编辑保留原生分组与字段顺序`, async ({ page, records }) => {
    for (const [index, url] of config.paths(records).entries()) {
      const form = await openForm(page, url, `${index ? '编辑' : '新增'}${config.name}`);
      await expectSections(form, config.sections);
      if (['项目', '需求', '任务'].includes(config.name)) await expect(page.getByLabel('优先级')).toBeDisabled();
      if (config.name === '项目合同') {
        const stages = form.locator('.admin-template-form-page__grid > .admin-template-form-page__field').filter({ has: page.locator('.admin-pro-form-editable-list') });
        await fullWidth(stages);
        await expect(stages.locator('.admin-pro-form-editable-list__row')).toHaveCount(1);
        await fullWidth(form.locator('.ant-form-item').filter({ has: page.locator('label', { hasText: /^合同附件$/ }) }));
      }
      if (config.name === '运维合同') {
        const remark = page.getByRole('textbox', { name: '备注' });
        const amount = page.getByLabel('合同金额（元）');
        const firstColumn = (await page.getByRole('textbox', { name: '合同编号' }).boundingBox())!;
        const secondColumn = (await page.getByRole('textbox', { name: '合同名称' }).boundingBox())!;
        const remarkBox = (await remark.boundingBox())!;
        const amountBox = (await amount.boundingBox())!;
        expect(remarkBox.y).toBeGreaterThan(amountBox.y + amountBox.height);
        expect(remarkBox.x).toBeCloseTo(firstColumn.x, 0);
        expect(remarkBox.x + remarkBox.width).toBeCloseTo(secondColumn.x + secondColumn.width, 0);
        await fullWidth(form.locator('.ant-form-item').filter({ has: page.locator('label', { hasText: /^合同附件$/ }) }));
        const reminder = form.locator('.admin-template-form-page__grid > .admin-template-form-page__field').filter({ has: page.locator('.ant-alert') });
        await fullWidth(reminder);
        await expect(reminder).toContainText('到期前30、15、7天提醒');
        if (index) await expect(page.getByLabel('合同编号')).toBeDisabled();
      }
      if (config.screenshot) await screenshot(page, `${config.screenshot}-${index ? 'edit' : 'create'}`);
    }
    if (config.name === '运维合同') {
      await page.setViewportSize({ width: 390, height: 844 });
      const remark = page.getByRole('textbox', { name: '备注' });
      const remarkBox = (await remark.boundingBox())!;
      const gridBox = (await page.locator('#product-maintenance-contract-form .admin-template-form-page__grid').boundingBox())!;
      const amountBox = (await page.getByLabel('合同金额（元）').boundingBox())!;
      expect(remarkBox.y).toBeGreaterThan(amountBox.y + amountBox.height);
      expect(remarkBox.x).toBeCloseTo(gridBox.x, 0);
      expect(remarkBox.width).toBeCloseTo(gridBox.width, 0);
      await remark.fill('布局验收备注');
      await expect(remark).toHaveValue('布局验收备注');
      await screenshot(page, 'maintenance-contract-edit-mobile');
    }
  });
}

test('所有单据详情无附件时显示短横线', async ({ page, records }) => {
  const bugPath = `/bugs/${records.bugId}`;
  const detailRoutes = [
    [bugPath, '附件'],
    [`/requirements/${records.requirementId}`, '附件'],
    [`/projects/${records.projectId}`, '附件'],
    [`/tasks/${records.taskId}`, '附件'],
    [`/work-orders/${records.workOrderId}`, '附件'],
    [`/projects/${records.projectId}/contract-detail`, '合同附件'],
    [`/products/${records.productId}/maintenance-contracts/${records.maintenanceId}`, '合同附件'],
  ];

  for (const [path, label] of detailRoutes) {
    await test.step(path, async () => {
      await page.goto(path);
      const field = page.locator('.admin-detail-meta-list__item').filter({ has: page.getByText(label, { exact: true }) });
      await expect(field.locator('dd')).toHaveText('-');
      await expect(field.getByRole('button', { name: '选择文件' })).toHaveCount(0);
      if (path === bugPath) {
        await expect(page.locator('.page-shell__body > .ant-spin-nested-loading > .ant-spin-container')).toHaveCSS('opacity', '1');
        await screenshot(page, 'bug-detail-empty-attachments');
      }
    });
  }

  const attachmentName = '布局验收附件.pdf';
  const { rows } = await records.db.query(`INSERT INTO pms_business_attachment
    (business_type, business_id, original_name, mime_type, file_size, storage_key, oss_response)
    VALUES ('bug', $1, $2, 'application/pdf', 100, $3, '{}') RETURNING id`,
  [records.bugId, attachmentName, `${records.prefix}-attachment`]);
  records.track('pms_business_attachment', rows[0].id);
  await page.goto(bugPath);
  const attachments = page.getByRole('list', { name: '附件列表' });
  await expect(attachments.getByRole('button', { name: attachmentName })).toBeVisible();
  await expect(attachments.getByRole('button', { name: '下载' })).toBeVisible();

  await page.route(`**/api${bugPath}/attachments`, async (route) => {
    await expect(page.getByLabel('附件加载中')).toBeVisible();
    await route.fulfill({ json: { code: 503, message: '附件加载失败', data: null } });
  }, { times: 1 });
  await page.reload();
  await expect(page.getByText('附件加载失败', { exact: true })).toBeVisible();
});

test('工单详情兼容历史处置结果空值，清空和填写后重新读取正确', async ({ page, records }) => {
  const path = `/work-orders/${records.workOrderId}`;
  await records.db.query('UPDATE pms_work_order SET result_desc=$1 WHERE id=$2', ['null', records.workOrderId]);
  await page.goto(path);
  await expect(page.getByRole('heading', { name: '工单详情', exact: true })).toBeVisible();
  const result = page.locator('.admin-detail-meta-list__item').filter({ has: page.getByText('处置结果', { exact: true }) }).locator('dd');
  await expect(result).toHaveText('-');

  const token = await page.evaluate(() => localStorage.getItem('access_token'));
  const headers = { Authorization: `Bearer ${token}` };
  const detail = await page.request.get(`/api${path}`, { headers });
  expect(detail.ok()).toBeTruthy();
  const record = (await detail.json()).data;
  expect(record.result_desc).toBeNull();
  const cleared = await page.request.put(`/api${path}`, { headers, data: { ...record, result_desc: null } });
  expect(cleared.ok()).toBeTruthy();
  const { rows } = await records.db.query('SELECT result_desc FROM pms_work_order WHERE id=$1', [records.workOrderId]);
  expect(rows[0].result_desc).toBeNull();
  await page.reload();
  await expect(result).toHaveText('-');

  const status = { status: 2, resolve_date: '2026-01-01' };
  const rejected = await page.request.put(`/api${path}/status`, { headers, data: { ...status, result_desc: null } });
  expect(rejected.status()).toBe(400);
  const resultText = '已恢复服务并完成验证';
  const resolved = await page.request.put(`/api${path}/status`, { headers, data: { ...status, result_desc: resultText } });
  expect(resolved.ok()).toBeTruthy();
  await page.reload();
  await expect(result).toHaveText(resultText);
});

test('任务关联按项目需求日常切换且子任务继承字段禁用', async ({ page, records }) => {
  await openForm(page, `/tasks/${records.taskId}/subtasks/new`, '新增子任务');
  await expect(page.getByLabel('所属主任务')).toHaveValue(records.taskName);
  for (const label of ['所属主任务', '关联类型', '关联项目']) await expect(page.getByLabel(label)).toBeDisabled();
  await openForm(page, `/tasks/${records.subtaskId}/edit`, '编辑任务');
  for (const label of ['所属主任务', '关联类型', '关联项目']) await expect(page.getByLabel(label)).toBeDisabled();
  await openForm(page, '/tasks/new', '新增任务');
  await expect(page.getByLabel('关联项目', { exact: true })).toBeVisible();
  await choose(page, '关联类型', '需求');
  await expect(page.getByLabel('关联需求', { exact: true })).toBeVisible();
  await expect(page.getByLabel('关联项目')).toHaveCount(0);
  await choose(page, '关联类型', '日常任务');
  await expect(page.getByLabel('关联需求')).toHaveCount(0);
  await expect(page.getByLabel('关联项目')).toHaveCount(0);
  await choose(page, '关联类型', '项目');
  await expect(page.getByLabel('关联项目', { exact: true })).toBeVisible();
});

test('BUG按关联类型只展示对应项目或需求', async ({ page, records }) => {
  await openForm(page, `/bugs/${records.bugId}/edit`, '编辑BUG');
  await expect(page.getByLabel('关联项目', { exact: true })).toBeVisible();
  await choose(page, '关联类型', '需求');
  await expect(page.getByLabel('关联需求', { exact: true })).toBeVisible();
  await expect(page.getByLabel('关联项目')).toHaveCount(0);
  await choose(page, '关联类型', '项目');
  await expect(page.getByLabel('关联项目', { exact: true })).toBeVisible();
  await expect(page.getByLabel('关联需求')).toHaveCount(0);
});

test('需求实施阶段锁定路径而新增可编辑', async ({ page, records }) => {
  await openForm(page, `/requirements/${records.requirementId}/edit`, '编辑需求');
  await expect(page.getByLabel('需求路径')).toBeDisabled();
  await openForm(page, '/requirements/new', '新增需求');
  await expect(page.getByLabel('需求路径')).toBeEnabled();
});

test('项目更换需求时恢复分组保持位置及状态条件字段', async ({ page, records }) => {
  const form = await openForm(page, `/projects/${records.projectId}/edit`, '编辑项目');
  await expect(form.getByText('原需求恢复状态')).toHaveCount(0);
  await choose(page, '所属需求', records.requirementName);
  await expect(form.locator('.admin-section-title__text > span:first-child')).toHaveText(['基本信息', '原需求恢复状态', '进展与风险']);
  await choose(page, '原需求恢复状态', '暂停');
  await expect(page.getByLabel('暂停时间', { exact: true })).toBeVisible();
  await expect(page.getByLabel('暂停原因', { exact: true })).toBeVisible();
  await expect(page.getByLabel('实际完成时间')).toHaveCount(0);
  await choose(page, '原需求恢复状态', '已完成');
  await expect(page.getByLabel('实际完成时间', { exact: true })).toBeVisible();
  await expect(page.getByLabel('完成情况', { exact: true })).toBeVisible();
  await expect(page.getByLabel('暂停时间')).toHaveCount(0);
});

test('产品真实新增和编辑保存后刷新回读一致', async ({ page, records }) => {
  await openForm(page, '/products/new', '新增产品');
  await page.getByRole('button', { name: /^保\s*存$/ }).click();
  await expect(page.getByText('请输入产品名称', { exact: true })).toBeVisible();
  const name = `${records.prefix}-created-in-browser`;
  await page.getByLabel('产品名称').fill(name);
  await choose(page, '负责人', `${records.prefix}·${records.userName}`);
  await page.getByLabel('产品描述').fill('共享布局新增保存验证');
  const createdResponse = page.waitForResponse(response => response.url().endsWith('/api/products') && response.request().method() === 'POST');
  await page.getByRole('button', { name: /^保\s*存$/ }).click();
  const created = await createdResponse;
  expect(created.status()).toBe(200);
  const id = Number((await created.json()).data.id);
  records.track('pms_product', id);
  await expect(page).toHaveURL(/\/products(?:\?|$)/);
  expect((await records.db.query('SELECT name,description,owner_id FROM pms_product WHERE id=$1', [id])).rows[0]).toMatchObject({ name, description: '共享布局新增保存验证', owner_id: String(records.userId) });
  await openForm(page, `/products/${id}/edit`, '编辑产品');
  await expect(page.getByLabel('产品名称')).toHaveValue(name);
  const updatedName = `${name}-edited`;
  await page.getByLabel('产品名称').fill(updatedName);
  await page.getByLabel('产品描述').fill('共享布局编辑保存回读验证');
  const savedResponse = page.waitForResponse(response => response.url().endsWith(`/api/products/${id}`) && response.request().method() === 'PUT');
  await page.getByRole('button', { name: /^保\s*存$/ }).click();
  expect((await savedResponse).status()).toBe(200);
  await expect(page).toHaveURL(/\/products(?:\?|$)/);
  await openForm(page, `/products/${id}/edit`, '编辑产品');
  await page.reload();
  await expect(page.getByLabel('产品名称')).toHaveValue(updatedName);
  await expect(page.getByLabel('产品描述')).toHaveValue('共享布局编辑保存回读验证');
  expect((await records.db.query('SELECT name,description FROM pms_product WHERE id=$1', [id])).rows[0]).toEqual({ name: updatedName, description: '共享布局编辑保存回读验证' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel('产品名称')).toHaveValue(updatedName);
  const widths = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }));
  expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
  await screenshot(page, 'product-mobile-390');
});

test('组件工作台布局表单正常错误及重试状态可用', async ({ page, records }) => {
  expect(records.userId).toBeGreaterThan(0);
  await page.goto('/system/design-system?category=layout');
  const demo = page.locator('.design-system-page__layout-pattern-template').filter({ has: page.getByRole('heading', { name: 'TemplateFormPage', exact: true }) });
  await demo.scrollIntoViewIfNeeded();
  await expectSections(demo, [{ title: '基本信息', labels: ['工号', '姓名', '手机号', '所属角色'] }, { title: '补充信息', labels: ['备注'] }]);
  await expect(demo.getByLabel('工号')).toHaveValue('10086');
  await screenshot(page, 'workbench-normal');
  await demo.getByText('加载失败', { exact: true }).click();
  await expect(demo.getByText('表单数据加载失败，请稍后重试', { exact: true })).toBeVisible();
  await expect(demo.getByRole('button', { name: /^保\s*存$/ })).toHaveCount(0);
  await screenshot(page, 'workbench-error');
  await demo.getByRole('button', { name: '重新加载', exact: true }).click();
  await expect(demo.getByLabel('工号')).toHaveValue('10086');
  await expect(demo.getByRole('button', { name: /^保\s*存$/ })).toBeVisible();
});
