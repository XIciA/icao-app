import { unpack } from './activity-package';

// Runs only inside an opaque-origin iframe. No account or application state enters this document.
const types:Record<string,string>={
  js:'text/javascript',mjs:'text/javascript',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',
  svg:'image/svg+xml',avif:'image/avif',gif:'image/gif',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',
  mp4:'video/mp4',mp3:'audio/mpeg',m4a:'audio/mp4',css:'text/css',ico:'image/x-icon',
};
export function renderActivity(data:Uint8Array){
  const {index,files}=unpack(data);
  const decode=new TextDecoder();
  const assets=new Map<string,string>();
  const root='https://local.invalid';
  const replace=(ref:string,from=index):string=>{
    if(/^(data:|blob:|#)/i.test(ref))return ref;
    try{
      const target=new URL(ref,new URL(from,root));
      if(target.origin!==root)return '';
      const name=decodeURIComponent(target.pathname.slice(1));
      const type=types[name.split('.').pop()?.toLowerCase()??''];
      const bytes=files[name];
      if(!type||!bytes)return '';
      if(!assets.has(name)){
        assets.set(name,'');
        const body=type==='text/css'?rewriteCss(decode.decode(bytes),name):new Uint8Array(bytes);
        assets.set(name,URL.createObjectURL(new Blob([body],{type})));
      }
      return assets.get(name)!+target.hash;
    }catch{return '';}
  };
  const rewriteCss=(css:string,name:string):string=>css.replace(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi,(_,ref:string)=>'url("'+replace(ref,name)+'")');
  const doc=new DOMParser().parseFromString(decode.decode(files[index]),'text/html');
  doc.querySelectorAll('base,meta[http-equiv],iframe,object,embed,form[action],link[rel=preload]').forEach(n=>n.remove());
  // Inline only inside this opaque, script-only sandbox, not on any account origin.
  doc.querySelectorAll('script[src],link[rel=stylesheet][href]').forEach(node=>{
    const js=node.tagName==='SCRIPT';
    const target=new URL(node.getAttribute(js?'src':'href')!,new URL(index,root));
    const name=decodeURIComponent(target.pathname.slice(1));
    if(target.origin!==root||!files[name]){node.remove();return;}
    const tag=doc.createElement(js?'script':'style');
    const code=decode.decode(files[name]);
    if(js&&node.getAttribute('type')==='module')tag.setAttribute('type','module');
    tag.textContent=js?code.replace(/<\/script/gi,'<\\/script'):rewriteCss(code,name).replace(/<\/style/gi,'<\\/style');
    node.replaceWith(tag);
  });
  doc.querySelectorAll('*').forEach(node=>{
    node.removeAttribute('srcset');
    for(const attribute of ['src','href','poster']){
      const ref=node.getAttribute(attribute);
      if(ref)node.setAttribute(attribute,replace(ref));
    }
    if(node.hasAttribute('style'))node.setAttribute('style',rewriteCss(node.getAttribute('style')!,index));
    if(node.tagName==='STYLE')node.textContent=rewriteCss(node.textContent??'',index);
  });
  const policy=doc.createElement('meta');
  policy.httpEquiv='Content-Security-Policy';
  policy.content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src blob: data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
  doc.head.prepend(policy);
  return '<!doctype html>'+doc.documentElement.outerHTML;
}
if(window.parent!==window){
  window.addEventListener('message',event=>{
    if(event.source!==window.parent||!(event.data instanceof ArrayBuffer))return;
    try{
      const page=renderActivity(new Uint8Array(event.data));
      document.open(); document.write(page); document.close();
    }catch{document.body.textContent='活动网页包无法读取，请返回后重试。';}
  },{once:true});
  window.parent.postMessage('activity-frame-ready','*');
}
