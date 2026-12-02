const siteHosts = new Set(['nicolettesemmelmeyer.com', 'www.nicolettesemmelmeyer.com']);
const supabaseOrigin = 'https://mpvvjjghynsclkwpcpgd.supabase.co';
const stripeApi = 'https://api.stripe.com/v1/';
const invoicePath = /^https:\/\/(?:invoice\.stripe\.com\/i\/|pay\.stripe\.com\/invoice\/)([\w-]+\/[\w-]+)(?:\?[-\w.~%=&+]*)?$/;
const invoiceToken = value => typeof value === 'string' && value.length <= 2048 ? value.match(invoicePath)?.[1] : undefined;
const invoiceFields = { deposit: 'deposit_invoice_url', balance: 'balance_invoice_url' };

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
  const { STRIPE_CHECKOUT_KEY: secret, STRIPE_PUBLISHABLE_KEY: publishableKey,
    PORTAL_SUPABASE_KEY: supabaseKey } = process.env;
  const mode = production ? 'live' : 'test';
  if (!secret?.startsWith(`rk_${mode}_`) || !publishableKey?.startsWith(`pk_${mode}_`) ||
    !(supabaseKey?.startsWith('sb_publishable_') || supabaseKey?.startsWith('eyJ'))) {
    return reply(503, { error: 'Checkout is unavailable.' });
  }

  let payload;
  try { payload = await request.json(); }
  catch { return reply(400, { error: 'Invalid checkout request.' }); }

  const { projectId, field } = payload ?? {};
  if (typeof projectId !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(projectId) ||
    (field !== 'deposit' && field !== 'balance')) return reply(400, { error: 'Invalid checkout request.' });

  const signal = AbortSignal.timeout(10000);
  const stripeGet = async (path, params) => {
    const endpoint = new URL(path, stripeApi);
    endpoint.search = new URLSearchParams(params);
    const response = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${secret}`, 'Stripe-Version': '2026-11-18.endive' },
      signal,
    });
    if (!response.ok) throw Error('Stripe request failed');
    return response.json();
  };

  try {
    const column = invoiceFields[field];
    const projects = new URL('/rest/v1/portal_projects', supabaseOrigin);
    projects.search = new URLSearchParams({ select: `client_email,${column}`, id: `eq.${projectId}`, status: 'eq.active', limit: '1' });
    const response = await fetch(projects, { headers: { apikey: supabaseKey, Authorization: authorization }, signal });
    if (response.status === 401 || response.status === 403) return reply(401, { error: 'Sign in again.' });
    if (!response.ok) throw Error('Project lookup failed');
    const [project] = await response.json();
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
      !/^pi_[a-zA-Z0-9]+_secret_[a-zA-Z0-9]+$/.test(clientSecret ?? '') || (methods && !methods.includes('card'))) {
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
