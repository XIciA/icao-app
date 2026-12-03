import {useState} from 'react';
import {randomUUID} from 'expo-crypto';
import {AppText} from '@/components/ui';
import {uploadTeachingFile} from './recording-archive';
import type {TeachingFilePickerProps} from './TeachingFilePicker';
export function TeachingFilePicker({disabled,onUploaded,onBusy}:TeachingFilePickerProps){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 return <div><label>图片或文件（每个不超过 32 MB）<input type="file" aria-label="添加作业附件" disabled={disabled||busy} accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.docx,.xlsx,.zip" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;const input=e.target;setBusy(true);onBusy(true);setError('');try{if(file.size>32*1024*1024)throw new Error('附件不能超过 32 MB');const m=await uploadTeachingFile(file,randomUUID());onUploaded(m.id,m.name);input.value='';}catch(e){setError(e instanceof Error?e.message:'附件上传失败');}finally{setBusy(false);onBusy(false);}}}/></label>{busy?<AppText>正在上传附件…</AppText>:null}{error?<AppText accessibilityRole="alert">{error}</AppText>:null}</div>;
}
