const { definition: ontologyDefinition, requiredMenus: ontologyMenus } = require('./ontologyQuery')
const { definition: completionDefinition, scopeDefinition: scopeCompletionDefinition } = require('./completionQuery')
const { MAINTENANCE_CONTRACT_STATUS_LABELS } = require('../services/productMaintenanceContractRules')
const { operationFormLayout } = require('./formLayouts')
const QUERY_TOOLS = [
  ['global_search', null],
  ['business_attachment_search', null],
  ['product_search', '/products'], ['product_get', '/products'], ['product_history', '/products'],
  ['product_maintenance_contract_search', '/products'], ['product_maintenance_contract_get', '/products'],
  ['project_search', '/projects'], ['project_get', '/projects'], ['project_history', '/projects'],
  ['stage_plan_templates', '/projects'], ['stage_plan_search', '/projects'], ['stage_plan_get', '/projects'], ['stage_plan_history', '/projects'],
  ['contract_search', '/projects'], ['contract_get', '/projects'], ['payment_search', '/projects'],
  ['requirement_search', '/requirements'], ['requirement_get', '/requirements'], ['requirement_history', '/requirements'],
  ['task_search', '/tasks'], ['task_get', '/tasks'], ['task_history', '/tasks'],
  ['follow_up_record_list', null],
  ['bug_search', '/bugs'], ['bug_get', '/bugs'], ['bug_history', '/bugs'],
  ['work_order_search', '/work-orders'], ['work_order_get', '/work-orders'], ['work_order_history', '/work-orders'],
  ['business_options', null],
  ['business_analyze', null],
  ['business_period_analysis', null],
]

const ACTION_TOOLS = [
  ['product_create', '/products'], ['product_update', '/products'], ['product_change_status', '/products'], ['product_delete', '/products'],
  ['product_maintenance_contract_create', '/products'], ['product_maintenance_contract_update', '/products'],
  ['product_maintenance_contract_delete', '/products'], ['product_maintenance_contract_terminate', '/products'],
  ['product_maintenance_contract_attachment_upload', '/products'], ['product_maintenance_contract_attachment_delete', '/products'],
  ['project_create', '/projects'], ['project_update', '/projects'], ['project_change_priority', '/projects'], ['project_change_status', '/projects'], ['project_delete', '/projects'],
  ['stage_apply_template', '/projects'], ['stage_create', '/projects'], ['stage_update', '/projects'], ['stage_reorder', '/projects'], ['stage_delete', '/projects'],
  ['stage_item_create', '/projects'], ['stage_item_batch_create', '/projects'], ['stage_item_update', '/projects'],
  ['stage_item_reorder', '/projects'], ['stage_item_change_status', '/projects'], ['stage_item_adjust', '/projects'], ['stage_item_delete', '/projects'],
  ['contract_create', '/projects'], ['contract_update', '/projects'], ['contract_delete', '/projects'],
  ['payment_create', '/projects'], ['payment_update', '/projects'], ['payment_delete', '/projects'],
  ['requirement_create', '/requirements'], ['requirement_update', '/requirements'], ['requirement_change_priority', '/requirements'], ['requirement_change_status', '/requirements'], ['requirement_delete', '/requirements'],
  ['task_create', '/tasks'], ['task_create_subtask', '/tasks'], ['task_update', '/tasks'], ['task_assign', '/tasks'], ['task_change_priority', '/tasks'], ['task_change_status', '/tasks'], ['task_delete', '/tasks'],
  ['bug_create', '/bugs'], ['bug_update', '/bugs'], ['bug_assign', '/bugs'], ['bug_change_status', '/bugs'], ['bug_delete', '/bugs'],
  ['work_order_create', '/work-orders'], ['work_order_update', '/work-orders'], ['work_order_assign', '/work-orders'], ['work_order_change_status', '/work-orders'], ['work_order_delete', '/work-orders'],
  ['contract_attachment_upload', '/projects'], ['contract_attachment_delete', '/projects'],
  ['stage_delivery_upload', '/projects'], ['stage_delivery_delete', '/projects'],
  ['follow_up_record_create', null], ['follow_up_record_update', null], ['follow_up_record_delete', null],
  ['business_attachment_upload', null], ['business_attachment_delete', null],
]
const BATCH_ACTIONS = Object.freeze({
  task_batch_change_status: 'task_change_status',
  bug_batch_change_status: 'bug_change_status',
  work_order_batch_change_status: 'work_order_change_status',
  task_batch_delete: 'task_delete',
  bug_batch_delete: 'bug_delete',
  work_order_batch_delete: 'work_order_delete',
  task_batch_change_priority: 'task_change_priority',
})
for (const [name, single] of Object.entries(BATCH_ACTIONS)) {
  ACTION_TOOLS.push([name, ACTION_TOOLS.find(([command]) => command === single)[1]])
}

const SOURCE_TARGET_ACTIONS = new Set(['task_create', 'task_update', 'bug_create', 'bug_update'])
const UPDATE_ACTIONS = new Set(ACTION_TOOLS.map(([name]) => name).filter((name) => name.endsWith('_update')))

const ENUMS = {
  binary: { values: [0, 1], text: '0=否，1=是' },
  enabled: { values: [0, 1], text: '0=停用，1=启用' },
  priority: { values: [0, 1, 2], text: '0=低，1=中，2=高' },
  sourceType: { values: [1, 2], text: '1=项目，2=需求' },
  taskSourceType: { values: [1, 2, 3], text: '1=项目，2=需求，3=日常任务（不关联项目或需求）' },
  requirementType: { values: [1, 2, 3, 4], text: '1=上会立项，2=需求提报，3=预研，4=直接实施' },
  commonStatus: { values: [0, 1, 2, 3, 4], text: '0=未开始，1=进行中，2=已完成，3=已暂停，4=已关闭' },
  taskStatus: { values: [0, 1, 2, 3, 4], text: '0=待处理，1=处理中，2=已完成，3=已暂停，4=已关闭' },
  bugStatus: { values: [0, 1, 2, 3], text: '0=新建，1=已修复，2=已关闭，3=被激活' },
  workOrderStatus: { values: [0, 1, 2, 3, 4, 5], text: '0=待处理，1=处理中，2=已解决，3=已关闭，4=已暂停，5=被激活' },
  requirementStatus: {
    values: [0, 1, 2, 3, 10, 11, 12, 13, 20, 21, 22, 30, 31, 32, 33, 34, 35, 36, 37],
    text: '0=上会评估，1=需求上会，2=上会通过，3=过会未通过，10=提报评估，11=需求审批，12=审批通过，13=审批未通过，20=需求验证，21=预研通过，22=预研不通过，30=需求整理，31=实施中，32=试运行，33=已完成，34=已完成未使用，35=暂停，36=已转项目，37=已关闭',
  },
  severity: { values: [1, 2, 3, 4], text: '1=低，2=中，3=高，4=致命' },
  urgency: { values: [0, 1, 2], text: '0=低，1=中，2=高' },
}

const described = (schema, description) => ({ ...schema, description })
const enumField = (entry, label) => described({ type: 'integer', enum: entry.values }, `${label}：${entry.text}`)
const stringField = described({ type: 'string' }, '文本')
const nullableStringField = described({ type: ['string', 'null'] }, '文本；不填写时可为 null')
const idField = described({
  type: ['integer', 'string', 'null'],
  minimum: 1,
  pattern: '^[1-9]\\d*$',
}, '正整数业务记录标识；应先用查询工具定位，不要猜测')
const arrayIdField = described({
  type: ['integer', 'string'],
  minimum: 1,
  pattern: '^[1-9]\\d*$',
}, '正整数业务记录标识')
const scalarField = described({ type: ['string', 'number', 'integer', 'boolean', 'null'] }, '筛选值')
const idArrayField = described({ type: 'array', items: arrayIdField, minItems: 1, maxItems: 500 }, '业务记录标识列表，至少一项')
const optionalIdArrayField = described({ type: 'array', items: arrayIdField, minItems: 0, maxItems: 500 }, '业务记录标识列表；传空数组表示清空')
const controlProperties = {
  mode: described({ type: 'string', enum: ['preview', 'execute'] }, '操作模式，必须显式传递：preview=仅预览，execute=确认后执行'),
  confirmation_id: described({ type: 'string', format: 'uuid' }, '预览返回的一次性确认号；execute 时必填'),
  idempotency_key: described({ type: 'string', minLength: 1, maxLength: 100 }, '由智能体自动生成的新增、上传或批量操作幂等键，不要询问用户；同一次 preview 和 execute 必须保持一致'),
}

const FIELD_DESCRIPTIONS = {
  keyword: '全局关键词；不填写时查询全部有权限数据',
  page: '页码，从 1 开始',
  page_size: '每页条数，1 至 100',
  sort_field: '排序字段；仅可使用工具说明中支持的字段',
  sort_order: '排序方向：asc=升序，desc=降序',
  view: '人员视角：mine=我负责的，joined=我参与的',
  status: '状态',
  is_overdue: '逾期筛选：0=未逾期，1=逾期',
  name: '名称',
  title: '标题',
  description: '详细描述',
  problem_desc: '问题描述',
  result_desc: '处理结果',
  owner_id: '负责人用户标识；先用 business_options(option_type=user) 定位',
  owner_ids: '负责人用户标识列表；先用 business_options(option_type=user) 定位，至少一人',
  member_ids: '项目成员用户标识列表；先用 business_options(option_type=user) 定位，传空数组表示清空',
  collaborator_ids: '协作人用户标识列表；先用 business_options(option_type=user) 定位，传空数组表示清空',
  assignee_id: '指派处理人用户标识；先用 business_options(option_type=user) 定位',
  follower_id: '跟进人用户标识；先用 business_options(option_type=user) 定位',
  handler_id: '经办人用户标识；先用 business_options(option_type=user) 定位',
  creator_id: '创建人用户标识；先用 business_options(option_type=user) 定位',
  product_id: '产品标识；新增或编辑业务单据时，必须先用 product_search(status=1) 选择启用产品',
  project_id: '项目标识；先用 project_search 定位',
  requirement_id: '需求标识；先用 requirement_search 定位',
  stage_id: '项目阶段标识；先用 stage_plan_search 或 business_get(domain=stage_plan) 定位',
  item_id: '阶段关键事项标识；先用 stage_plan_search 或 business_get(domain=stage_plan) 定位',
  payment_id: '付款记录标识；先用 payment_search 定位',
  contract_id: '产品运维合同标识；先用 product_maintenance_contract_search 或 business_get(domain=product_maintenance_contract) 定位',
  supplier_id: '供应商档案标识；先用 business_options(option_type=supplier) 定位',
  problem_type: '工单问题类型档案标识；先用 business_options(option_type=work_order_problem_type) 定位',
  task_type: '任务类型档案标识；先用 business_options(option_type=task_type) 定位',
  bug_type_id: 'BUG类型档案标识；先用 business_options(option_type=bug_type) 定位',
  resolution_id: 'BUG解决方案档案标识；先用 business_options(option_type=bug_resolution) 定位',
  source_type: `关联类型：${ENUMS.sourceType.text}`,
  priority: `优先级：${ENUMS.priority.text}`,
  requirement_type: `需求类型：${ENUMS.requirementType.text}`,
  severity: `严重程度：${ENUMS.severity.text}`,
  urgency: `紧急程度：${ENUMS.urgency.text}`,
  requires_delivery_file: '是否要求交付文件：0=不要求，1=要求',
  expected_end_date: '预计完成日期，格式 YYYY-MM-DD',
  start_date: '计划开始日期，格式 YYYY-MM-DD',
  actual_end_date: '实际完成日期，格式 YYYY-MM-DD；完成状态时按规则必填',
  close_date: '关闭日期，格式 YYYY-MM-DD；关闭状态时必填',
  close_reason: '关闭原因，最多 200 字；关闭状态时必填',
  suspend_date: '暂停日期，格式 YYYY-MM-DD；暂停状态时必填',
  pause_date: '暂停日期，格式 YYYY-MM-DD；暂停状态时必填',
  suspend_reason: '暂停原因，最多 200 字；暂停状态时必填',
  pause_reason: '暂停原因，最多 200 字；需求或关键事项暂停时必填',
  resolved_date: '解决日期，格式 YYYY-MM-DD；BUG变为已修复时必填',
  closed_date: '关闭日期，格式 YYYY-MM-DD；BUG变为已关闭时必填',
  resolve_date: '解决日期，格式 YYYY-MM-DD；工单变为已解决时必填',
  original_due_date: '原计划完成日期，格式 YYYY-MM-DD',
  new_due_date: '调整后的完成日期，格式 YYYY-MM-DD',
  signed_date: '合同签订日期，格式 YYYY-MM-DD',
  service_start_date: '运维合同服务开始日期，格式 YYYY-MM-DD；续签时必须晚于上一份合同实际结束日期',
  service_end_date: '运维合同服务结束日期，格式 YYYY-MM-DD；不得早于服务开始日期',
  termination_date: '合同终止日期，格式 YYYY-MM-DD；必须在服务开始与结束日期之间',
  termination_reason: '合同终止原因，必填且最多500字',
  attachments: '新增运维合同的附件列表，1至10项；每项提供文件名称、受信任URL及可选MIME类型',
  submit_date: '提出日期，格式 YYYY-MM-DD',
  submit_time: '提出时间，格式 YYYY-MM-DD 或 ISO 8601 日期时间',
  payment_month: '付款月份，格式 YYYY-MM，不能晚于当前月份',
  contract_amount: '合同金额，必须大于 0',
  payment_amount: '付款金额，必须大于 0',
  ids: '待批量处理的业务记录标识列表',
  moved_id: '本次被移动的业务记录标识；必须包含在 ids 中',
  parent_id: '父任务标识；先用 task_search 定位',
  completion_status: '完成情况说明；需求完成时必填',
  activation_reason: '激活原因；恢复激活时必填',
  reason: '调整原因',
  file_url: '已上传到受信任 OSS 的文件URL；PMIS只通过URL读取文件，不接受Base64文件内容',
  id: '业务记录标识；先用对应查询工具定位，不要猜测',
  target_type: '跟进对象类型：project=项目，requirement=需求，task=任务',
  target_id: '跟进对象标识；先用对应项目、需求或任务查询工具定位',
  follow_up_id: '跟进记录标识；先用 follow_up_record_list 定位',
  content: '跟进内容，必填且不能超过200字',
}

function withDescription(name, schema) {
  return { ...schema, description: FIELD_DESCRIPTIONS[name] || schema.description || `${name} 参数` }
}

function fields(names, overrides = {}) {
  return Object.fromEntries(names.map((name) => [name, withDescription(name, overrides[name] || scalarField)]))
}

const PERIOD_PRESETS = ['day', 'workday', 'week', 'month', 'quarter', 'year', 'custom']
const PERIOD_BUSINESS_TYPES = ['project', 'requirement', 'stage_plan', 'task', 'bug', 'work_order']
const { PERIOD_SECTIONS, PERIOD_DETAIL_METRICS } = require('../services/mcpPeriodConstants')
const PERSON_RELATIONS = ['business_role', 'creator', 'updater', 'operator']

function periodInputSchema(description) {
  const properties = {
    preset: described({ type: 'string', enum: PERIOD_PRESETS }, '周期类型；custom 必须提供起止日期，其他类型仅使用锚点和偏移'),
    anchor_date: described({ type: 'string', format: 'date' }, '非自定义周期锚点；不传时使用上海时区当天'),
    offset: described({ type: 'integer', minimum: -1000, maximum: 1000 }, '非自定义周期偏移；0为锚点周期，-1为前一周期'),
    start_date: described({ type: 'string', format: 'date' }, '自定义区间开始日期；必须是真实的 YYYY-MM-DD 日期'),
    end_date: described({ type: 'string', format: 'date' }, '自定义区间结束日期；不得早于开始日期，不自动交换起止日期'),
  }
  return {
    type: 'object', description, properties, required: ['preset'], additionalProperties: false,
    oneOf: [
      {
        properties: { preset: { const: 'custom' }, start_date: {}, end_date: {} },
        required: ['preset', 'start_date', 'end_date'], additionalProperties: false,
      },
      {
        properties: { preset: { enum: PERIOD_PRESETS.filter(preset => preset !== 'custom') }, anchor_date: {}, offset: {} },
        required: ['preset'], additionalProperties: false,
      },
    ],
  }
}

