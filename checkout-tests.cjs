const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

test('embedded checkout authorizes the active project and uses only the matching Stripe invoice', async (t) => {
  const { default: checkout } = await import('./netlify/functions/client-checkout.mjs');
  const host = 'https://nicolettesemmelmeyer.com';
  const sessionToken = 'header.payload.signature';
  const projectId = '11111111-1111-4111-8111-111111111111';
  const email = 'client@example.invalid';
  const invoice = 'https://invoice.stripe.com/i/acct_fixture/portalDeposit';
  const clientSecret = 'pi_fixture_secret_invoice';
  const env = { STRIPE_CHECKOUT_KEY: 'rk_live_fixture', STRIPE_PUBLISHABLE_KEY: 'pk_live_fixture', PORTAL_SUPABASE_KEY: 'sb_publishable_fixture' };
  const original = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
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
});
