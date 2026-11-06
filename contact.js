/* Keep the ordinary Formspree POST as a no-JavaScript fallback. */
(() => {
  "use strict";
  const form = document.querySelector('form[action="https://formspree.io/f/xrewgnry"]');
  const status = document.getElementById("contact-status");
  if (!form || !status || !window.fetch || !window.FormData || !window.AbortController) return;
  const button = form.querySelector('[type="submit"]');
  let sending = false;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (sending || !form.reportValidity()) return;
    sending = true;
    button.disabled = true;
    button.textContent = "Sending…";
    form.setAttribute("aria-busy", "true");
    status.hidden = false;
    status.textContent = "Sending your message. Please keep this page open.";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(form.action, { method: "POST", body: new FormData(form), headers: { Accept: "application/json" }, signal: controller.signal });
      if (!response.ok) throw new Error("Delivery could not be confirmed");
      form.reset();
      status.textContent = "Thank you—your message was received. I will reply using the email address you provided.";
      window.NSAnalytics?.track("generate_lead", { method: "contact_form" });
    } catch {
      status.textContent = "I could not confirm delivery. Your message is still here. Check your connection, or email hello@nicolettesemmelmeyer.com before trying again.";
    } finally {
      clearTimeout(timeout);
      sending = false;
      button.disabled = false;
      button.textContent = "Send Message";
      form.removeAttribute("aria-busy");
      status.focus();
    }
  });
})();
