import { useBusinessDay } from '../../../hooks/useBusinessDay';
import { useEffect, useState } from 'react';
import type { ProColumns } from '@ant-design/pro-components';
import { App } from 'antd';
import { useParams } from 'react-router-dom';
import { AdminTextAction, DeleteConfirmAction, DetailLinkCell, DetailMetaList, DetailNeighborNav, HistoryTimelineSection, OperationColumnActions, PermissionButton, PriorityChangeAction, RichTextViewer, TemplateDetailPage, TemplateDetailSection, TemplateDetailTableSection, useDetailNeighbors, useDetailRecordFocus, useLocalRecordFocus, usePageReturnNavigation } from '../../../components/admin';
import { deleteTask, getSubtasks, getTask, getTaskHistory, getTaskNeighbors, updateTaskPriority, updateTaskStatus } from '../../../api/taskApi';
import type { TaskRecord } from '../types';
import { TaskStatusChangeAction } from '../components/TaskStatusChangeAction';
import { taskSourceTypeLabel, renderTaskLevel, renderTaskOverdue, renderTaskPriority, renderTaskStatus } from '../helpers';
import { getFollowUpRecords, type FollowUpRecord } from '../../../api/followUpRecordApi';
import { FollowUpRecordSection } from '../../follow-up/FollowUpRecordSection';
import { refreshFollowUpDetail } from '../../follow-up/refreshFollowUpDetail';

const mapTaskHistoryItem = (item: any) => ({ id: String(item.id), operator: item.operator, action: item.action, time: String(item.created_at).slice(0, 19).replace('T', ' '), changes: (item.changes || []).map((change: any) => ({ field: change.field_name || '-', before: change.old_value, after: change.new_value, changeMode: change.field_name === '改期前已逾期' ? 'values' as const : undefined })) });
import { BusinessAttachmentField } from '../../../components/business/BusinessAttachmentField';

