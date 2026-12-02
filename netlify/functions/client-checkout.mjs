const siteHosts = new Set(['nicolettesemmelmeyer.com', 'www.nicolettesemmelmeyer.com']);
const supabaseOrigin = 'https://mpvvjjghynsclkwpcpgd.supabase.co';
const stripeApi = 'https://api.stripe.com/v1/';
const invoicePath = /^https:\/\/(?:invoice\.stripe\.com\/i\/|pay\.stripe\.com\/invoice\/)([\w-]+\/[\w-]+)(?:\?[-\w.~%=&+]*)?$/;
const invoiceToken = value => typeof value === 'string' && value.length <= 2048 ? value.match(invoicePath)?.[1] : undefined;
const invoiceFields = { deposit: 'deposit_invoice_url', balance: 'balance_invoice_url' };
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const isPaymentSecret = value => /^pi_[a-zA-Z0-9]+_secret_[a-zA-Z0-9]+$/.test(value ?? '');

function reply(status, body) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

async function getStripeInvoice(invoice, email, stripeGet) {
  const customers = await stripeGet('customers/search', { query: `email:${JSON.stringify(email)}`, limit: '10' });
  const matching = customers.data.filter(customer => customer.email?.toLowerCase() === email);
  for (const customer of matching) {
    const invoices = await stripeGet('invoices', { customer: customer.id, limit: '100' });
    const match = invoices.data.find(item => invoiceToken(item.hosted_invoice_url) === invoice &&
      item.customer_email?.toLowerCase() === email);

    if (match && /^in_[a-zA-Z0-9]+$/.test(match.id)) {
      return stripeGet(`invoices/${match.id}`, { 'expand[]': 'confirmation_secret' });
    }
  }
}

async function getDirectPayment({ amount, projectId, attemptId }, stripeRequest) {
  const attempt = await stripeRequest(new URL('payment_intents', stripeApi), {
    method: 'POST',
    headers: { 'Idempotency-Key': `portal-direct-${attemptId}` },
    body: new URLSearchParams({
      amount: String(amount),
      currency: 'usd',
      confirm: 'false',
      'allowed_payment_method_types[]': 'card',
      description: 'Nicolette Semmelmeyer Creative — Project payment',
      'metadata[portal_project_id]': projectId,
      'metadata[portal_payment_type]': 'direct_payment',
    }),
  });
  if (!/^pi_[a-zA-Z0-9]+$/.test(attempt.id ?? '')) throw Error('Unexpected Stripe payment response');
  return stripeRequest(new URL(`payment_intents/${attempt.id}`, stripeApi));
}

