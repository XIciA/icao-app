export function assertTestingMaterial(material){
 const e=material.env,u=new URL(e.DATABASE_URL);
 if(e.ICAO_DATA_ENVIRONMENT!=='testing'||u.hostname!=='db'||u.pathname!=='/icao_testing'||e.SUPABASE_PUBLIC_URL!=='https://test-cloud.readyoufife.com'||!/^172\.30\.244\.\d+$/.test(material.dbHost))throw new Error('testing_isolation_failed');
}
export function allowedRequest(req,port,{sensitive=false}={}){
 const origin=`http://127.0.0.1:${port}`;
 return req.headers.host===`127.0.0.1:${port}`
  &&(!req.headers.origin||req.headers.origin===origin)
  &&(!sensitive||req.headers['x-icao-workbench']==='1')
  &&(!sensitive||!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin');
}
