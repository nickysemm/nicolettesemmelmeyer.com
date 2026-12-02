const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { webcrypto } = require('node:crypto');
const source = fs.readFileSync(__dirname + '/portal.js','utf8');
const pause = () => new Promise(resolve => setImmediate(resolve));
class Element {
  constructor(id=''){this.id=id;this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.dataset={};this.children=[];this.handlers={};this.files=[];this.attrs={};}
  before(...siblings){this.beforeSiblings=siblings;}
  after(...siblings){this.afterSiblings=siblings;}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  addEventListener(event,fn){this.handlers[event]=fn;}
  setAttribute(key,value){this.attrs[key]=value;}
  removeAttribute(key){delete this.attrs[key];}
  reset(){this.didReset=true;}
  async click(){if(this.handlers.click)await this.handlers.click({preventDefault(){}});}
  async fire(event){return this.handlers[event]({preventDefault(){}});}
}
function setup({admin=false,projectQuery=null,projectData={},uploadResult=null}={}){
  const nodes=new Map();const get=id=>{if(!nodes.has(id))nodes.set(id,new Element(id));return nodes.get(id);};
  const calls={otp:[],upload:[],signed:[],invite:[],insert:[],update:[]};let callback;
  const project={id:'11111111-1111-4111-8111-111111111111',title:'My project',client_name:'Client',client_email:'client@example.invalid',status:'active',...projectData};
  const user={id:'client-id',email:'client@example.invalid',user_metadata:{admin:true}};
  const api={
    auth:{onAuthStateChange(fn){callback=fn;},async getUser(){return {data:{user}};},async signInWithOtp(input){calls.otp.push(input);return {error:null};},async signOut(){return {error:null};}},
    async rpc(){return {data:admin,error:null};},
    from(){return {select(){return {async order(){return projectQuery?await projectQuery:{data:[project],error:null};}};},insert(value){calls.insert.push(value);return {select(){return {async single(){return {data:project,error:null};}};}};},update(value){return {eq(field,id){calls.update.push({field,id,value});return {select(){return {async single(){return {data:{...project,...value},error:null};}};}};}};}};},
    storage:{from(){return {async list(){return {data:[],error:null};},async upload(path,file,options){calls.upload.push({path,file,options});return uploadResult?uploadResult(calls.upload.length):{error:null};},async createSignedUrl(...args){calls.signed.push(args);return {data:{signedUrl:'https://example.invalid/signed'},error:null};}};}},
    functions:{async invoke(...args){calls.invite.push(args);return {data:{sent:true},error:null};}}
  };
  const window={NS_PORTAL:{url:'https://example.invalid',publishableKey:'public',bucket:'client-projects',redirectTo:'https://nicolettesemmelmeyer.com/client-login',maxBytes:52428800},supabase:{createClient(){return api;}},sessionStorage:{},confirm(){return true;}};
  vm.runInNewContext(source,{window,document:{getElementById:get,createElement:()=>new Element()},crypto:webcrypto,setTimeout(fn,delay){if(delay===0)setImmediate(fn);},console});
  return {get,calls,project,async login(){callback('SIGNED_IN',{});for(let i=0;i<8;i++)await pause();},async logout(){await get('sign-out').click();},async settle(){for(let i=0;i<8;i++)await pause();}};
}
test('sign-in is invite-only and redirects only to the real portal',async()=>{
  const t=setup();t.get('login-email').value=' CLIENT@EXAMPLE.INVALID ';await t.get('login-form').fire('submit');
  assert.equal(t.calls.otp[0].email,'client@example.invalid');assert.equal(t.calls.otp[0].options.shouldCreateUser,false);assert.equal(t.calls.otp[0].options.emailRedirectTo,'https://nicolettesemmelmeyer.com/client-login');
});
test('client metadata cannot grant studio controls',async()=>{
  const t=setup();await t.login();assert.equal(t.get('admin-tools').hidden,true);assert.equal(t.get('invite-client').hidden,true);assert.equal(t.get('dashboard').hidden,false);
});
test('client uploads force the uploads folder and never overwrite files',async()=>{
  const t=setup();await t.login();t.get('upload-destination').value='final';t.get('project-files').files=[{name:'logo.pdf',size:1024,type:'application/pdf'}];await t.get('upload-form').fire('submit');
  assert.match(t.calls.upload[0].path,/^11111111-1111-4111-8111-111111111111\/uploads\/[0-9a-f-]+--logo\.pdf$/);assert.equal(t.calls.upload[0].options.upsert,false);
});
test('oversized and executable files are rejected before an upload starts',async()=>{
  const t=setup();await t.login();for(const file of [{name:'photo.jpg',size:52428801},{name:'unsafe.exe',size:1}]){t.get('project-files').files=[file];await t.get('upload-form').fire('submit');}assert.equal(t.calls.upload.length,0);assert.equal(t.get('portal-status').dataset.error,'true');
});
test('project creation never emails a client without a separate invitation action',async()=>{
  const t=setup({admin:true});await t.login();t.get('new-project-title').value='Site';t.get('new-client-name').value='Client';t.get('new-client-email').value=' CLIENT@EXAMPLE.INVALID ';await t.get('project-form').fire('submit');assert.equal(t.calls.insert[0].client_email,'client@example.invalid');assert.equal(t.calls.invite.length,0);
});
test('sign-out clears private content and ignores a late project response',async()=>{
  let finish;const pending=new Promise(resolve=>finish=resolve);const t=setup({projectQuery:pending});await t.login();await t.logout();finish({data:[t.project],error:null});await t.settle();assert.equal(t.get('dashboard').hidden,true);assert.equal(t.get('project-menu').children.length,0);assert.equal(t.get('file-list').children.length,0);
});
test('the private page does not load Google Analytics or a public Drive link',()=>{
  const html=fs.readFileSync(__dirname+'/client-login.html','utf8');assert.doesNotMatch(html,/analytics\.js|googletagmanager|drive\.google\.com/);assert.match(html,/noindex, nofollow/);assert.match(html,/portal\.js/);
});
const invoice='https://invoice.stripe.com/i/acct_fixture/test_deposit?s=em';
test('clients can open their Stripe invoice but cannot save invoice links; sign-out removes the URL',async()=>{
  const t=setup({projectData:{deposit_invoice_url:invoice,balance_invoice_url:'https://invoice.stripe.com.evil.invalid/i/acct_fixture/forged'}});
  await t.login();
  assert.equal(t.get('deposit-invoice').attrs.href,invoice);
  assert.equal(t.get('balance-invoice').hidden,true);
  assert.equal(t.get('payment-form').hidden,true);
  await t.get('payment-form').fire('submit');
  assert.equal(t.calls.update.length,0);
  await t.logout();
  assert.equal(t.get('deposit-invoice').attrs.href,undefined);
  assert.equal(t.get('signed-in-email').textContent,'');
});
test('studio saves a genuine invoice URL only to the selected project and can remove it without sending email',async()=>{
  const t=setup({admin:true});await t.login();
  for(const url of ['javascript:alert(1)','https://invoice.stripe.com@evil.invalid/i/acct_fixture/forged','https://buy.stripe.com/test_checkout','https://invoice.stripe.com/i/acct_fixture/forged/pdf']){
    t.get('deposit-invoice-url').value=url;await t.get('payment-form').fire('submit');
  }
  assert.equal(t.calls.update.length,0);
  t.get('deposit-invoice-url').value=invoice;await t.get('payment-form').fire('submit');
  assert.equal(t.calls.update[0].id,t.project.id);
  assert.equal(t.get('deposit-invoice').attrs.href,invoice);
  t.get('deposit-invoice-url').value='';await t.get('payment-form').fire('submit');
  assert.equal(t.calls.update[1].value.deposit_invoice_url,null);
  assert.equal(t.get('deposit-invoice').attrs.href,undefined);
  assert.equal(t.calls.invite.length,0);
});
test('a failed second upload clears the file selection so an accidental retry does not duplicate the first',async()=>{
  const t=setup({uploadResult:i=>({error:i===2?new Error('network'):null})});await t.login();
  const input=t.get('project-files');input.value='selected';input.files=[{name:'one.pdf',size:3},{name:'two.pdf',size:3}];
  await t.get('upload-form').fire('submit');
  assert.equal(t.calls.upload.length,2);
  assert.equal(input.value,'');
  assert.match(t.get('portal-status').textContent,/1 of 2 files uploaded/);
});
