import { useState } from 'react';
import {
  AdminSegmented,
  AdminProFormSelect,
  AdminProFormText,
  AdminProFormTextArea,
  TemplateFormPage,
  useAdminFeedback
} from '../../../../components/admin';
import { ComponentEntry } from '../components/ComponentEntry';

export function FormTemplateDemo() {
  const { message } = useAdminFeedback();
  const [demoState, setDemoState] = useState<'normal' | 'loading' | 'error' | 'notFound'>('normal');

  return (
    <div className="design-system-page__layout-pattern-template">
      <div className="design-system-page__input-panel-head">
        <h3>TemplateFormPage</h3>
        <ComponentEntry name="TemplateFormPage / TemplateFormSection / AdminProForm*" />
        <p>新增和编辑页统一从这个入口接入。用 layout 定义分组顺序、fields 提供字段控件，模板承接标题、保存取消、分组和网格；已有 children 组合方式继续支持。</p>
        <div className="design-system-page__template-mode-switch">
          <AdminSegmented
            size="small"
            value={demoState}
            options={[
              { label: '正常', value: 'normal' },
              { label: '加载中', value: 'loading' },
              { label: '加载失败', value: 'error' },
              { label: '记录不存在', value: 'notFound' }
            ]}
            onChange={(value) => setDemoState(value as typeof demoState)}
          />
        </div>
      </div>
      <div className="design-system-page__template-demo is-form">
        <TemplateFormPage<Record<string, unknown>>
          title="表单模板：新增用户"
          formId="design-system-template-form"
          loading={demoState === 'loading'}
          error={demoState === 'error' ? '表单数据加载失败，请稍后重试' : undefined}
          notFound={demoState === 'notFound'}
          onRetry={() => setDemoState('normal')}
          initialValues={{
            employeeNo: '10086',
            realName: '张三',
            phone: '13800000000',
            roleIds: ['admin'],
            remark: '按业务字段替换，不在页面里重写标题、按钮和分组样式。'
          }}
          onCancel={() => message.info('已触发表单模板取消')}
          onSubmit={async () => {
            message.success('已触发表单模板保存');
          }}
          layout={{ sections: [
            { title: '基本信息', fields: ['employeeNo', 'realName', 'phone', 'roleIds'] },
            { title: '补充信息', fields: ['remark'] }
          ] }}
          fields={{
            employeeNo: (
              <AdminProFormText
                className="admin-template-form-page__field"
                formItemProps={{ className: 'admin-template-form-page__field' }}
                name="employeeNo"
                label="工号"
                rules={[{ required: true, message: '请输入工号' }]}
              />
            ),
            realName: (
              <AdminProFormText
                className="admin-template-form-page__field"
                formItemProps={{ className: 'admin-template-form-page__field' }}
                name="realName"
                label="姓名"
                rules={[{ required: true, message: '请输入姓名' }]}
              />
            ),
            phone: (
              <AdminProFormText
                className="admin-template-form-page__field"
                formItemProps={{ className: 'admin-template-form-page__field' }}
                name="phone"
                label="手机号"
                rules={[{ required: true, message: '请输入手机号' }]}
              />
            ),
            roleIds: (
              <AdminProFormSelect
                className="admin-template-form-page__field"
                formItemProps={{ className: 'admin-template-form-page__field' }}
                name="roleIds"
                label="所属角色"
                mode="multiple"
                options={[
                  { label: '系统管理员', value: 'admin' },
                  { label: '业务管理员', value: 'operator' }
                ]}
                rules={[{ required: true, message: '请选择所属角色' }]}
              />
            ),
            remark: (
              <AdminProFormTextArea
                className="admin-template-form-page__field is-full"
                formItemProps={{ className: 'admin-template-form-page__field is-full' }}
                name="remark"
                label="备注"
                fieldProps={{ rows: 3 }}
              />
            )
          }}
        />
      </div>
    </div>
  );
}
