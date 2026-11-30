import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

const scriptPath = new URL('../scripts/audit-component-usage.mjs', import.meta.url).pathname;

test('组件审计阻断绕开 TemplateListPage 的业务列表', () => {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  const pagePath = join(modulesDir, 'ArchivePage.tsx');
  writeFileSync(pagePath, 'export function ArchivePage() { return <SearchTable />; }');

  try {
    const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /TemplateListPage/);
  } finally {
    rmSync(modulesDir, { recursive: true, force: true });
  }
});

test('组件审计阻断在 AdminDrawer 中直接拼 TemplateListPage', () => {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  const pagePath = join(modulesDir, 'RelatedRecordPage.tsx');
  writeFileSync(pagePath, 'export function RelatedRecordPage() { return <AdminDrawer><TemplateListPage /></AdminDrawer>; }');

  try {
    const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /TemplateDrawerTable/);
  } finally {
    rmSync(modulesDir, { recursive: true, force: true });
  }
});

test('组件审计阻断主页面把 TemplateListPage 降级为内嵌列表', () => {
  const result = runStrictAudit(
    'export function InterfaceConfigPage() { return <TemplateListPage embedded pagination={{}} />; }',
    'InterfaceConfigPage.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /主页面.*embedded/);
});

test('组件审计阻断主页面在 PageShell 或 AdminCard 中重复嵌套列表模板', () => {
  for (const container of ['PageShell', 'AdminCard']) {
    const result = runStrictAudit(
      `export function InterfaceConfigPage() { return <${container}><TemplateListPage pagination={{}} /></${container}>; }`,
      'InterfaceConfigPage.tsx'
    );
    assert.equal(result.status, 1, container);
    assert.match(result.stdout, /主列表.*TemplateListPage/);
  }
});

test('组件审计允许页面内部组合组件使用内嵌列表', () => {
  const result = runStrictAuditFiles({
    'archive/pages/components/ArchiveRecordTable.tsx':
      'export function ArchiveRecordTable() { return <TemplateListPage embedded pagination={{}} />; }'
  });
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断业务页直接使用 antd Tree', () => {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  const pagePath = join(modulesDir, 'RoleFormPage.tsx');
  writeFileSync(pagePath, 'export function RoleFormPage() { return <Tree checkable />; }');

  try {
    const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /AdminTree/);
  } finally {
    rmSync(modulesDir, { recursive: true, force: true });
  }
});

test('组件审计阻断业务页直接使用 ProForm.Item', () => {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  const pagePath = join(modulesDir, 'WorkOrderFormPage.tsx');
  writeFileSync(pagePath, 'export function WorkOrderFormPage() { return <ProForm.Item name="problemDesc" />; }');

  try {
    const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /AdminProForm/);
  } finally {
    rmSync(modulesDir, { recursive: true, force: true });
  }
});

