// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { renderActivity } from '../../../apps/ops/src/activity-frame';
import { unpack } from '../../../apps/ops/src/activity-package';

// Use an independent ZIP writer, like the authoring tool, outside jsdom's typed array realm.
const packed=files=>new Uint8Array(execFileSync('python3',['-c',`
import io, json, sys, zipfile
buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as out:
    for name, content in json.load(sys.stdin).items():
        out.writestr(name, content)
sys.stdout.buffer.write(buf.getvalue())
`],{input:JSON.stringify(files)}));
const original=URL.createObjectURL;
beforeEach(()=>{URL.createObjectURL=vi.fn(()=> 'blob:local-asset');});
afterEach(()=>{URL.createObjectURL=original;});
it('preserves a standalone festive page, its relative styles, image and controls in the sandbox',()=>{
  const html=renderActivity(packed({
    'gift/index.html':'<!doctype html><html lang="zh"><head><link rel="stylesheet" href="style/main.css"></head><body><img src="art.jpg"><button>打开礼物</button><script src="js/app.js"></script></body></html>',
    'gift/style/main.css':'body{background:url(../art.jpg)}',
    'gift/js/app.js':'document.querySelector("button").onclick=()=>document.title="礼物";',
    'gift/art.jpg':'test-fixture',
  }));
  const doc=new DOMParser().parseFromString(html,'text/html');
  expect(doc.querySelector('style').textContent).toContain('url("blob:local-asset")');
  expect(doc.querySelector('img').getAttribute('src')).toBe('blob:local-asset');
  expect(doc.querySelector('script').textContent).toContain('onclick');
  expect(doc.head.firstElementChild.getAttribute('content')).toContain("connect-src 'none'");
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
});
it('rejects broken or ambiguous packages and keeps outside requests out of the page',()=>{
  for (const files of [{'one.html':'x'},{'../empty':'x','index.html':'x'},{'a/index.html':'a','b/index.html':'b'}]){
    expect(()=>unpack(packed(files))).toThrow();
  }
  const html=renderActivity(packed({'index.html':'<iframe></iframe><script src="https://example.invalid/file.js"></script><img src="https://example.invalid/img.png">'}));
  expect(html).not.toContain('example.invalid');
  expect(html).not.toContain('<iframe');
});
