(function () {
  'use strict';
  const cfg = window.NS_PORTAL;
  const $ = id => document.getElementById(id);
  const status = (message, error = false) => { $('portal-status').textContent = message; $('portal-status').dataset.error = String(error); };
  const allowed = /\.(jpe?g|png|webp|gif|heic|heif|tiff?|pdf|txt|csv|zip|ai|eps|psd|docx?|xlsx?|pptx?)$/i;
  const cleanName = name => name.normalize('NFKC').replace(/[^a-zA-Z0-9._ -]/g, '_').replace(/^\.+/, '').slice(-120) || 'file';
  const sizeText = bytes => bytes < 1048576 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
  const displayName = name => name.replace(/^[0-9a-f-]{36}--/i, '');
  let client, user, admin = false, projects = [], selected = null, loading = false, authGeneration = 0;
  function busy(button, active, label) { button.disabled = active; if (label) button.textContent = label; }
  function fail(error, fallback) {
    // Avoid logging private file paths, client names, email addresses or auth tokens.
    if (error?.status === 401 || error?.status === 403) status('Your session or project access has changed. Please sign in again or contact Nicolette.', true);
    else status(fallback, true);
  }
  function clearPrivateView() {
    user = null; admin = false; projects = []; selected = null;
    $('project-menu').replaceChildren(); $('file-list').replaceChildren();
    $('project-heading').textContent = 'Choose a project'; $('project-client').textContent = '';
    $('project-detail').hidden = true; $('admin-tools').hidden = true;
    $('dashboard').hidden = true; $('login-panel').hidden = false;
    $('upload-form').reset(); $('project-form').reset();
  }
  function renderProjects() {
    $('project-menu').replaceChildren();
    $('no-projects').hidden = projects.length > 0;
    $('no-projects').textContent = admin ? 'Create your first project below. No client files have been added yet.' : 'No active projects are linked to this email yet. Contact Nicolette if you expected to see a project.';
    for (const project of projects) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'project-choice';
      button.setAttribute('aria-pressed', String(selected?.id === project.id));
      const name = document.createElement('strong'); name.textContent = project.title;
      const note = document.createElement('small'); note.textContent = admin ? `${project.client_name} · ${project.status}` : 'Your project files';
      button.append(name, note); button.addEventListener('click', () => openProject(project)); $('project-menu').append(button);
    }
  }
  async function loadProjects() {
    const generation = authGeneration;
    const result = await client.from('portal_projects').select('id,title,client_name,client_email,status,created_at').order('created_at', { ascending: false });
    if (result.error) throw result.error;
    if (generation !== authGeneration || !user) return;
    projects = result.data; renderProjects();
  }
  async function loadFiles() {
    const project = selected; const generation = authGeneration;
    if (!project) return;
    $('file-list').replaceChildren(); $('files-empty').textContent = 'Loading files…'; $('files-empty').hidden = false;
    const sections = [['uploads', 'Client uploads'], ['review', 'For review'], ['final', 'Final files']];
    let count = 0;
    for (const [folder, label] of sections) {
      let offset = 0;
      while (true) {
        const { data, error } = await client.storage.from(cfg.bucket).list(`${project.id}/${folder}`, { limit: 100, offset, sortBy: { column: 'created_at', order: 'desc' } });
        if (error) throw error;
        if (generation !== authGeneration || selected?.id !== project.id) return;
        for (const file of data.filter(item => item.id && item.metadata)) {
          count++;
          const row = document.createElement('li'); const detail = document.createElement('div');
          const name = document.createElement('span'); name.className = 'portal-file-name'; name.textContent = displayName(file.name);
          const info = document.createElement('span'); info.className = 'portal-file-info'; info.textContent = `${label} · ${sizeText(Number(file.metadata.size) || 0)} · ${new Date(file.created_at).toLocaleDateString()}`;
          detail.append(name, info);
          const download = document.createElement('button'); download.type = 'button'; download.className = 'portal-link-button'; download.textContent = 'Download'; download.setAttribute('aria-label', `Download ${displayName(file.name)}`);
          download.addEventListener('click', async () => {
            busy(download, true);
            try {
              const result = await client.storage.from(cfg.bucket).createSignedUrl(`${project.id}/${folder}/${file.name}`, 60, { download: displayName(file.name) });
              if (result.error) throw result.error;
              if (!user || generation !== authGeneration) return;
              const link = document.createElement('a'); link.href = result.data.signedUrl; link.rel = 'noopener noreferrer'; link.referrerPolicy = 'no-referrer'; link.download = displayName(file.name); link.click(); status('Your download is starting.');
            } catch (error) { fail(error, 'The download could not start. Please refresh the files and try again.'); }
            finally { busy(download, false); }
          });
          row.append(detail, download); $('file-list').append(row);
        }
        if (data.length < 100) break;
        offset += data.length;
      }
    }
    $('files-empty').hidden = count > 0; $('files-empty').textContent = 'No files here yet. You can add your project materials below.';
  }
  async function openProject(project) {
    if (loading) return;
    loading = true; selected = project; renderProjects();
    $('project-heading').textContent = project.title; $('project-client').textContent = admin ? `${project.client_name} · ${project.client_email}` : 'Files shared between you and Nicolette';
    $('project-detail').hidden = false; $('invite-client').hidden = !admin; $('archive-project').hidden = !admin;
    $('archive-project').textContent = project.status === 'active' ? 'Archive project' : 'Reopen project';
    $('upload-zone').hidden = project.status !== 'active'; $('upload-destination-label').hidden = !admin;
    $('upload-destination').disabled = !admin;
    try { await loadFiles(); status(''); } catch (error) { fail(error, 'Files could not be loaded. Please try refreshing.'); }
    finally { loading = false; }
  }
  async function signedIn(session) {
    const generation = ++authGeneration;
    if (!session) { clearPrivateView(); return; }
    const { data, error } = await client.auth.getUser();
    if (generation !== authGeneration) return;
    if (error || !data.user) { clearPrivateView(); status('Please request a new sign-in link.', true); return; }
    user = data.user;
    const role = await client.rpc('portal_is_admin');
    if (generation !== authGeneration) return;
    if (role.error) { clearPrivateView(); fail(role.error, 'Your account could not be checked. Please try again.'); return; }
    admin = role.data === true; $('login-panel').hidden = true; $('dashboard').hidden = false; $('admin-tools').hidden = !admin;
    $('signed-in-email').textContent = user.email; status('Loading your projects…');
    try { await loadProjects(); if (generation !== authGeneration) return; status(''); if (projects[0]) await openProject(projects[0]); }
    catch (error) { fail(error, 'Projects could not be loaded. Please refresh or contact Nicolette.'); }
  }
  async function invite(project) {
    const result = await client.functions.invoke('portal-invite', { body: { projectId: project.id } });
    if (result.error || !result.data?.sent) throw result.error || Error('Invitation was not sent');
  }
  async function init() {
    if (!cfg || !window.supabase) { status('The client area could not load. Please refresh, or email Nicolette for help.', true); $('send-link').disabled = true; return; }
    client = window.supabase.createClient(cfg.url, cfg.publishableKey, { auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    // Auth callbacks schedule work after the library finishes updating the session.
    client.auth.onAuthStateChange((event, session) => { if (['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) setTimeout(() => signedIn(session), 0); });
    $('login-form').addEventListener('submit', async event => {
      event.preventDefault(); const button = $('send-link'); const email = $('login-email').value.trim().toLowerCase();
      busy(button, true, 'Sending…'); status('Requesting your private sign-in link…');
      try {
        const { error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: cfg.redirectTo } });
        if (error && !['user_not_found','otp_disabled','signup_disabled'].includes(error.code)) throw error;
        status('If this email has an invited account, a sign-in link is on its way. Check your inbox and spam folder.');
      } catch (error) { status(error?.status === 429 ? 'Please wait a minute before requesting another link.' : 'The email could not be sent. Please try again shortly or email Nicolette.', true); }
      finally { setTimeout(() => busy(button, false, 'Email my sign-in link'), 60000); }
    });
    $('sign-out').addEventListener('click', async () => {
      ++authGeneration; clearPrivateView();
      const result = await client.auth.signOut({ scope: 'local' });
      if (result.error) status('Local sign-out could not finish. Close this tab to clear the session.', true); else status('You are signed out.');
    });
    $('refresh-files').addEventListener('click', async () => { if (selected) await openProject(selected); });
    $('upload-form').addEventListener('submit', async event => {
      event.preventDefault(); const files = [...$('project-files').files]; const project = selected;
      if (!user || !project || !files.length) return;
      if (files.some(file => file.size > cfg.maxBytes || !allowed.test(file.name))) { status('Please choose a supported file type, with each file no larger than 50 MB.', true); return; }
      const folder = admin ? $('upload-destination').value : 'uploads'; const button = $('upload-files'); const generation = authGeneration;
      busy(button, true, 'Uploading…'); let completed = 0;
      try {
        for (const file of files) {
          if (!user || generation !== authGeneration) throw Error('Signed out');
          status(`Uploading ${completed + 1} of ${files.length}: ${file.name}`);
          const path = `${project.id}/${folder}/${crypto.randomUUID()}--${cleanName(file.name)}`;
          const { error } = await client.storage.from(cfg.bucket).upload(path, file, { upsert: false, cacheControl: '0', contentType: file.type || 'application/octet-stream' });
          if (error) throw error; completed++;
        }
        $('upload-form').reset(); await loadFiles(); status(`${completed} file${completed === 1 ? '' : 's'} uploaded successfully.`);
      } catch (error) { fail(error, `${completed} of ${files.length} files uploaded. The remaining files could not be uploaded. Refresh the file list before retrying to avoid duplicates.`); }
      finally { busy(button, false, 'Upload files'); }
    });
    $('project-form').addEventListener('submit', async event => {
      event.preventDefault(); if (!admin) return; const button = $('create-project'); busy(button, true, 'Creating…');
      try {
        const result = await client.from('portal_projects').insert({ title: $('new-project-title').value.trim(), client_name: $('new-client-name').value.trim(), client_email: $('new-client-email').value.trim().toLowerCase() }).select().single();
        if (result.error) throw result.error;
        $('project-form').reset(); await loadProjects(); await openProject(result.data); status('Project created. Use “Send client invitation” when you are ready to email the client.');
      } catch (error) { fail(error, 'The project could not be created. Check the fields and try again.'); }
      finally { busy(button, false, 'Create private project'); }
    });
    $('invite-client').addEventListener('click', async () => {
      if (!admin || !selected || !window.confirm(`Send a private sign-in invitation to ${selected.client_email}?`)) return;
      const button = $('invite-client'); busy(button, true, 'Sending…');
      try { await invite(selected); status('Client invitation sent.'); }
      catch (error) { fail(error, 'The invitation could not be sent. The project is saved; check the email sender settings before trying again.'); }
      finally { busy(button, false, 'Send client invitation'); }
    });
    $('archive-project').addEventListener('click', async () => {
      if (!admin || !selected) return; const active = selected.status === 'active';
      if (!window.confirm(active ? 'Archive this project? The client will lose access; files will be retained.' : 'Reopen this project and restore client access?')) return;
      const result = await client.from('portal_projects').update({ status: active ? 'archived' : 'active' }).eq('id', selected.id).select().single();
      if (result.error) { fail(result.error, 'The project could not be updated.'); return; }
      await loadProjects(); await openProject(result.data); status(active ? 'Project archived. Client access is closed.' : 'Project reopened.');
    });
  }
  init().catch(() => status('The client area could not start. Please refresh or email Nicolette.', true));
})();