test('组件审计阻断弹窗手工标签包裹表单控件', () => {
  const result = runStrictAudit(
    'export function StageModal() { return <AdminModal><label><span>阶段名称</span><AdminInput /></label></AdminModal>; }',
    'StageModal.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /AdminFormItem/);
});

test('组件审计阻断弹窗和抽屉中的字段脱离 AdminFormItem', () => {
  for (const container of ['AdminModal', 'AdminDrawer']) {
    const result = runStrictAudit(
      `export function StageEditor() { return <${container}><div><span>阶段名称</span><AdminInput /></div></${container}>; }`,
      'StageEditor.tsx'
    );
    assert.equal(result.status, 1, container);
    assert.match(result.stdout, /AdminFormItem/);
  }
});

test('组件审计阻断业务页直接使用 Form.Item', () => {
  const result = runStrictAudit(
    'export function StageModal() { return <AdminModal><Form><Form.Item name="name"><AdminInput /></Form.Item></Form></AdminModal>; }',
    'StageModal.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /AdminFormItem/);
});

test('组件审计阻断字段必填错误使用顶部消息', () => {
  const result = runStrictAudit(
    "export function StageModal() { const save=()=>{if(!name)return message.error('请输入阶段名称')}; return <AdminModal onOk={save}><AdminFormItem><AdminInput /></AdminFormItem></AdminModal>; }",
    'StageModal.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /字段校验/);
});

test('组件审计允许无字段归属的失败使用顶部消息', () => {
  const result = runStrictAudit(
    "export function StageModal() { const save=async()=>{try{await submit()}catch{message.error('保存失败')}}; return <AdminModal onOk={save} />; }",
    'StageModal.tsx'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断业务页直接使用原生 HTML 控件', () => {
  for (const primitive of ['<button>保存</button>', '<input />', '<select />', '<textarea />']) {
    const result = runStrictAudit(
      `export function StageModal() { return <AdminModal>${primitive}</AdminModal>; }`,
      'StageModal.tsx'
    );
    assert.equal(result.status, 1, primitive);
    assert.match(result.stdout, /Admin/);
  }
});

test('组件审计阻断通过别名绕开组件库检查', () => {
  for (const source of [
    "import { Input as StageNameInput } from 'antd'; export function StageModal() { return <StageNameInput />; }",
    "import * as Antd from 'antd'; export function StageModal() { return <Antd.Input />; }"
  ]) {
    const result = runStrictAudit(source, 'StageModal.tsx');
    assert.equal(result.status, 1);
    assert.match(result.stdout, /AdminInput/);
  }
});

test('组件审计阻断业务页直接使用原生 Upload 拼附件能力', () => {
  const result = runStrictAudit(
    'export function ContractFormPage() { return <TemplateFormPage><Upload multiple /></TemplateFormPage>; }',
    'ContractEditor.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /AdminAttachmentUpload/);
});

test('组件审计阻断附件预览和下载只接其中一项', () => {
  for (const component of ['AdminAttachmentUpload', 'AdminAttachmentDragger']) {
    for (const action of ['onDownload={download}', 'onLoadPreview={loadPreview}']) {
      const result = runStrictAudit(
        `export function AttachmentField() { return <${component} value={files} onUpload={upload} ${action} />; }`,
        'AttachmentField.tsx'
      );
      assert.equal(result.status, 1, `${component} ${action}`);
      assert.match(result.stdout, /附件预览和下载必须成对接入/);
    }
  }
});

test('组件审计允许附件同时接入下载和预览', () => {
  const result = runStrictAudit(
    'export function AttachmentField() { return <AdminAttachmentUpload value={files} onUpload={upload} onLoadPreview={loadPreview} onDownload={download} />; }',
    'AttachmentField.tsx'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断旧的自由预览回调继续冒充真实预览', () => {
  const result = runStrictAudit(
    'export function AttachmentField() { return <AdminAttachmentUpload value={files} onUpload={upload} onPreview={preview} onDownload={download} />; }',
    'AttachmentField.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /onLoadPreview/);
});

test('组件审计阻断业务页绕开可编辑明细表单组件', () => {
  for (const primitive of ['<ProFormList name="stages" />', '<Form.List name="stages" />', '<EditableProTable />']) {
    const result = runStrictAudit(
      `export function ContractFormPage() { return <TemplateFormPage>${primitive}</TemplateFormPage>; }`,
      'ContractEdit.tsx'
    );
    assert.equal(result.status, 1, primitive);
    assert.match(result.stdout, /AdminProFormEditableList/);
  }
});

test('组件审计阻断业务方改写可编辑明细的公共结构', () => {
  const result = runStrictAudit(
    `export function ContractEditor() {
      return <TemplateFormPage>
        <AdminProFormEditableList
          name="stages"
          fields={[]}
          creatorRecord={{}}
          addText="新增付款阶段"
          minRows={2}
        />
      </TemplateFormPage>;
    }`,
    'ContractEditor.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /业务方只能定义明细字段/);
});

test('组件审计阻断可编辑明细脱离统一表单样板', () => {
  const result = runStrictAudit(
    'export function ContractEditor() { return <AdminProFormEditableList name="stages" fields={[]} creatorRecord={{}} />; }',
    'ContractEditor.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /TemplateFormPage/);
});

test('组件审计允许统一表单样板只传可编辑明细业务字段', () => {
  const result = runStrictAudit(
    'export function ContractEditor() { return <TemplateFormPage><AdminProFormEditableList name="stages" fields={[]} creatorRecord={{}} /></TemplateFormPage>; }',
    'ContractEditor.tsx'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计允许共享布局字段插槽中的可编辑明细，仍由统一表单样板承接', () => {
  const result = runStrictAudit(
    'export function ContractEditor() { return <TemplateFormPage layout={{sections:[]}} fields={{stages:<AdminProFormEditableList name="stages" fields={[]} creatorRecord={{}} />}} />; }',
    'ContractEditor.tsx'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断业务页直接使用 antd Button', () => {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  const pagePath = join(modulesDir, 'UserDetailPage.tsx');
  writeFileSync(pagePath, 'export function UserDetailPage() { return <Button onClick={() => {}}>返回</Button>; }');

  try {
    const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /AdminButton/);
  } finally {
    rmSync(modulesDir, { recursive: true, force: true });
  }
});

test('组件审计阻断业务模块直接使用原生 Tag', () => {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  const pagePath = join(modulesDir, 'TaskListPage.tsx');
  writeFileSync(pagePath, 'export function TaskListPage() { return <Tag color="purple">需求</Tag>; }');

  try {
    const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /AdminTag/);
  } finally {
    rmSync(modulesDir, { recursive: true, force: true });
  }
});

test('组件审计阻断业务页直接使用 Typography.Text', () => {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  const pagePath = join(modulesDir, 'WorkOrderTemplatePage.tsx');
  writeFileSync(pagePath, 'export function WorkOrderTemplatePage() { return <Typography.Text type="warning">状态不一致</Typography.Text>; }');

  try {
    const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /AdminText/);
  } finally {
    rmSync(modulesDir, { recursive: true, force: true });
  }
});

test('组件审计阻断 FormPage 绕开 TemplateFormPage', () => {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  writeFileSync(join(modulesDir, 'CustomerFormPage.tsx'), 'export function CustomerFormPage() { return <PageShell><AdminInput /></PageShell>; }');

  try {
    const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /TemplateFormPage/);
  } finally {
    rmSync(modulesDir, { recursive: true, force: true });
  }
});

test('组件审计阻断 DetailPage 绕开 TemplateDetailPage', () => {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  writeFileSync(join(modulesDir, 'CustomerDetailPage.tsx'), 'export function CustomerDetailPage() { return <PageShell><AdminCard /></PageShell>; }');

  try {
    const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /TemplateDetailPage/);
  } finally {
    rmSync(modulesDir, { recursive: true, force: true });
  }
});

test('组件审计阻断详情和表单页硬编码返回地址', () => {
  const detail = runStrictAudit(
    "export function OrderDetailPage(){const navigate=useNavigate();return <TemplateDetailPage onBack={()=>navigate('/orders')} />}",
    'OrderDetailPage.tsx'
  );
  const form = runStrictAudit(
    "export function OrderFormPage(){const navigate=useNavigate();return <TemplateFormPage onCancel={()=>navigate('/orders')} />}",
    'OrderFormPage.tsx'
  );
  assert.equal(detail.status, 1);
  assert.equal(form.status, 1);
  assert.match(detail.stdout, /usePageReturnNavigation/);
  assert.match(form.stdout, /usePageReturnNavigation/);
});

test('组件审计阻断标准列表缺少 URL 状态同步', () => {
  const result = runStrictAudit(
    'export function OrderListPage(){const data=useTemplateListPageData({rows:[]});return <TemplateListPage pagination={data.pagination} />}',
    'OrderListPage.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /urlSync/);
});

function runStrictAudit(source: string, fileName = 'CustomerDetailPage.tsx') {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  writeFileSync(join(modulesDir, fileName), source);
  const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
    encoding: 'utf8',
    stdio: 'pipe'
  });
  rmSync(modulesDir, { recursive: true, force: true });
  return result;
}

function runStrictAuditFiles(files: Record<string, string>) {
  const modulesDir = mkdtempSync(join(tmpdir(), 'component-audit-'));
  for (const [fileName, source] of Object.entries(files)) {
    const filePath = join(modulesDir, fileName);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, source);
  }
  const result = spawnSync(process.execPath, [scriptPath, '--strict', '--modules-dir', modulesDir], {
    encoding: 'utf8',
    stdio: 'pipe'
  });
  rmSync(modulesDir, { recursive: true, force: true });
  return result;
}

test('组件审计阻断普通多行字段在详情页误用富文本展示', () => {
  const result = runStrictAuditFiles({
    'customer/pages/CustomerFormPage.tsx': `
      export function CustomerFormPage() {
        usePageReturnNavigation();
        return <TemplateFormPage>
          <AdminProFormTextArea name="remark" label="备注" />
        </TemplateFormPage>;
      }
    `,
    'customer/pages/CustomerDetailPage.tsx': `
      export function CustomerDetailPage() {
        usePageReturnNavigation();
        return <TemplateDetailPage>
          <DetailMetaList items={[
            { label: '备注', value: <RichTextViewer value={row.remark} />, wide: true }
          ]} />
        </TemplateDetailPage>;
      }
    `
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /普通多行字段 remark.*RichTextViewer/);
});

test('组件审计阻断普通多行字段在详情页遗漏长文本声明', () => {
  const result = runStrictAuditFiles({
    'customer/pages/CustomerFormPage.tsx': `
      export function CustomerFormPage() {
        usePageReturnNavigation();
        return <TemplateFormPage>
          <AdminProFormTextArea name="description" label="描述" />
        </TemplateFormPage>;
      }
    `,
    'customer/pages/CustomerDetailPage.tsx': `
      export function CustomerDetailPage() {
        usePageReturnNavigation();
        return <TemplateDetailPage>
          <DetailMetaList items={[
            { label: '描述', value: row.description, wide: true }
          ]} />
        </TemplateDetailPage>;
      }
    `
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /普通多行字段 description.*longText/);
});

test('组件审计允许普通多行字段和富文本字段使用各自正确的详情展示', () => {
  const result = runStrictAuditFiles({
    'customer/pages/CustomerFormPage.tsx': `
      export function CustomerFormPage() {
        usePageReturnNavigation();
        return <TemplateFormPage>
          <AdminProFormTextArea name="remark" label="备注" />
          <AdminProFormRichDescription name="description" label="详细描述" />
        </TemplateFormPage>;
      }
    `,
    'customer/pages/CustomerDetailPage.tsx': `
      export function CustomerDetailPage() {
        usePageReturnNavigation();
        return <TemplateDetailPage>
          <DetailMetaList items={[
            { label: '备注', value: row.remark, wide: true, longText: true },
            { label: '详细描述', value: <RichTextViewer value={row.description} />, wide: true }
          ]} />
        </TemplateDetailPage>;
      }
    `
  });
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断普通分类标签自行指定颜色', () => {
  const result = runStrictAudit(
    'export function TaskSourceTag() { return <AdminTag color="purple">需求</AdminTag>; }',
    'TaskSourceTag.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /普通分类标签.*不得自行指定 color/);
});

test('组件审计允许不需要区分的普通标签使用默认 AdminTag', () => {
  const result = runStrictAudit(
    'export function TaskSourceTag() { return <AdminTag>需求</AdminTag>; }',
    'TaskSourceTag.tsx'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断分类标签绕开受控色调属性', () => {
  const result = runStrictAudit(
    'export function TaskSourceTag() { return <CategoryTag color="purple">需求</CategoryTag>; }',
    'TaskSourceTag.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /CategoryTag.*tone/);
});

test('组件审计阻断分类标签缺少受控色调', () => {
  const result = runStrictAudit(
    'export function TaskSourceTag() { return <CategoryTag>需求</CategoryTag>; }',
    'TaskSourceTag.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /CategoryTag.*tone/);
});

test('组件审计阻断业务页面直接写死分类色调', () => {
  const result = runStrictAudit(
    'export function TaskSourceTag() { return <CategoryTag tone="cyan">需求</CategoryTag>; }',
    'TaskSourceTag.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /集中映射/);
});

test('组件审计阻断分类标签变量未经过集中映射校验', () => {
  const result = runStrictAudit(
    'export function TaskSourceTag() { return <CategoryTag tone={sourceTypeTones[type]}>类型</CategoryTag>; }',
    'TaskSourceTag.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /defineCategoryToneMap/);
});

test('组件审计允许业务通过集中映射传入受控色调', () => {
  const result = runStrictAudit(
    `const sourceTypeTones = defineCategoryToneMap({ typeA: 'blue', typeB: 'cyan' });
     export function TaskSourceTag() { return <CategoryTag tone={sourceTypeTones[type]}>类型</CategoryTag>; }`,
    'TaskSourceTag.tsx'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断操作列中的普通按钮形态', () => {
  const result = runStrictAudit(
    'export function CustomerListPage() { return <OperationColumnActions><AdminButton>状态变更</AdminButton></OperationColumnActions>; }',
    'CustomerListPage.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /操作列.*文字操作/);
});

test('组件审计阻断使用通用危险确认实现删除', () => {
  const result = runStrictAudit(
    'export function CustomerListPage() { return <OperationColumnActions><ConfirmAction variant="text" danger title="确认删除">删除</ConfirmAction></OperationColumnActions>; }',
    'CustomerListPage.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /DeleteConfirmAction/);
});

test('组件审计阻断确认组件与业务页面重复展示成功提示', () => {
  const result = runStrictAudit(
    `export function ProductDetailPage() {
      return <StatusConfirmAction
        action="disable"
        onConfirm={async () => { await updateStatus(); message.success('停用成功'); }}
      >停用产品</StatusConfirmAction>;
    }`,
    'ProductStatusAction.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /默认会展示成功提示/);
  assert.match(result.stdout, /successMessage=\{false\}/);
});

test('组件审计允许业务页面关闭组件默认提示后动态提示', () => {
  const result = runStrictAudit(
    `export function ProductDetailPage() {
      return <StatusConfirmAction
        action="disable"
        successMessage={false}
        onConfirm={async () => { await updateStatus(); message.success('停用成功'); }}
      >停用产品</StatusConfirmAction>;
    }`,
    'ProductStatusAction.tsx'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断标准列表缺少列宽、固定列、横向滚动和排序契约', () => {
  const result = runStrictAudit(
    `export function CustomerListPage() {
      const listData = useTemplateListPageData({ rows: [], urlSync: true });
      const columns = [
        { title: '序号', width: 56, fixed: 'left' },
        { title: '客户名称', dataIndex: 'name' },
        { title: '操作', valueType: 'option', width: 160 }
      ];
      return <TemplateListPage table={{ columns, dataSource: [], pagination: false }} pagination={{}} />;
    }`,
    'CustomerListPage.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /数值型 width/);
  assert.match(result.stdout, /fixed="left"/);
  assert.match(result.stdout, /fixed="right"/);
  assert.match(result.stdout, /scroll\.x/);
  assert.match(result.stdout, /sorter/);
});

test('组件审计允许列行为完整的标准列表', () => {
  const result = runStrictAudit(
    `export function CustomerListPage() {
      const listData = useTemplateListPageData({ rows: [], urlSync: true });
      const columns = [
        { title: '序号', width: 56, fixed: 'left' },
        { title: '客户名称', dataIndex: 'name', width: 180, fixed: 'left', sorter: true },
        { title: '创建人', dataIndex: 'creatorName', width: 120, sorter: true },
        { title: '创建时间', dataIndex: 'createdAt', width: 170, sorter: true },
        { title: '操作', valueType: 'option', width: 160, fixed: 'right' }
      ];
      return <TemplateListPage table={{ columns, dataSource: [], pagination: false, scroll: { x: 800 } }} pagination={{}} />;
    }`,
    'CustomerListPage.tsx'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断服务端分页列表绕过统一异步列表能力', () => {
  const result = runStrictAudit(
    `export function CustomerListPage() {
      const listData = useTemplateListPageData({ rows: [], total: 0, serverPaging: true, urlSync: true });
      return <TemplateListPage table={{ columns: [], dataSource: listData.pagedRows, pagination: false }} pagination={listData.pagination} />;
    }`,
    'CustomerListPage.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /useTemplateServerListData/);
});

test('组件审计允许服务端分页列表使用统一异步列表能力', () => {
  const result = runStrictAudit(
    `export function CustomerListPage() {
      const listData = useTemplateServerListData({ queryKey: ['customer', {}], request: async () => ({ list: [], total: 0 }), urlSync: true });
      return <TemplateListPage table={{ columns: [], dataSource: listData.pagedRows, loading: listData.loading, pagination: false }} pagination={listData.pagination} />;
    }`,
    'CustomerListPage.tsx'
  );
  assert.doesNotMatch(result.stdout, /useTemplateServerListData/);
});

test('组件审计阻断数据 Hook 文件绕过统一服务端列表能力', () => {
  const result = runStrictAudit(
    `export function useCustomerListData() {
      return useTemplateListPageData({ rows: [], total: 0, serverPaging: true, urlSync: true });
    }`,
    'useCustomerListData.ts'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /useTemplateServerListData/);
});

test('组件审计阻断标准列表缺少末尾创建字段或字段顺序错误', () => {
  const missing = runStrictAudit(
    `export function CustomerListPage() {
      const columns = [
        { title: '序号', width: 56, fixed: 'left' },
        { title: '客户名称', dataIndex: 'name', width: 180, fixed: 'left', sorter: true },
        { title: '操作', valueType: 'option', width: 160, fixed: 'right' }
      ];
      return <TemplateListPage table={{ columns, dataSource: [], pagination: false, scroll: { x: 800 } }} pagination={{}} />;
    }`,
    'CustomerListPage.tsx'
  );
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /创建人.*创建时间/);

  const wrongOrder = runStrictAudit(
    `export function CustomerListPage() {
      const columns = [
        { title: '序号', width: 56, fixed: 'left' },
        { title: '客户名称', dataIndex: 'name', width: 180, fixed: 'left', sorter: true },
        { title: '创建时间', dataIndex: 'createdAt', width: 170, sorter: true },
        { title: '创建人', dataIndex: 'creatorName', width: 120, sorter: true },
        { title: '操作', valueType: 'option', width: 160, fixed: 'right' }
      ];
      return <TemplateListPage table={{ columns, dataSource: [], pagination: false, scroll: { x: 900 } }} pagination={{}} />;
    }`,
    'CustomerListPage.tsx'
  );
  assert.equal(wrongOrder.status, 1);
  assert.match(wrongOrder.stdout, /最后两个业务列/);
});

test('组件审计检查拆分到 ListColumns 文件中的创建字段', () => {
  const result = runStrictAudit(
    `export function createCustomerListColumns() {
      return [
        { title: '序号', width: 56, fixed: 'left' },
        { title: '客户名称', dataIndex: 'name', width: 180, fixed: 'left', sorter: true },
        { title: '操作', valueType: 'option', width: 160, fixed: 'right' }
      ];
    }`,
    'CustomerListColumns.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /创建人.*创建时间/);
});

test('组件审计允许访问日志不声明创建人和创建时间', () => {
  const result = runStrictAuditFiles({
    'access-log/AccessLogListPage.tsx': `export function AccessLogListPage() {
      const listData = useTemplateListPageData({ rows: [], urlSync: true });
      const columns = [
        { title: '序号', width: 56, fixed: 'left' },
        { title: '操作人', dataIndex: 'operatorName', width: 160, fixed: 'left', sorter: true },
        { title: '访问时间', dataIndex: 'visitedAt', width: 170, sorter: true }
      ];
      return <TemplateListPage table={{ columns, dataSource: [], pagination: false, scroll: { x: 600 } }} pagination={{}} />;
    }`
  });
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断标准列表只有部分业务列支持排序', () => {
  const result = runStrictAudit(
    `export function CustomerListPage() {
      const columns = [
        { title: '序号', width: 56, fixed: 'left' },
        { title: '客户名称', dataIndex: 'name', width: 180, fixed: 'left', sorter: true },
        { title: '负责人', dataIndex: 'ownerName', width: 120 },
        { title: '状态', dataIndex: 'status', width: 100, sorter: true },
        { title: '操作', valueType: 'option', width: 160, fixed: 'right' }
      ];
      return <TemplateListPage table={{ columns, dataSource: [], pagination: false, scroll: { x: 800 } }} pagination={{}} />;
    }`,
    'CustomerListPage.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /除序号列和操作列外.*sorter: true/);
});

test('组件审计阻断列表数据视图 Tab 缺少统计', () => {
  const result = runStrictAudit(
    `export function CustomerListPage() {
      const columns = [
        { title: '客户名称', dataIndex: 'name', width: 180, fixed: 'left', sorter: true }
      ];
      return <TemplateListPage
        titleExtra={<ViewTabs showCounts value="all" onChange={() => undefined} items={[
          { label: '全部客户', value: 'all' },
          { label: '我负责的', value: 'mine' }
        ]} />}
        table={{ columns, dataSource: [], pagination: false, scroll: { x: 400 } }}
        pagination={{}}
      />;
    }`,
    'CustomerListPage.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /列表数据视图 Tab.*count/);
});

test('组件审计允许非列表场景的 ViewTabs 不带统计', () => {
  const result = runStrictAudit(
    `export function CustomerDetailPage() {
      return <ViewTabs value="base" onChange={() => undefined} items={[
        { label: '基础信息', value: 'base' },
        { label: '操作记录', value: 'history' }
      ]} />;
    }`,
    'CustomerTabsPanel.tsx'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断列表数据视图不启用统计', () => {
  const result = runStrictAudit(
    `export function CustomerListPage() {
      const columns = [
        { title: '客户名称', dataIndex: 'name', width: 180, fixed: 'left', sorter: true }
      ];
      return <TemplateListPage
        titleExtra={<ViewTabs value="all" onChange={() => undefined} items={[
          { label: '全部客户', value: 'all' },
          { label: '我负责的', value: 'mine' }
        ]} />}
        table={{ columns, dataSource: [], pagination: false, scroll: { x: 400 } }}
        pagination={{}}
      />;
    }`,
    'CustomerListPage.tsx'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /列表页.*showCounts/);
});

test('组件审计阻断有状态详情缺少状态操作', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { return <TemplateDetailPage statusSection={{ items: [] }}><div /></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /statusAction/);
});

test('组件审计阻断业务页手工维护标题状态标签', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { return <TemplateDetailPage titleTags={<StatusTag />} statusSection={{ items: [] }} statusAction={<StatusConfirmAction />} />; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /statusSection\.items.*自动生成/);
});

test('组件审计阻断当前状态区使用自定义 children', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { return <TemplateDetailPage statusSection={{ children: <div>状态</div> }} statusAction={<StatusConfirmAction />} />; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /当前状态.*items/);
});

test('组件审计阻断详情右上角放置状态操作', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { return <TemplateDetailPage titleTags={<StatusTag />} statusSection={{ items: [] }} statusAction={<AdminTextAction>状态</AdminTextAction>} actions={<StatusChangeAction />}><div /></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /状态操作.*statusAction/);
});

test('组件审计阻断详情历史分组继续使用操作历史旧名称', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { return <TemplateDetailPage><TemplateDetailSection title="操作历史"><HistoryTimeline items={[]} /></TemplateDetailSection></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /HistoryTimeline.*变更历史/);
});

test('组件审计允许详情历史使用统一的变更历史名称', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { const { returnToSource } = usePageReturnNavigation("/customers"); return <TemplateDetailPage onBack={returnToSource}><HistoryTimelineSection items={[]} /></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断业务页手工控制 HistoryTimeline 展开状态', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { return <TemplateDetailPage><TemplateDetailSection title="变更历史"><HistoryTimeline items={[]} expandedKeys={keys} onExpandedKeysChange={setKeys} /></TemplateDetailSection></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /HistoryTimeline.*全部展开/);
});

test('组件审计阻断开启分类导航后存在未声明 sectionKey 的分组', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { return <TemplateDetailPage sectionNavigation><TemplateDetailSection title="基本信息" sectionKey="basic"><div /></TemplateDetailSection><TemplateDetailSection title="变更历史"><HistoryTimeline items={[]} /></TemplateDetailSection></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /分类导航.*sectionKey/);
});

test('组件审计阻断详情页直接使用 SearchTable', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { usePageReturnNavigation(); return <TemplateDetailPage><TemplateDetailSection title="关联数据"><SearchTable /></TemplateDetailSection></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /TemplateDetailTableSection/);
});

test('组件审计阻断详情页复用 TemplateListPage', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { usePageReturnNavigation(); return <TemplateDetailPage><TemplateDetailSection title="关联数据"><TemplateListPage embedded table={{ columns: [], dataSource: [] }} pagination={{}} /></TemplateDetailSection></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /TemplateDetailTableSection/);
});

test('组件审计阻断详情页用业务包装组件绕过详情表格组件', () => {
  const result = runStrictAuditFiles({
    'customer/pages/CustomerDetailPage.tsx': 'import { CustomerRelatedTable } from "../components/CustomerRelatedTable"; export function CustomerDetailPage() { usePageReturnNavigation(); return <TemplateDetailPage><CustomerRelatedTable /></TemplateDetailPage>; }',
    'customer/components/CustomerRelatedTable.tsx': 'import { RelatedList } from "./RelatedList"; export function CustomerRelatedTable() { return <RelatedList />; }',
    'customer/components/RelatedList.tsx': 'export function RelatedList() { return <TemplateListPage embedded table={{ columns: [], dataSource: [] }} pagination={{}} />; }'
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /CustomerRelatedTable.*TemplateDetailTableSection/);
});

test('组件审计只检查详情页实际引用的包装组件声明', () => {
  const result = runStrictAuditFiles({
    'customer/pages/CustomerDetailPage.tsx': 'import { CustomerSummary } from "../components/CustomerRelatedContent"; export function CustomerDetailPage() { usePageReturnNavigation(); return <TemplateDetailPage><CustomerSummary /></TemplateDetailPage>; }',
    'customer/components/CustomerRelatedContent.tsx': 'export function CustomerSummary() { return <DetailMetaList items={[]} />; } export function UnusedCustomerRelatedTable() { return <table><tbody /></table>; }'
  });
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断详情页用原生表格绕过详情表格组件', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { usePageReturnNavigation(); return <TemplateDetailPage><TemplateDetailSection title="关联数据"><table><tbody /></table></TemplateDetailSection></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /TemplateDetailTableSection/);
});

test('组件审计要求详情表格分组参与分类导航时声明 sectionKey', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { usePageReturnNavigation(); return <TemplateDetailPage sectionNavigation><TemplateDetailTableSection title="关联数据" table={{ columns: [], dataSource: [] }} /></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /TemplateDetailTableSection.*sectionKey/);
});

test('组件审计允许详情页通过 TemplateDetailTableSection 展示结构化数据', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { usePageReturnNavigation(); return <TemplateDetailPage sectionNavigation><TemplateDetailTableSection title="关联数据" sectionKey="related" table={{ columns: [], dataSource: [] }} /></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断业务页面直接使用状态弹窗或旧状态动作', () => {
  const modalResult = runStrictAudit('export function CustomerPage() { return <StatusFlowModal open />; }', 'CustomerPage.tsx');
  const legacyResult = runStrictAudit('export function CustomerPage() { return <StatusFlowAction />; }', 'CustomerPage.tsx');
  assert.equal(modalResult.status, 1);
  assert.equal(legacyResult.status, 1);
  assert.match(modalResult.stdout, /StatusChangeAction/);
  assert.match(legacyResult.stdout, /StatusFlowAction/);
});

test('组件审计允许完整的通用详情语义结构', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { const { returnToSource } = usePageReturnNavigation("/customers"); return <TemplateDetailPage onBack={returnToSource} title="客户详情" actions={<AdminButton>编辑</AdminButton>} statusSection={{ items: [{ label: "状态", value: <StatusTag status="enabled" /> }] }} statusAction={<StatusConfirmAction action="disable">停用</StatusConfirmAction>}><div /></TemplateDetailPage>; }'
  );
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断普通内容冒充详情状态语义', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { return <TemplateDetailPage statusSection={{ items: [{ label: "状态", value: <span>启用</span> }] }} statusAction={<AdminButton>状态</AdminButton>} />; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /StatusTag/);
  assert.match(result.stdout, /状态动作/);
});

test('组件审计阻断状态动作页面遗漏状态区', () => {
  const result = runStrictAudit(
    'export function CustomerDetailPage() { return <TemplateDetailPage titleTags={<StatusTag />} statusAction={<StatusConfirmAction action="disable" />} />; }'
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /statusSection/);
});

test('组件审计允许基于标准状态动作扩展的业务状态动作', () => {
  const result = runStrictAuditFiles({
    'customer/pages/CustomerListPage.tsx': 'import { CustomerStatusChangeAction } from "../components/CustomerStatusChangeAction"; export function CustomerListPage() { return <OperationColumnActions><CustomerStatusChangeAction variant="text" /></OperationColumnActions>; }',
    'customer/components/CustomerStatusChangeAction.tsx': 'export function CustomerStatusChangeAction(props) { return <StatusChangeAction {...props} />; }'
  });
  assert.equal(result.status, 0, result.stdout);
});

test('组件审计阻断只改名字但未调用公共组件的业务状态动作', () => {
  const result = runStrictAuditFiles({
    'customer/pages/CustomerListPage.tsx': 'import { CustomerStatusChangeAction } from "../components/CustomerStatusChangeAction"; export function CustomerListPage() { return <OperationColumnActions><CustomerStatusChangeAction variant="text" /></OperationColumnActions>; }',
    'customer/components/CustomerStatusChangeAction.tsx': 'export function CustomerStatusChangeAction() { return <AdminButton>状态变更</AdminButton>; }'
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /公共 StatusChangeAction/);
});

test('业务删除包装必须调用统一删除确认，不能只靠命名绕过', () => {
  for (const valid of [true, false]) {
    const result = runStrictAuditFiles({
      'customer/pages/CustomerListPage.tsx': 'import { CustomerDeleteConfirmAction } from "../components/CustomerDeleteConfirmAction"; export function CustomerListPage() { return <OperationColumnActions><CustomerDeleteConfirmAction variant="text" /></OperationColumnActions>; }',
      'customer/components/CustomerDeleteConfirmAction.tsx': valid ? 'export function CustomerDeleteConfirmAction(props) { return <DeleteConfirmAction {...props} />; }' : 'export function CustomerDeleteConfirmAction() { return <AdminButton>删除</AdminButton>; }'
    });
    assert.equal(result.status, valid ? 0 : 1, result.stdout);
    if (!valid) assert.match(result.stdout, /公共 DeleteConfirmAction/);
  }
});

test('操作列条件渲染与分组中的动作仍受统一文字动作审计', () => {
  for (const children of ['{allowed ? <AdminButton>编辑</AdminButton> : null}', '<><AdminButton>编辑</AdminButton></>']) {
    const result = runStrictAudit(`export function CustomerListPage() { return <OperationColumnActions>${children}</OperationColumnActions>; }`, 'CustomerListPage.tsx');
    assert.equal(result.status, 1);
    assert.match(result.stdout, /操作列.*文字操作/);
  }
  const valid = runStrictAudit('export function CustomerListPage() { return <OperationColumnActions>{allowed ? <AdminTextAction>编辑</AdminTextAction> : null}<><AdminTextAction>跟进</AdminTextAction></></OperationColumnActions>; }', 'CustomerListPage.tsx');
  assert.equal(valid.status, 0, valid.stdout);
});

test('字段输入审计阻断原始数值时间和选择控件及其导入别名', () => {
  const controls = [
    ['antd', 'InputNumber', 'AdminNumberInput'],
    ['antd', 'TimePicker', 'AdminTimePicker'],
    ['antd', 'Switch', 'AdminSwitch'],
    ['antd', 'Checkbox', 'AdminCheckbox'],
    ['antd', 'Radio', 'AdminRadio'],
    ['@ant-design/pro-components', 'ProFormDigit', 'AdminProFormNumber'],
    ['@ant-design/pro-components', 'ProFormSwitch', 'AdminSwitch']
  ];
  for (const [library, control, replacement] of controls) {
    for (const source of [
      `export function FieldEditor() { return <${control} />; }`,
      `export function FieldEditor() { return <${control}/>; }`,
      `import { ${control} as BusinessField } from '${library}'; export function FieldEditor() { return <BusinessField />; }`,
      `import * as Fields from '${library}'; export function FieldEditor() { return <Fields.${control} />; }`
    ]) {
      const result = runStrictAudit(source, 'FieldEditor.tsx');
      assert.equal(result.status, 1, source);
      assert.match(result.stdout, new RegExp(replacement));
    }
  }
});

test('字段输入审计要求新增基础输入控件进入弹窗字段项', () => {
  for (const control of ['AdminNumberInput', 'AdminTimePicker', 'AdminAutoComplete', 'AdminCheckboxGroup']) {
    const invalid = runStrictAudit(`export function FieldEditor() { return <AdminModal><${control} /></AdminModal>; }`, 'FieldEditor.tsx');
    const valid = runStrictAudit(`export function FieldEditor() { return <AdminDrawer><AdminFormItem name="value"><${control} /></AdminFormItem></AdminDrawer>; }`, 'FieldEditor.tsx');
    assert.equal(invalid.status, 1, control);
    assert.match(invalid.stdout, /AdminFormItem/);
    assert.equal(valid.status, 0, valid.stdout);
  }
});

test('字段输入审计阻断普通文本冒充明确的输入类型', () => {
  for (const [type, replacement] of [
    ['number', 'AdminNumberInput'], ['date', 'AdminDatePicker'], ['datetime-local', 'AdminDatePicker'],
    ['month', 'AdminDatePicker'], ['time', 'AdminTimePicker'], ['password', 'AdminPasswordInput'],
    ['checkbox', 'AdminCheckbox'], ['radio', 'AdminRadio']
  ]) {
    for (const field of [`<AdminInput type="${type}" />`, `<AdminProFormText name="value" fieldProps={{ type: '${type}' }} />`]) {
      const result = runStrictAudit(`export function FieldEditor() { return ${field}; }`, 'FieldEditor.tsx');
      assert.equal(result.status, 1, field);
      assert.match(result.stdout, new RegExp(replacement));
    }
  }
});

test('字段输入审计通过显式校验类型识别错误的文本控件', () => {
  for (const [type, replacement] of [
    ['number', 'AdminNumberInput'], ['integer', 'AdminNumberInput'], ['float', 'AdminNumberInput'],
    ['date', 'AdminDatePicker'], ['boolean', 'AdminSwitch'], ['array', 'AdminSelect'], ['enum', 'AdminSelect']
  ]) {
    const result = runStrictAudit(`export function FieldEditor() { return <AdminFormItem name="value" rules={[{ type: '${type}' }]}><AdminInput /></AdminFormItem>; }`, 'FieldEditor.tsx');
    assert.equal(result.status, 1, type);
    assert.match(result.stdout, new RegExp(replacement));
  }
  const proForm = runStrictAudit("export function FieldEditor() { return <AdminProFormText name=\"value\" rules={[{ type: 'number' }]} />; }", 'FieldEditor.tsx');
  assert.equal(proForm.status, 1);
  assert.match(proForm.stdout, /AdminProFormNumber/);
});

test('字段输入审计阻断文本控件配置静态选择项', () => {
  for (const props of ["options={[{ label: '启用', value: 1 }]}", "valueEnum={{ enabled: '启用' }}", "fieldProps={{ options: [] }}"]) {
    const result = runStrictAudit(`export function FieldEditor() { return <AdminProFormText name="value" ${props} />; }`, 'FieldEditor.tsx');
    assert.equal(result.status, 1, props);
    assert.match(result.stdout, /AdminProFormSelect/);
  }
});

test('字段输入审计识别底座文本和字段项的导入别名及命名空间', () => {
  const result = runStrictAudit(`
    import { AdminInput as TextField } from '../../components/admin';
    import * as Fields from '../../components/admin';
    export function FieldEditor() {
      return <Fields.AdminFormItem name="quantity" rules={[{ type: 'number' }]}><TextField /></Fields.AdminFormItem>;
    }
  `, 'FieldEditor.tsx');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /AdminNumberInput/);
});

test('字段输入审计要求布尔字段绑定 checked', () => {
  for (const control of ['AdminSwitch', 'AdminCheckbox']) {
    for (const binding of ['', 'valuePropName="value"']) {
      const result = runStrictAudit(`export function FieldEditor() { return <AdminFormItem name="enabled" ${binding}><${control} /></AdminFormItem>; }`, 'FieldEditor.tsx');
      assert.equal(result.status, 1, `${control} ${binding}`);
      assert.match(result.stdout, /valuePropName.*checked/);
    }
  }
});

test('字段输入审计检查动态字段路径和明确错误的 checked 映射', () => {
  for (const field of [
    '<AdminFormItem name={field.name}><AdminSwitch /></AdminFormItem>',
    '<AdminFormItem name="enabled" getValueProps={() => ({ value: true })}><AdminCheckbox /></AdminFormItem>',
    '<AdminFormItem name="enabled" getValueProps={undefined}><AdminSwitch /></AdminFormItem>'
  ]) {
    const result = runStrictAudit(`export function FieldEditor() { return ${field}; }`, 'FieldEditor.tsx');
    assert.equal(result.status, 1, field);
    assert.match(result.stdout, /valuePropName.*checked/);
  }
});

test('字段输入审计保留 checked 和自定义取值映射及非字段选择控件', () => {
  for (const field of [
    '<AdminFormItem name="enabled" valuePropName="checked"><AdminSwitch /></AdminFormItem>',
    '<AdminFormItem name="enabled" valuePropName={"checked"}><AdminCheckbox /></AdminFormItem>',
    '<AdminFormItem name="enabled" getValueProps={(value) => ({ checked: value })}><AdminSwitch /></AdminFormItem>',
    '<AdminFormItem name="enabled" getValueProps={mapChecked}><AdminCheckbox /></AdminFormItem>',
    '<AdminFormItem name="enabled" valuePropName={binding}><AdminSwitch /></AdminFormItem>',
    '<AdminFormItem name="tags"><AdminCheckboxGroup /></AdminFormItem>',
    '<AdminFormItem name="tags"><AdminCheckboxGroup><AdminCheckbox value="first" /></AdminCheckboxGroup></AdminFormItem>',
    '<AdminFormItem><AdminSwitch /></AdminFormItem>',
    '<AdminSwitch />'
  ]) {
    const result = runStrictAudit(`export function FieldEditor() { return ${field}; }`, 'FieldEditor.tsx');
    assert.equal(result.status, 0, result.stdout);
  }
});

test('字段输入审计阻断静态上下限矛盾和负长度精度', () => {
  for (const field of [
    '<AdminNumberInput min={10} max={1} />',
    '<AdminProFormNumber name="value" fieldProps={{ min: 10, max: 1 }} />',
    '<AdminInput maxLength={-1} />',
    '<AdminProFormTextArea name="value" fieldProps={{ maxLength: -1 }} />',
    '<AdminNumberInput precision={-1} />',
    '<AdminProFormMoney name="value" fieldProps={{ precision: -1 }} />',
    '<AdminFormItem name="value" rules={[{ min: 10, max: 1 }]}><AdminTextArea /></AdminFormItem>'
  ]) {
    const result = runStrictAudit(`export function FieldEditor() { return ${field}; }`, 'FieldEditor.tsx');
    assert.equal(result.status, 1, field);
    assert.match(result.stdout, /min.*max|maxLength|precision/);
  }
});

test('字段输入审计阻断必填星号没有任何校验规则', () => {
  for (const field of [
    '<AdminFormItem name="value" required><AdminInput /></AdminFormItem>',
    '<AdminProFormText name="value" required />',
    '<AdminProFormText name="value" required formItemProps={{ className: "field" }} />',
    '<AdminProFormTextArea name="value" required={true} rules={[]} />',
    '<AdminProFormNumber name="value" required />',
    '<AdminProFormMoney name="value" required />',
    '<AdminProFormSelect name="value" required />',
    '<AdminProFormDatePicker name="value" required />'
  ]) {
    const result = runStrictAudit(`export function FieldEditor() { return ${field}; }`, 'FieldEditor.tsx');
    assert.equal(result.status, 1, field);
    assert.match(result.stdout, /required.*rules/);
  }
});

test('字段输入审计保留已有必填规则自定义校验和动态规则', () => {
  const result = runStrictAudit(`export function FieldEditor() { return <>
    <AdminProFormText name="title" required rules={[{ required: true }]} />
    <AdminProFormTextArea name="remark" required rules={[{ validator: validateRemark }]} />
    <AdminProFormSelect name="kind" required rules={getRules()} />
    <AdminProFormText name="dynamic" required formItemProps={dynamicItemProps} />
    <AdminProFormText name="override" required formItemProps={{ required: false }} />
    <AdminFormItem name="title" required {...unknownProps}><AdminInput /></AdminFormItem>
    <AdminProFormNumber name="count" required={isRequired} />
    <AdminProFormText name="optional" required={false} />
    <AdminFormItem required><AdminInput /></AdminFormItem>
  </>; }`, 'FieldEditor.tsx');
  assert.equal(result.status, 0, result.stdout);
});

test('字段输入审计保留手机号编码数字枚举字符串金额和未知动态契约', () => {
  const result = runStrictAudit(`export function FieldEditor() { return <>
    <AdminInput name="phone" type="tel" inputMode="numeric" maxLength={11} />
    <AdminInput name="code" defaultValue="00123" />
    <AdminInput name="id" value="123" />
    <AdminInput type="email" /><AdminInput type="search" /><AdminInput type="text" />
    <AdminInput type={dynamicType} {...unknownProps} />
    <AdminInput type="number" {...unknownProps} />
    <AdminProFormText name="value" fieldProps={unknownProps} rules={unknownRules} options={unknownOptions} />
    <AdminProFormText name="value" fieldProps={{ type: 'number', ...unknownProps }} />
    <AdminInput min={1} max={10} />
    <AdminProFormSelect name="urgency" options={[{ label: '高', value: 1 }]} rules={[{ type: 'number' }]} />
    <AdminProFormMoney name="amount" fieldProps={{ stringMode: true, precision: 2, min: '0.01' }} />
    <AdminNumberInput min={minimum} max={maximum} precision={precision} />
    <AdminProFormTextArea name="remark" />
    <AdminFormItem name="enabled" {...unknownProps}><AdminSwitch /></AdminFormItem>
    <AdminInput readOnly disabled />
  </>; }`, 'FieldEditor.tsx');
  assert.equal(result.status, 0, result.stdout);
});

test('字段输入审计封闭原始 ProForm 输入家族并保留表单辅助能力', () => {
  for (const [control, replacement] of [
    ['ProFormField', 'AdminProForm'],
    ['ProFormSwitch', 'AdminSwitch'],
    ['ProFormCheckbox', 'AdminCheckbox'],
    ['ProFormCheckbox.Group', 'AdminCheckboxGroup'],
    ['ProFormRadio', 'AdminRadioGroup'],
    ['ProFormRadio.Group', 'AdminRadioGroup'],
    ['ProFormDateTimePicker', 'AdminProFormDatePicker'],
    ['ProFormDateRangePicker', 'AdminRangePicker'],
    ['ProFormDateTimeRangePicker', 'AdminRangePicker'],
    ['ProFormTimePicker', 'AdminTimePicker'],
    ['ProFormTreeSelect', 'AdminTreeSelect'],
    ['ProFormCascader', 'AdminCascader'],
    ['ProFormText.Password', 'AdminPasswordInput'],
    ['ProFormDigitRange', 'AdminNumberInput']
  ]) {
    const [exportName, ...members] = control.split('.');
    const suffix = members.length ? `.${members.join('.')}` : '';
    for (const source of [
      `export function FieldEditor() { return <${control}/>; }`,
      `import { ${exportName} as RawField } from '@ant-design/pro-components'; export function FieldEditor() { return <RawField${suffix}/>; }`,
      `import * as Pro from '@ant-design/pro-components'; export function FieldEditor() { return <Pro.${control}/>; }`
    ]) {
      const result = runStrictAudit(source, 'FieldEditor.tsx');
      assert.equal(result.status, 1, source);
      assert.match(result.stdout, new RegExp(replacement));
    }
  }
  const helpers = runStrictAudit(`
    import { ProForm, ProFormDependency, FieldContext } from '@ant-design/pro-components';
    import * as Pro from '@ant-design/pro-components';
    export function FieldEditor() {
      const [form] = ProForm.useForm();
      const [otherForm] = Pro.ProForm.useForm();
      return <FieldContext.Provider value={{ form, otherForm }}>
        <ProFormDependency name={['kind']}>{() => <AdminInput />}</ProFormDependency>
        <Pro.FieldContext.Provider value={{ form }}>
          <Pro.ProFormDependency name={['kind']}>{() => <AdminInput />}</Pro.ProFormDependency>
        </Pro.FieldContext.Provider>
      </FieldContext.Provider>;
    }
  `, 'FieldEditor.tsx');
  assert.equal(helpers.status, 0, helpers.stdout);
  const workbench = runStrictAuditFiles({
    'design-system/FieldExamples.tsx': 'export function FieldExamples() { return <ProFormField valueType="digit" />; }'
  });
  assert.equal(workbench.status, 0, workbench.stdout);
});