function periodDetailInputSchema() {
  const pagination = {
    page: described({ type: 'integer', minimum: 1, default: 1 }, '明细页码，从1开始；翻页时其他分析参数必须保持一致'),
    page_size: described({ type: 'integer', minimum: 1, maximum: 100, default: 50 }, '明细每页条数，默认50，最多100；同一轮翻页必须保持一致，改大小须从第一页重新查询'),
    dataset_token: described({ type: 'string', pattern: '^[a-f0-9]{64}$' }, '第一页返回details.datasetToken；第二页起必须原样携带。数据、身份、分析条件或页大小变化时返回MCP_DATA_CHANGED，须从第一页重新查询，不混合旧页'),
  }
  return {
    type: 'object',
    description: '同一分析口径的完整明细分页；提供后仅返回 resolved_periods、data_cutoff、coverage、details，不重复聚合。第二页起须携带dataset_token。plan 要求 plan_period；people 不传 metric。',
    properties: {
      source: described({ type: 'string', enum: [...Object.keys(PERIOD_DETAIL_METRICS), 'people'] }, '明细来源：flow=期间流量，stock=当前存量，plan=区间计划，risk=当前风险，people=业务关联人员'),
      metric: described({ type: 'string', enum: [...new Set(Object.values(PERIOD_DETAIL_METRICS).flat())] }, '除people外必填；可用指标由source分支限定'),
      ...pagination,
    },
    required: ['source'], additionalProperties: false,
    allOf: [{
      if: { required: ['page'], properties: { page: { type: 'integer', minimum: 2 } } },
      then: { required: ['dataset_token'] },
    }],
    oneOf: [...Object.entries(PERIOD_DETAIL_METRICS), ['people', null]].map(([source, metrics]) => ({
      type: 'object',
      properties: {
        source: { const: source },
        ...(metrics ? { metric: { type: 'string', enum: metrics } } : {}),
        ...Object.fromEntries(Object.keys(pagination).map(field => [field, {}])),
      },
      required: metrics ? ['source', 'metric'] : ['source'], additionalProperties: false,
    })),
  }
}

const querySchemas = {
  global_search: fields(['keyword', 'page_size']),
  business_attachment_search: {
    keyword: withDescription('keyword', { type: 'string' }),
    attachment_type: described({
      type: 'string',
      enum: ['stage_delivery', 'project_contract', 'product_maintenance_contract', 'requirement_attachment', 'project_attachment', 'task_attachment', 'bug_attachment', 'work_order_attachment'],
    }, '附件类型：阶段交付文件、项目合同附件、产品运维合同附件，或需求、项目、任务、BUG、运维工单附件'),
    project_id: withDescription('project_id', idField),
    product_id: withDescription('product_id', idField),
    business_id: described(idField, '所属业务记录标识，例如需求、关键事项或合同的ID'),
    page: withDescription('page', { type: 'integer', minimum: 1 }),
    page_size: withDescription('page_size', { type: 'integer', minimum: 1, maximum: 100 }),
  },
  product_search: fields(['name', 'owner_ids', 'status', 'creator_id', 'created_at_from', 'created_at_to', 'sort_field', 'sort_order', 'page', 'page_size']),
  product_maintenance_contract_search: fields(['keyword', 'product_id', 'supplier_id', 'status', 'signed_date_from', 'signed_date_to', 'service_start_date_from', 'service_start_date_to', 'service_end_date_from', 'service_end_date_to', 'sort_field', 'sort_order', 'page', 'page_size']),
  project_search: fields(['name', 'product_id', 'requirement_id', 'owner_id', 'member_ids', 'priority', 'status', 'is_overdue', 'expected_end_date_from', 'expected_end_date_to', 'creator_id', 'created_at_from', 'created_at_to', 'view', 'sort_field', 'sort_order', 'page', 'page_size']),
  stage_plan_search: fields(['keyword', 'project_id', 'owner_id', 'status', 'is_overdue', 'view', 'sort_field', 'sort_order', 'page', 'page_size']),
  contract_search: fields(['keyword', 'project_id', 'supplier_id', 'signed_date_from', 'signed_date_to', 'sort_field', 'sort_order', 'page', 'page_size']),
  payment_search: fields(['keyword', 'project_id', 'stage_id', 'handler_id', 'payment_month_from', 'payment_month_to', 'sort_field', 'sort_order', 'page', 'page_size']),
  requirement_search: fields(['title', 'product_id', 'owner_id', 'requirement_type', 'priority', 'status', 'is_overdue', 'submitter_name', 'submit_date_from', 'submit_date_to', 'expected_end_date_from', 'expected_end_date_to', 'creator_id', 'created_at_from', 'created_at_to', 'view', 'sort_field', 'sort_order', 'page', 'page_size']),
  task_search: fields(['name', 'source_type', 'project_id', 'requirement_id', 'task_type', 'priority', 'status', 'is_overdue', 'owner_id', 'expected_end_date_from', 'expected_end_date_to', 'creator_id', 'created_at_from', 'created_at_to', 'view', 'sort_field', 'sort_order', 'page', 'page_size']),
  follow_up_record_list: fields(['target_type', 'target_id']),
  bug_search: fields(['title', 'source_type', 'project_id', 'requirement_id', 'bug_type_id', 'severity', 'status', 'assignee_id', 'creator_id', 'created_at_from', 'created_at_to', 'view', 'sort_field', 'sort_order', 'page', 'page_size']),
  work_order_search: fields(['problem_desc', 'product_id', 'problem_type', 'urgency', 'status', 'is_overdue', 'follower_id', 'submitter_name', 'submit_time_from', 'submit_time_to', 'expected_resolve_date_from', 'expected_resolve_date_to', 'creator_id', 'created_at_from', 'created_at_to', 'view', 'sort_field', 'sort_order', 'page', 'page_size']),
  business_options: {
    option_type: described({
      type: 'string',
      enum: ['user', 'task_type', 'bug_type', 'bug_resolution', 'work_order_problem_type', 'supplier'],
    }, '选项类型：user=有效用户，task_type=任务类型，bug_type=BUG类型，bug_resolution=BUG解决方案，work_order_problem_type=工单问题类型，supplier=供应商'),
    person_scope: described({ type: 'string', enum: ['self'] }, 'self=当前已验签的登录员工，仅用于 user，且不传 keyword'),
    keyword: described({ type: 'string' }, '选项名称关键词；不填写时查询全部有效选项'),
    page: described({ type: 'integer', minimum: 1 }, FIELD_DESCRIPTIONS.page),
    page_size: described({ type: 'integer', minimum: 1, maximum: 100 }, FIELD_DESCRIPTIONS.page_size),
  },
  business_analyze: {
    domain: described({ type: 'string', enum: ['product', 'project', 'requirement', 'task', 'bug', 'work_order', 'contract', 'payment'] }, '统计业务领域'),
    metric: described({ type: 'string', enum: ['count', 'overdue_count', 'amount_sum', 'status_distribution'] }, '统计指标；overdue_count按当前业务状态、有效计划日期及上海今天计算，不依赖缓存逾期标记；日期筛选仍按创建时间，不是期间进入逾期'),
    date_from: described({ type: 'string', format: 'date' }, '创建日期开始，格式 YYYY-MM-DD'),
    date_to: described({ type: 'string', format: 'date' }, '创建日期结束，格式 YYYY-MM-DD'),
    status: described({ type: 'integer' }, '业务状态；可选值由业务领域决定'),
  },
  business_period_analysis: {
    analysis_period: periodInputSchema('实际变化统计区间；与计划、风险、对比区间分别解析，不共享或覆盖时间范围'),
    sections: described({ type: 'array', minItems: 1, maxItems: PERIOD_SECTIONS.length, uniqueItems: true,
      items: { type: 'string', enum: PERIOD_SECTIONS },
    }, '按需选择返回内容块；不传保持原完整结果。只查询数量可选择period_flows或current_stock，不必获取人员、风险和财务。report_people指业务关联人员，不是报告专用名单。detail_query存在时由明细来源决定返回，sections不影响分页口径'),
    plan_period: periodInputSchema('可选计划区间；按当前有效计划日期统计，不还原历史计划版本'),
    risk_period: periodInputSchema('可选临期风险区间；不传时默认查询数据截止日起七天内到期事项'),
    comparison_period: periodInputSchema('可选对比区间；只比较期间流量'),
    completion_cutoff: described({ type: 'string', format: 'date' }, '计划完成观察截止日，需同时提供plan_period；默认计划结束日与上海时区当天的较早者，不得晚于当天。按实际完成日期判断截至该日已完成或待完成，与流量时间口径无关。'),
    event_time_basis: described({ type: 'string', enum: ['actual', 'recorded'], default: 'actual' }, '期间流量归属：actual=完成、修复等采用业务实际日期，recorded=采用变更登记日期；无独立实际日期的事件使用登记日期。当前存量不受此参数影响。'),
    business_types: described({
      type: 'array', minItems: 1, maxItems: 6,
      items: { type: 'string', enum: PERIOD_BUSINESS_TYPES },
    }, '业务类型；不传时统计授权六类工作；stage_plan 指阶段关键事项，不是项目阶段容器，task 包含子任务'),
    filters: described({
      type: 'object',
      properties: {
        product_ids: described({ type: 'array', maxItems: 100, items: { type: 'integer', minimum: 1 } }, '产品标识列表'),
        project_ids: described({ type: 'array', maxItems: 100, items: { type: 'integer', minimum: 1 } }, '项目标识列表'),
        requirement_ids: described({ type: 'array', maxItems: 100, items: { type: 'integer', minimum: 1 } }, '需求标识列表'),
        person_ids: described({ type: 'array', maxItems: 100, items: { type: 'integer', minimum: 1 } }, '人员标识列表；关联含义由person_relation指定，多人按任一匹配'),
        person_scope: described({ type: 'string', enum: ['self'] }, 'self=当前已鉴权用户；与person_ids互斥，不能传入他人身份。查询本人在办/计划时搭配person_relation=business_role；不传则沿用授权范围和显式人员筛选'),
        person_relation: described({ type: 'string', enum: ['related', ...PERSON_RELATIONS], default: 'related' }, '人员筛选关系：related=业务角色、创建人、更新人或分析期操作人的并集；business_role=负责人/成员/协作人/指派人/跟进人；creator=创建人；updater=最后更新人；operator=分析期实际操作人。不是绩效归属。'),
        statuses: described({ type: 'array', maxItems: 50, items: { type: 'integer' } }, '业务状态代码列表'),
        priorities: described({ type: 'array', maxItems: 10, items: { type: 'integer' } }, '优先级、严重程度或紧急程度代码列表'),
        only_overdue: described({ type: 'boolean' }, '是否只统计当前逾期记录'),
        only_paused: described({ type: 'boolean' }, '是否只统计当前暂停记录'),
      },
      additionalProperties: false,
      allOf: [{
        if: { required: ['person_scope'], properties: { person_scope: { const: 'self' } } },
        then: { properties: { person_ids: false } },
      }],
    }, '结构化筛选；不接受任意字段或表达式'),
    group_by: described({
      type: 'array', maxItems: 3,
      items: { type: 'string', enum: ['business_type', 'product', 'project', 'requirement', 'person', 'status', 'priority', 'plan_date'] },
    }, '归并维度，最多三个'),
    metrics: described({
      type: 'array', maxItems: PERIOD_DETAIL_METRICS.flow.length,
      items: { type: 'string', enum: PERIOD_DETAIL_METRICS.flow },
    }, '期间流量指标；closed按每期实际关闭过的事项去重，不传时返回全部默认指标'),
    trend_granularity: described({ type: 'string', enum: ['day', 'week', 'month', 'quarter', 'year'] }, '趋势时间粒度'),
    detail_limit: described({ type: 'integer', minimum: 0, maximum: 100 }, '正常统计模式每类变化和风险候选最多返回条数；0只返回总数。detail_query模式改由page_size控制，与此候选上限无关'),
    detail_query: periodDetailInputSchema(),
  },
}

const { SORT_FIELDS } = require('./sortFields')

const ANALYSIS_BRANCHES = {
  product: { label: '产品', metrics: ['count', 'status_distribution'], status: ENUMS.enabled },
  project: { label: '项目', metrics: ['count', 'overdue_count', 'status_distribution'], status: ENUMS.commonStatus },
  requirement: { label: '需求', metrics: ['count', 'overdue_count', 'status_distribution'], status: ENUMS.requirementStatus },
  task: { label: '任务', metrics: ['count', 'overdue_count', 'status_distribution'], status: ENUMS.taskStatus },
  bug: { label: 'BUG', metrics: ['count', 'status_distribution'], status: ENUMS.bugStatus },
  work_order: { label: '工单', metrics: ['count', 'overdue_count', 'status_distribution'], status: ENUMS.workOrderStatus },
  contract: { label: '合同', metrics: ['count', 'amount_sum'] },
  payment: { label: '付款', metrics: ['count', 'amount_sum'] },
}

const getByIdTools = new Set([
  'product_get', 'product_history', 'product_maintenance_contract_get', 'project_get', 'project_history',
  'requirement_get', 'requirement_history', 'task_get', 'task_history',
  'bug_get', 'bug_history', 'work_order_get', 'work_order_history',
])
const projectIdTools = new Set(['stage_plan_get', 'stage_plan_history', 'stage_plan_templates', 'contract_get'])

