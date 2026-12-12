import { createRequire } from 'node:module';
import { resolveReleaseEnvironment } from './release-environment.mjs';

const require = createRequire(import.meta.url);
const { normalizeWechatLoginCredentials, resolveWechatLoginReleaseCapability } = require('../config/release/wechat-login-contract.cjs');

export function assertWechatCandidateRuntime(candidate, releaseConfiguration) {
  const target = resolveReleaseEnvironment(candidate.environment);
  if (candidate.dataEnvironment !== target.environment) {
    throw new Error('release_data_namespace_does_not_match_environment');
  }
  const apiUrl = candidate.apiUrl?.trim();
  const apiUrlAlias = candidate.apiUrlAlias?.trim();
  if ((apiUrl || apiUrlAlias) !== target.apiUrl || (apiUrlAlias && apiUrlAlias !== target.apiUrl)) {
    throw new Error('candidate_api_does_not_match_selected_environment');
  }
  const capability = resolveWechatLoginReleaseCapability(releaseConfiguration);
  const credentials = normalizeWechatLoginCredentials(candidate);
  const { appId, universalLink } = credentials;
  if (capability.enabled) {
    if (!appId) throw new Error('candidate_app_id_missing');
    if (!universalLink) throw new Error('candidate_universal_link_missing');
    if (capability.appId !== appId) throw new Error('tracked_candidate_app_id_mismatch');
    if (capability.universalLink !== universalLink) throw new Error('tracked_candidate_universal_link_mismatch');
    // WeChat registration is shared by test and production app builds. Its public
    // callback stays on the registered production domain; business API traffic does not.
    if (new URL(capability.universalLink).origin !== resolveReleaseEnvironment('production').apiUrl) {
      throw new Error('approved_universal_link_registration_origin_mismatch');
    }
  } else if (appId || universalLink) {
    throw new Error('pending_release_must_not_embed_wechat_configuration');
  }
  return credentials;
}
