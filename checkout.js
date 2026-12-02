(() => {
  const form = document.getElementById('checkout-form');
  const status = document.getElementById('checkout-status');
  const submit = document.getElementById('checkout-submit');
  const cancel = document.getElementById('checkout-cancel');
  const cardContainer = document.getElementById('checkout-card');
  const dollar = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  let active;
  let stripeScript;

  function show(message, isError = false, focus = false) {
    status.textContent = message;
    status.dataset.error = String(isError);
    status.hidden = !message;
    if (focus && message) status.focus();
  }

  function reset() {
    active?.controller.abort();
    active?.card?.destroy();
    active = null;
    form.hidden = true;
    show('');
  }

  function loadStripe() {
    if (!stripeScript) {
      stripeScript = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://js.stripe.com/endive/stripe.js';
        script.onload = () => window.Stripe ? resolve(window.Stripe) : reject(Error('Stripe unavailable'));
        script.onerror = () => reject(Error('Stripe unavailable'));
        document.head.append(script);
      }).catch(error => {
        stripeScript = null;
        throw error;
      });
    }
    return stripeScript;
  }

  async function checkInvoice(attempt) {
    const response = await attempt.getInvoice(AbortSignal.any([
      attempt.controller.signal, AbortSignal.timeout(15000),
    ]));
    if (!response.ok) throw Error('Invoice unavailable');
    return response.json();
  }

  function showInvoiceStatus(invoice) {
    if (invoice.status === 'paid') show('This invoice is already paid.', false, true);
    else show('Card payment is unavailable here. Open your Stripe invoice for its current status and payment options.', true, true);
  }

  async function open(field, getInvoice) {
    if (active?.paying) return;
    reset();
    const attempt = { getInvoice, controller: new AbortController() };
    active = attempt;
    show('Checking your invoice…');

    try {
      const invoice = await checkInvoice(attempt);
      if (active !== attempt) return;
      if (invoice.status !== 'payable') { showInvoiceStatus(invoice); return; }

      const stripe = await loadStripe();
      if (active !== attempt) return;
      attempt.invoice = invoice;
      attempt.stripe = stripe(invoice.publishableKey);
      attempt.card = attempt.stripe.elements().create('card', {
        style: { base: { color: '#33272a', fontSize: '16px' } },
      });
      const amount = dollar.format(invoice.amount / 100);
      const description = field === 'deposit' ? 'Project deposit' : 'Final balance';
      submit.textContent = `Pay ${amount} securely`;
      submit.disabled = false;
      cancel.disabled = false;
      form.hidden = false;
      attempt.card.mount(cardContainer);
      show(`${description} due: ${amount} USD. Card details are handled by Stripe.`, false, true);
    } catch {
      if (active !== attempt) return;
      reset();
      show('Secure checkout could not load. Try again or open your Stripe invoice.', true, true);
    }
  }

  cancel.addEventListener('click', reset);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const attempt = active;
    if (!attempt?.card || attempt.paying) return;

    attempt.paying = true;
    submit.disabled = cancel.disabled = true;
    show('Confirming your payment…');
    try {
      const current = await checkInvoice(attempt);
      if (active !== attempt) return;
      if (current.status !== 'payable') { reset(); showInvoiceStatus(current); return; }
      if (current.clientSecret !== attempt.invoice.clientSecret || current.amount !== attempt.invoice.amount) {
        reset();
        show('Your invoice changed. Open it again here to review the current amount.', true, true);
        return;
      }

      const result = await attempt.stripe.confirmCardPayment(current.clientSecret, {
        payment_method: { card: attempt.card },
      });
      if (active !== attempt) return;
      if (result.error) {
        const canRetry = ['card_error', 'validation_error'].includes(result.error.type);
        if (!canRetry) reset();
        show(canRetry ? result.error.message || 'Check your card details and try again.' :
          'Check your Stripe invoice for payment status before trying again.', true, true);
        return;
      }
      reset();
      show(result.paymentIntent?.status === 'succeeded' ? 'Payment received. Thank you!' :
        'Your payment was submitted. Open your Stripe invoice to check its status.', false, true);
    } catch {
      if (active !== attempt) return;
      reset();
      show('Check your Stripe invoice for payment status before trying again.', true, true);
    } finally {
      if (active === attempt) { attempt.paying = false; submit.disabled = cancel.disabled = false; }
    }
  });

  window.NSPortalCheckout = { open, reset };
})();
