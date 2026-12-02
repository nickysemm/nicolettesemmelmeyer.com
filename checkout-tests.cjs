const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

function configureStripe(t, env) {
  const original = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
}

test('embedded checkout authorizes the active project and uses only the matching Stripe invoice', async (t) => {
  const { default: checkout } = await import('./netlify/functions/client-checkout.mjs');
  const host = 'https://nicolettesemmelmeyer.com';
  const sessionToken = 'header.payload.signature';
  const projectId = '11111111-1111-4111-8111-111111111111';
  const email = 'client@example.invalid';
  const invoice = 'https://invoice.stripe.com/i/acct_fixture/portalDeposit';
  const clientSecret = 'pi_fixture_secret_invoice';
  const env = { STRIPE_CHECKOUT_KEY: 'rk_live_fixture', STRIPE_PUBLISHABLE_KEY: 'pk_live_fixture', PORTAL_SUPABASE_KEY: 'sb_publishable_fixture' };
  configureStripe(t, env);
  const request = (headers = {}, body = {}) => new Request(`${host}/api/client-checkout`, {
    method: 'POST',
    headers: { Origin: host, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ projectId, field: 'deposit', ...body }),
  });
  const context = { deploy: { context: 'production', published: true } };
  const destinations = [];
  let canAccessProject = true;
  let invoiceStatus = 'open';
  let invoiceEmail = email;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    destinations.push(url.pathname);
    if (url.pathname === '/rest/v1/portal_projects') {
      assert.equal(options.headers.Authorization, `Bearer ${sessionToken}`);
      assert.equal(url.searchParams.get('id'), `eq.${projectId}`);
      assert.equal(url.searchParams.get('status'), 'eq.active');
      return Response.json(canAccessProject ? [{ client_email: email, deposit_invoice_url: invoice + '?s=em' }] : []);
    }
    assert.equal(url.origin, 'https://api.stripe.com');
    assert.equal(options.headers.Authorization, `Bearer ${env.STRIPE_CHECKOUT_KEY}`);
    if (url.pathname === '/v1/customers/search') return Response.json({ data: [{ id: 'cus_fixture', email }] });
    if (url.pathname === '/v1/invoices') {
      assert.equal(url.searchParams.get('customer'), 'cus_fixture');
      return Response.json({ data: [
        { id: 'in_other', customer_email: 'other@example.invalid', hosted_invoice_url: invoice },
        { id: 'in_fixture', customer_email: email, hosted_invoice_url: invoice },
      ] });
    }
    assert.equal(url.pathname, '/v1/invoices/in_fixture');
    assert.equal(url.searchParams.get('expand[]'), 'confirmation_secret');
    return Response.json({ status: invoiceStatus, livemode: true, customer_email: invoiceEmail, hosted_invoice_url: invoice,
      collection_method: 'send_invoice', currency: 'usd', amount_remaining: 25000, amount_due: 25000, amount_paid: 0,
      confirmation_secret: { client_secret: clientSecret } });
  });

  assert.equal((await checkout(request({ Origin: 'https://other.example.invalid' }), context)).status, 403);
  assert.equal((await checkout(request({ Authorization: '' }), context)).status, 401);
  assert.equal((await checkout(request({}, { field: 'client_email' }), context)).status, 400);
  assert.equal((await checkout(request(), { deploy: { context: 'deploy-preview' } })).status, 503);
  assert.deepEqual(destinations, []);

  canAccessProject = false;
  assert.equal((await checkout(request(), context)).status, 404);
  assert.deepEqual(destinations, ['/rest/v1/portal_projects']);

  canAccessProject = true;
  const response = await checkout(request({}, { amount: 1 }), context);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await response.json(), { status: 'payable', amount: 25000, clientSecret, publishableKey: env.STRIPE_PUBLISHABLE_KEY });

  invoiceStatus = 'paid';
  assert.deepEqual(await (await checkout(request(), context)).json(), { status: 'paid' });
  invoiceEmail = 'different@example.invalid';
  assert.deepEqual(await (await checkout(request(), context)).json(), { status: 'unavailable' });
});