const actionFields = {
  stage_apply_template: ['project_id', 'template_id', 'owner_id', 'original_due_date', 'item_overrides'],
  product_create: ['name', 'description', 'owner_id'],
  product_update: ['id', 'name', 'description', 'owner_id'],
  product_change_status: ['id', 'status'],
  product_delete: ['id'],
  project_create: ['name', 'description', 'product_id', 'requirement_id', 'owner_id', 'member_ids', 'start_date', 'expected_end_date', 'progress_text', 'risk_text'],
  project_update: ['id', 'requirement_release', 'name', 'description', 'product_id', 'requirement_id', 'owner_id', 'member_ids', 'start_date', 'expected_end_date', 'progress_text', 'risk_text'],
  project_change_priority: ['id', 'priority'],
  project_change_status: ['id', 'status', 'actual_end_date', 'suspend_date', 'suspend_reason', 'close_date', 'close_reason'],
  project_delete: ['id', 'requirement_release'],
  requirement_create: ['title', 'description', 'requirement_type', 'product_id', 'owner_id', 'submitter_name', 'submitter_dept', 'submit_date', 'start_date', 'expected_end_date', 'attachments'],
  requirement_update: ['id', 'title', 'description', 'requirement_type', 'product_id', 'owner_id', 'submitter_name', 'submitter_dept', 'submit_date', 'start_date', 'expected_end_date'],
  requirement_change_priority: ['id', 'priority'],
  requirement_change_status: ['id', 'status', 'actual_end_date', 'completion_status', 'pause_date', 'pause_reason', 'close_date', 'close_reason'],
  requirement_delete: ['id'],
  task_create: ['name', 'description', 'source_type', 'project_id', 'requirement_id', 'task_type', 'owner_ids', 'start_date', 'expected_end_date'],
  task_create_subtask: ['parent_id', 'name', 'description', 'task_type', 'owner_ids', 'start_date', 'expected_end_date'],
  task_update: ['id', 'name', 'description', 'source_type', 'project_id', 'requirement_id', 'task_type', 'owner_ids', 'start_date', 'expected_end_date'],
  task_assign: ['ids', 'owner_ids'],
  task_change_priority: ['id', 'priority'],
  task_change_status: ['id', 'status', 'actual_end_date', 'suspend_date', 'suspend_reason', 'close_date', 'close_reason'],
  task_delete: ['id'],
  bug_create: ['title', 'description', 'source_type', 'project_id', 'requirement_id', 'bug_type_id', 'severity', 'assignee_id'],
  bug_update: ['id', 'title', 'description', 'source_type', 'project_id', 'requirement_id', 'bug_type_id', 'severity', 'assignee_id'],
  bug_assign: ['ids', 'assignee_id'],
  bug_change_status: ['id', 'status', 'resolution_id', 'resolved_date', 'closed_date', 'activation_reason', 'assignee_id'],
  bug_delete: ['id'],
  work_order_create: ['product_id', 'problem_type', 'problem_desc', 'follower_id', 'urgency', 'expected_resolve_date', 'submitter_name', 'submitter_dept', 'submit_time'],
  work_order_update: ['id', 'product_id', 'problem_type', 'problem_desc', 'follower_id', 'urgency', 'expected_resolve_date', 'submitter_name', 'submitter_dept', 'submit_time'],
  work_order_assign: ['ids', 'follower_id'],
  work_order_change_status: ['id', 'status', 'resolve_date', 'result_desc', 'suspend_date', 'suspend_reason', 'activation_reason', 'close_date', 'close_reason'],
  work_order_delete: ['id'],
  stage_create: ['project_id', 'name', 'description'],
  stage_update: ['project_id', 'stage_id', 'name', 'description'],
  stage_reorder: ['project_id', 'ids', 'moved_id'],
  stage_delete: ['project_id', 'stage_id'],
  stage_item_create: ['project_id', 'stage_id', 'name', 'owner_id', 'collaborator_ids', 'original_due_date', 'requires_delivery_file', 'remark'],
  stage_item_batch_create: ['project_id', 'stage_id', 'items'],
  stage_item_update: ['project_id', 'item_id', 'stage_id', 'name', 'owner_id', 'collaborator_ids', 'requires_delivery_file', 'remark'],
  stage_item_reorder: ['project_id', 'stage_id', 'ids', 'moved_id'],
  stage_item_change_status: ['project_id', 'item_id', 'status', 'actual_end_date', 'pause_reason'],
  stage_item_adjust: ['project_id', 'item_id', 'new_due_date', 'reason'],
  stage_item_delete: ['project_id', 'item_id'],
  contract_create: ['project_id', 'contract_code', 'contract_name', 'supplier_id', 'signed_date', 'contract_amount', 'remark', 'stages'],
  contract_update: ['project_id', 'contract_code', 'contract_name', 'supplier_id', 'signed_date', 'contract_amount', 'remark', 'stages'],
  contract_delete: ['project_id'],
  product_maintenance_contract_create: ['product_id', 'contract_code', 'contract_name', 'supplier_id', 'signed_date', 'service_start_date', 'service_end_date', 'contract_amount', 'remark', 'attachments'],
  product_maintenance_contract_update: ['product_id', 'contract_id', 'contract_code', 'contract_name', 'supplier_id', 'signed_date', 'service_start_date', 'service_end_date', 'contract_amount', 'remark'],
  product_maintenance_contract_delete: ['product_id', 'contract_id'],
  product_maintenance_contract_terminate: ['product_id', 'contract_id', 'termination_date', 'termination_reason'],
  product_maintenance_contract_attachment_upload: ['product_id', 'contract_id', 'file_name', 'mime_type', 'file_url'],
  product_maintenance_contract_attachment_delete: ['product_id', 'contract_id', 'attachment_id'],
  payment_create: ['project_id', 'stage_id', 'payment_amount', 'payment_month', 'handler_id', 'remark'],
  payment_update: ['project_id', 'payment_id', 'payment_amount', 'payment_month', 'handler_id', 'remark'],
  payment_delete: ['project_id', 'payment_id'],
  contract_attachment_upload: ['project_id', 'file_name', 'mime_type', 'file_url'],
  contract_attachment_delete: ['project_id', 'attachment_id'],
  stage_delivery_upload: ['project_id', 'item_id', 'file_name', 'mime_type', 'file_url'],
  stage_delivery_delete: ['project_id', 'item_id', 'file_id'],
  follow_up_record_create: ['target_type', 'target_id', 'content'],
  follow_up_record_update: ['target_type', 'target_id', 'follow_up_id', 'content'],
  follow_up_record_delete: ['target_type', 'target_id', 'follow_up_id'],
  business_attachment_upload: ['business_type', 'business_id', 'file_name', 'mime_type', 'file_url'],
  business_attachment_delete: ['business_type', 'business_id', 'attachment_id'],
}

const actionRequired = {
  stage_apply_template: ['project_id', 'template_id', 'owner_id', 'original_due_date'],
  product_create: ['name', 'owner_id', 'idempotency_key'],
  product_update: ['id'], product_change_status: ['id', 'status'], product_delete: ['id'],
  project_create: ['name', 'product_id', 'requirement_id', 'owner_id', 'expected_end_date', 'idempotency_key'],
  project_update: ['id'],
  project_change_priority: ['id', 'priority'],
  project_change_status: ['id', 'status'], project_delete: ['id'],
  requirement_create: ['title', 'requirement_type', 'product_id', 'owner_id', 'submitter_name', 'submit_date', 'expected_end_date', 'idempotency_key'],
  requirement_update: ['id'],
  requirement_change_priority: ['id', 'priority'],
  requirement_change_status: ['id', 'status'], requirement_delete: ['id'],
  task_create: ['name', 'source_type', 'task_type', 'owner_ids', 'expected_end_date', 'idempotency_key'],
  task_create_subtask: ['parent_id', 'name', 'task_type', 'owner_ids', 'expected_end_date', 'idempotency_key'],
  task_update: ['id'], task_assign: ['ids', 'owner_ids'],
  task_change_priority: ['id', 'priority'],
  task_change_status: ['id', 'status'], task_delete: ['id'],
  bug_create: ['title', 'source_type', 'bug_type_id', 'severity', 'assignee_id', 'idempotency_key'],
  bug_update: ['id'],
  bug_assign: ['ids', 'assignee_id'], bug_change_status: ['id', 'status'], bug_delete: ['id'],
  work_order_create: ['product_id', 'problem_type', 'problem_desc', 'follower_id', 'urgency', 'expected_resolve_date', 'submitter_name', 'submitter_dept', 'submit_time', 'idempotency_key'],
  work_order_update: ['id'],
  work_order_assign: ['ids', 'follower_id'], work_order_change_status: ['id', 'status'], work_order_delete: ['id'],
  stage_create: ['project_id', 'name', 'idempotency_key'], stage_update: ['project_id', 'stage_id'],
  stage_reorder: ['project_id', 'ids', 'moved_id'], stage_delete: ['project_id', 'stage_id'],
  stage_item_create: ['project_id', 'stage_id', 'name', 'owner_id', 'original_due_date', 'idempotency_key'],
  stage_item_batch_create: ['project_id', 'stage_id', 'items', 'idempotency_key'],
  stage_item_update: ['project_id', 'item_id'],
  stage_item_reorder: ['project_id', 'stage_id', 'ids', 'moved_id'],
  stage_item_change_status: ['project_id', 'item_id', 'status'],
  stage_item_adjust: ['project_id', 'item_id', 'new_due_date', 'reason'],
  stage_item_delete: ['project_id', 'item_id'],
  contract_create: ['project_id', 'contract_code', 'contract_name', 'supplier_id', 'signed_date', 'contract_amount', 'stages', 'idempotency_key'],
  contract_update: ['project_id'],
  contract_delete: ['project_id'],
  product_maintenance_contract_create: ['product_id', 'contract_code', 'contract_name', 'supplier_id', 'signed_date', 'service_start_date', 'service_end_date', 'contract_amount', 'attachments', 'idempotency_key'],
  product_maintenance_contract_update: ['product_id', 'contract_id'],
  product_maintenance_contract_delete: ['product_id', 'contract_id'],
  product_maintenance_contract_terminate: ['product_id', 'contract_id', 'termination_date', 'termination_reason'],
  product_maintenance_contract_attachment_upload: ['product_id', 'contract_id', 'file_name', 'file_url', 'idempotency_key'],
  product_maintenance_contract_attachment_delete: ['product_id', 'contract_id', 'attachment_id'],
  payment_create: ['project_id', 'stage_id', 'payment_amount', 'payment_month', 'handler_id', 'idempotency_key'],
  payment_update: ['project_id', 'payment_id'],
  payment_delete: ['project_id', 'payment_id'],
  contract_attachment_upload: ['project_id', 'file_name', 'file_url', 'idempotency_key'],
  contract_attachment_delete: ['project_id', 'attachment_id'],
  stage_delivery_upload: ['project_id', 'item_id', 'file_name', 'file_url', 'idempotency_key'],
  stage_delivery_delete: ['project_id', 'item_id', 'file_id'],
  follow_up_record_create: ['target_type', 'target_id', 'content', 'idempotency_key'],
  follow_up_record_update: ['target_type', 'target_id', 'follow_up_id', 'content'],
  follow_up_record_delete: ['target_type', 'target_id', 'follow_up_id'],
  business_attachment_upload: ['business_type', 'business_id', 'file_name', 'file_url', 'idempotency_key'],
  business_attachment_delete: ['business_type', 'business_id', 'attachment_id'],
}

const statusActionSchemas = {
  product_change_status: {
    type: 'integer',
    enum: [0, 1],
    description: '目标状态：0 停用，1 启用',
  },
  project_change_status: {
    type: 'integer',
    enum: [0, 1, 2, 3, 4],
    description: '目标状态：0 未开始，1 进行中，2 已完成，3 已暂停；完成需 actual_end_date，暂停需 suspend_date、suspend_reason；4 已关闭，需 close_date、close_reason',
  },
  requirement_change_status: {
    type: 'integer',
    enum: [0, 1, 2, 3, 10, 11, 12, 13, 20, 21, 22, 30, 31, 32, 33, 34, 35, 37],
    description: '目标状态由需求路径和当前状态决定；33/34 需 actual_end_date、completion_status，35 需 pause_date、pause_reason；37 已关闭，需 close_date、close_reason',
  },
  task_change_status: {
    type: 'integer',
    enum: [0, 1, 2, 3, 4],
    description: '目标状态：0 待处理，1 处理中，2 已完成，3 已暂停；完成需 actual_end_date，暂停需 suspend_date、suspend_reason；4 已关闭，需 close_date、close_reason',
  },
  bug_change_status: {
    type: 'integer',
    enum: [0, 1, 2, 3],
    description: '目标状态：0 新建，1 已修复，2 已关闭，3 被激活；修复需 resolved_date、resolution_id、assignee_id（指派验证人），关闭需 closed_date，激活需 activation_reason、assignee_id（指派处理人）',
  },
  work_order_change_status: {
    type: 'integer',
    enum: [0, 1, 2, 3, 4, 5],
    description: '目标状态：0 待处理，1 处理中，2 已解决，4 已暂停，5 已激活；解决需 resolve_date、result_desc，暂停需 suspend_date、suspend_reason，激活需 activation_reason；3 已关闭，需 close_date、close_reason',
  },
  stage_item_change_status: {
    type: 'integer',
    enum: [0, 1, 2, 3],
    description: '目标状态：0 未开始，1 进行中，2 已完成，3 已暂停；完成需 actual_end_date，暂停需 pause_reason；要求交付文件时须先调用 stage_delivery_upload',
  },
}

function queryInputSchema(name) {
  if (getByIdTools.has(name)) {
    return { type: 'object', properties: { id: withDescription('id', idField) }, required: ['id'], additionalProperties: false }
  }
  if (projectIdTools.has(name)) {
    return { type: 'object', properties: { project_id: withDescription('project_id', idField) }, required: ['project_id'], additionalProperties: false }
  }
  const properties = { ...(querySchemas[name] || {}) }
  for (const [field, schema] of Object.entries(properties)) properties[field] = queryFieldSchema(name, field, schema)
  const schema = {
    type: 'object',
    properties,
    required: name === 'business_analyze'
      ? ['domain', 'metric']
      : name === 'business_period_analysis'
        ? ['analysis_period']
      : name === 'business_options'
        ? ['option_type']
        : name === 'follow_up_record_list'
          ? ['target_type', 'target_id']
        : undefined,
    additionalProperties: false,
  }
  if (name === 'business_options') {
    schema.allOf = [{
      if: { required: ['person_scope'] },
      then: { properties: { option_type: { const: 'user' }, keyword: false } },
    }]
  }
  if (name === 'business_analyze') {
    schema.oneOf = Object.entries(ANALYSIS_BRANCHES).map(([domain, config]) => ({
      title: `${config.label}统计`,
      properties: {
        domain: described({ const: domain }, `当前分支固定为 ${domain}`),
        metric: described({ type: 'string', enum: config.metrics }, `${config.label}支持的统计指标：${config.metrics.join('、')}`),
        date_from: properties.date_from,
        date_to: properties.date_to,
        ...(config.status ? { status: enumField(config.status, `${config.label}状态`) } : {}),
      },
      required: ['domain', 'metric'],
      additionalProperties: false,
    }))
  }
  if (name === 'business_period_analysis') {
    schema.allOf = [
      { if: { required: ['completion_cutoff'] }, then: { required: ['plan_period'] } },
      {
        if: { required: ['detail_query'], properties: { detail_query: { required: ['source'], properties: { source: { const: 'plan' } } } } },
        then: { required: ['plan_period'] },
      },
    ]
  }
  return schema
}

