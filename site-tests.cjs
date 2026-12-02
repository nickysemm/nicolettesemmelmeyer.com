const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const analytics = fs.readFileSync('analytics.js', 'utf8');
function fixture({choice = null, privacy = false, id = 'G-K8C2Q0FCG1'} = {}) {
  const scripts = [], events = {}, listeners = {}, storage = new Map();
  if (choice) storage.set('ns-creative-analytics-consent-v1', JSON.stringify({value: choice, at: Date.now()}));
  const buttons = ['accepted', 'rejected'].map(value => ({dataset: {consent: value}, hidden: false, addEventListener: (_, fn) => { events[value] = fn; }}));
  const banner = {hidden: false, setAttribute() {}, querySelector: selector => selector === 'p' ? {} : buttons[0], querySelectorAll: () => buttons};
  const document = {title: 'Services | NS Creative', cookie: '', referrer: 'https://example.org/?private=value',
    head: {append: script => scripts.push(script)}, body: {append() {}}, createElement: tag => tag === 'script' ? {dataset: {}} : banner,
    querySelectorAll: () => [], addEventListener: (name, fn) => {listeners[name] = fn;}};
  const window = {NS_SITE: {analyticsId: id}};
  vm.runInNewContext(analytics, {window, document, navigator: {globalPrivacyControl: privacy}, localStorage: {getItem: key => storage.get(key) || null, setItem: (key,value) => storage.set(key,value)}, location: {href: 'https://nicolettesemmelmeyer.com/contact?email=private@example.com#private', hostname: 'nicolettesemmelmeyer.com'}, URL, Date, JSON, Object, Number, encodeURIComponent});
  return {window, scripts, events, document, storage};
}
test('no Google request or queued event before an explicit choice', () => {
  const f = fixture();
  assert.equal(f.scripts.length, 0);
  assert.equal(f.window.dataLayer, undefined);
  f.window.NSAnalytics.track('generate_lead');
  assert.equal(f.window.dataLayer, undefined);
});
test('acceptance loads one GA tag with ads denied and sanitized page URLs', () => {
  const f = fixture(); f.events.accepted();
  assert.equal(f.scripts.length, 1);
  assert.equal(f.scripts[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-K8C2Q0FCG1');
  const calls = f.window.dataLayer.map(args => Array.from(args));
  assert.equal(calls[0][2].ad_storage, 'denied');
  assert.equal(calls[0][2].ad_personalization, 'denied');
  assert.equal(calls.find(call => call[0] === 'config')[2].allow_google_signals, false);
  assert(!JSON.stringify(calls).includes('private@example.com'));
  assert(!JSON.stringify(calls).includes('private=value'));
});
test('rejecting blocks tracking; accepting again restores consent without duplicate script', () => {
  const f = fixture(); f.events.accepted(); f.window.NSAnalytics.showChoices(); f.events.rejected();
  const count = f.window.dataLayer.length;
  f.window.NSAnalytics.track('generate_lead');
  assert.equal(f.window.dataLayer.length, count);
  assert.equal(f.window['ga-disable-G-K8C2Q0FCG1'], true);
  f.window.NSAnalytics.showChoices(); f.events.accepted();
  assert.equal(f.window['ga-disable-G-K8C2Q0FCG1'], false);
  assert.equal(f.scripts.length, 1);
});
test('stored rejection, browser privacy signal, and missing ID never load Google', () => {
  assert.equal(fixture({choice: 'rejected'}).scripts.length, 0);
  assert.equal(fixture({choice: 'accepted', privacy: true}).scripts.length, 0);
  assert.equal(fixture({id: ''}).scripts.length, 0);
});
const contact = fs.readFileSync('contact.js', 'utf8');
function contactFixture(ok) {
  let submit, reset = 0; const tracked = [];
  const status = {hidden: true, textContent: '', focus() {}};
  const button = {disabled: false, textContent: 'Send Message'};
  const form = {action: 'https://formspree.io/f/xrewgnry', reportValidity: () => true, querySelector: () => button, addEventListener: (_, fn) => {submit = fn;}, setAttribute() {}, removeAttribute() {}, reset: () => reset++};
  class FormData { constructor() {} }
  const window = {fetch: true, FormData: true, AbortController: true, NSAnalytics: {track: (...args) => tracked.push(args)}};
  vm.runInNewContext(contact, {window, document: {querySelector: () => form, getElementById: () => status}, fetch: async () => ({ok}), FormData, AbortController, setTimeout: () => 1, clearTimeout() {}});
  return {submit: () => submit({preventDefault() {}}), status, button, tracked, resets: () => reset};
}
test('confirmed success clears the form and records a lead with no inquiry fields', async () => {
  const f = contactFixture(true); await f.submit();
  assert.equal(f.resets(), 1); assert.equal(f.button.disabled, false);
  assert(f.status.textContent.includes('received'));
  assert.equal(JSON.stringify(f.tracked), '[["generate_lead",{"method":"contact_form"}]]');
});
test('failed delivery keeps the message and never records a successful lead', async () => {
  const f = contactFixture(false); await f.submit();
  assert.equal(f.resets(), 0); assert.equal(f.tracked.length, 0);
  assert(f.status.textContent.includes('could not confirm delivery'));
  assert.equal(f.button.disabled, false);
});

// Include client-area checks in the existing CI command.
require("./portal-tests.cjs");
require('./portal-tests.cjs');
require('./checkout-tests.cjs');
