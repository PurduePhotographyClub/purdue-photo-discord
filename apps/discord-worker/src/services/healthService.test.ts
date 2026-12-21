import assert from 'node:assert/strict';
import test from 'node:test';
import { InteractionType } from 'discord-interactions';
import { healthCommand } from '../commands/general/health';
import type { GatewayServiceBinding } from '../discord/types';

async function gatewayStatus(fetch: GatewayServiceBinding['fetch']) {
  const response = await healthCommand.execute(
    {
      data: { name: 'health' },
      type: InteractionType.APPLICATION_COMMAND,
    },
    {
      GATEWAY_SERVICE: { fetch },
    },
  );
  return response.data?.embeds?.[0]?.fields?.find(
    (field) => field.name === 'Gateway',
  )?.value;
}

test('Gateway health uses the private binding and reports a ready response', async () => {
  const status = await gatewayStatus(async (input, init) => {
    assert.equal(String(input), 'http://gateway.internal/health');
    assert.equal(init?.method, 'HEAD');
    return new Response(null, { status: 200 });
  });
  assert.match(status ?? '', /Online \(200\)/);
});

test('Gateway health reports HTTP readiness and unexpected responses separately', async () => {
  const unready = await gatewayStatus(
    async () => new Response(null, { status: 503 }),
  );
  assert.match(unready ?? '', /Not ready \(503\)/);

  const wrongEndpoint = await gatewayStatus(
    async () => new Response(null, { status: 404 }),
  );
  assert.match(wrongEndpoint ?? '', /Health check failed \(404\)/);
});

test('a private connection failure leaves Gateway readiness unverified', async () => {
  const status = await gatewayStatus(async () => {
    throw new Error('Private connection refused');
  });
  assert.match(status ?? '', /Health check unavailable/);
  assert.match(status ?? '', /private health endpoint/);
  assert.doesNotMatch(
    status ?? '',
    /Private connection refused|gateway\.internal/,
  );
});