function queryFieldSchema(toolName, field, fallback) {
  if (toolName === 'payment_search' && field === 'stage_id') {
    return described({ ...idField }, '合同付款阶段标识；先调用 business_get(domain=contract,target_id=项目ID)，从返回的 stages 中选择 id')
  }
  if (field === 'priority') return enumField(ENUMS.priority, '优先级')
  if (field === 'target_type') return described({ type: 'string', enum: ['project', 'requirement', 'task'] }, FIELD_DESCRIPTIONS.target_type)
  if (field === 'source_type') return enumField(toolName.startsWith('task_') ? ENUMS.taskSourceType : ENUMS.sourceType, '关联类型')
  if (field === 'requirement_type') return enumField(ENUMS.requirementType, '需求类型')
  if (field === 'severity') return enumField(ENUMS.severity, '严重程度')
  if (field === 'urgency') return enumField(ENUMS.urgency, '紧急程度')
  if (field === 'is_overdue') return enumField(ENUMS.binary, '是否逾期')
  if (field === 'view') {
    if (toolName === 'stage_plan_search') return described({ type: 'string', enum: ['mine'] }, '人员视角：mine=当前已鉴权用户负责或协作的关键事项，与owner_id等显式条件取交集')
    if (toolName === 'work_order_search') return described({ type: 'string', enum: ['mine'] }, '人员视角：mine=当前已鉴权用户跟进的工单，与follower_id等显式条件取交集')
    const values = toolName === 'project_search' ? ['mine', 'joined'] : ['mine']
    return described({ type: 'string', enum: values }, values.length > 1
      ? '人员视角：mine=我负责的，joined=我参与的'
      : '人员视角：mine=我负责的')
  }
  if (field === 'sort_field') {
    return described({ type: 'string', enum: SORT_FIELDS[toolName] || [] }, '排序字段；仅可使用当前工具列出的字段')
  }
  if (field === 'sort_order') return described({ type: 'string', enum: ['asc', 'desc'] }, '排序方向：asc=升序，desc=降序')
  if (field === 'status') {
    if (toolName === 'product_maintenance_contract_search') {
      const states = Object.keys(MAINTENANCE_CONTRACT_STATUS_LABELS).filter(state => state !== 'unknown')
      return described({ type: 'string', enum: states }, `派生状态：${states.map(state => `${state}=${MAINTENANCE_CONTRACT_STATUS_LABELS[state]}`).join('，')}；不能通过Action直接赋值`)
    }
    if (toolName === 'business_analyze') return described({ type: 'integer' }, '业务状态；可选值由业务领域分支决定')
    if (toolName.startsWith('task_')) return enumField(ENUMS.taskStatus, '任务状态')
    if (toolName.startsWith('bug_')) return enumField(ENUMS.bugStatus, 'BUG状态')
    if (toolName.startsWith('work_order_')) return enumField(ENUMS.workOrderStatus, '工单状态')
    if (toolName.startsWith('requirement_')) return enumField(ENUMS.requirementStatus, '需求状态')
    if (toolName.startsWith('product_')) return enumField(ENUMS.enabled, '产品状态')
    if (toolName === 'stage_plan_search') return enumField({ values: [0, 1, 2, 3], text: '0=未开始，1=进行中，2=已完成，3=已暂停' }, '关键事项状态')
    return enumField(ENUMS.commonStatus, '状态')
  }
  if (field === 'page') return described({ type: 'integer', minimum: 1 }, FIELD_DESCRIPTIONS.page)
  if (field === 'page_size') return described({ type: 'integer', minimum: 1, maximum: 100 }, FIELD_DESCRIPTIONS.page_size)
  if (['keyword', 'name', 'title', 'problem_desc', 'submitter_name'].includes(field)) {
    return described({ type: 'string' }, FIELD_DESCRIPTIONS[field] || '文本筛选条件')
  }
  if (['created_at_from', 'created_at_to', 'submit_time_from', 'submit_time_to'].includes(field)) {
    return described({
      type: 'string',
      pattern: '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])(?:[T ][0-2]\\d:[0-5]\\d(?::[0-5]\\d(?:\\.\\d+)?)?(?:Z|[+-][0-2]\\d:[0-5]\\d)?)?$',
    }, '时间边界，格式 YYYY-MM-DD 或 ISO 8601 日期时间')
  }
  if (field.endsWith('_date_from') || field.endsWith('_date_to') || field === 'date_from' || field === 'date_to') {
    return described({ type: 'string', format: 'date' }, FIELD_DESCRIPTIONS[field] || '日期边界，格式 YYYY-MM-DD')
  }
  if (field.endsWith('_month_from') || field.endsWith('_month_to')) {
    return described({ type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$' }, '月份边界，格式 YYYY-MM')
  }
  if (field === 'owner_ids' || field === 'member_ids') return idArrayField
  if (field.endsWith('_id') || field === 'problem_type' || field === 'task_type') return withDescription(field, idField)
  return withDescription(field, fallback)
}

function actionInputSchema(name) {
  if (BATCH_ACTIONS[name]) {
    const schema = actionInputSchema(BATCH_ACTIONS[name])
    delete schema.properties.id
    schema.properties.ids = described({ ...idArrayField, minItems: 2, maxItems: 100, uniqueItems: true }, '同一批次全部目标编号，2至100条')
    schema.required = schema.required.map(field => field === 'id' ? 'ids' : field)
    return schema
  }
  const properties = {
    mode: controlProperties.mode,
    confirmation_id: controlProperties.confirmation_id,
    ...((actionRequired[name] || []).includes('idempotency_key')
      ? { idempotency_key: controlProperties.idempotency_key }
      : {}),
    ...fields(actionFields[name] || []),
  }
  if ('requirement_release' in properties) properties.requirement_release = {
    type: 'object', description: '删除有关联需求的项目或换绑需求时必填，由用户选择原需求恢复状态；不是自动恢复',
    properties: { status: { ...statusActionSchemas.requirement_change_status, description: '原需求恢复状态：按原需求路径选择，不能选择36；33/34需完成信息，35需暂停信息，37需关闭信息' },
      actual_end_date: withDescription('actual_end_date', { type: 'string', format: 'date' }), completion_status: withDescription('completion_status', { type: 'string', maxLength: 200 }),
      close_date: withDescription('close_date', { type: 'string', format: 'date' }), close_reason: withDescription('close_reason', { type: 'string', maxLength: 200 }),
      pause_date: withDescription('pause_date', { type: 'string', format: 'date' }), pause_reason: withDescription('pause_reason', { type: 'string', maxLength: 200 }) },
    required: ['status'], additionalProperties: false,
  }
  for (const key of ['owner_ids', 'ids']) if (key in properties) properties[key] = idArrayField
  for (const key of ['member_ids', 'collaborator_ids']) if (key in properties) properties[key] = optionalIdArrayField
  if ('items' in properties) properties.items = {
    type: 'array',
    description: '待批量新增的关键事项列表',
    minItems: 1,
    maxItems: 100,
    items: {
      type: 'object',
      properties: {
        name: withDescription('name', stringField),
        owner_id: withDescription('owner_id', idField),
        collaborator_ids: withDescription('collaborator_ids', optionalIdArrayField),
        original_due_date: withDescription('original_due_date', { type: 'string', format: 'date' }),
        requires_delivery_file: enumField(ENUMS.binary, '是否要求交付文件'),
        remark: withDescription('remark', nullableStringField),
      },
      required: ['name', 'owner_id', 'original_due_date'],
      additionalProperties: false,
    },
  }
  if (name === 'stage_apply_template') {
    properties.template_id = described(idField, '先读取 stage_plan_templates，从指定项目可用模板中选择')
    properties.item_overrides = {
      type: 'array', maxItems: 100, description: '需单独调整负责人或计划完成日期的模板关键事项',
      items: { type: 'object', additionalProperties: false, required: ['template_item_id'],
        properties: {
          template_item_id: described(idField, '模板关键事项'),
          owner_id: described(idField, '负责人'),
          original_due_date: described({ type: 'string', format: 'date' }, '计划完成日期'),
        },
      },
    }
  }
  properties.items?.items?.properties && (properties.items.items.properties.name.maxLength = 200)
  if ('stages' in properties) properties.stages = {
    type: 'array',
    description: '合同付款阶段列表；编辑时传完整列表',
    minItems: 1,
    maxItems: 100,
    items: {
      type: 'object',
      properties: {
        id: withDescription('id', idField),
        stage_name: described({ type: 'string' }, '付款阶段名称'),
        planned_amount: described({ type: 'number', exclusiveMinimum: 0, multipleOf: 0.01 }, '计划付款金额，必须大于 0且最多两位小数'),
      },
      required: ['stage_name', 'planned_amount'],
      additionalProperties: false,
    },
  }
  properties.stages?.items?.properties && (properties.stages.items.properties.stage_name.maxLength = 100)
  if ('file_url' in properties) properties.file_url = described({ type: 'string', format: 'uri', maxLength: 2000 }, FIELD_DESCRIPTIONS.file_url)
  if ('attachments' in properties) properties.attachments = {
    type: 'array', minItems: 1, maxItems: 10, description: name === 'requirement_create'
      ? '可省略；带附件新增时操作者须为所选需求负责人，可添加1至10个普通业务附件'
      : FIELD_DESCRIPTIONS.attachments,
    items: {
      type: 'object', properties: {
        file_name: described({ type: 'string', minLength: 1, maxLength: 255 }, '文件名称；不得包含路径'),
        file_url: described({ type: 'string', format: 'uri', minLength: 1, maxLength: 2000 }, FIELD_DESCRIPTIONS.file_url),
        mime_type: described({ type: 'string', minLength: 1, maxLength: 150 }, '可选MIME类型；须与实际文件一致'),
      }, required: ['file_name', 'file_url'], additionalProperties: false,
    },
  }
  for (const key of [
    'name', 'description', 'title', 'start_date', 'expected_end_date', 'actual_end_date', 'suspend_date', 'suspend_reason',
    'progress_text', 'risk_text', 'submitter_name', 'submitter_dept', 'submit_date', 'pause_date',
    'close_reason', 'completion_status', 'problem_desc', 'result_desc', 'expected_resolve_date', 'resolve_date', 'close_date',
    'resolved_date', 'closed_date',
    'activation_reason', 'submit_time', 'original_due_date', 'remark', 'pause_reason', 'new_due_date', 'reason',
    'contract_code', 'contract_name', 'supplier_name', 'signed_date', 'service_start_date', 'service_end_date', 'termination_date', 'termination_reason', 'payment_month', 'file_name', 'mime_type', 'file_url',
  ]) {
    if (key in properties) {
      const dateLike = ['start_date', 'expected_end_date', 'actual_end_date', 'suspend_date', 'submit_date', 'pause_date',
        'expected_resolve_date', 'resolve_date', 'close_date', 'resolved_date', 'closed_date', 'original_due_date',
        'new_due_date', 'signed_date', 'service_start_date', 'service_end_date', 'termination_date'].includes(key)
      const monthLike = key === 'payment_month'
      properties[key] = withDescription(key, dateLike
        ? { type: ['string', 'null'], format: 'date' }
        : monthLike
          ? { type: ['string', 'null'], pattern: '^\\d{4}-(0[1-9]|1[0-2])$' }
          : nullableStringField)
    }
  }
  if (['requirement_create', 'requirement_update'].includes(name)) {
    properties.expected_end_date = withDescription('expected_end_date', { type: 'string', format: 'date' })
  }
  const textLimits = {
    title: 200,
    submitter_name: 50,
    submitter_dept: 100,
    activation_reason: 100,
    suspend_reason: 200,
    close_reason: 200,
    pause_reason: 200,
    reason: 100,
    contract_code: 100,
    contract_name: 200,
    supplier_name: 100,
    file_name: 255,
    mime_type: 150,
    termination_reason: 500,
  }
  if (properties.name) {
    properties.name.maxLength = name.startsWith('product_') || name.startsWith('stage_') && !name.startsWith('stage_item_')
      ? 100
      : 200
  }
  for (const [field, maxLength] of Object.entries(textLimits)) {
    if (properties[field]) properties[field].maxLength = maxLength
  }
  if (name === 'product_maintenance_contract_attachment_upload') {
    properties.file_url = described({ type: 'string', format: 'uri', maxLength: 2000 }, FIELD_DESCRIPTIONS.file_url)
  }
  if (properties.submit_time) {
    properties.submit_time = described({
      type: ['string', 'null'],
      format: 'date-or-date-time',
    }, FIELD_DESCRIPTIONS.submit_time)
  }
  if ('requirement_type' in properties) properties.requirement_type = enumField(ENUMS.requirementType, '需求类型')
  if ('priority' in properties) properties.priority = enumField(ENUMS.priority, '优先级')
  if ('source_type' in properties) properties.source_type = enumField(name.startsWith('task_') ? ENUMS.taskSourceType : ENUMS.sourceType, '关联类型')
  if ('severity' in properties) properties.severity = enumField(ENUMS.severity, '严重程度')
  if ('urgency' in properties) properties.urgency = enumField(ENUMS.urgency, '紧急程度')
  if ('requires_delivery_file' in properties) {
    properties.requires_delivery_file = described({ type: 'integer', enum: [0, 1] }, '是否要求交付文件：0=不要求，1=要求')
  }
  if (properties.target_type) properties.target_type = described({ type: 'string', enum: ['project', 'requirement', 'task'] }, FIELD_DESCRIPTIONS.target_type)
  if (properties.content) properties.content = described({ type: ['string', 'null'], maxLength: 200 }, FIELD_DESCRIPTIONS.content)
  if ('business_type' in properties) properties.business_type = described({
    type: 'string', enum: ['requirement', 'project', 'task', 'bug', 'work_order'],
  }, '业务类型：requirement=需求，project=项目，task=任务，bug=BUG，work_order=运维工单')
  if ('business_id' in properties) properties.business_id = withDescription('business_id', idField)
  for (const key of ['id', 'parent_id', 'project_id', 'contract_id', 'requirement_id', 'stage_id', 'item_id', 'payment_id', 'attachment_id', 'file_id', 'owner_id', 'product_id', 'supplier_id', 'handler_id', 'assignee_id', 'follower_id', 'problem_type', 'task_type', 'bug_type_id', 'resolution_id', 'moved_id', 'target_id', 'follow_up_id']) {
    if (key in properties) properties[key] = withDescription(key, idField)
  }
  if (name === 'payment_create' && properties.stage_id) {
    properties.stage_id = described({ ...idField }, '合同付款阶段标识；先调用 business_get(domain=contract,target_id=项目ID)，从返回的 stages 中选择 id')
  }
  if (name === 'stage_reorder' || name === 'stage_item_reorder') {
    properties.ids = described({ ...idArrayField }, '排序后的完整有序列表；必须且只能包含当前全部记录标识，不能遗漏、重复或混入其他记录')
  }
  for (const key of ['contract_amount', 'payment_amount']) {
    if (key in properties) properties[key] = described({ type: 'number', exclusiveMinimum: 0, multipleOf: 0.01 }, `${FIELD_DESCRIPTIONS[key]}且最多两位小数`)
  }
  if (statusActionSchemas[name]) properties.status = statusActionSchemas[name]
  const schema = {
    type: 'object',
    properties,
    required: [...new Set(['mode', ...(actionRequired[name] || [])])],
    additionalProperties: false,
  }
  if (SOURCE_TARGET_ACTIONS.has(name)) {
    schema.allOf = [
      {
        if: { properties: { source_type: { const: 1 } }, required: ['source_type'] },
        then: { required: ['project_id'] },
      },
      {
        if: { properties: { source_type: { const: 2 } }, required: ['source_type'] },
        then: { required: ['requirement_id'] },
      },
    ]
  }
  const conditionalStatusFields = {
    project_change_status: { 2: ['actual_end_date'], 3: ['suspend_date', 'suspend_reason'], 4: ['close_date', 'close_reason'] },
    requirement_change_status: { 33: ['actual_end_date', 'completion_status'], 34: ['actual_end_date', 'completion_status'], 35: ['pause_date', 'pause_reason'], 37: ['close_date', 'close_reason'] },
    task_change_status: { 2: ['actual_end_date'], 3: ['suspend_date', 'suspend_reason'], 4: ['close_date', 'close_reason'] },
    bug_change_status: { 1: ['resolved_date', 'resolution_id', 'assignee_id'], 2: ['closed_date'], 3: ['activation_reason', 'assignee_id'] },
    work_order_change_status: { 2: ['resolve_date', 'result_desc'], 4: ['suspend_date', 'suspend_reason'], 5: ['activation_reason'], 3: ['close_date', 'close_reason'] },
    stage_item_change_status: { 2: ['actual_end_date'], 3: ['pause_reason'] },
  }
  if (conditionalStatusFields[name]) {
    schema.allOf = [
      ...(schema.allOf || []),
      ...Object.entries(conditionalStatusFields[name]).map(([status, required]) => ({
        if: { properties: { status: { const: Number(status) } }, required: ['status'] },
        then: { required },
      })),
    ]
  }
  makeRequiredFieldsStrict(schema)
  return schema
}

function makeRequiredFieldsStrict(schema) {
  const required = new Set(schema.required || [])
  for (const rule of schema.allOf || []) {
    for (const field of rule.then?.required || []) required.add(field)
  }
  for (const field of required) {
    const property = schema.properties?.[field]
    if (!property) continue
    const type = Array.isArray(property.type)
      ? property.type.filter((item) => item !== 'null')
      : property.type
    schema.properties[field] = {
      ...property,
      type: Array.isArray(type) && type.length === 1 ? type[0] : type,
      ...(type === 'string' || Array.isArray(type) && type.includes('string') ? { minLength: 1 } : {}),
    }
  }
  if (schema.items?.type === 'object') makeRequiredFieldsStrict(schema.items)
  for (const property of Object.values(schema.properties || {})) {
    if (property?.items?.type === 'object') makeRequiredFieldsStrict(property.items)
  }
  return schema
}

function titleFromName(name) {
  return name.split('_').map((part) => part[0].toUpperCase() + part.slice(1)).join(' ')
}

const actionEntityLabels = {
  product: '产品',
  project: '项目',
  requirement: '需求',
  task: '任务',
  bug: 'BUG',
  work_order: '运维工单',
}

function actionTitle(name) {
  if (BATCH_ACTIONS[name]) return `批量${actionTitle(BATCH_ACTIONS[name])}`
  const type = Object.keys(actionEntityLabels).find((prefix) => name.startsWith(`${prefix}_`))
  if (type) {
    const entity = actionEntityLabels[type]
    const operation = name.slice(type.length + 1)
    if (operation === 'create') return `新增${entity}`
    if (operation === 'create_subtask') return '新增子任务'
    if (operation === 'update') return `编辑${entity}`
    if (operation === 'assign') return `批量指派${entity}`
    if (operation === 'change_priority') return `调整${entity}优先级`
    if (operation === 'change_status') return `变更${entity}状态`
    if (operation === 'delete') return `删除${entity}`
  }
  const special = {
    stage_create: '新增项目阶段',
    stage_update: '编辑项目阶段',
    stage_reorder: '调整项目阶段顺序',
    stage_delete: '删除项目阶段',
    stage_apply_template: '套用阶段主计划模板',
    stage_item_create: '新增关键事项',
    stage_item_batch_create: '批量新增关键事项',
    stage_item_update: '编辑关键事项',
    stage_item_reorder: '调整关键事项顺序',
    stage_item_change_status: '变更关键事项状态',
    stage_item_adjust: '调整关键事项计划',
    stage_item_delete: '删除关键事项',
    contract_create: '新增项目合同',
    contract_update: '编辑项目合同',
    contract_delete: '删除项目合同',
    product_maintenance_contract_create: '新增或续签产品运维合同',
    product_maintenance_contract_update: '编辑产品运维合同',
    product_maintenance_contract_delete: '删除产品运维合同',
    product_maintenance_contract_terminate: '终止产品运维合同',
    product_maintenance_contract_attachment_upload: '上传产品运维合同附件',
    product_maintenance_contract_attachment_delete: '删除产品运维合同附件',
    payment_create: '登记付款',
    payment_update: '更正付款',
    payment_delete: '删除付款',
    contract_attachment_upload: '上传合同附件',
    contract_attachment_delete: '删除合同附件',
    stage_delivery_upload: '上传关键事项交付文件',
    stage_delivery_delete: '删除关键事项交付文件',
    follow_up_record_create: '新增跟进记录',
    follow_up_record_update: '编辑跟进记录',
    follow_up_record_delete: '删除跟进记录',
    business_attachment_upload: '上传业务附件',
    business_attachment_delete: '删除业务附件',
  }
  return special[name] || titleFromName(name)
}

const queryDescriptions = {
  global_search: '全局搜索当前员工有权限的全部PMIS业务模块；可不传任何参数，默认返回各模块前20条有效数据',
  business_attachment_search: '查询当前员工有权限的全部有效业务附件；返回文件名称、业务归属、MCP资源地址和短时下载URL。用户要求获取文件时必须优先调用本工具，不要只返回详情中的文件数量；不得把文件原文或Base64放入模型上下文。',
  product_get: '查询产品详情；用户要求获取产品运维合同附件时，使用 business_attachment_search 定位并返回短时下载URL',
  product_maintenance_contract_search: '全局搜索产品运维合同；可不传任何参数，按产品、关键词、供应商、派生状态和签订/服务日期范围筛选；只需产品查询权限。合同变更历史归所属产品，使用 business_history(domain=product,target_id=产品ID)',
  product_maintenance_contract_get: '按合同ID读取产品运维合同及安全附件元数据、资源地址和短时下载URL；状态由服务日期、续签和终止事实派生；allowed_operations只列当前产品负责人可执行操作，历史使用 business_history(domain=product,target_id=产品ID)',
  stage_plan_templates: '列出指定项目可选择的阶段主计划模板，包括阶段和关键事项，用于套用模板之前的确认',
  stage_plan_get: '查询指定项目的阶段主计划；用户要求获取关键事项交付文件时，使用 business_attachment_search，不要只返回文件数量',
  contract_get: '查询指定项目的合同和付款信息；用户要求获取合同附件时，使用 business_attachment_search 定位并返回短时下载URL',
  stage_plan_search: '全局搜索所有项目的阶段主计划事项；可不传任何参数',
  contract_search: '全局搜索所有项目合同；可不传任何参数',
  payment_search: '全局搜索所有项目付款记录；可不传任何参数',
  follow_up_record_list: '查询指定项目、需求或任务的跟进记录，按创建时间倒序返回',
  business_options: '查询新增、编辑和状态操作所需的有效业务选项；人员使用 option_type=user，明确指定本人时另传 person_scope=self。返回可用标识和名称，不返回账号、工号、联系方式或凭据',
  business_analyze: '统计PMIS业务数据；domain 和 metric 必填，二者必须使用当前业务领域支持的组合；可按日期和状态进一步筛选',
  business_period_analysis: '通用日期区间业务分析：sections按需选择统计内容，独立设置流量、计划完成截止、风险和人员关联口径；完整聚合不依赖候选上限，detail_query可继续取同口径完整分页明细。不传sections保持原完整结果',
}

const queryTitles = {
  business_attachment_search: '查询业务附件',
  business_options: '查询业务选项',
  business_analyze: '统计业务数据',
  business_period_analysis: '任意周期业务统计分析',
  follow_up_record_list: '查询跟进记录',
  product_maintenance_contract_search: '查询产品运维合同',
  product_maintenance_contract_get: '读取产品运维合同详情',
}

const outputField = (description, type = ['string', 'number', 'integer', 'boolean', 'null']) => ({
  type,
  description,
})
const SEARCH_OUTPUT_FIELDS = {
  product_search: {
    id: outputField('产品标识'), name: outputField('产品名称'), description: outputField('产品描述'),
    owner_id: outputField('负责人标识'), owner_name: outputField('负责人姓名'),
    status: outputField('产品状态代码'), status_label: outputField('产品状态中文名称'),
    created_at: outputField('创建时间，ISO 8601日期时间'),
  },
  project_search: {
    overdue_days: { type: 'integer', minimum: 0, description: '按上海自然日计算的当前逾期天数，不逾期为0' },
    id: outputField('项目标识'), name: outputField('项目名称'), product_id: outputField('所属产品标识'),
    product_name: outputField('所属产品名称'),
    requirement_id: outputField('所属需求标识'), requirement_name: outputField('所属需求名称'),
    owner_id: outputField('负责人标识'), owner_name: outputField('负责人姓名'),
    members: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '项目成员及其业务名称' },
    priority: outputField('优先级代码'),
    priority_label: outputField('优先级中文名称'), status: outputField('项目状态代码'),
    status_label: outputField('项目状态中文名称'), is_overdue: outputField('逾期代码'),
    is_overdue_label: outputField('逾期状态中文名称'), expected_end_date: outputField('预计完成日期，YYYY-MM-DD'),
    created_at: outputField('创建时间，ISO 8601日期时间'),
  },
  requirement_search: {
    overdue_days: { type: 'integer', minimum: 0, description: '按上海自然日计算的当前逾期天数，不逾期为0' },
    id: outputField('需求标识'), title: outputField('需求标题'), requirement_type: outputField('需求类型代码'),
    requirement_type_label: outputField('需求类型中文名称'), priority: outputField('优先级代码'),
    priority_label: outputField('优先级中文名称'), status: outputField('需求状态代码'),
    status_label: outputField('需求状态中文名称'), is_overdue: outputField('逾期代码；按完成率结论判断，已完成、已关闭或待核实为空'), overdue_pending: { type: 'boolean', description: '需求完成结论证据不足，逾期待核实' },
    is_overdue_label: outputField('逾期状态中文名称'), product_id: outputField('所属产品标识'),
    product_name: outputField('所属产品名称'), owner_id: outputField('负责人标识'), owner_name: outputField('负责人姓名'),
    expected_end_date: outputField('预计完成日期，YYYY-MM-DD'),
  },
  task_search: {
    overdue_days: { type: 'integer', minimum: 0, description: '按上海自然日计算的当前逾期天数，不逾期为0' },
    id: outputField('任务标识'), name: outputField('任务名称'), parent_task_id: outputField('父任务标识；空值表示主任务'),
    parent_task_name: outputField('父任务名称'), source_type: outputField('关联类型代码'),
    source_type_label: outputField('关联类型中文名称'), project_id: outputField('关联项目标识'),
    project_name: outputField('关联项目名称'), requirement_id: outputField('关联需求标识'),
    requirement_name: outputField('关联需求名称'), task_type: outputField('任务类型标识'),
    owners: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '任务负责人标识和姓名' },
    owner_names: outputField('负责人姓名，多个用顿号分隔'), task_type_name: outputField('任务类型名称'), priority: outputField('优先级代码'),
    priority_label: outputField('优先级中文名称'), status: outputField('任务状态代码'),
    status_label: outputField('任务状态中文名称'), is_overdue: outputField('逾期代码'),
    is_overdue_label: outputField('逾期状态中文名称'), expected_end_date: outputField('预计完成日期，YYYY-MM-DD'),
  },
  bug_search: {
    id: outputField('BUG标识'), title: outputField('BUG标题'), source_type: outputField('关联类型代码'),
    source_type_label: outputField('关联类型中文名称'), severity: outputField('严重程度代码'),
    severity_label: outputField('严重程度中文名称'), status: outputField('BUG状态代码'),
    status_label: outputField('BUG状态中文名称'), project_id: outputField('关联项目标识'),
    project_name: outputField('关联项目名称'), requirement_id: outputField('关联需求标识'),
    requirement_name: outputField('关联需求名称'), bug_type_id: outputField('BUG类型标识'),
    bug_type_name: outputField('BUG类型名称'), resolution_id: outputField('解决方案标识'),
    resolution_name: outputField('解决方案名称'), assignee_id: outputField('处理人标识'), assignee_name: outputField('处理人姓名'),
  },
  work_order_search: {
    overdue_days: { type: 'integer', minimum: 0, description: '按上海自然日计算的当前逾期天数，不逾期为0' },
    id: outputField('工单标识'), problem_desc: outputField('问题描述'), urgency: outputField('紧急程度代码'),
    urgency_label: outputField('紧急程度中文名称'), status: outputField('工单状态代码'),
    status_label: outputField('工单状态中文名称'), is_overdue: outputField('逾期代码'),
    is_overdue_label: outputField('逾期状态中文名称'), product_id: outputField('所属产品标识'),
    product_name: outputField('所属产品名称'), problem_type: outputField('问题类型标识'),
    problem_type_name: outputField('问题类型名称'), follower_id: outputField('跟进人标识'), follower_name: outputField('跟进人姓名'),
    expected_resolve_date: outputField('预计解决日期，YYYY-MM-DD'),
  },
  stage_plan_search: {
    overdue_days: { type: 'integer', minimum: 0, description: '按上海自然日计算的当前逾期天数，不逾期为0' },
    id: outputField('关键事项标识'), project_id: outputField('项目标识'), project_name: outputField('项目名称'),
    stage_id: outputField('阶段标识'), stage_name: outputField('阶段名称'), owner_id: outputField('负责人标识'),
    owner_name: outputField('负责人姓名'),
    item_name: outputField('关键事项名称'), status: outputField('关键事项状态代码'),
    status_label: outputField('关键事项状态中文名称'), current_due_date: outputField('当前计划完成日期，YYYY-MM-DD'),
    is_overdue: outputField('逾期代码'), is_overdue_label: outputField('逾期状态中文名称'),
    parent_project_status: outputField('所属项目状态代码；暂停或关闭项目下的关键事项不计当前逾期'),
    parent_project_status_label: outputField('所属项目状态中文名称'),
    requires_delivery_file: outputField('是否要求交付文件代码'),
    requires_delivery_file_label: outputField('是否要求交付文件中文名称'),
    collaborators: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'integer' }, name: { type: 'string' },
    }, required: ['id', 'name'], additionalProperties: false }, description: '关键事项协作人；与负责人共同构成本人视角' },
  },
  contract_search: {
    id: outputField('合同标识'), project_id: outputField('项目标识'), project_name: outputField('项目名称'), contract_code: outputField('合同编码'),
    contract_name: outputField('合同名称'), signed_date: outputField('签订日期，YYYY-MM-DD'),
    contract_amount: outputField('合同金额，单位：元'), supplier_id: outputField('供应商标识'), supplier_name: outputField('供应商名称'),
  },
  product_maintenance_contract_search: {
    id: outputField('产品运维合同标识'), product_id: outputField('所属产品标识'), product_name: outputField('所属产品名称'),
    product_owner_id: outputField('产品负责人标识'), contract_code: outputField('合同编号；不可修改'), contract_name: outputField('合同名称'),
    supplier_id: outputField('供应商标识'), supplier_name: outputField('供应商名称'),
    signed_date: outputField('合同签订日期，YYYY-MM-DD'), service_start_date: outputField('服务开始日期，YYYY-MM-DD'),
    service_end_date: outputField('服务结束日期，YYYY-MM-DD'), contract_amount: outputField('合同金额，单位：元'), remark: outputField('备注'),
    previous_contract_id: outputField('上一份合同标识'), previous_contract_name: outputField('上一份合同名称'),
    has_successor: { type: 'boolean', description: '是否已有有效续签合同' },
    termination_date: outputField('合同终止日期，YYYY-MM-DD'), termination_reason: outputField('合同终止原因'),
    status: { type: 'string', enum: Object.keys(MAINTENANCE_CONTRACT_STATUS_LABELS), description: '按原生合同规则派生的状态' },
    status_label: { type: 'string', description: '合同派生状态中文名称' },
    attachment_count: { type: 'integer', minimum: 0, description: '当前有效附件数量' },
    allowed_operations: { type: 'array', items: { type: 'string', enum: ['update', 'delete', 'terminate', 'renew', 'attachment_upload', 'attachment_delete'] }, description: '当前员工基于产品负责人、合同续签/终止及附件数量可执行操作；执行时仍复核' },
  },
  payment_search: {
    id: outputField('付款记录标识'), project_id: outputField('项目标识'), project_name: outputField('项目名称'),
    stage_id: outputField('付款阶段标识'), stage_name: outputField('付款阶段名称'),
    payment_month: outputField('付款月份，YYYY-MM'), payment_amount: outputField('付款金额，单位：元'),
    handler_id: outputField('经办人标识'), handler_name: outputField('经办人姓名'),
  },
  business_attachment_search: {
    attachment_type: outputField('附件类型代码'), file_id: outputField('附件标识'),
    file_name: outputField('文件名称'), mime_type: outputField('MIME类型'), file_size: outputField('文件大小，字节'),
    business_id: outputField('所属业务记录标识'), business_name: outputField('所属业务记录名称'),
    parent_name: outputField('所属项目或产品名称'), project_id: outputField('项目标识'), product_id: outputField('产品标识'),
    resource_uri: outputField('MCP资源地址；读取时仍只返回URL元数据'),
    download_url: outputField('绑定当前员工、短时有效的HTTPS下载地址'),
    delivery_mode: outputField('固定为 temporary_url，表示不内联文件内容'),
  },
}

