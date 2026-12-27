import { unzipSync } from 'fflate';

export function unpack(bytes:Uint8Array) {
  const max=12*1024*1024;
  if(!bytes.length||bytes.length>max)throw new Error('网页包大小须在 12 MB 以内');
  const names=new Set<string>();
  let count=0,total=0;
  const files=unzipSync(bytes,{filter(file){
    const name=file.name;
    if(++count>300||name.length>250||name.startsWith('/')||name.includes('\\')||/[\u0000-\u001f:]/.test(name)
      ||name.split('/').some(p=>p==='..'||p==='__proto__'||p==='constructor'||p==='prototype')||names.has(name))
      throw new Error('网页包内路径无效、重复或文件超过 300 个');
    names.add(name);
    if(name.endsWith('/')||name.startsWith('__MACOSX/')||name.endsWith('.DS_Store'))return false;
    total+=file.originalSize;
    if(total>32*1024*1024||file.originalSize>max||![0,8].includes(file.compression))
      throw new Error('展开后须小于 32 MB，单文件须小于 12 MB，仅支持常规 ZIP 压缩');
    return true;
  }});
  const entries=Object.keys(files).filter(k=>k==='index.html'||k.endsWith('/index.html'));
  const index=files['index.html']?'index.html':entries.length===1?entries[0]:undefined;
  if(!index||!files[index]?.byteLength)throw new Error('请在网页包根目录放入 index.html');
  const actual=Object.values(files).reduce((sum,v)=>sum+v.length,0);
  if(actual!==total||actual>32*1024*1024)throw new Error('网页包大小与清单不一致');
  return {index,files};
}
