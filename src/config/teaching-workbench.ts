import {firstActorPort,maxActors} from '../../config/teaching-workbench.json';
/** Local testing harness only. Production builds and non-loopback hosts cannot activate it. */
export function isTeachingWorkbench(){
 return process.env.EXPO_PUBLIC_ICAO_TEACHING_WORKBENCH==='1'
  && process.env.EXPO_PUBLIC_ICAO_DATA_ENVIRONMENT==='testing'
  && process.env.EXPO_PUBLIC_ICAO_API_URL==='https://test-api.readyoufife.com'
  && process.env.EXPO_PUBLIC_SUPABASE_URL==='https://test-cloud.readyoufife.com'
  && typeof window!=='undefined' && window.location.hostname==='127.0.0.1'
  && Number(window.location.port)>=firstActorPort
  && Number(window.location.port)<firstActorPort+maxActors;
}