const ACTION_PERMISSION_CODES = {
  project_change_priority: 'project_priority_adjust',
  requirement_change_priority: 'requirement_priority_adjust',
  task_change_priority: 'task_priority_adjust',
}

function resultItemSchema(name) {
  return {
    type: 'object',
    properties: SEARCH_OUTPUT_FIELDS[name] || {},
    additionalProperties: true,
  }
}

function searchOutputSchema(name, description = '统一分页查询结果') {
  return {
    type: 'object',
    description,
    properties: {
      items: { type: 'array', items: resultItemSchema(name), description: '当前页业务记录；每项均为符合筛选条件的独立记录' },
      total: { type: 'integer', description: '符合条件的记录总数' },
      page: { type: 'integer', description: '当前页码' },
      pageSize: { type: 'integer', description: '每页条数' },
      totalPages: { type: 'integer', description: '总页数' },
      hasNextPage: { type: 'boolean', description: '是否还有下一页' },
      viewCounts: { type: 'object', additionalProperties: { type: 'integer' }, description: '人员视角数量；仅部分列表返回' },
    },
    required: ['items', 'total', 'page', 'pageSize', 'totalPages', 'hasNextPage'],
    additionalProperties: false,
  }
}

function periodAnalysisOutputSchema() {
  const count = { type: 'integer', minimum: 0 }
  const text = { type: 'string' }
  const date = { type: 'string', format: 'date' }
  const nullableDate = { type: ['string', 'null'], format: 'date' }
  const nullableId = { type: ['integer', 'null'], minimum: 1 }
  const ids = { type: 'array', items: { type: 'integer', minimum: 1 } }
  const strings = { type: 'array', items: text }
  const object = (properties, required = Object.keys(properties), additionalProperties = false) => ({
    type: 'object', properties, required, additionalProperties,
  })
  const nullable = (schema) => ({ ...schema, type: ['object', 'null'] })
  const metricCounts = (metrics) => object(Object.fromEntries(metrics.map((metric) => [metric, count])), [])
  const flowCounts = metricCounts(PERIOD_DETAIL_METRICS.flow)
  const stockCounts = metricCounts(PERIOD_DETAIL_METRICS.stock)
  const planCounts = metricCounts(PERIOD_DETAIL_METRICS.plan)
  const summary = (counts) => object({
    by_business_type: object(Object.fromEntries(PERIOD_BUSINESS_TYPES.map((type) => [type, counts])), []),
    total: counts,
  })
  const person = object({
    user_id: { type: 'integer', minimum: 1 }, name: text,
    sources: { type: 'array', items: { type: 'string', enum: PERSON_RELATIONS } },
    related_record_count: count, period_operation_count: count,
  })
  const candidate = object({
    business_type: { type: 'string', enum: PERIOD_BUSINESS_TYPES }, business_type_label: text,
    target_id: { type: 'integer', minimum: 1 }, name: text,
    detail_target_id: described({ type: 'integer', minimum: 1 }, 'business_get/history 的target_id；stage_plan 传所属项目ID，其余传当前记录ID'),
    project_id: nullableId, requirement_id: nullableId, parent_task_id: nullableId,
    project_name: { type: ['string', 'null'] }, owner_name: { type: ['string', 'null'] },
    owner_ids: ids, creator_id: nullableId, updater_id: nullableId,
    status: { type: 'integer' }, status_label: text,
    priority: { type: ['integer', 'null'] }, priority_label: { type: ['string', 'null'] },
    plan_date: nullableDate, overdue_days: count, is_overdue: { type: ['boolean', 'null'], description: '需求已完成、已关闭、不参与或待核实时为空' },
    overdue_pending: { type: 'boolean', description: '需求完成结论证据不足，逾期待核实' },
    people: {
      type: 'array', items: object({
        user_id: { type: 'integer', minimum: 1 }, name: text,
        relations: { type: 'array', items: { type: 'string', enum: PERSON_RELATIONS } },
      }),
    },
    event_date: date, actual_date: nullableDate, recorded_date: nullableDate,
    recorded_at: { type: ['string', 'null'], format: 'date-time' },
    operator_ids: ids, date_source: text,
    changes: {
      type: 'array', items: object({
        event_date: date, field_name: text, old_value: {}, new_value: {}, operator_id: nullableId,
      }, ['event_date', 'field_name', 'old_value', 'new_value'], true),
    },
  }, ['business_type', 'business_type_label', 'target_id', 'name', 'status', 'priority', 'plan_date', 'overdue_days'], true)
  const candidateRef = { $ref: '#/$defs/analysis_candidate' }
  const concentration = object({ owner_id: { type: 'integer', minimum: 1 }, owner_name: { type: ['string', 'null'] },
    overdue_count: described(count, '此负责人的逾期事项数；多人共同负责分别关联，全局单据不重复计数，不能相加或解释为绩效排名') })
  const candidates = (items) => object({ items: { type: 'array', items }, total: count, has_more: { type: 'boolean' } })
  const period = object({ preset: { type: 'string', enum: PERIOD_PRESETS }, start_date: date, end_date: date })
  const properties = {
    resolved_periods: described(object({
      analysis_period: period, plan_period: nullable(period), risk_period: nullable(period), comparison_period: nullable(period),
      completion_cutoff: nullableDate, event_time_basis: { type: 'string', enum: ['actual', 'recorded'] },
    }, ['analysis_period', 'plan_period', 'risk_period', 'comparison_period'], true), '各时间上下文独立解析；completion_cutoff为计划完成观察截止日'),
    data_cutoff: described({ type: 'string', format: 'date-time' }, '上海时区实际数据截止时间；当前存量及风险的观察时点'),
    period_flows: described(summary(flowCounts), '按event_time_basis归属的期间流量；同一业务记录在每个指标内去重'),
    current_stock: described(summary(stockCounts), '执行时点当前存量，不代表历史期末存量'),
    plan_outlook: described(nullable(summary(planCounts)), '当前有效计划日期落入plan_period的事项，按completion_cutoff判断完成'),
    comparison: nullable(object({ metrics: object(Object.fromEntries(PERIOD_DETAIL_METRICS.flow.map((metric) => [metric, object({
      current: count, comparison: count, absolute_change: { type: 'integer' }, change_ratio: { type: 'number' },
    }, ['current', 'comparison', 'absolute_change'])])), []) })),
    trend: nullable(object({
      granularity: { type: 'string', enum: ['day', 'week', 'month', 'quarter', 'year'] },
      buckets: { type: 'array', items: object({ start_date: date, end_date: date, period_flows: flowCounts }) },
    })),
    groupings: { type: 'object', additionalProperties: {
      type: 'array', items: object({
        key: { type: ['string', 'integer', 'null'] }, label: text,
        period_flows: flowCounts, current_stock: stockCounts, plan_outlook: nullable(planCounts),
      }),
    } },
    quality_and_delivery: described(metricCounts(['on_time_completed', 'delayed_completed', 'schedule_adjustments',
      'stage_delivery_required', 'stage_delivery_missing', 'bug_fixed', 'bug_closed', 'bug_activated', 'work_order_resolved', 'work_order_activated']),
    'schedule_adjustments为期间有计划日期调整的独立事项数；同次操作多字段、多次操作不重复计数，不受日志顺序影响'),
    financials: described(object({
      available: { type: 'boolean' }, error: text,
      ...Object.fromEntries(['contract_count', 'contract_amount', 'planned_payment_amount', 'actual_payment_amount',
        'unpaid_amount', 'period_contract_count', 'period_contract_amount', 'period_actual_payment_amount', 'plan_period_payment_amount']
        .map((key) => [key, { type: 'number' }])),
    }, ['available']), '有项目权限时统计筛选后业务记录关联的项目合同及付款；空集合为0，不是全库或个人金额。plan_period_payment_amount是按付款所属月份落入计划区间汇总的已登记付款额，不是未来付款承诺'),
    flow_candidates: described(object(Object.fromEntries(PERIOD_DETAIL_METRICS.flow.map((metric) => [metric, candidates(candidateRef)])), []), '期间变化候选；total为完整统计，has_more=true时可按同一口径分页'),
    risk_candidates: object(Object.fromEntries(PERIOD_DETAIL_METRICS.risk.map((metric) => [metric, candidates(metric === 'workload_concentration' ? concentration : candidateRef)]))),
    report_people: described({ type: 'array', items: person }, '业务关联人员并集；保留字段名以兼容已有调用，不是报表专用。仅当前启用且未删除账号，不等同完整权限人员名册、个人绩效或工作量'),
    coverage: described(object({
      requested_business_types: { type: 'array', items: { type: 'string', enum: PERIOD_BUSINESS_TYPES } },
      authorized_business_types: { type: 'array', items: { type: 'string', enum: PERIOD_BUSINESS_TYPES } },
      excluded_business_types: { type: 'array', items: { type: 'string', enum: PERIOD_BUSINESS_TYPES } },
      statistics_complete: { type: 'boolean' }, candidate_details_truncated: { type: 'boolean' },
      requested_sections: described({ type: 'array', minItems: 1, maxItems: PERIOD_SECTIONS.length, uniqueItems: true,
        items: { type: 'string', enum: PERIOD_SECTIONS } }, '仅按需统计返回；本次明确选择的内容块，不影响授权范围'),
      section_completeness: described(object(Object.fromEntries(PERIOD_SECTIONS.map(section => [section, { type: ['boolean', 'null'] }])), []),
        '本次请求块及其真实依赖是否完整；null表示不适用，不是零。statistics_complete按这些请求块判断'),
      historical_stock_supported: { const: false }, historical_plan_versions_supported: { const: false },
      unsupported_dimensions: strings, notes: strings,
      plan_completion_unknown_count: count, plan_completion_complete: { type: 'boolean' },
      requirement_overdue_unknown_count: described(count, '需求完成结论证据不足的数量，不能把未核实当作未逾期'),
      event_history_inconsistent_count: described(count, '当前状态与已取得事件历史不一致的事项数，相关流量不能把未取得当成0'),
      closed_event_unknown_count: described(count, '当前已关闭且缺少所选时间口径归期证据的事项数，不能当作期间未关闭'),
      component_completeness: described(object({
        business_records: { type: ['boolean', 'null'] }, event_history: { type: ['boolean', 'null'] },
        period_flows: { type: ['boolean', 'null'] }, current_stock: { type: ['boolean', 'null'] },
        plan_outlook: { type: ['boolean', 'null'] }, report_people: { type: ['boolean', 'null'] },
        financials: { type: ['boolean', 'null'] }, risk_candidates: { type: ['boolean', 'null'] },
      }, ['business_records', 'event_history', 'period_flows', 'current_stock', 'plan_outlook', 'report_people', 'financials']),
      '各部分数据是否完整；null表示该部分未请求或不适用。辅助财务失败不代表核心业务统计失败，仍须分别检查所用部分'),
    }, ['requested_business_types', 'authorized_business_types', 'excluded_business_types', 'statistics_complete',
      'candidate_details_truncated', 'historical_stock_supported', 'historical_plan_versions_supported', 'unsupported_dimensions', 'notes'], true), '权限与完整性边界；统计失败或历史完成依据不足时不得补造结论'),
  }
  const normalFields = Object.keys(properties)
  const detailPagination = {
    total: count, page: { type: 'integer', minimum: 1 }, pageSize: { type: 'integer', minimum: 1, maximum: 100 },
    totalPages: count, hasNextPage: { type: 'boolean' },
    datasetToken: described({ type: 'string', pattern: '^[a-f0-9]{64}$' }, '此数据集的校验标识，翻页时传入detail_query.dataset_token；不是可重放历史快照'),
  }
  properties.details = {
    type: 'object', description: '同一分析条件下的完整明细页，people来源的metric为null',
    oneOf: [
      ...Object.entries(PERIOD_DETAIL_METRICS).map(([source, metrics]) => object({
        source: { const: source }, metric: { type: 'string', enum: metrics.filter((metric) => metric !== 'workload_concentration') },
        items: { type: 'array', items: candidateRef }, ...detailPagination,
      })),
      object({ source: { const: 'risk' }, metric: { const: 'workload_concentration' }, items: { type: 'array', items: concentration }, ...detailPagination }),
      object({ source: { const: 'people' }, metric: { type: 'null' }, items: { type: 'array', items: person }, ...detailPagination }),
    ],
  }
  const shared = ['resolved_periods', 'data_cutoff', 'coverage']
  return {
    type: 'object', description: '通用周期分析：sections按需返回所选块，不传则兼容完整统计；detail_query优先，仅返回同口径明细页与时间、覆盖信息',
    $defs: { analysis_candidate: candidate },
    properties, required: shared, additionalProperties: false,
    oneOf: [
      { required: normalFields, not: { required: ['details'] }, properties: { coverage: { not: { required: ['requested_sections'] } } } },
      {
        required: shared, not: { required: ['details'] },
        properties: { coverage: { required: ['requested_sections', 'section_completeness'] } },
        allOf: PERIOD_SECTIONS.map(section => ({
          if: { properties: { coverage: { properties: { requested_sections: { contains: { const: section } } } } } },
          then: { required: [section], properties: { coverage: { properties: { section_completeness: { required: [section] } } } } },
          else: { properties: { [section]: false, coverage: { properties: { section_completeness: { properties: { [section]: false } } } } } },
        })),
      },
      { required: [...shared, 'details'], properties: Object.fromEntries([...shared, 'details'].map((key) => [key, {}])), additionalProperties: false },
    ],
  }
}