export function TaskDetailPage() {
 const businessDay = useBusinessDay();
  const { navigateWithReturn, returnTarget, returnToSource, backText } = usePageReturnNavigation('/tasks');
  const recordFocus = useDetailRecordFocus({ listPath: '/tasks', returnTarget });
  const returnsToTaskDetail = /^\/tasks\/[^/?#]+(?:[?#]|$)/.test(returnTarget);
  const params = useParams();
  const { message, modal } = App.useApp();
  const [row, setRow] = useState<TaskRecord>();
  const [subtasks, setSubtasks] = useState<TaskRecord[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [revision, setRevision] = useState(0);
  const subtaskFocus = useLocalRecordFocus({ rows: subtasks, loading, error });
  const neighbors = useDetailNeighbors({ id: params.id, moduleKey: 'task', routeBase: '/tasks', fetchNeighbors: getTaskNeighbors });

  useEffect(() => {
    if (!params.id) return undefined;
    let cancelled = false;
    setLoading(true);
    setError('');
    setNotFound(false);
    setRow(undefined);
    setSubtasks([]);
    setHistory([]);
    setFollowUps([]);
    void (async () => {
      try {
        const taskRequest = getTask(params.id!);
        const [task, items, children, followUpItems] = await Promise.all([
          taskRequest,
          getTaskHistory(params.id!),
          taskRequest.then(task => task.parentTaskId || task.childCount === 0 ? [] : getSubtasks(task.id)),
          getFollowUpRecords('task', params.id!),
        ]);
        if (cancelled) return;
        setRow(task);
        setSubtasks(children);
        setFollowUps(followUpItems);
        setHistory(items.map(mapTaskHistoryItem));
      } catch (cause) {
        if (cancelled) return;
        const text = cause instanceof Error ? cause.message : '加载失败';
        if (text.includes('不存在')) setNotFound(true); else setError(text);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [params.id, revision, businessDay]);

  const refreshFollowUpSections = () => row ? refreshFollowUpDetail({
    loadFollowUps: () => getFollowUpRecords('task', row.id),
    loadHistory: async () => (await getTaskHistory(row.id)).map(mapTaskHistoryItem),
    apply: (nextFollowUps, nextHistory) => {
      setFollowUps(nextFollowUps);
      setHistory(nextHistory);
    },
  }) : Promise.resolve();

  const date = (value: any) => value?.format?.('YYYY-MM-DD');
  const promptParentCompletion = (parentTaskId: string) => modal.confirm({
    title: '主任务可以完成了',
    content: '所有未关闭的子任务均已完成，可以将主任务标记为已完成。',
    okText: '去变更主任务状态',
    cancelText: '暂不处理',
    onOk: () => navigateWithReturn(`/tasks/${parentTaskId}`)
  });
  const changeStatus = async (task: TaskRecord, status: number, values: any) => {
    const result = await recordFocus.run([task.id], () => updateTaskStatus(task.id, status as TaskRecord['status'], status === 2 ? { actual_end_date: date(values.actualEndTime) } : status === 4 ? { close_date: date(values.closeDate), close_reason: values.closeReason } : status === 3 ? { suspend_date: date(values.suspendTime), suspend_reason: values.suspendReason } : {}), () => {
      neighbors.reload();
      message.success('状态更新成功');
      setRevision((value) => value + 1);
      if (task.id !== row?.id) subtaskFocus.highlight([task.id]);
    });
    if (result?.allSubtasksCompleted) promptParentCompletion(result.parentTaskId);
  };

  const subtaskColumns: ProColumns<TaskRecord>[] = [
    { title: '任务名称', dataIndex: 'name', width: 240, render: (_, task) => <DetailLinkCell title={task.name} onClick={() => navigateWithReturn(`/tasks/${task.id}`)}>{task.name}</DetailLinkCell> },
    { title: '负责人', dataIndex: 'ownerNames', width: 160 },
    { title: '任务类型', dataIndex: 'taskTypeName', width: 100 },
    { title: '优先级', dataIndex: 'priority', width: 90, render: (_, task) => renderTaskPriority(task.priority) },
    { title: '状态', dataIndex: 'status', width: 100, render: (_, task) => renderTaskStatus(task.status) },
    { title: '预计完成时间', dataIndex: 'expectedEndTime', width: 140, render: (_, task) => task.expectedEndTime || '-' },
    { title: '实际完成时间', dataIndex: 'actualEndTime', width: 140, render: (_, task) => task.actualEndTime || '-' },
    { title: '操作', valueType: 'option', width: 190, fixed: 'right', render: (_, task) => <OperationColumnActions><AdminTextAction onClick={() => navigateWithReturn(`/tasks/${task.id}/edit`)}>编辑</AdminTextAction><PriorityChangeAction variant="text" permission="task_priority_adjust" current={task.priority} onConfirm={async (priority) => { await updateTaskPriority(task.id, priority); message.success('优先级调整成功'); setRevision((value) => value + 1); }} /><TaskStatusChangeAction variant="text" task={task} onConfirm={(status, values) => changeStatus(task, status, values)}>状态变更</TaskStatusChangeAction><AdminTextAction onClick={() => navigateWithReturn(`/tasks/${task.id}/copy`)}>复制</AdminTextAction><DeleteConfirmAction variant="text" entityName="子任务" targetName={task.name} onConfirm={async () => { await deleteTask(task.id); setRevision((value) => value + 1); }}>删除</DeleteConfirmAction></OperationColumnActions> }
  ];

  return <TemplateDetailPage
    title="任务详情"
    loading={loading}
    error={error}
    notFound={notFound}
    onRetry={() => setRevision((value) => value + 1)}
    onBack={returnToSource}
    backText={returnsToTaskDetail ? '返回' : backText}
    titleCenter={<DetailNeighborNav placement="title" loading={neighbors.loading} prevId={neighbors.prevId} nextId={neighbors.nextId} ordinal={neighbors.ordinal} total={neighbors.total} onNavigate={neighbors.navigateNeighbor} />}
    actions={row ? <><PermissionButton permission="task" type="primary" onClick={() => navigateWithReturn(`/tasks/${row.id}/edit`)}>编辑</PermissionButton><PriorityChangeAction permission="task_priority_adjust" current={row.priority} onConfirm={async (priority) => { await updateTaskPriority(row.id, priority); message.success('优先级调整成功'); setRevision((value) => value + 1); }} /><PermissionButton permission="task" onClick={() => navigateWithReturn(`/tasks/${row.id}/copy`)}>复制</PermissionButton><DeleteConfirmAction entityName="任务" targetName={row.name} onConfirm={async () => { await deleteTask(row.id); returnToSource(); }}>删除</DeleteConfirmAction></> : null}
    statusSection={row ? { items: [{ label: '任务状态', value: renderTaskStatus(row.status), wide: true }, { label: '优先级', value: renderTaskPriority(row.priority), wide: true }, { label: '逾期状态', value: renderTaskOverdue(row.isOverdue, row.overdueDays), wide: true }] } : null}
    statusAction={row ? <TaskStatusChangeAction block type="primary" task={row} onConfirm={(status, values) => changeStatus(row, status, values)} /> : null}
    documentSection={row ? { items: [{ label: '创建人', value: row.creatorName }, { label: '创建时间', value: row.createdAt, wide: true }, { label: '更新人', value: row.updaterName }, { label: '更新时间', value: row.updatedAt, wide: true }] } : null}
  >
    {row ? <>
      <TemplateDetailSection title="基本信息"><DetailMetaList items={[{ label: '任务名称', value: row.name, wide: true }, { label: '任务描述', value: <RichTextViewer value={row.description} />, wide: true }, ...(row.parentTaskId ? [{ label: '所属主任务', value: <span className="task-parent-link">{renderTaskLevel()}<DetailLinkCell title={row.parentTaskName} onClick={() => navigateWithReturn(`/tasks/${row.parentTaskId}`)}>{row.parentTaskName}</DetailLinkCell></span> }] : []), { label: '关联类型', value: taskSourceTypeLabel(row.sourceType) }, { label: '关联对象', value: row.sourceType === 1 ? row.projectName : row.sourceType === 2 ? row.requirementName : '-' }, { label: '任务类型', value: row.taskTypeName }, { label: '附件', value: <BusinessAttachmentField readOnly apiPath="/tasks" businessId={row.id} />, wide: true }]} /></TemplateDetailSection>
      <TemplateDetailSection title="处理信息"><DetailMetaList items={[{ label: '负责人', value: row.ownerNames }, { label: '启动时间', value: row.startTime || '-' }, { label: '预计完成时间', value: row.expectedEndTime || '-' }, { label: '实际完成时间', value: row.actualEndTime || '-' }, { label: '暂停时间', value: row.suspendTime || '-', startRow: true }, { label: '暂停原因', value: row.suspendReason || '-', span: 3, longText: true }, { label: '关闭时间', value: row.closeDate || '-', startRow: true }, { label: '关闭原因', value: row.closeReason || '-', span: 3, longText: true }]} /></TemplateDetailSection>
      {!row.parentTaskId ? <TemplateDetailTableSection<TaskRecord> title="子任务" summary={`已完成 ${row.completedChildCount} / 已关闭 ${subtasks.filter(task => task.status === 4).length} / 共 ${row.childCount}`} extra={<PermissionButton permission="task" size="small" type="primary" onClick={() => navigateWithReturn(`/tasks/${row.id}/subtasks/new`)}>新增子任务</PermissionButton>} table={{ ...subtaskFocus.tableProps, rowKey: 'id', columns: subtaskColumns, dataSource: subtasks, scroll: { x: 1100 } }} /> : null}
      <FollowUpRecordSection target={{ type: 'task', id: row.id, name: row.name }} records={followUps} onChanged={refreshFollowUpSections} />
      <HistoryTimelineSection items={history} />
    </> : null}
  </TemplateDetailPage>;
}
