import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
const origin = 'https://nicolettesemmelmeyer.com';
const redirectTo = origin + '/client-login';
Deno.serve(async (req: Request) => {
  const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin' };
  const reply = (body: object, status = 200) => new Response(JSON.stringify(body), {status, headers});
  if (req.headers.get('origin') && req.headers.get('origin') !== origin) return reply({error:'Origin not allowed'},403);
  if (req.method === 'OPTIONS') return new Response(null,{status:204,headers});
  if (req.method !== 'POST') return reply({error:'Method not allowed'},405);
  const bearer = req.headers.get('authorization') || '';
  if (!bearer.startsWith('Bearer ')) return reply({error:'Sign in required'},401);
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
    const identity = await caller.auth.getUser(bearer.slice(7));
    if (identity.error || !identity.data.user?.email_confirmed_at) return reply({error:'Sign in required'},401);
    const role = await caller.rpc('portal_is_admin');
    if (role.error || role.data !== true) return reply({error:'Studio access required'},403);
    const bodyText = await req.text();
    if (bodyText.length>1024) return reply({error:'Invalid request'},400);
    const {projectId} = JSON.parse(bodyText);
    if (!/^[0-9a-f-]{36}$/i.test(projectId || '')) return reply({error:'Invalid project'},400);
    const project = await caller.from('portal_projects').select('client_email,status').eq('id',projectId).single();
    if (project.error || project.data?.status !== 'active') return reply({error:'Active project required'},404);
    const admin = createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
    const invite = await admin.auth.admin.inviteUserByEmail(project.data.client_email,{redirectTo});
    if (!invite.error) return reply({sent:true});
    if (!['email_exists','user_already_exists'].includes(invite.error.code || '') && !/already.*registered/i.test(invite.error.message)) return reply({error:'Invitation could not be sent. Check the email sender configuration.'},502);
    const link = await caller.auth.signInWithOtp({email:project.data.client_email,options:{shouldCreateUser:false,emailRedirectTo:redirectTo}});
    if (link.error) return reply({error:'Sign-in email could not be sent. Please wait before retrying.'},502);
    return reply({sent:true});
  } catch { return reply({error:'The invitation could not be processed.'},500); }
});
