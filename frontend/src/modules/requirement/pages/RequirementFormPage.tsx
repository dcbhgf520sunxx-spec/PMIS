import { getSidmFormLayout } from '../../../shared/sidmFormLayouts';
import { useEffect, useRef, useState } from 'react';import { App } from 'antd';import { ProForm } from '@ant-design/pro-components';import { useParams } from 'react-router-dom';
import { AdminProFormDatePicker, AdminProFormRichDescription, AdminProFormSelect, AdminProFormText, TemplateFormPage, usePageReturnNavigation } from '../../../components/admin';
import { createRequirement, getRequirement, updateRequirement } from '../../../api/requirementApi';import { getProductOptions } from '../../../api/productApi';import { getUserOptions } from '../../../api/userApi';import type { RequirementFormValues,RequirementStatus } from '../types';
import { createRichTextImageUploader } from '../../../api/richTextImageApi';
import { BusinessAttachmentField, type BusinessAttachmentFieldHandle } from '../../../components/business/BusinessAttachmentField';
const uploadRichTextImage=createRichTextImageUploader('/requirements');
export function RequirementFormPage({mode}:{mode:'create'|'edit'|'copy'}){
 const {returnToSource}=usePageReturnNavigation('/requirements'),params=useParams(),{message}=App.useApp(),[form]=ProForm.useForm<RequirementFormValues>();const[products,setProducts]=useState<any[]>([]),[users,setUsers]=useState<any[]>([]),[initial,setInitial]=useState<Partial<RequirementFormValues>>(),[requirementStatus,setRequirementStatus]=useState<RequirementStatus>(),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notFound,setNotFound]=useState(false),[revision,setRevision]=useState(0),attachmentRef=useRef<BusinessAttachmentFieldHandle>(null);const requirementPathLocked=mode==='edit'&&requirementStatus!==undefined&&[30,31,32,33,34,35,36,37].includes(requirementStatus);
 useEffect(()=>{setLoading(true);setInitial(mode==='create'?{priority:0}:undefined);Promise.all([getProductOptions().then(items=>setProducts(items.filter(item=>item.status===1))),getUserOptions().then(setUsers),mode!=='create'&&params.id?getRequirement(params.id).then(row=>{setRequirementStatus(row.status);setInitial({title:row.title,description:row.description,requirementType:row.requirementType,productId:row.productId,ownerId:row.ownerId,priority:mode==='edit'?row.priority:0,submitterName:row.submitterName,submitterDept:row.submitterDept,submitDate:row.submitDate,startDate:row.startDate||undefined,expectedEndDate:row.expectedEndDate||undefined})}):Promise.resolve()]).catch(loadError=>{const text=loadError instanceof Error?loadError.message:'加载失败';if(text.includes('不存在'))setNotFound(true);else setError(text)}).finally(()=>setLoading(false))},[mode,params.id,revision]);
 return <TemplateFormPage<RequirementFormValues> title={mode==='create'?'新增需求':mode==='copy'?'复制需求':'编辑需求'} formId="requirement-form" form={form} initialValues={initial} loading={loading} error={error} notFound={notFound} onRetry={()=>setRevision(value=>value+1)} onCancel={returnToSource} fieldNameMap={{requirement_type:'requirementType',product_id:'productId',owner_id:'ownerId',submitter_name:'submitterName',submit_date:'submitDate'}} onSubmit={async values=>{let savedId=params.id;if(mode==='edit'&&params.id)await updateRequirement(params.id,values);else savedId=String((await createRequirement(values)).id);if(savedId)await attachmentRef.current?.commit(savedId);message.success(mode==='edit'?'保存成功':'新增成功');returnToSource()}}
    layout={getSidmFormLayout(mode === 'edit' ? 'requirement_update' : 'requirement_create')}
    fields={{
      title: <AdminProFormText name="title" label="需求标题" rules={[{required:true,message:'请输入需求标题'}]} fieldProps={{maxLength:200}} formItemProps={{className:'admin-template-form-page__field is-full'}}/>,
      description: <AdminProFormRichDescription name="description" label="需求描述" className="admin-template-form-page__field is-full" onUploadImage={uploadRichTextImage}/>,
      requirement_type: <AdminProFormSelect name="requirementType" label="需求路径" options={[{label:'上会立项',value:1},{label:'需求提报',value:2},{label:'预研',value:3},{label:'直接实施',value:4}]} rules={[{required:true,message:'请选择需求路径'}]} fieldProps={{disabled:requirementPathLocked}}/>,
      product_id: <AdminProFormSelect name="productId" label="所属产品" options={products} rules={[{required:true,message:'请选择所属产品'}]}/>,
      priority: <AdminProFormSelect name="priority" label="优先级" options={[{label:'低',value:0},{label:'中',value:1},{label:'高',value:2}]} disabled/>,
      attachments: <BusinessAttachmentField ref={attachmentRef} apiPath="/requirements" businessId={mode==='edit'?params.id:undefined}/>,
      owner_id: <AdminProFormSelect name="ownerId" label="负责人" options={users} rules={[{required:true,message:'请选择负责人'}]}/>,
      submitter_name: <AdminProFormText name="submitterName" label="提出人" rules={[{required:true,message:'请输入提出人'}]}/>,
      submitter_dept: <AdminProFormText name="submitterDept" label="提出组织"/>,
      submit_date: <AdminProFormDatePicker name="submitDate" label="提出时间" rules={[{required:true,message:'请选择提出时间'}]}/>,
      start_date: <AdminProFormDatePicker name="startDate" label="启动时间"/>,
      expected_end_date: <AdminProFormDatePicker name="expectedEndDate" label="预计完成时间" rules={[{required:true,message:'请选择预计完成时间'}]}/>
    }}
  />
}
