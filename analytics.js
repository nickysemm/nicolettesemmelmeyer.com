/* Basic consent mode: do not request any Google script until the visitor opts in. */
(() => {
  "use strict";
  const id = window.NS_SITE?.analyticsId || "";
  const validId = /^G-[A-Z0-9]+$/.test(id);
  const key = "ns-creative-analytics-consent-v1";
  const lifetime = 180 * 24 * 60 * 60 * 1000;
  const privacySignal = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1";
  let allowed = false;
  let started = false;
  let banner;
  const cleanUrl = value => {
    if (!value) return "";
    try { const url = new URL(value, location.href); return url.origin + url.pathname; }
    catch { return ""; }
  };
  const readChoice = () => {
    try {
      const choice = JSON.parse(localStorage.getItem(key));
      if (choice && ["accepted", "rejected"].includes(choice.value) &&
          Number.isFinite(choice.at) && choice.at <= Date.now() && Date.now() - choice.at < lifetime) return choice.value;
    } catch { /* Storage may be unavailable; analytics remains off. */ }
    return null;
  };
  const saveChoice = value => {
    try { localStorage.setItem(key, JSON.stringify({ value, at: Date.now() })); } catch { /* Keep the choice for this page. */ }
  };
  const eraseAnalyticsCookies = () => {
    for (const cookie of document.cookie.split(";")) {
      const name = cookie.split("=")[0].trim();
      if (!/^_ga(?:_|$)|^_gid$|^_gat(?:_|$)/.test(name)) continue;
      const scopes = ["", location.hostname, "." + location.hostname];
      const parts = location.hostname.split(".");
      if (parts.length > 2) scopes.push("." + parts.slice(-2).join("."));
      for (const domain of scopes) document.cookie = `${name}=; Max-Age=0; path=/;${domain ? " domain=" + domain + ";" : ""} SameSite=Lax; Secure`;
    }
  };
  const track = (name, params = {}) => {
    if (!allowed || privacySignal || !validId || !window.gtag) return;
    // Callers pass fixed event names and categories, never inquiry fields or query strings.
    window.gtag("event", name, params);
  };
  const start = () => {
    if (!validId || privacySignal) return;
    window["ga-disable-" + id] = false;
    if (started) {
      window.gtag("consent", "update", { analytics_storage: "granted" });
      return;
    }
    started = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag("consent", "default", { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    window.gtag("consent", "update", { analytics_storage: "granted" });
    window.gtag("js", new Date());
    window.gtag("config", id, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, page_location: cleanUrl(location.href), page_referrer: cleanUrl(document.referrer) });
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
    script.dataset.nsAnalytics = "true";
    document.head.append(script);
    track("page_view", { page_location: cleanUrl(location.href), page_title: document.title, page_referrer: cleanUrl(document.referrer) });
  };
  const choose = value => {
    allowed = value === "accepted" && !privacySignal && validId;
    saveChoice(allowed ? "accepted" : "rejected");
    if (allowed) start();
    else {
      window["ga-disable-" + id] = true;
      if (started && window.gtag) window.gtag("consent", "update", { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
      eraseAnalyticsCookies();
    }
    if (banner) banner.hidden = true;
  };
  const showChoices = () => {
    if (!banner) {
      banner = document.createElement("section");
      banner.className = "consent-banner";
      banner.setAttribute("aria-labelledby", "analytics-choice-title");
      banner.innerHTML = '<div><h2 id="analytics-choice-title">Your privacy choices</h2><p>With your permission, Google Analytics helps me understand which pages are useful. Advertising features are off. Your inquiry details are never sent to Analytics. <a href="/privacy.html">Privacy notice</a></p></div><div class="consent-actions"><button type="button" data-consent="accepted" class="button">Allow analytics</button><button type="button" data-consent="rejected" class="button secondary-button">Decline analytics</button></div>';
      if (privacySignal) {
        banner.querySelector("p").textContent = "Analytics is off because your browser sends a privacy preference. No Google Analytics script will load while that preference is active.";
        banner.querySelector('[data-consent="accepted"]').hidden = true;
      }
      banner.querySelectorAll("[data-consent]").forEach(button => button.addEventListener("click", () => choose(button.dataset.consent)));
      document.body.append(banner);
    }
    banner.hidden = false;
  };
  window.NSAnalytics = Object.freeze({ track, showChoices });
  document.querySelectorAll("[data-privacy-choices]").forEach(button => button.addEventListener("click", showChoices));
  document.addEventListener("click", event => {
    const link = event.target.closest?.("a[data-track]");
    if (link) track(link.dataset.track, { content_id: link.dataset.contentId || "website", content_type: "navigation" });
  });
  window["ga-disable-" + id] = true;
  if (!validId) return; // Do not display an analytics prompt before a real property is configured.
  const choice = readChoice();
  if (privacySignal || choice === "rejected") choose("rejected");
  else if (choice === "accepted") { allowed = true; start(); }
  else showChoices();
})();
