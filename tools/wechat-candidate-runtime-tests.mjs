import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { assertWechatCandidateRuntime } from './wechat-candidate-runtime-contract.mjs';
import { resolveReleaseEnvironment } from './release-environment.mjs';

const require = createRequire(import.meta.url);
const approved = require('../config/release/wechat-login.json');
const production = resolveReleaseEnvironment('production');
const testing = resolveReleaseEnvironment('testing');
const candidate = target => ({
  environment: target.environment,
  dataEnvironment: target.environment,
  apiUrl: target.apiUrl,
  appId: approved.appId,
  universalLink: approved.universalLink,
});

for (const target of [production, testing]) {
  test(`${target.environment} candidate uses its pinned API and the approved public WeChat callback`, () => {
    assert.deepEqual(assertWechatCandidateRuntime(candidate(target), approved), {
      appId: approved.appId, universalLink: approved.universalLink,
    });
  });
}

test('candidate rejects mixed API environments and conflicting API aliases', () => {
  for (const target of [production, testing]) {
    const other = target === production ? testing : production;
    for (const patch of [{ apiUrl: other.apiUrl }, { apiUrlAlias: other.apiUrl }, { apiUrl: undefined, apiUrlAlias: other.apiUrl }]) {
      assert.throws(() => assertWechatCandidateRuntime({ ...candidate(target), ...patch }, approved), /candidate_api_does_not_match_selected_environment/u);
    }
    assert.throws(() => assertWechatCandidateRuntime({ ...candidate(target), dataEnvironment: other.environment }, approved), /release_data_namespace_does_not_match_environment/u);
    assert.deepEqual(assertWechatCandidateRuntime({ ...candidate(target), apiUrl: undefined, apiUrlAlias: target.apiUrl }, approved), {
      appId: approved.appId, universalLink: approved.universalLink,
    });
  }
});

test('candidate rejects arbitrary, malformed, noncanonical or missing API values', () => {
  for (const apiUrl of [undefined, '', 'https://example.com', 'not-a-url', `${testing.apiUrl}/`, `${testing.apiUrl}/v1`, `${testing.apiUrl}?x=1`, 'http://test-api.readyoufife.com', 'https://user@test-api.readyoufife.com']) {
    assert.throws(() => assertWechatCandidateRuntime({ ...candidate(testing), apiUrl }, approved), /candidate_api_does_not_match_selected_environment/u);
  }
});

test('candidate requires a known explicit environment and matching data namespace', () => {
  for (const environment of [undefined, '', 'staging', 'test', 'Production']) {
    assert.throws(() => assertWechatCandidateRuntime({ ...candidate(testing), environment }, approved), /release_environment_invalid/u);
  }
  assert.throws(() => assertWechatCandidateRuntime({ ...candidate(testing), dataEnvironment: undefined }, approved), /release_data_namespace_does_not_match_environment/u);
});

test('candidate still requires exact approved WeChat identity and callback path', () => {
  assert.throws(() => assertWechatCandidateRuntime({ ...candidate(testing), appId: 'wx1234567890abcdef' }, approved), /tracked_candidate_app_id_mismatch/u);
  for (const universalLink of ['https://example.com/wechat-auth/', `${testing.apiUrl}/wechat-auth/`, `${production.apiUrl}/other/`]) {
    assert.throws(() => assertWechatCandidateRuntime({ ...candidate(testing), universalLink }, approved), /tracked_candidate_universal_link_mismatch/u);
  }
  assert.throws(() => assertWechatCandidateRuntime({ ...candidate(testing), universalLink: 'http://api.readyoufife.com/wechat-auth/' }, approved), /wechat_universal_link_must_be_credential_free_https_directory/u);
});

test('even a matching tracked callback must remain on the registered production authority', () => {
  for (const universalLink of ['https://example.com/wechat-auth/', `${testing.apiUrl}/wechat-auth/`, 'https://api.readyoufife.com:8443/wechat-auth/']) {
    assert.throws(() => assertWechatCandidateRuntime({ ...candidate(testing), universalLink }, { ...approved, universalLink }), /approved_universal_link_registration_origin_mismatch/u);
  }
});

test('pending approval keeps WeChat disabled without skipping environment validation', () => {
  const pending = { ...approved, status: 'WAITING_HUMAN', appId: null, universalLink: null };
  const empty = { ...candidate(testing), appId: '', universalLink: '' };
  assert.deepEqual(assertWechatCandidateRuntime(empty, pending), { appId: '', universalLink: '' });
  assert.throws(() => assertWechatCandidateRuntime(candidate(testing), pending), /pending_release_must_not_embed_wechat_configuration/u);
  assert.throws(() => assertWechatCandidateRuntime({ ...empty, apiUrl: production.apiUrl }, pending), /candidate_api_does_not_match_selected_environment/u);
});
