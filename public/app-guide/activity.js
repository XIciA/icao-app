(async function(){
  const status=document.querySelector('p');
  try{
    const query=new URLSearchParams(location.search);
    const filename=query.get('file');
    if(!/^[0-9a-f]{64}\.zip$/.test(filename))throw Error();
    const api=query.get('test')==='1'?'https://test-api.readyoufife.com':'https://api.readyoufife.com';
    const response=await fetch(api+'/v1/discovery/assets/'+filename,{credentials:'omit',redirect:'error',cache:'no-store'});
    if(!response.ok||Number(response.headers.get('content-length'))>12582912)throw Error();
    const bytes=await response.arrayBuffer();
    if(bytes.byteLength>12582912)throw Error();
    const frame=document.createElement('iframe');
    frame.title='活动详情';
    frame.setAttribute('sandbox','allow-scripts');
    frame.referrerPolicy='no-referrer';
    const onReady=event=>{
      if(event.source!==frame.contentWindow||event.origin!=='null'||event.data!=='activity-frame-ready')return;
      window.removeEventListener('message',onReady);
      status.remove();
      frame.contentWindow.postMessage(bytes,'*',[bytes]);
    };
    window.addEventListener('message',onReady);
    // Blank sandbox inherits the parent frame policy. Never relax X-Frame-Options for the live site.
    const runtime=await fetch('/app-guide/activity-frame.js',{credentials:'omit',redirect:'error'});
    if(!runtime.ok)throw Error();
    const code=(await runtime.text()).replace(/<\/script/gi,'<\\/script');
    frame.srcdoc=`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src blob: data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'"></head><body><script>${code}</script></body></html>`;
    document.body.append(frame);
  }catch{status.textContent='活动暂时无法打开，请返回发现页刷新。';}
})();