function queryOutputSchema(name) {
  if (name === 'stage_plan_templates') return { type: 'object', description: '项目可选的启用模板及其阶段、关键事项', required: ['templates'], properties: {
    templates: { type: 'array', description: '可用模板及可确认的阶段与事项内容', items: { type: 'object', additionalProperties: true } },
  } }
  if (name.endsWith('_search') && name !== 'global_search') return searchOutputSchema(name)
  if (name === 'product_maintenance_contract_get') return {
    type: 'object', description: '产品运维合同详情；变更历史归所属产品，附件仅返回元数据及短时地址',
    properties: {
      ...SEARCH_OUTPUT_FIELDS.product_maintenance_contract_search,
      attachments: { type: 'array', items: { type: 'object', properties: {
        id: outputField('附件标识'), contract_id: outputField('所属合同标识'), original_name: outputField('原始文件名称'),
        mime_type: outputField('MIME类型'), file_size: outputField('文件大小，字节'), sort_order: outputField('排序号'),
        created_at: outputField('上传时间'), creator_name: outputField('上传人姓名'),
        resource_uri: outputField('MCP资源地址'), download_url: outputField('绑定当前员工的短时下载URL'),
        delivery_mode: { const: 'temporary_url', description: '文件交付方式；不内联文件正文' },
      }, additionalProperties: false }, description: '有效合同附件' },
    }, additionalProperties: true,
  }
  if (name === 'global_search') {
    return {
      type: 'object',
      description: '跨模块查询结果；results 中每个模块均使用统一分页结构',
      properties: {
        keyword: { type: ['string', 'null'], description: '实际使用的关键词' },
        results: { type: 'object', additionalProperties: searchOutputSchema('global_search'), description: '按内部查询名分组的结果' },
      },
      required: ['keyword', 'results'],
      additionalProperties: false,
    }
  }
  if (name === 'business_options') {
    return {
      type: 'object',
      description: '可用于新增、编辑或状态操作的有效选项',
      properties: {
        optionType: { type: 'string', description: '选项类型' },
        items: {
          type: 'array',
          description: '当前页选项',
          items: {
            type: 'object',
            properties: {
              id: { type: ['integer', 'string'], description: '选项标识' },
              name: { type: 'string', description: '原始名称' },
              displayName: { type: 'string', description: '可安全消歧的展示名称' },
            },
            required: ['id', 'name', 'displayName'],
            additionalProperties: false,
          },
        },
        total: { type: 'integer', description: '选项总数' },
        page: { type: 'integer', description: '当前页码' },
        pageSize: { type: 'integer', description: '每页条数' },
      },
      required: ['optionType', 'items', 'total', 'page', 'pageSize'],
      additionalProperties: false,
    }
  }
  if (name === 'business_analyze') {
    return {
      type: 'object',
      description: '业务统计结果',
      properties: {
        domain: { type: 'string', description: '业务领域' },
        metric: { type: 'string', description: '统计指标' },
        scope: { type: 'object', additionalProperties: true, description: '实际统计口径' },
        definition: { type: 'string', description: '统计口径说明' },
        results: {
          type: 'array',
          description: '统计结果；数量为数字，金额可为精确十进制字符串（元）；状态分布同时返回代码和中文名',
          items: {
            type: 'object',
            properties: {
              status: { type: ['integer', 'null'], description: '状态代码；仅状态分布返回' },
              status_label: { type: 'string', description: '状态中文名；仅状态分布返回' },
              value: { type: ['number', 'string'], pattern: '^-?\\d+(?:\\.\\d+)?$',
                description: '统计值；金额保留数据库精确十进制表示，不强制转为浮点数' },
            },
            required: ['value'],
            additionalProperties: false,
          },
        },
      },
      required: ['domain', 'metric', 'scope', 'definition', 'results'],
      allOf: [{
        if: { properties: { metric: { const: 'amount_sum' } }, required: ['metric'] },
        else: { properties: { results: { items: { properties: { value: { type: 'number' } } } } } },
      }],
      additionalProperties: false,
    }
  }
  if (name === 'business_period_analysis') {
    return periodAnalysisOutputSchema()
  }
  if (name === 'business_history' || name.endsWith('_history')) {
    return {
      type: 'object',
      description: '变更历史数组包装于data；阶段主计划历史以target_type+target_id定位业务对象，不以日志id或名称定位',
      properties: {
        data: { type: 'array', items: {
          type: 'object',
          properties: {
            id: { type: ['integer', 'string'], description: '日志或操作节点ID，不是阶段或事项ID' },
            target_type: { type: 'string', enum: ['stage', 'stage_item'], description: '阶段历史专用：stage为阶段容器，stage_item为关键事项' },
            target_id: { type: ['integer', 'null'], minimum: 1, description: '阶段历史中的实际业务对象ID；旧记录无法定位时为null' },
            project_id: { type: ['integer', 'null'], minimum: 1, description: '阶段历史所属项目ID' },
          },
          additionalProperties: true,
        } },
      },
      required: ['data'], additionalProperties: false,
    }
  }
  const maintenanceDetails = name === 'business_get' ? queryOutputSchema('product_maintenance_contract_get').properties : null
  return {
    type: 'object',
    description: '业务详情或历史结果；固定业务代码同时返回中文标签',
    properties: {
      id: { type: ['integer', 'string'], description: '业务记录标识' },
      data: { description: '数组结果在结构化响应中的包装字段' },
      ...(maintenanceDetails ? {
        allowed_operations: maintenanceDetails.allowed_operations,
        attachments: { ...maintenanceDetails.attachments, items: { ...maintenanceDetails.attachments.items, additionalProperties: true } },
      } : {}),
      allowed_statuses: {
        type: 'array',
        description: '基于当前状态允许执行的下一状态',
        items: {
          type: 'object',
          properties: {
            value: { type: 'integer', description: '状态值' },
            label: { type: 'string', description: '状态名称' },
          },
          required: ['value', 'label'],
          additionalProperties: false,
        },
      },
    },
    additionalProperties: true,
  }
}