export default async function handler(request, context) {
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed.' });
  const url = new URL(request.url);
  const production = context.deploy?.context === 'production';
  if (request.headers.get('Origin') !== url.origin || (production &&
    (!context.deploy.published || url.protocol !== 'https:' || !siteHosts.has(url.hostname)))) {
    return reply(403, { error: 'Checkout is unavailable from this address.' });
  }

  const authorization = request.headers.get('Authorization');
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(authorization ?? '')) return reply(401, { error: 'Sign in first.' });
  let payload;
  try { payload = await request.json(); }
  catch { return reply(400, { error: 'Invalid checkout request.' }); }

  const { projectId, field, amount: directAmount, attemptId } = payload ?? {};
  const direct = field === 'direct';
  if (typeof projectId !== 'string' || !uuid.test(projectId) ||
    (!direct && field !== 'deposit' && field !== 'balance') ||
    (direct && (!Number.isSafeInteger(directAmount) || directAmount < 50 || directAmount > 1_000_000 ||
      typeof attemptId !== 'string' || !uuid.test(attemptId)))) {
    return reply(400, { error: 'Invalid checkout request.' });
  }

  const { STRIPE_CHECKOUT_KEY: invoiceKey, STRIPE_DIRECT_PAYMENT_KEY: directKey,
    STRIPE_PUBLISHABLE_KEY: publishableKey, PORTAL_SUPABASE_KEY: supabaseKey } = process.env;
  const secret = direct ? directKey : invoiceKey;
  const mode = production ? 'live' : 'test';
  if (!secret?.startsWith(`rk_${mode}_`) || !publishableKey?.startsWith(`pk_${mode}_`) ||
    !(supabaseKey?.startsWith('sb_publishable_') || supabaseKey?.startsWith('eyJ'))) {
    return reply(503, { error: 'Checkout is unavailable.' });
  }

  const signal = AbortSignal.timeout(10000);
  const stripeRequest = async (endpoint, options = {}) => {
    const response = await fetch(endpoint, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${secret}`, 'Stripe-Version': '2026-11-18.endive' },
      signal,
    });
    if (!response.ok) throw Error('Stripe request failed');
    return response.json();
  };
  const stripeGet = (path, params) => {
    const endpoint = new URL(path, stripeApi);
    endpoint.search = new URLSearchParams(params);
    return stripeRequest(endpoint);
  };

  try {
    const column = invoiceFields[field];
    const projects = new URL('/rest/v1/portal_projects', supabaseOrigin);
    projects.search = new URLSearchParams({ select: direct ? 'id' : `client_email,${column}`, id: `eq.${projectId}`, status: 'eq.active', limit: '1' });
    const response = await fetch(projects, { headers: { apikey: supabaseKey, Authorization: authorization }, signal });
    if (response.status === 401 || response.status === 403) return reply(401, { error: 'Sign in again.' });
    if (!response.ok) throw Error('Project lookup failed');
    const [project] = await response.json();

    if (direct) {
      if (project?.id !== projectId) return reply(404, { error: 'Project not found.' });
      const payment = await getDirectPayment({ amount: directAmount, projectId, attemptId }, stripeRequest);
      if (payment.livemode !== production || payment.amount !== directAmount || payment.currency !== 'usd' ||
        payment.metadata?.portal_project_id !== projectId || payment.metadata?.portal_payment_type !== 'direct_payment') {
        return reply(200, { status: 'unavailable' });
      }
      if (payment.status === 'succeeded') return reply(200, { status: 'paid' });
      if (['processing', 'requires_action', 'requires_capture'].includes(payment.status)) return reply(200, { status: 'processing' });
      if (payment.status !== 'requires_payment_method' || !payment.payment_method_types?.includes('card') ||
        !isPaymentSecret(payment.client_secret)) {
        return reply(200, { status: 'unavailable' });
      }
      return reply(200, { status: 'payable', amount: directAmount, clientSecret: payment.client_secret, publishableKey });
    }

    const invoice = invoiceToken(project?.[column]);
    const email = project?.client_email?.toLowerCase();
    if (!invoice || !email) return reply(404, { error: 'Invoice not found.' });

    const details = await getStripeInvoice(invoice, email, stripeGet);
    if (!details || details.livemode !== production || invoiceToken(details.hosted_invoice_url) !== invoice ||
      details.customer_email?.toLowerCase() !== email) return reply(200, { status: 'unavailable' });

    if (details.status === 'paid') return reply(200, { status: 'paid' });
    const amount = details.amount_remaining;
    const clientSecret = details.confirmation_secret?.client_secret;
    const methods = details.payment_settings?.payment_method_types;
    if (details.status !== 'open' || details.collection_method !== 'send_invoice' || details.currency !== 'usd' ||
      details.amount_paid !== 0 || amount !== details.amount_due || !Number.isSafeInteger(amount) || amount <= 0 ||
      !isPaymentSecret(clientSecret) || (methods && !methods.includes('card'))) {
      return reply(200, { status: 'unavailable' });
    }

    return reply(200, { status: 'payable', amount, clientSecret, publishableKey });
  } catch {
    return reply(502, { error: 'Checkout could not be loaded.' });
  }
}

export const config = {
  path: '/api/client-checkout',
  rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
