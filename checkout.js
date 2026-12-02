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

  async function checkPayment(attempt) {
    const response = await attempt.getPayment(AbortSignal.any([
      attempt.controller.signal, AbortSignal.timeout(15000),
    ]));
    if (!response.ok) throw Error('Payment unavailable');
    return response.json();
  }

  function showPaymentStatus(payment, attempt) {
    if (payment.status === 'paid') {
      show(attempt.direct ? 'This payment was already received.' : 'This invoice is already paid.', false, true);
    } else if (payment.status === 'processing') {
      show('Your payment is still processing. Contact Nicolette before trying again.', false, true);
    } else {
      show(attempt.direct ? 'Card payment is unavailable. Please contact Nicolette.' :
        'Card payment is unavailable here. Open your Stripe invoice for its current status and payment options.', true, true);
    }
  }

  async function open(field, getPayment, options = {}) {
    if (active?.paying) return;
    reset();
    const attempt = { getPayment, direct: field === 'direct', onPaid: options.onPaid, controller: new AbortController() };
    active = attempt;
    show(attempt.direct ? 'Preparing secure card payment…' : 'Checking your invoice…');

    try {
      const payment = await checkPayment(attempt);
      if (active !== attempt) return;
      if (payment.status !== 'payable') { showPaymentStatus(payment, attempt); return; }
      if (attempt.direct && payment.amount !== options.amount) throw Error('Amount changed');

      const stripe = await loadStripe();
      if (active !== attempt) return;
      attempt.payment = payment;
      attempt.stripe = stripe(payment.publishableKey);
      attempt.card = attempt.stripe.elements().create('card', {
        style: { base: { color: '#33272a', fontSize: '16px' } },
      });
      const amount = dollar.format(payment.amount / 100);
      const description = attempt.direct ? 'Project payment' : field === 'deposit' ? 'Project deposit due' : 'Final balance due';
      submit.textContent = `Pay ${amount} securely`;
      submit.disabled = false;
      cancel.disabled = false;
      form.hidden = false;
      attempt.card.mount(cardContainer);
      show(`${description}: ${amount} USD. Card details are handled by Stripe.`, false, true);
    } catch {
      if (active !== attempt) return;
      reset();
      show(attempt.direct ? 'Secure checkout could not load. Try again or contact Nicolette.' :
        'Secure checkout could not load. Try again or open your Stripe invoice.', true, true);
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
    const uncertainPayment = attempt.direct ? 'Contact Nicolette to check your payment status before trying again.' :
      'Check your Stripe invoice for payment status before trying again.';
    try {
      const current = await checkPayment(attempt);
      if (active !== attempt) return;
      if (current.status !== 'payable') { reset(); showPaymentStatus(current, attempt); return; }
      if (current.clientSecret !== attempt.payment.clientSecret || current.amount !== attempt.payment.amount) {
        reset();
        show(attempt.direct ? 'Your payment session changed. Review the amount and try again.' :
          'Your invoice changed. Open it again here to review the current amount.', true, true);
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
          uncertainPayment, true, true);
        return;
      }
      const paid = result.paymentIntent?.status === 'succeeded';
      reset();
      if (paid) attempt.onPaid?.();
      show(paid ? 'Payment received. Thank you!' :
        attempt.direct ? 'Your payment was submitted. Contact Nicolette to check its status.' :
          'Your payment was submitted. Open your Stripe invoice to check its status.', false, true);
    } catch {
      if (active !== attempt) return;
      reset();
      show(uncertainPayment, true, true);
    } finally {
      if (active === attempt) { attempt.paying = false; submit.disabled = cancel.disabled = false; }
    }
  });

  window.NSPortalCheckout = { open, reset };
})();
