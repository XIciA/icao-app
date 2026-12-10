import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import Dysmsapi20170525 from '@alicloud/dysmsapi20170525';
import * as OpenApi from '@alicloud/openapi-client';
import { afterEach, describe, expect, it } from 'vitest';

import { ALIYUN_SMS_SEND_TIMEOUTS, smsFailureDiagnostic, submitAliyunOtp } from '../src/auth/sms/aliyun-sms.provider';

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => {
    server.closeAllConnections();
    server.close(() => resolve());
  })));
});

describe('SMS transport response budget', () => {
  it.each([
    { label: 'former 1.5s socket timeout loses the accepted response', timeouts: { connectTimeout: 1_500, readTimeout: 2_500 }, accepted: false },
    { label: 'repaired budget keeps the accepted response', timeouts: ALIYUN_SMS_SEND_TIMEOUTS, accepted: true },
  ])('$label', async ({ timeouts, accepted }) => {
    let submissions = 0;
    const server = createServer((request, response) => {
      submissions += 1;
      request.resume();
      setTimeout(() => {
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ Code: 'OK', RequestId: 'request-delayed', BizId: 'accepted-once' }));
      }, 1_800);
    });
    servers.push(server);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    const client = new Dysmsapi20170525(new OpenApi.Config({
      accessKeyId: 'local-fixture', accessKeySecret: 'local-fixture-secret',
      protocol: 'HTTP', endpoint, ...timeouts,
    }));
    const result = submitAliyunOtp(client, {
      phone: '+8613800138000', otp: '123456', outId: 'local-fixture',
      signName: 'local-fixture', templateCode: 'SMS_LOCAL',
    });
    if (accepted) await expect(result).resolves.toEqual({ requestId: 'request-delayed', bizId: 'accepted-once' });
    else await expect(result).rejects.toMatchObject({ name: 'RequestTimeoutError' });
    expect(submissions).toBe(1);
  });

  it('retains permission and timeout diagnostics without SDK secrets or request bodies', () => {
    expect(smsFailureDiagnostic({ code: 'NoPermission', statusCode: 403,
      message: 'signed-url-with-secret', data: { otp: '123456', phone: '13800138000' } }))
      .toEqual({ code: 'NoPermission', status: 403 });
    expect(smsFailureDiagnostic(Object.assign(new Error('signed-request'), { name: 'RequestTimeoutError' })))
      .toEqual({ code: 'RequestTimeoutError' });
    expect(smsFailureDiagnostic({ code: 'secret-value', statusCode: 123456 })).toEqual({ code: 'unknown' });
  });
});