function actionOutputSchema() {
  return {
    type: 'object',
    description: 'preview 返回目标、变更、风险和确认号；execute 返回实际执行结果',
    properties: {
      success: { type: 'boolean', description: 'execute 是否已成功完成本次业务操作' },
      outcome: {
        type: 'string',
        enum: ['executed'],
        description: 'execute 成功时固定为 executed，不能根据业务附带结果反向判断',
      },
      message: { type: 'string', description: '本次操作执行结果的明确中文说明' },
      tool: { type: 'string', description: '实际执行的内部业务操作名称' },
      riskLevel: {
        type: 'string',
        enum: ['low', 'medium', 'high'],
        description: '操作风险等级：low=低风险，medium=中风险，high=高风险',
      },
      riskReason: { type: ['string', 'null'], description: '风险等级的业务原因' },
      requiresConfirmation: { type: 'boolean', description: '是否必须取得用户明确确认后才能执行' },
      executed: { type: 'boolean', description: '本次响应是否已经实际执行了业务操作' },
      confirmationId: { type: 'string', description: '一次性操作确认号' },
      expiresAt: { type: 'string', description: '确认号失效时间' },
      affectedTargets: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', description: '业务对象类型' },
            id: { type: ['integer', 'string', 'null'], description: '业务对象标识' },
            ids: {
              type: 'array',
              items: { type: ['integer', 'string'] },
              description: '批量操作涉及的业务对象标识',
            },
            name: { type: ['string', 'null'], description: '业务对象名称' },
            code: { type: 'string', description: '有业务编码时返回的显示值，查询仍使用 id' },
            current: {
              type: ['object', 'array', 'null'],
              items: { type: 'object' },
              description: '操作前业务快照。批量操作为记录数组，尚未创建的目标为 null。',
            },
          },
          required: ['type'],
          additionalProperties: true,
        },
        description: '预览为拟影响对象。执行成功且 affectedTargetsExact 为 true 时，每项为实际写入的单条主业务记录，id 用于查询回读，空数组表示无实际记录变更',
      },
      affectedTargetsExact: { type: 'boolean', description: '执行成功时为 true，表示 affectedTargets 是实际写入记录清单' },
      resultStatus: {
        type: 'string',
        enum: ['preview', 'success', 'partial_success', 'failed'],
        description: '操作阶段或执行结果',
      },
      target: { type: 'object', additionalProperties: true, description: '本次操作的主要业务目标' },
      changes: { type: 'object', additionalProperties: true, description: '本次实际提交的业务变更' },
      businessResult: {
        description: '操作完成后的业务附带结果；其中的布尔字段不代表本次操作成功或失败',
      },
      verification: {
        type: 'object', description: '执行后从真实业务记录回查的校验凭据；只在支持回查的操作返回',
        properties: {
          verified: { type: 'boolean', description: '执行结果是否通过真实回查' },
          type: { type: 'string', description: '回查的业务对象类型' },
          productId: { type: 'integer', minimum: 1, description: '所属产品标识；运维合同回查返回' },
          contractId: { type: 'integer', minimum: 1, description: '运维合同标识' },
          requirementId: { type: 'integer', minimum: 1, description: '新增需求的实际标识' },
          active: { type: 'boolean', description: '回查目标是否有效；删除成功为false' },
          attachmentCount: { type: 'integer', minimum: 0, description: '回查的当前有效附件数量' },
          attachmentIds: { type: 'array', items: { type: 'integer', minimum: 1 }, description: '新增需求时实际保存的附件标识' },
        }, required: ['verified', 'type'], additionalProperties: true,
      },
      preview: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: '内部业务操作名称' },
          target: { type: 'object', additionalProperties: true, description: '已校验的业务目标' },
          changes: { type: 'object', additionalProperties: true, description: '用于校验和执行的原始业务参数，可能包含内部标识或代码' },
          displayChanges: {
            type: 'object', additionalProperties: true,
            description: '确认界面必须优先展示的业务名称和中文标签；不得用 changes 中的内部标识替代',
          },
        },
        additionalProperties: true,
        description: '待执行操作的可读预览；向用户确认时展示 displayChanges',
      },
      execute_payload: {
        type: 'object',
        description: '用户确认后可原样复用的正式执行调用；不要重新拼装其中参数',
        properties: {
          tool_name: { type: 'string', description: '应再次调用的当前公共操作工具名' },
          arguments: {
            type: 'object',
            additionalProperties: true,
            description: '已锁定的完整执行参数，应原样传递',
          },
        },
        required: ['tool_name', 'arguments'],
        additionalProperties: false,
      },
      data: { description: '无对象结果在结构化响应中的包装字段' },
    },
    additionalProperties: true,
  }
}

function withToolErrorSchema(successSchema) {
  const { properties = {}, additionalProperties, $defs, description, ...successConstraints } = successSchema
  const error = {
    type: 'object',
    description: '调用失败时的统一错误；不可当作成功数据或零条记录',
    properties: {
      code: { type: 'string', pattern: '^MCP_[A-Z0-9_]+$' },
      message: { type: 'string' },
      fieldErrors: { type: 'object', additionalProperties: { type: 'string' } },
      requestId: { type: 'string' }, originalCode: { type: 'string' },
    },
    required: ['code', 'message'], additionalProperties: false,
  }
  return {
    type: 'object', description,
    ...($defs ? { $defs } : {}),
    properties: { ...properties, error },
    ...(additionalProperties === undefined ? {} : { additionalProperties }),
    // Keep success constraints intact while allowing the structured error that
    // createMcpServer returns. SDK clients validate even when isError is true.
    oneOf: [
      { ...successConstraints, properties: { error: false } },
      { properties: { error: {} }, required: ['error'], additionalProperties: false },
    ],
  }
}

function baseDefinition([name, menuPath], endpointType) {
  const inputSchema = endpointType === 'query' ? queryInputSchema(name) : actionInputSchema(name)
  const editableFields = endpointType === 'action' && UPDATE_ACTIONS.has(name)
    ? (actionFields[name] || []).filter((field) => !(actionRequired[name] || []).includes(field))
    : []
  return {
    name,
    title: endpointType === 'action' ? actionTitle(name) : queryTitles[name] || titleFromName(name),
    description: endpointType === 'query'
      ? queryDescriptions[name] || `查询PMIS业务数据：${name}；搜索工具可不传任何参数`
      : `${actionTitle(name)}。必须先使用 preview 获取当前目标、风险和一次性确认号；仅在用户确认后，才使用完全相同的业务参数和确认号执行 execute。`,
    inputSchema,
    outputSchema: withToolErrorSchema(endpointType === 'query' ? queryOutputSchema(name) : actionOutputSchema()),
    annotations: endpointType === 'query'
      ? { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
      : { readOnlyHint: false, destructiveHint: name.endsWith('_delete') || name.endsWith('_terminate'), idempotentHint: false },
    _meta: {
      endpointType,
      menuPath,
      permissionCode: ACTION_PERMISSION_CODES[BATCH_ACTIONS[name] || name] || null,
      requiresSourceTarget: endpointType === 'action' && SOURCE_TARGET_ACTIONS.has(name),
      requiresChanges: editableFields.length > 0,
      editableFields,
    },
  }
}

const commandCatalog = [
  { ...ontologyDefinition, outputSchema: withToolErrorSchema(ontologyDefinition.outputSchema) },
  { ...completionDefinition, outputSchema: withToolErrorSchema(completionDefinition.outputSchema) },
  ...QUERY_TOOLS.map((item) => baseDefinition(item, 'query')),
  ...ACTION_TOOLS.map((item) => baseDefinition(item, 'action')),
]

const PUBLIC_QUERY_NAMES = [
  'stage_plan_templates',
  'sidm_standard_ontology_query',
  'global_search',
  'business_attachment_search',
  'product_search',
  'product_maintenance_contract_search',
  'project_search',
  'stage_plan_search',
  'contract_search',
  'payment_search',
  'requirement_search',
  'task_search',
  'bug_search',
  'work_order_search',
  'business_options',
  'follow_up_record_list',
]

const PUBLIC_ACTION_GROUPS = [
  ['product_manage', '产品新增、编辑或删除', {
    create: 'product_create', update: 'product_update', delete: 'product_delete',
  }],
  ['product_status', '产品状态变更', { change_status: 'product_change_status' }],
  ['product_maintenance_contract_manage', '产品运维合同新增、续签、编辑或删除', {
    create: 'product_maintenance_contract_create', update: 'product_maintenance_contract_update', delete: 'product_maintenance_contract_delete',
  }],
  ['product_maintenance_contract_flow', '产品运维合同终止', { terminate: 'product_maintenance_contract_terminate' }],
  ['product_maintenance_contract_attachment_manage', '产品运维合同附件上传或删除', {
    upload: 'product_maintenance_contract_attachment_upload', delete: 'product_maintenance_contract_attachment_delete',
  }],
  ['project_manage', '项目新增、编辑或删除', {
    create: 'project_create', update: 'project_update', delete: 'project_delete',
  }],
  ['project_status', '项目状态变更', { change_status: 'project_change_status' }],
  ['project_priority', '项目优先级调整', { change_priority: 'project_change_priority' }],
  ['requirement_manage', '需求新增、编辑或删除', {
    create: 'requirement_create', update: 'requirement_update', delete: 'requirement_delete',
  }],
  ['requirement_status', '需求状态变更', { change_status: 'requirement_change_status' }],
  ['requirement_priority', '需求优先级调整', { change_priority: 'requirement_change_priority' }],
  ['task_manage', '任务新增、创建子任务、编辑或删除', {
    create: 'task_create', create_subtask: 'task_create_subtask', update: 'task_update', delete: 'task_delete', batch_delete: 'task_batch_delete',
  }],
  ['task_flow', '任务指派或状态变更', {
    assign: 'task_assign', change_status: 'task_change_status', batch_change_status: 'task_batch_change_status',
  }],
  ['task_priority', '任务优先级调整', { change_priority: 'task_change_priority', batch_change_priority: 'task_batch_change_priority' }],
  ['bug_manage', 'BUG新增、编辑或删除', {
    create: 'bug_create', update: 'bug_update', delete: 'bug_delete', batch_delete: 'bug_batch_delete',
  }],
  ['bug_flow', 'BUG指派或状态变更', {
    assign: 'bug_assign', change_status: 'bug_change_status', batch_change_status: 'bug_batch_change_status',
  }],
  ['work_order_manage', '运维工单新增、编辑或删除', {
    create: 'work_order_create', update: 'work_order_update', delete: 'work_order_delete', batch_delete: 'work_order_batch_delete',
  }],
  ['work_order_flow', '运维工单指派或状态变更', {
    assign: 'work_order_assign', change_status: 'work_order_change_status', batch_change_status: 'work_order_batch_change_status',
  }],
  ['stage_manage', '项目阶段新增、编辑、排序或删除', {
    create: 'stage_create', apply_template: 'stage_apply_template', update: 'stage_update', reorder: 'stage_reorder', delete: 'stage_delete',
  }],
  ['stage_item_manage', '关键事项新增、批量新增、编辑、排序或删除', {
    create: 'stage_item_create', batch_create: 'stage_item_batch_create', update: 'stage_item_update',
    reorder: 'stage_item_reorder', delete: 'stage_item_delete',
  }],
  ['stage_item_flow', '关键事项状态变更或计划调整', {
    change_status: 'stage_item_change_status', adjust: 'stage_item_adjust',
  }],
  ['contract_manage', '项目合同新增、编辑或删除', {
    create: 'contract_create', update: 'contract_update', delete: 'contract_delete',
  }],
  ['payment_manage', '付款记录新增、编辑或删除', {
    create: 'payment_create', update: 'payment_update', delete: 'payment_delete',
  }],
  ['contract_attachment_manage', '合同附件上传或删除', {
    upload: 'contract_attachment_upload', delete: 'contract_attachment_delete',
  }],
  ['stage_delivery_manage', '关键事项交付文件上传或删除', {
    upload: 'stage_delivery_upload', delete: 'stage_delivery_delete',
  }],
  ['follow_up_record_manage', '跟进记录新增、编辑或删除', {
    create: 'follow_up_record_create', update: 'follow_up_record_update', delete: 'follow_up_record_delete',
  }],
  ['business_attachment_manage', '需求、项目、任务、BUG或运维工单附件上传或删除', {
    upload: 'business_attachment_upload', delete: 'business_attachment_delete',
  }],
]

function commandDefinition(name, endpointType) {
  return commandCatalog.find((tool) => tool.name === name && tool._meta.endpointType === endpointType)
}

function genericQueryDefinition(name, title, domains, description) {
  return {
    name,
    title,
    description,
    inputSchema: {
      type: 'object',
      properties: {
        domain: described({ type: 'string', enum: domains }, `业务领域：${domains.join('、')}`),
        target_id: described({
          type: ['integer', 'string'],
          minimum: 1,
          pattern: '^[1-9]\\d*$',
        }, '正整数目标记录标识；stage_plan和contract传项目ID，product_maintenance_contract传运维合同ID，其余传对应记录ID'),
      },
      required: ['domain', 'target_id'],
      additionalProperties: false,
    },
    outputSchema: withToolErrorSchema(queryOutputSchema(name)),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    _meta: { endpointType: 'query', menuPath: null },
  }
}

function publicActionDefinition([name, title, operations]) {
  const entries = Object.entries(operations)
  const creatorMaintenance = ['product_manage', 'project_manage', 'requirement_manage', 'task_manage', 'bug_manage', 'work_order_manage'].includes(name)
    ? '普通 update/delete 允许当前负责人或该单据创建人操作，仍需菜单和按钮权限；创建人不能借普通编辑变更负责人、指派人或跟进人，也不因此获得状态、优先级、附件或子项操作权限。' : ''
  const maintenanceContractRules = name.startsWith('product_maintenance_contract_')
    ? '仅所属产品负责人可操作；合同创建人不额外获得权限。create用于新增或接续最新合同且必须提供1至10个attachments；update仅提交实际修改字段，合同编号只能省略或提交原值。已有续签的历史合同不可终止或删除；终止只使用terminate，不任意设置派生状态。' : ''
  const definitions = entries.map(([, command]) => commandDefinition(command, 'action'))
  const requiredByField = new Map()
  for (const [operation, command] of entries) {
    const definition = commandDefinition(command, 'action')
    for (const field of definition.inputSchema.required || []) {
      if (!requiredByField.has(field)) requiredByField.set(field, [])
      requiredByField.get(field).push(operation)
    }
  }
  const contractLabel = (field) => String(FIELD_DESCRIPTIONS[field] || field).split(/[：；，,]/)[0].trim()
  const operationSummary = entries.map(([operation, command], index) => {
    const definition = definitions[index]
    const required = (definition.inputSchema.required || [])
      .map(contractLabel)
    const conditional = (definition.inputSchema.allOf || []).map((rule) => {
      const condition = Object.entries(rule.if?.properties || {})
        .find(([, property]) => property.const !== undefined)
      if (!condition || !rule.then?.required?.length) return ''
      return `${condition[0]}=${condition[1].const}时还需：${rule.then.required.map(contractLabel).join('、')}`
    }).filter(Boolean)
    const changeRequirement = definition._meta.requiresChanges ? '；至少提供一个要修改的字段' : ''
    return `${operation}=${actionTitle(command)}；必填：${required.join('、') || '无'}${conditional.length ? `；${conditional.join('；')}` : ''}${changeRequirement}`
  }).join('。')
  const properties = {
    operation: described({ type: 'string', enum: entries.map(([operation]) => operation) },
      `业务操作及中文含义：${entries.map(([operation, command]) => `${operation}=${actionTitle(command)}`).join('、')}`),
  }
  for (const definition of definitions) {
    for (const [field, schema] of Object.entries(definition.inputSchema.properties || {})) {
      if (!properties[field]) {
        const requiredOperations = requiredByField.get(field) || []
        properties[field] = {
          ...schema,
          description: `${schema.description}${requiredOperations.length ? `；${requiredOperations.join('、')} 操作必填` : '；当前工具各操作均为非必填补充项'}`,
        }
      }
    }
  }
  return {
    name,
    title,
    description: `${title}。通过 operation 选择具体操作。${operationSummary}。${creatorMaintenance}${maintenanceContractRules}仅补齐必填或影响本次操作的歧义信息，不因非必填字段反复询问。所有操作必须先 preview，用户确认后再使用完全相同的业务参数和 confirmation_id 执行 execute。${maintenanceContractRules ? '操作前先读取详情中的allowed_operations。' : '状态变更前必须先查询详情，只能从 allowed_statuses 中选择目标状态。'}`,
    inputSchema: {
      type: 'object',
      properties,
      required: ['operation'],
      oneOf: entries.map(([operation], index) => {
        const definition = definitions[index]
        return {
          title: definition.title,
          'x-sidm-form': operationFormLayout(BATCH_ACTIONS[entries[index][1]] || (entries[index][1] === 'stage_apply_template' ? 'stage_create' : entries[index][1]), definition.inputSchema),
          properties: {
            operation: described({ const: operation }, `当前分支固定为 ${operation}`),
            ...Object.fromEntries(Object.entries(definition.inputSchema.properties).map(([field, schema]) => [
              field, { ...schema, description: schema.enum ? schema.description : String(schema.description).split(/[：；，,]/)[0] },
            ])),
          },
          required: ['operation', ...(definition.inputSchema.required || [])],
          additionalProperties: false,
          ...(definition.inputSchema.allOf ? { allOf: definition.inputSchema.allOf } : {}),
        }
      }),
      additionalProperties: false,
    },
    outputSchema: withToolErrorSchema(actionOutputSchema()),
    annotations: {
      readOnlyHint: false,
      destructiveHint: entries.some(([operation]) => ['delete', 'terminate'].includes(operation)),
      idempotentHint: false,
    },
    _meta: {
      endpointType: 'action',
      menuPath: definitions[0]._meta.menuPath,
      permissionCode: definitions.every((definition) => definition._meta.permissionCode === definitions[0]._meta.permissionCode)
        ? definitions[0]._meta.permissionCode
        : null,
      operations,
    },
  }
}

const publicToolCatalog = [
  ...PUBLIC_QUERY_NAMES.map((name) => commandDefinition(name, 'query')),
  genericQueryDefinition(
    'business_get',
    '读取业务详情',
    ['product', 'product_maintenance_contract', 'project', 'stage_plan', 'contract', 'requirement', 'task', 'bug', 'work_order'],
    '按业务领域和目标标识读取当前详情；应先使用对应搜索工具定位目标。product_maintenance_contract传运维合同ID，合同历史通过所属产品的business_history读取'
  ),
  genericQueryDefinition(
    'business_history',
    '读取业务变更历史',
    ['product', 'project', 'stage_plan', 'requirement', 'task', 'bug', 'work_order'],
    '按业务领域和目标标识读取变更历史；阶段主计划传项目标识，返回target_type+target_id区分阶段与关键事项，id仅是日志节点'
  ),
  commandDefinition('business_analyze', 'query'),
  commandDefinition('business_period_analysis', 'query'),
  commandDefinition('business_completion_analysis', 'query'),
  ...PUBLIC_ACTION_GROUPS.map(publicActionDefinition),
]

const DOMAIN_MENU_PATHS = {
  product: '/products',
  product_maintenance_contract: '/products',
  project: '/projects',
  stage_plan: '/projects',
  contract: '/projects',
  requirement: '/requirements',
  task: '/tasks',
  bug: '/bugs',
  work_order: '/work-orders',
}

const OPTION_MENU_PATHS = {
  user: null,
  task_type: '/tasks',
  bug_type: '/bugs',
  bug_resolution: '/bugs',
  work_order_problem_type: '/work-orders',
  supplier: ['/projects', '/products'],
}

function scopeGenericQueryDomains(tool, allowedMenuPaths) {
  if (!['business_get', 'business_history'].includes(tool.name)) return tool
  const domain = tool.inputSchema.properties.domain
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        ...tool.inputSchema.properties,
        domain: {
          ...domain,
          enum: domain.enum.filter((item) => allowedMenuPaths.has(DOMAIN_MENU_PATHS[item])),
        },
      },
    },
  }
}