test('direct payments validate the amount, use only the assigned project, and reuse the same unconfirmed Stripe payment', async (t) => {
  const { default: checkout } = await import('./netlify/functions/client-checkout.mjs');
  const portal = 'https://nicolettesemmelmeyer.com';
  const projectId = '11111111-1111-4111-8111-111111111111';
  const attemptId = '22222222-2222-4222-8222-222222222222';
  const amount = 87532;
  const env = { STRIPE_CHECKOUT_KEY: 'rk_live_invoicefixture', STRIPE_DIRECT_PAYMENT_KEY: 'rk_live_directfixture',
    STRIPE_PUBLISHABLE_KEY: 'pk_live_fixture', PORTAL_SUPABASE_KEY: 'sb_publishable_fixture' };
  configureStripe(t, env);
  const request = overrides => new Request(`${portal}/api/client-checkout`, {
    method: 'POST',
    headers: { Origin: portal, Authorization: 'Bearer header.payload.signature', 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId, field: 'direct', amount, attemptId, ...overrides }),
  });
  const context = { deploy: { context: 'production', published: true } };
  const clientSecret = 'pi_directfixture_secret_payment';
  const stripeAttempts = [];
  let canAccessProject = true;
  let stripeStatus = 'requires_payment_method';
  let stripeMethods = ['card'];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const endpoint = new URL(input);
    if (endpoint.pathname === '/rest/v1/portal_projects') {
      assert.equal(endpoint.searchParams.get('select'), 'id');
      assert.equal(endpoint.searchParams.get('id'), `eq.${projectId}`);
      assert.equal(endpoint.searchParams.get('status'), 'eq.active');
      assert.equal(options.headers.Authorization, 'Bearer header.payload.signature');
      return Response.json(canAccessProject ? [{ id: projectId }] : []);
    }
    assert.equal(endpoint.origin, 'https://api.stripe.com');
    assert.equal(options.headers.Authorization, `Bearer ${env.STRIPE_DIRECT_PAYMENT_KEY}`);
    if (endpoint.pathname === '/v1/payment_intents') {
      if (options.body.has('payment_method_types[]')) {
        return Response.json({ error: { code: 'payment_method_types_no_longer_supported' } }, { status: 400 });
      }
      assert.equal(options.method, 'POST');
      assert.equal(options.body.get('confirm'), 'false');
      assert.equal(options.body.get('amount'), String(amount));
      assert.equal(options.body.get('currency'), 'usd');
      assert.deepEqual(options.body.getAll('allowed_payment_method_types[]'), ['card']);
      assert.equal(options.body.get('metadata[portal_project_id]'), projectId);
      stripeAttempts.push(options.headers['Idempotency-Key']);
      return Response.json({ id: 'pi_directfixture' });
    }
    assert.equal(endpoint.pathname, '/v1/payment_intents/pi_directfixture');
    return Response.json({ amount, livemode: true, currency: 'usd', status: stripeStatus, client_secret: clientSecret, payment_method_types: stripeMethods,
      metadata: { portal_project_id: projectId, portal_payment_type: 'direct_payment' } });
  });

  for (const invalidAmount of [0, 49, 1_000_001, '87532', 875.32]) {
    assert.equal((await checkout(request({ amount: invalidAmount }), context)).status, 400);
  }
  assert.equal((await checkout(request({ attemptId: 'missing' }), context)).status, 400);
  assert.equal((await checkout(request(), { deploy: { context: 'deploy-preview' } })).status, 503);
  canAccessProject = false;
  assert.equal((await checkout(request(), context)).status, 404);
  assert.deepEqual(stripeAttempts, []);

  canAccessProject = true;
  const first = await checkout(request(), context);
  assert.equal(first.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await first.json(), { status: 'payable', amount, clientSecret, publishableKey: env.STRIPE_PUBLISHABLE_KEY });
  stripeStatus = 'processing';
  assert.deepEqual(await (await checkout(request(), context)).json(), { status: 'processing' });
  stripeStatus = 'succeeded';
  assert.deepEqual(await (await checkout(request(), context)).json(), { status: 'paid' });
  stripeStatus = 'requires_payment_method';
  stripeMethods = [];
  assert.deepEqual(await (await checkout(request(), context)).json(), { status: 'unavailable' });
  assert.deepEqual(stripeAttempts, Array(4).fill(`portal-direct-${attemptId}`));
});

test('the portal checks the invoice again before submitting the card to Stripe', async () => {
  const nodes = Object.fromEntries(['checkout-form', 'checkout-status', 'checkout-submit', 'checkout-cancel', 'checkout-card'].map(id => [id, {
    id, dataset: {}, handlers: {}, hidden: true, focus() {},
    addEventListener(event, callback) { this.handlers[event] = callback; },
  }]));
  const mounts = [];
  const payments = [];
  const card = { mount(container) { mounts.push(container.id); }, destroy() {} };
  const stripe = {
    elements: () => ({ create: () => card }),
    async confirmCardPayment(secret, details) {
      payments.push({ secret, details });
      return { paymentIntent: { status: 'succeeded' } };
    },
  };
  const window = { Stripe: () => stripe };
  const document = {
    getElementById: id => nodes[id],
    createElement: () => ({}),
    head: { append: script => script.onload() },
  };
  vm.runInNewContext(readFileSync(__dirname + '/checkout.js', 'utf8'), { window, document, AbortController, AbortSignal });
  const invoice = { status: 'payable', amount: 4500, clientSecret: 'pi_fixture_secret_invoice', publishableKey: 'pk_test_fixture' };
  const submit = () => nodes['checkout-form'].handlers.submit({ preventDefault() {} });
  let current = invoice;
  const getInvoice = async () => Response.json(current);

  await window.NSPortalCheckout.open('deposit', getInvoice);
  assert.deepEqual(mounts, ['checkout-card']);
  assert.match(nodes['checkout-submit'].textContent, /\$45\.00/);

  current = { ...invoice, amount: 3000 };
  await submit();
  assert.equal(payments.length, 0);
  assert.equal(nodes['checkout-form'].hidden, true);
  assert.match(nodes['checkout-status'].textContent, /invoice changed/i);

  await window.NSPortalCheckout.open('deposit', getInvoice);
  await submit();
  assert.equal(payments.length, 1);
  assert.equal(payments[0].secret, invoice.clientSecret);
  assert.equal(payments[0].details.payment_method.card, card);
  assert.match(nodes['checkout-status'].textContent, /payment received/i);

  let completedDirectPayments = 0;
  const onPaid = () => completedDirectPayments++;
  await window.NSPortalCheckout.open('direct', getInvoice, { amount: 4000, onPaid });
  assert.deepEqual(mounts, ['checkout-card', 'checkout-card']);
  assert.equal(nodes['checkout-form'].hidden, true);
  await window.NSPortalCheckout.open('direct', getInvoice, { amount: 3000, onPaid });
  assert.match(nodes['checkout-status'].textContent, /Project payment: \$30\.00/);
  await submit();
  assert.equal(completedDirectPayments, 1);
});