function scopeFollowUpRecordTargets(tool, allowedMenuPaths) {
  if (!['follow_up_record_list', 'follow_up_record_manage'].includes(tool.name)) return tool
  const schema = tool.inputSchema
  const targetType = schema.properties.target_type
  const allowedTypes = targetType.enum.filter((item) => allowedMenuPaths.has(DOMAIN_MENU_PATHS[item]))
  return {
    ...tool,
    inputSchema: {
      ...schema,
      properties: {
        ...schema.properties,
        target_type: { ...targetType, enum: allowedTypes },
      },
      ...(schema.oneOf ? {
        oneOf: schema.oneOf.map((branch) => ({
          ...branch,
          properties: {
            ...branch.properties,
            target_type: { ...branch.properties.target_type, enum: allowedTypes },
          },
        })),
      } : {}),
    },
  }
}

function scopeBusinessOptions(tool, allowedMenuPaths) {
  if (tool.name !== 'business_options') return tool
  const optionType = tool.inputSchema.properties.option_type
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        ...tool.inputSchema.properties,
        option_type: {
          ...optionType,
          enum: optionType.enum.filter((item) => !OPTION_MENU_PATHS[item]
            || [OPTION_MENU_PATHS[item]].flat().some(path => allowedMenuPaths.has(path))),
        },
      },
    },
  }
}

const ANALYSIS_DOMAIN_MENU_PATHS = {
  product: '/products',
  project: '/projects',
  requirement: '/requirements',
  task: '/tasks',
  bug: '/bugs',
  work_order: '/work-orders',
  contract: '/projects',
  payment: '/projects',
}

function scopeBusinessAnalysis(tool, allowedMenuPaths) {
  if (tool.name !== 'business_analyze') return tool
  const domain = tool.inputSchema.properties.domain
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        ...tool.inputSchema.properties,
        domain: {
          ...domain,
          enum: domain.enum.filter((item) => allowedMenuPaths.has(ANALYSIS_DOMAIN_MENU_PATHS[item])),
        },
      },
    },
  }
}

function scopeBusinessPeriodAnalysis(tool, allowedMenuPaths) {
  if (tool.name !== 'business_period_analysis') return tool
  const businessTypes = tool.inputSchema.properties.business_types
  const menuByType = {
    project: '/projects', requirement: '/requirements', stage_plan: '/projects',
    task: '/tasks', bug: '/bugs', work_order: '/work-orders',
  }
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        ...tool.inputSchema.properties,
        business_types: {
          ...businessTypes,
          items: {
            ...businessTypes.items,
            enum: businessTypes.items.enum.filter((type) => allowedMenuPaths.has(menuByType[type])),
          },
        },
      },
    },
  }
}

function scopeBusinessAttachmentSearch(tool, allowedMenuPaths) {
  if (tool.name !== 'business_attachment_search') return tool
  const attachmentType = tool.inputSchema.properties.attachment_type
  const allowed = new Set([
    ...(allowedMenuPaths.has('/projects') ? ['stage_delivery', 'project_contract'] : []),
    ...(allowedMenuPaths.has('/products') ? ['product_maintenance_contract'] : []),
    ...(allowedMenuPaths.has('/requirements') ? ['requirement_attachment'] : []),
    ...(allowedMenuPaths.has('/projects') ? ['project_attachment'] : []),
    ...(allowedMenuPaths.has('/tasks') ? ['task_attachment'] : []),
    ...(allowedMenuPaths.has('/bugs') ? ['bug_attachment'] : []),
    ...(allowedMenuPaths.has('/work-orders') ? ['work_order_attachment'] : []),
  ])
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        ...tool.inputSchema.properties,
        attachment_type: {
          ...attachmentType,
          enum: attachmentType.enum.filter((item) => allowed.has(item)),
        },
      },
    },
  }
}

function scopeBusinessAttachmentAction(tool, allowedMenuPaths) {
  if (tool.name !== 'business_attachment_manage') return tool
  const menuByType = {
    requirement: '/requirements', project: '/projects', task: '/tasks', bug: '/bugs', work_order: '/work-orders',
  }
  const scopeProperties = (properties) => {
    const businessType = properties?.business_type
    if (!businessType) return properties
    return {
      ...properties,
      business_type: {
        ...businessType,
        enum: businessType.enum.filter((type) => allowedMenuPaths.has(menuByType[type])),
      },
    }
  }
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: scopeProperties(tool.inputSchema.properties),
      ...(tool.inputSchema.oneOf ? {
        oneOf: tool.inputSchema.oneOf.map((branch) => ({
          ...branch,
          properties: scopeProperties(branch.properties),
        })),
      } : {}),
    },
  }
}

function filterToolsForContext(context) {
  return publicToolCatalog.filter((tool) => {
    if (tool._meta.endpointType !== context.endpointType) return false
    if (tool.name === 'sidm_standard_ontology_query' && !ontologyMenus.every(menu => context.allowedMenuPaths.has(menu))) return false
    if (tool._meta.permissionCode
      && !(context.allowedPermissionCodes instanceof Set
        && context.allowedPermissionCodes.has(tool._meta.permissionCode))) return false
    if (tool.name === 'business_attachment_search') {
      return ['/projects', '/products', '/requirements', '/tasks', '/bugs', '/work-orders']
        .some((path) => context.allowedMenuPaths.has(path))
    }
    if (tool.name === 'business_attachment_manage') {
      return ['/requirements', '/projects', '/tasks', '/bugs', '/work-orders']
        .some((path) => context.allowedMenuPaths.has(path))
    }
    if (['follow_up_record_list', 'follow_up_record_manage'].includes(tool.name)) {
      return ['/projects', '/requirements', '/tasks'].some((path) => context.allowedMenuPaths.has(path))
    }
    if (!tool._meta.menuPath) {
      return context.endpointType === 'query' && context.allowedMenuPaths.size > 0
    }
    return context.allowedMenuPaths.has(tool._meta.menuPath)
  }).map((tool) => scopeGenericQueryDomains(tool, context.allowedMenuPaths))
    .map((tool) => scopeFollowUpRecordTargets(tool, context.allowedMenuPaths))
    .map((tool) => scopeBusinessAttachmentSearch(tool, context.allowedMenuPaths))
    .map((tool) => scopeBusinessAttachmentAction(tool, context.allowedMenuPaths))
    .map((tool) => scopeBusinessOptions(tool, context.allowedMenuPaths))
    .map((tool) => scopeBusinessAnalysis(tool, context.allowedMenuPaths))
    .map((tool) => scopeBusinessPeriodAnalysis(tool, context.allowedMenuPaths))
    .map((tool) => tool.name === 'business_completion_analysis' ? scopeCompletionDefinition(tool, context.allowedMenuPaths) : tool)
    .filter((tool) => !['business_get', 'business_history', 'business_options', 'business_analyze'].includes(tool.name)
      || Object.values(tool.inputSchema.properties)
        .filter((property) => Array.isArray(property.enum))
        .every((property) => property.enum.length > 0))
    .filter((tool) => tool.name !== 'business_period_analysis'
      || tool.inputSchema.properties.business_types.items.enum.length > 0)
    .filter((tool) => tool.name !== 'business_completion_analysis'
      || tool.inputSchema.properties.business_types.items.enum.length > 0)
    .map(({ _meta, ...tool }) => tool)
}

function getToolDefinition(name, endpointType) {
  return getPublicToolDefinition(name, endpointType) || commandDefinition(name, endpointType)
}

function getPublicToolDefinition(name, endpointType) {
  return publicToolCatalog.find((tool) => tool.name === name && tool._meta.endpointType === endpointType)
}

function getCommandDefinition(name, endpointType) {
  return commandDefinition(name, endpointType)
}

function resolvePublicTool(name, args, endpointType) {
  if (name === 'business_get' || name === 'business_history') {
    const suffix = name === 'business_get' ? 'get' : 'history'
    const command = `${args.domain}_${suffix}`
    const targetField = ['stage_plan', 'contract'].includes(args.domain) ? 'project_id' : 'id'
    return {
      name: command,
      args: { [targetField]: args.target_id },
    }
  }
  if (endpointType === 'action') {
    const definition = getPublicToolDefinition(name, endpointType)
    const operations = definition?._meta.operations
    const command = operations && Object.prototype.hasOwnProperty.call(operations, args.operation)
      ? operations[args.operation]
      : null
    if (!command) {
      const error = new Error('operation 与当前工具不匹配')
      error.code = 'MCP_ARGUMENT_INVALID'
      error.fieldErrors = { operation: error.message }
      throw error
    }
    const commandArgs = { ...args }
    delete commandArgs.operation
    return { name: command, args: commandArgs }
  }
  return { name, args }
}

module.exports = {
  BATCH_ACTIONS,
  commandCatalog,
  filterToolsForContext,
  getCommandDefinition,
  getPublicToolDefinition,
  getToolDefinition,
  OPTION_MENU_PATHS,
  publicToolCatalog,
  resolvePublicTool,
  toolCatalog: commandCatalog,
}
