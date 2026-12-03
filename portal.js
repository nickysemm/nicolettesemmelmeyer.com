(function () {
  'use strict';
  const cfg = window.NS_PORTAL;
  const $ = id => document.getElementById(id);
  const status = (message, error = false) => { $('portal-status').textContent = message; $('portal-status').dataset.error = String(error); };
  const allowed = /\.(jpe?g|png|webp|gif|heic|heif|tiff?|pdf|txt|csv|zip|ai|eps|psd|docx?|xlsx?|pptx?)$/i;
  const cleanName = name => name.normalize('NFKC').replace(/[^a-zA-Z0-9._ -]/g, '_').slice(-120);
  const invoicePattern = /^https:\/\/(?:invoice\.stripe\.com\/i\/|pay\.stripe\.com\/invoice\/)[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+(?:\?[-A-Za-z0-9._~%=&+]*)?$/;
  const isInvoice = value => typeof value === 'string' && value.length <= 2048 && value === value.trim() && invoicePattern.test(value);
  const driveFolderPattern = new RegExp("^https://drive[.]google[.]com/drive/(?:u/[0-9]+/)?folders/[A-Za-z0-9_-]+(?:[?][A-Za-z0-9._~%=&+-]+)?$");
  const isDriveFolder = value => typeof value === 'string' && value.length <= 2048 && value === value.trim() && driveFolderPattern.test(value);
  let refreshNotifications = () => {};
  let renderInvoiceReview = () => {};
  let resetUploadNotes = () => {};
  let uploadNoteFields = [];
  let showLatestUpload = () => {};
  let renderReviews = () => {};
  let renderAdditionalInvite = () => {};
  let renderDriveLink = () => {};
  const paymentFields = ['deposit', 'balance'];
  const projectColumns = 'id,title,client_name,client_email,status,created_at,deposit_invoice_url,balance_invoice_url,google_drive_url';
  const sizeText = bytes => bytes < 1048576 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
  const displayName = name => name.replace(/^[0-9a-f-]{36}--/i, '');
  let client, user, admin = false, projects = [], selected = null, loading = false, mutation = false, authGeneration = 0;
  const directAttempts = new Map();
  const isCurrent = (generation, project) => !!user && generation === authGeneration && selected?.id === project.id;
  function busy(button, active, label) { button.disabled = active; if (label) button.textContent = label; }
  function fail(error, fallback) {
    // Avoid logging private file paths, client names, email addresses or auth tokens.
    if (error?.status === 401 || error?.status === 403) status('Your session or project access has changed. Please sign in again or contact Nicolette.', true);
    else status(fallback, true);
  }
  function clearPrivateView() {
    user = null; admin = false; projects = []; selected = null;
    directAttempts.clear();
    $('project-menu').replaceChildren(); $('file-list').replaceChildren();
    $('project-heading').textContent = 'Choose a project'; $('project-client').textContent = ''; $('signed-in-email').textContent = '';
    renderPayments(null);
    renderDriveLink(null);
    renderAdditionalInvite(null);
    void renderReviews(null);
    void renderInvoiceReview(null);
    $('project-detail').hidden = true; $('admin-tools').hidden = true;
    $('dashboard').hidden = true; $('login-panel').hidden = false;
    $('upload-form').reset(); resetUploadNotes(); $('project-form').reset();
  }
  function renderPayments(project) {
    window.NSPortalCheckout?.reset();
    const canEdit = !!project && admin;
    const canPayDirect = project?.status === 'active' && !admin && !!window.NSPortalCheckout;
    let hasInvoice = false;
    for (const field of paymentFields) {
      const value = project?.[field + '_invoice_url'];
      const link = $(field + '-invoice');
      const visible = project?.status === 'active' && isInvoice(value);
      if (visible) link.setAttribute('href', value); else link.removeAttribute('href');
      link.hidden = !visible;
      $(field + '-checkout').hidden = !visible || admin || !window.NSPortalCheckout;
      $(field + '-invoice-url').value = canEdit && isInvoice(value) ? value : '';
      hasInvoice ||= visible;
    }
    $('project-payments').hidden = !canEdit && !hasInvoice && !canPayDirect;
    $('payment-actions').hidden = !hasInvoice;
    $('payments-note').hidden = !hasInvoice;
    $('payment-form').hidden = !canEdit;
    $('direct-payment-form').hidden = !canPayDirect;
    $('direct-payment-form').reset();
  }
  function checkoutRequest(project, payload) {
    const generation = authGeneration;
    return async (signal) => {
      const { data, error } = await client.auth.getSession();
      if (error || !data.session || !isCurrent(generation, project) || signal.aborted) throw Error('Session expired');
      return fetch('/api/client-checkout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, projectId: project.id }),
        signal,
      });
    };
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
    const result = await client.from('portal_projects').select(projectColumns).order('created_at', { ascending: false });
    if (result.error) throw result.error;
    if (generation !== authGeneration || !user) return;
    projects = result.data; renderProjects();
  }
  async function loadFiles() {
    const project = selected; const generation = authGeneration;
    if (!project) return;
    showLatestUpload(null);
    let latestUpload = null;
    $('file-list').replaceChildren(); $('files-empty').textContent = 'Loading files…'; $('files-empty').hidden = false;
    const sections = [['uploads', 'Client uploads'], ['review', 'For review'], ['final', 'Final files']];
    let count = 0;
    for (const [folder, label] of sections) {
      let offset = 0;
      while (true) {
        const { data, error } = await client.storage.from(cfg.bucket).list(`${project.id}/${folder}`, { limit: 100, offset, sortBy: { column: 'created_at', order: 'desc' } });
        if (error) throw error;
        if (generation !== authGeneration || selected?.id !== project.id) return;
        const notes = new Map();
        if (folder === 'uploads' && data.length) {
          const ids = data.filter(file => file.id).map(file => file.id);
          if (ids.length) {
            const result = await client.rpc('portal_upload_notes', { project: project.id, object_ids: ids });
            if (!isCurrent(generation, project)) return;
            if (Array.isArray(result.data)) {
              for (const entry of result.data) notes.set(entry.object_id, entry.note);
            }
          }
        }
        for (const file of data.filter(item => item.id && item.metadata)) {
          count++;
          if (folder === 'uploads' && (!latestUpload || new Date(file.created_at) > new Date(latestUpload.created_at))) latestUpload = file;
          const row = document.createElement('li'); const detail = document.createElement('div');
          const name = document.createElement('span'); name.className = 'portal-file-name'; name.textContent = displayName(file.name);
          const info = document.createElement('span'); info.className = 'portal-file-info'; info.textContent = `${label} · ${sizeText(Number(file.metadata.size) || 0)} · ${new Date(file.created_at).toLocaleDateString()}`;
          detail.append(name, info);
          const note = notes.get(file.id);
          if (note) {
            const caption = document.createElement('span');
            caption.className = 'portal-file-info';
            caption.textContent = 'Client note: ' + note;
            detail.append(caption);
          }
          const download = document.createElement('button'); download.type = 'button'; download.className = 'portal-link-button'; download.textContent = 'Download'; download.setAttribute('aria-label', `Download ${displayName(file.name)}`);
          download.addEventListener('click', async () => {
            busy(download, true);
            try {
              const result = await client.storage.from(cfg.bucket).createSignedUrl(`${project.id}/${folder}/${file.name}`, 60, { download: displayName(file.name) });
              if (result.error) throw result.error;
              if (!isCurrent(generation, project)) return;
              const link = document.createElement('a'); link.href = result.data.signedUrl; link.rel = 'noopener noreferrer'; link.referrerPolicy = 'no-referrer'; link.download = displayName(file.name); link.click(); status('Your download is starting.');
            } catch (error) { if (isCurrent(generation, project)) fail(error, 'The download could not start. Please refresh the files and try again.'); }
            finally { busy(download, false); }
          });
          row.append(detail, download); $('file-list').append(row);
        }
        if (data.length < 100) break;
        offset += data.length;
      }
    }
    showLatestUpload(latestUpload);
    $('files-empty').hidden = count > 0; $('files-empty').textContent = 'No files here yet. You can add your project materials below.';
  }
  async function openProject(project) {
    if (loading || mutation) return;
    const generation = authGeneration;
    if (selected?.id !== project.id) { $('upload-form').reset(); resetUploadNotes(); }
    loading = true; selected = project; renderProjects();
    $('project-heading').textContent = project.title; $('project-client').textContent = admin ? `${project.client_name} · ${project.client_email}` : 'Files shared between you and Nicolette';
    $('project-detail').hidden = false; $('invite-client').hidden = !admin || project.status !== 'active'; $('archive-project').hidden = !admin;
    $('archive-project').textContent = project.status === 'active' ? 'Archive project' : 'Reopen project';
    $('upload-zone').hidden = project.status !== 'active'; $('upload-destination-label').hidden = !admin;
    $('upload-destination').disabled = !admin;
    renderPayments(project);
    renderDriveLink(project);
    renderAdditionalInvite(project);
    void renderReviews(project);
    void renderInvoiceReview(project);
    try { await loadFiles(); if (isCurrent(generation, project)) status(''); }
    catch (error) { if (isCurrent(generation, project)) fail(error, 'Files could not be loaded. Please try refreshing.'); }
    finally { loading = false; }
  }
  async function signedIn(session, event) {
    if (event === 'SIGNED_IN' && session?.user?.id && session.user.id === user?.id && session.user.email === user?.email && !$('dashboard').hidden) return;
    const generation = ++authGeneration;
    clearPrivateView();
    if (!session) return;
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
  async function invite(project, email) {
    const result = await client.functions.invoke('portal-invite', { body: { projectId: project.id, ...(email ? { email } : {}) } });
    if (result.error || !result.data?.sent) throw result.error || Error('Invitation was not sent');
  }

  function setupDriveLinks() {
    const section = document.createElement('section');
    const form = document.createElement('form');
    const label = document.createElement('label');
    const input = document.createElement('input');
    const button = document.createElement('button');
    const link = document.createElement('a');
    label.textContent = 'Google Drive folder link for files over 50 MB';
    input.type = 'url';
    input.maxLength = 2048;
    label.append(input);
    button.type = 'submit';
    button.textContent = 'Save Google Drive link';
    form.append(label, button);
    link.textContent = 'Upload files over 50 MB in Google Drive';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    section.append(form, link);
    $('upload-zone').before(section);
    renderDriveLink = project => {
      const value = project?.google_drive_url;
      const canEdit = !!project && admin;
      const visible = project?.status === 'active' && isDriveFolder(value);
      section.hidden = !canEdit && !visible;
      form.hidden = !canEdit;
      input.value = canEdit ? value || '' : '';
      link.hidden = !visible;
      if (visible) link.href = value;
      else link.removeAttribute('href');
    };
    renderDriveLink(null);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!admin || !selected || loading || mutation) return;
      const project = selected;
      const generation = authGeneration;
      const value = input.value.trim() || null;
      if (value && !isDriveFolder(value)) {
        status('Paste a Google Drive folder link, or clear the field to remove it.', true);
        return;
      }
      mutation = true;
      input.disabled = true;
      busy(button, true, 'Saving…');
      try {
        const { data, error } = await client.from('portal_projects')
          .update({ google_drive_url: value }).eq('id', project.id).select(projectColumns).single();
        if (error) throw error;
        if (!isCurrent(generation, project)) return;
        projects = projects.map(item => item.id === project.id ? data : item);
        selected = data;
        renderDriveLink(data);
        status(value ? 'Google Drive link saved.' : 'Google Drive link removed.');
      } catch (error) {
        if (isCurrent(generation, project)) fail(error, 'The Google Drive link could not be saved. Please try again.');
      } finally {
        mutation = false;
        input.disabled = false;
        busy(button, false, 'Save Google Drive link');
      }
    });
  }
  function setupAdditionalInvite() {
    const form = document.createElement('form');
    const label = document.createElement('label');
    const input = document.createElement('input');
    const button = document.createElement('button');
    label.textContent = 'Additional client email';
    input.type = 'email';
    input.required = true;
    input.maxLength = 254;
    label.append(input);
    button.type = 'submit';
    button.textContent = 'Invite another person';
    form.append(label, button);
    const access = document.createElement('section');
    const heading = document.createElement('h3');
    const summary = document.createElement('p');
    const roster = document.createElement('ul');
    const formatDate = value => value ? new Date(value).toLocaleString() : '—';
    heading.textContent = 'Client access';
    access.append(heading, summary, roster);
    $('invite-client').after(form, access);
    let rosterRequest = 0;
    async function loadAccess(project, request) {
      const generation = authGeneration;
      try {
        const { data, error } = await client.rpc('portal_client_access', { project_id: project.id });
        if (request !== rosterRequest || !isCurrent(generation, project)) return;
        if (error || !Array.isArray(data)) throw error || Error('Invalid client access response');
        summary.textContent = data.length ? 'Dates show the account invitation and the latest portal sign-in.' : 'No client access records.';
        for (const member of data) {
          const row = document.createElement('li');
          row.textContent = `${member.email} · Invited: ${formatDate(member.invited_at)} · Last sign-in: ${formatDate(member.last_sign_in_at)}`;
          if (member.email !== project.client_email) {
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.textContent = 'Remove access';
            remove.setAttribute('aria-label', 'Remove access for ' + member.email);
            remove.addEventListener('click', async () => {
              if (!admin || mutation || !isCurrent(generation, project)) return;
              if (!window.confirm('Remove ' + member.email + ' from this project?')) return;
              mutation = true;
              busy(remove, true, 'Removing…');
              try {
                const { data: removed, error } = await client.rpc('portal_remove_project_member', { project: project.id, member_email: member.email });
                if (error || removed !== true) throw error || Error('Member not removed');
                if (isCurrent(generation, project)) { status('Project access removed.'); renderAdditionalInvite(project); }
              } catch (error) {
                if (isCurrent(generation, project)) fail(error, 'Project access could not be removed.');
              } finally { mutation = false; busy(remove, false, 'Remove access'); }
            });
            row.append(' ', remove);
          }
          roster.append(row);
        }
      } catch {
        if (request === rosterRequest && isCurrent(generation, project)) summary.textContent = 'Client access could not be loaded. Refresh the page to retry.';
      }
    }
    renderAdditionalInvite = project => {
      form.hidden = !admin || project?.status !== 'active';
      form.reset();
      access.hidden = !admin || !project;
      roster.replaceChildren();
      summary.textContent = '';
      const request = ++rosterRequest;
      if (access.hidden) return;
      summary.textContent = 'Loading client access…';
      void loadAccess(project, request);
    };
    renderAdditionalInvite(null);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!admin || selected?.status !== 'active' || loading || mutation) return;
      const project = selected;
      const generation = authGeneration;
      const email = input.value.trim().toLowerCase();
      if (!window.confirm(`Give ${email} access to ${project.title} and send a sign-in invitation?`)) return;
      mutation = true;
      input.disabled = true;
      busy(button, true, 'Sending…');
      try {
        await invite(project, email);
        if (!isCurrent(generation, project)) return;
        renderAdditionalInvite(project);
        status('Client invitation sent.');
      } catch (error) {
        if (isCurrent(generation, project)) fail(error, 'The invitation could not be confirmed. Access may already be saved. Try the same email again.');
      } finally {
        mutation = false;
        input.disabled = false;
        busy(button, false, 'Invite another person');
      }
    });
  }

  async function notifyStudioDecision(project, kind, itemId) {
    try {
      const { data, error } = await client.functions.invoke('portal-notify', {
        body: { projectId: project.id, kind, itemId }
      });
      return !error && (data?.sent === true || data?.alreadyClaimed === true);
    } catch {
      return false;
    }
  }
  async function notifyPublished(project, kind, items) {
    try {
      const { data, error } = await client.functions.invoke('portal-notify', {
        body: { projectId: project.id, kind, items }
      });
      if (error || !data) return 'Published. Email could not be sent. Notify clients separately from your email.';
      if (data.alreadyClaimed) return 'Published. A notification was already attempted for this item.';
      if (data.sent !== data.expected) return `Published. Zoho accepted ${data.sent} of ${data.expected} emails.`;
      return `Published. Zoho accepted ${data.sent} notification email${data.sent === 1 ? '' : 's'}.`;
    } catch {
      return 'Published. Email could not be confirmed. Check before sending again.';
    }
  }
  function setupReviews() {
    const section = document.createElement('section');
    const heading = document.createElement('h3');
    const list = document.createElement('ul');
    const message = document.createElement('p');
    heading.textContent = 'Review and approval';
    const activity = document.createElement('p');
    const latest = document.createElement('p');
    showLatestUpload = file => {
      latest.textContent = file ? 'Latest upload to Client uploads: ' + displayName(file.name) + ' · ' + new Date(file.created_at).toLocaleString() : '';
    };
    const revision = document.createElement('select');
    const revisionLabel = document.createElement('label');
    revisionLabel.textContent = 'Replace a review item (optional, one file per revision)';
    revisionLabel.append(revision);
    const history = document.createElement('details');
    const historySummary = document.createElement('summary');
    historySummary.textContent = 'Previous review versions';
    const historyList = document.createElement('ul');
    history.append(historySummary, historyList);
    const publishForm = document.createElement('form');
    const titleLabel = document.createElement('label');
    const titleInput = document.createElement('input');
    const fileLabel = document.createElement('fieldset');
    const fileLegend = document.createElement('legend');
    const filePicker = document.createElement('div');
    const uploadedFiles = [];
    const driveLabel = document.createElement('label');
    const driveInput = document.createElement('input');
    const extraLinks = document.createElement('div');
    const addLink = document.createElement('button');
    const additionalFiles = [];
    addLink.type = 'button';
    addLink.textContent = 'Add another Google Drive file';
    function resetDriveRows() {
      additionalFiles.length = 0;
      extraLinks.replaceChildren();
    }
    addLink.addEventListener('click', () => {
      if (additionalFiles.length >= 19) return;
      const row = document.createElement('div');
      const nameLabel = document.createElement('label');
      const urlLabel = document.createElement('label');
      const name = document.createElement('input');
      const url = document.createElement('input');
      const remove = document.createElement('button');
      nameLabel.textContent = 'File name';
      urlLabel.textContent = 'Google Drive file link';
      name.maxLength = 160;
      url.type = 'url';
      url.maxLength = 2048;
      remove.type = 'button';
      remove.textContent = 'Remove file';
      nameLabel.append(name);
      urlLabel.append(url);
      row.append(nameLabel, urlLabel, remove);
      const entry = { name, url };
      additionalFiles.push(entry);
      remove.addEventListener('click', () => {
        additionalFiles.splice(additionalFiles.indexOf(entry), 1);
        row.remove();
      });
      extraLinks.append(row);
      name.focus();
    });
    const publishButton = document.createElement('button');
    const drivePattern = new RegExp('^https://drive[.]google[.]com/file/d/[A-Za-z0-9_-]+/view(?:[?][A-Za-z0-9._~%=&+-]+)?$');
    titleLabel.textContent = 'Google Drive file name';
    titleInput.maxLength = 160;
    titleLabel.append(titleInput);
    fileLegend.textContent = 'Select uploaded files for review';
    fileLabel.append(fileLegend, filePicker);
    driveLabel.textContent = 'Google Drive file link (for files over 50 MB)';
    driveInput.type = 'url';
    driveInput.maxLength = 2048;
    driveLabel.append(driveInput);
    publishButton.type = 'submit';
    publishButton.textContent = 'Publish files for review';
    publishForm.append(fileLabel, titleLabel, driveLabel, extraLinks, addLink, revisionLabel, publishButton);
    section.append(heading, activity, latest, publishForm, message, list, history);
    $('upload-zone').before(section);
    let request = 0;
    renderReviews = async project => {
      const current = ++request;
      const generation = authGeneration;
      const active = () => current === request && isCurrent(generation, project);
      section.hidden = !project;
      publishForm.hidden = !project || !admin || project.status !== 'active';
      publishForm.reset();
      resetDriveRows();
      const newItem = document.createElement('option');
      newItem.value = '';
      newItem.textContent = 'Publish as new';
      revision.replaceChildren(newItem);
      history.hidden = true;
      history.open = false;
      historyList.replaceChildren();
      activity.textContent = '';
      if (!project) showLatestUpload(null);
      uploadedFiles.length = 0;
      filePicker.replaceChildren();
      if (!publishForm.hidden) filePicker.textContent = 'Loading uploaded files…';
      list.replaceChildren();
      message.textContent = '';
      if (!project) return;
      if (!publishForm.hidden) {
        void (async () => {
          try {
            let offset = 0;
            while (active()) {
              const { data: files, error } = await client.storage.from(cfg.bucket)
                .list(`${project.id}/review`, { limit: 100, offset, sortBy: { column: 'name', order: 'asc' } });
              if (!active()) return;
              if (error) throw error;
              if (offset === 0) filePicker.replaceChildren();
              for (const file of files) {
                if (!file.id) continue;
                const choice = document.createElement('input');
                const label = document.createElement('label');
                choice.type = 'checkbox';
                const title = displayName(file.name);
                label.append(choice, ' ' + title);
                filePicker.append(label, document.createElement('br'));
                uploadedFiles.push({ choice, title, object_name: file.name });
              }
              if (files.length < 100) {
                if (!uploadedFiles.length) filePicker.textContent = 'Upload files to For review to select them here.';
                return;
              }
              offset += files.length;
            }
          } catch {
            if (active()) filePicker.textContent = 'Uploaded files could not be loaded. Refresh to try again.';
          }
        })();
      }
      try {
        const { data, error } = await client.from('portal_review_items')
          .select('id,title,object_name,drive_url,supersedes,portal_review_responses(decision,note,responder_email,responded_at)')
          .eq('project_id', project.id).order('published_at', { ascending: false });
        if (!active()) return;
        if (error) throw error;
        message.textContent = data.length ? '' : 'No files have been sent for review.';
        const superseded = new Set(data.map(item => item.supersedes).filter(Boolean));
        const counts = { awaiting: 0, changes: 0, approved: 0 };
        let latestResponse = null;
        for (const item of data) {
          const isPrevious = superseded.has(item.id);
          const responses = item.portal_review_responses;
          for (const response of responses) {
            if (!latestResponse || new Date(response.responded_at) > new Date(latestResponse.responded_at)) latestResponse = response;
          }
          if (!isPrevious) {
            if (responses.some(response => response.decision === 'changes_requested')) counts.changes++;
            else if (responses.some(response => response.decision === 'approved')) counts.approved++;
            else counts.awaiting++;
            if (!publishForm.hidden) {
              const option = document.createElement('option');
              option.value = item.id;
              option.textContent = item.title;
              revision.append(option);
            }
          }
          const row = document.createElement('li');
          const title = document.createElement('strong');
          title.textContent = item.title + (isPrevious ? ' (previous version)' : item.supersedes ? ' (revised)' : '');
          row.append(title);
          const open = document.createElement('button');
          open.type = 'button';
          open.textContent = item.drive_url ? 'Open in Google Drive' : 'Download file';
          open.addEventListener('click', async () => {
            if (!active()) return;
            if (item.drive_url) {
              if (/^https:\/\/drive[.]google[.]com\/file\/d\/[A-Za-z0-9_-]+\/view(?:[?][A-Za-z0-9._~%=&+-]+)?$/.test(item.drive_url)) {
                window.open(item.drive_url, '_blank', 'noopener,noreferrer');
              }
              return;
            }
            const { data: file, error: fileError } = await client.storage.from(cfg.bucket)
              .createSignedUrl(`${project.id}/review/${item.object_name}`, 60, { download: true });
            if (!active()) return;
            if (fileError) { status('The review file could not be downloaded.', true); return; }
            const link = document.createElement('a');
            link.href = file.signedUrl;
            link.rel = 'noopener noreferrer';
            link.click();
          });
          row.append(open);
          for (const response of responses) {
            const record = document.createElement('p');
            const decision = response.decision === 'approved' ? 'Approved' : 'Changes requested';
            record.textContent = `${response.responder_email} · ${decision} · ${new Date(response.responded_at).toLocaleString()}${response.note ? ' · ' + response.note : ''}`;
            row.append(record);
          }
          if (!admin && project.status === 'active' && !isPrevious && !responses.length) {
            const form = document.createElement('form');
            const label = document.createElement('label');
            const note = document.createElement('textarea');
            const approve = document.createElement('button');
            const changes = document.createElement('button');
            label.textContent = 'Change request note';
            note.maxLength = 4000;
            label.append(note);
            approve.type = changes.type = 'submit';
            approve.textContent = 'Approve';
            changes.textContent = 'Request changes';
            form.append(label, approve, changes);
            form.addEventListener('submit', async event => {
              event.preventDefault();
              if (!active() || mutation || !event.submitter) return;
              const feedback = event.submitter === changes ? note.value.trim() : null;
              if (feedback === '') { status('Add a note describing the changes you need.', true); note.focus(); return; }
              if (!window.confirm(`Record your decision for “${item.title}”?`)) return;
              mutation = true;
              approve.disabled = changes.disabled = true;
              try {
                const { error: responseError } = await client.from('portal_review_responses').insert({
                  review_id: item.id, decision: feedback ? 'changes_requested' : 'approved', note: feedback
                });
                if (responseError) throw responseError;
                const notified = await notifyStudioDecision(project, 'decision_review', item.id);
                if (active()) { status(notified ? 'Review response saved.' : 'Review response saved. The studio email could not be confirmed.'); void renderReviews(project); }
              } catch (responseError) {
                if (active()) fail(responseError, 'Your response could not be saved. Refresh to check for an existing response.');
              } finally {
                mutation = false;
                approve.disabled = changes.disabled = false;
              }
            });
            row.append(form);
          }
          (isPrevious ? historyList : list).append(row);
        }
        history.hidden = !superseded.size;
        activity.textContent = 'Awaiting review: ' + counts.awaiting + ' · Changes requested: ' + counts.changes + ' · Approved: ' + counts.approved +
          (latestResponse ? ' · Latest response: ' + new Date(latestResponse.responded_at).toLocaleString() : '') +
          (!admin && counts.awaiting ? ' · Next step: review the files awaiting your response.' : '');
      } catch (error) {
        if (active()) message.textContent = 'Review items could not be loaded. Refresh to try again.';
      }
    };
    publishForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (!admin || selected?.status !== 'active' || loading || mutation) return;
      const project = selected;
      const generation = authGeneration;
      const title = titleInput.value.trim();
      const driveUrl = driveInput.value.trim();
      const driveFiles = additionalFiles.map(({ name, url }) => ({ title: name.value.trim(), drive_url: url.value.trim() }));
      if (title || driveUrl) driveFiles.unshift({ title, drive_url: driveUrl });
      if (driveFiles.some(file => !file.title || !drivePattern.test(file.drive_url))) {
        status('Enter a file name and a valid Google Drive file link for each Drive file.', true);
        return;
      }
      const items = [
        ...uploadedFiles.filter(file => file.choice.checked).map(file => ({
          project_id: project.id, title: file.title, object_name: file.object_name, drive_url: null
        })),
        ...driveFiles.map(file => ({ ...file, project_id: project.id, object_name: null }))
      ];
      if (!items.length || items.length > 20) {
        status('Select or add between 1 and 20 files for this review email.', true);
        return;
      }
      if (revision.value) {
        if (items.length !== 1) { status('Select one file when publishing a revised version.', true); return; }
        items[0].supersedes = revision.value;
      }
      if (!window.confirm('Publish these review items and email the project members?')) return;
      mutation = true;
      busy(publishButton, true, 'Publishing…');
      try {
        const { data, error } = await client.from('portal_review_items').insert(items).select('id');
        if (error) throw error;
        const notification = await notifyPublished(project, 'review', data.map(item => item.id));
        if (isCurrent(generation, project)) {
          status(notification);
          void renderReviews(project);
          refreshNotifications();
        }
      } catch (error) {
        if (isCurrent(generation, project)) fail(error, 'The review item could not be published.');
      } finally {
        mutation = false;
        busy(publishButton, false, 'Publish files for review');
      }
    });
    void renderReviews(null);
  }
  function setupInvoiceReview() {
    const element = (tag, text) => {
      const node = document.createElement(tag);
      if (text) node.textContent = text;
      return node;
    };
    const section = element('section');
    const heading = element('h3', 'Invoice approval');
    const form = element('form');
    const kind = element('select');
    for (const field of paymentFields) {
      const option = element('option', field === 'deposit' ? 'Deposit' : 'Final balance');
      option.value = field;
      kind.append(option);
    }
    const pdf = element('select');
    const stripe = element('input');
    stripe.type = 'url';
    stripe.required = true;
    stripe.maxLength = 2048;
    const label = (text, input) => {
      const wrapper = element('label', text);
      wrapper.append(input);
      return wrapper;
    };
    const publish = element('button', 'Publish invoice for approval');
    publish.type = 'submit';
    const checkEmail = element('button', 'Check Zoho connection');
    checkEmail.type = 'button';
    checkEmail.addEventListener('click', async () => {
      if (!admin || !selected || mutation) return;
      const project = selected;
      const generation = authGeneration;
      busy(checkEmail, true, 'Checking…');
      try {
        const { error, data } = await client.functions.invoke('portal-notify', { body: { kind: 'verify' } });
        if (isCurrent(generation, project)) status(!error && data?.connected ? 'Zoho connection verified. No email was sent.' : 'Could not verify the Zoho connection.', !!error || !data?.connected);
      } catch {
        if (isCurrent(generation, project)) status('Could not verify the Zoho connection.', true);
      } finally { busy(checkEmail, false, 'Check Zoho connection'); }
    });
    form.append(label('Invoice type', kind), label('Invoice PDF uploaded to For review', pdf),
      label('Stripe invoice link (visible after approval)', stripe), publish);
    const rows = element('div');
    const notice = element('p');
    const troubleshooting = element('details');
    troubleshooting.append(element('summary', 'Email troubleshooting'), checkEmail);
    const history = element('details');
    const historyStatus = element('p');
    const historyRows = element('ul');
    history.append(element('summary', 'Notification history'), historyStatus, historyRows);
    let historyRequest = 0;
    async function loadNotificationHistory(project) {
      if (!admin || !project || !history.open) return;
      const request = ++historyRequest;
      const generation = authGeneration;
      const active = () => request === historyRequest && isCurrent(generation, project);
      historyStatus.textContent = 'Loading notification history…';
      historyRows.replaceChildren();
      try {
        const { data, error } = await client.rpc('portal_notification_history', { project: project.id });
        if (!active()) return;
        if (error || !Array.isArray(data)) throw error || Error('Invalid notification history');
        historyStatus.textContent = data.length ? 'Accepted means Zoho accepted the email for sending.' : 'No tracked notifications for this project yet.';
        const labels = { sending: 'Sending', accepted: 'Accepted by Zoho', failed: 'Failed', unknown: 'Outcome unknown' };
        for (const delivery of data) {
          const row = element('li');
          row.append(element('span', delivery.recipient + ' · ' + (delivery.kind === 'invoice' ? 'Invoice approval' : 'File review') +
            ' · ' + labels[delivery.state] + ' · ' + new Date(delivery.updated_at).toLocaleString() + ' · Attempts: ' + delivery.attempts));
          if (delivery.state === 'failed' && project.status === 'active') {
            const retry = element('button', 'Retry email');
            retry.type = 'button';
            retry.addEventListener('click', async () => {
              if (!active() || mutation || !window.confirm('Retry this notification to ' + delivery.recipient + '?')) return;
              mutation = true;
              busy(retry, true, 'Retrying…');
              try {
                const { error, data } = await client.functions.invoke('portal-notify', { body: { kind: 'retry', deliveryId: delivery.id } });
                if (active()) status(data?.sent === 1 && !error ? 'Zoho accepted the retried email.' : 'The retry did not confirm a send. Check notification history.', !!error || data?.sent !== 1);
              } catch { if (active()) status('The retry could not be confirmed. Check notification history.', true); }
              finally {
                mutation = false;
                busy(retry, false, 'Retry email');
                if (active()) void loadNotificationHistory(project);
              }
            });
            row.append(retry);
          }
          historyRows.append(row);
        }
      } catch { if (active()) historyStatus.textContent = 'Could not load notification history.'; }
    }
    const refreshHistory = element('button', 'Refresh notification history');
    refreshHistory.type = 'button';
    refreshHistory.addEventListener('click', () => void loadNotificationHistory(selected));
    history.append(refreshHistory);
    history.addEventListener('toggle', () => void loadNotificationHistory(selected));
    refreshNotifications = () => void loadNotificationHistory(selected);
    section.append(heading, form, notice, rows, history, troubleshooting);
    $('upload-zone').before(section);
    let request = 0;
    renderInvoiceReview = async project => {
      const current = ++request;
      const generation = authGeneration;
      const active = () => request === current && isCurrent(generation, project);
      form.hidden = !admin || project?.status !== 'active';
      history.hidden = !admin || !project;
      history.open = false;
      historyRequest++;
      historyRows.replaceChildren();
      historyStatus.textContent = '';
      troubleshooting.hidden = !admin || !project;
      troubleshooting.open = false;
      section.hidden = !project;
      rows.replaceChildren();
      notice.textContent = '';
      form.reset();
      const placeholder = element('option', 'Choose an invoice PDF');
      placeholder.value = '';
      pdf.replaceChildren(placeholder);
      if (!project) return;
      if (!form.hidden) void (async () => {
        try {
          for (let offset = 0; active(); offset += 100) {
            const { data, error } = await client.storage.from(cfg.bucket).list(project.id + '/review', { limit: 100, offset });
            if (!active()) return;
            if (error) throw error;
            for (const file of data) {
              if (!file.id || !file.name.toLowerCase().endsWith('.pdf')) continue;
              const option = element('option', displayName(file.name));
              option.value = file.name;
              pdf.append(option);
            }
            if (data.length < 100) return;
          }
        } catch { if (active()) status('Invoice PDFs could not be loaded.', true); }
      })();
      try {
        const { data, error } = await client.rpc('portal_invoice_reviews', { project: project.id });
        if (!active()) return;
        if (error || !Array.isArray(data)) throw error || Error('Invalid invoice response');
        notice.textContent = data.length ? '' : 'No invoices have been published for approval.';
        for (const invoice of data) {
          const row = element('article');
          const name = invoice.kind === 'deposit' ? 'Deposit invoice' : 'Final balance invoice';
          const result = invoice.decision === 'approved' ? 'Approved' : invoice.decision === 'changes_requested' ? 'Changes requested' : 'Awaiting approval';
          row.append(element('h4', name), element('p', result));
          if (invoice.decided_at) row.append(element('p', invoice.responder_email + ' · ' + new Date(invoice.decided_at).toLocaleString()));
          if (invoice.note) row.append(element('p', invoice.note));
          const preview = element('button', 'View invoice PDF');
          preview.type = 'button';
          preview.addEventListener('click', async () => {
            if (!active()) return;
            try {
              const { data: signed, error: downloadError } = await client.storage.from(cfg.bucket)
                .createSignedUrl(project.id + '/review/' + invoice.preview_name, 60, { download: displayName(invoice.preview_name) });
              if (!active()) return;
              if (downloadError) throw downloadError;
              const link = element('a');
              link.href = signed.signedUrl;
              link.rel = 'noopener noreferrer';
              link.click();
            } catch { if (active()) status('The invoice PDF could not be opened.', true); }
          });
          row.append(preview);
          if (!admin && invoice.decision === 'approved' && isInvoice(invoice.payment_url)) {
            const pay = element('a', 'Pay approved invoice in Stripe');
            pay.href = invoice.payment_url;
            pay.target = '_blank';
            pay.rel = 'noopener noreferrer';
            row.append(pay);
          }
          if (!admin && project.status === 'active' && !invoice.decision) {
            const responseForm = element('form');
            const note = element('textarea');
            note.maxLength = 4000;
            const approve = element('button', 'Approve invoice');
            const changes = element('button', 'Request changes');
            approve.type = changes.type = 'submit';
            responseForm.append(label('Note for requested changes', note), approve, changes);
            responseForm.addEventListener('submit', async event => {
              event.preventDefault();
              if (!active() || mutation || !event.submitter) return;
              const feedback = event.submitter === changes ? note.value.trim() : null;
              if (feedback === '') { status('Add a note describing the changes.', true); note.focus(); return; }
              if (!window.confirm('Record this decision for the current invoice?')) return;
              mutation = true;
              approve.disabled = changes.disabled = true;
              try {
                const { error: decisionError } = await client.rpc('portal_decide_invoice_review', {
                  invoice: invoice.id, response: feedback ? 'changes_requested' : 'approved', feedback
                });
                if (decisionError) throw decisionError;
                const notified = await notifyStudioDecision(project, 'decision_invoice', invoice.id);
                if (active()) { status(notified ? 'Invoice decision saved.' : 'Invoice decision saved. The studio email could not be confirmed.'); void renderInvoiceReview(project); }
              } catch (decisionError) {
                if (active()) fail(decisionError, 'The decision could not be saved. Refresh to check for an updated invoice.');
              } finally { mutation = false; approve.disabled = changes.disabled = false; }
            });
            row.append(responseForm);
          }
          rows.append(row);
        }
      } catch { if (active()) notice.textContent = 'Invoice approvals could not load. Refresh to try again.'; }
    };
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!admin || selected?.status !== 'active' || mutation || loading) return;
      const project = selected;
      const generation = authGeneration;
      const url = stripe.value.trim();
      if (!pdf.value || !isInvoice(url)) { status('Choose a PDF and enter a hosted Stripe invoice link.', true); return; }
      if (!window.confirm('Publish this invoice for approval and email the project members?')) return;
      mutation = true;
      busy(publish, true, 'Publishing…');
      try {
        const { data, error } = await client.rpc('portal_publish_invoice_review', { project: project.id, invoice_kind: kind.value, pdf_name: pdf.value, stripe_url: url });
        if (error) throw error;
        const notification = await notifyPublished(project, 'invoice', [data]);
        if (isCurrent(generation, project)) { status(notification); void renderInvoiceReview(project); }
      } catch (error) {
        if (isCurrent(generation, project)) fail(error, 'The invoice could not be published for approval.');
      } finally { mutation = false; busy(publish, false, 'Publish invoice for approval'); }
    });
    void renderInvoiceReview(null);
  }
  async function init() {
    if (!cfg || !window.supabase) { status('The client area could not load. Please refresh, or email Nicolette for help.', true); $('send-link').disabled = true; return; }
    client = window.supabase.createClient(cfg.url, cfg.publishableKey, { auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    setupDriveLinks();
    setupAdditionalInvite();
    setupReviews();
    const fileInput = $('project-files');
    const uploadNotes = document.createElement('div');
    fileInput.after(uploadNotes);
    resetUploadNotes = () => {
      uploadNoteFields = [];
      uploadNotes.replaceChildren();
    };
    fileInput.addEventListener('change', () => {
      resetUploadNotes();
      if (!user || admin) return;
      for (const file of fileInput.files) {
        const label = document.createElement('label');
        const note = document.createElement('textarea');
        label.textContent = 'Note for Nicolette (optional) — ' + file.name;
        note.maxLength = 1000;
        note.rows = 2;
        label.append(note);
        uploadNotes.append(label);
        uploadNoteFields.push(note);
      }
    });
    setupInvoiceReview();
    // Auth callbacks schedule work after the library finishes updating the session.
    client.auth.onAuthStateChange((event, session) => { if (['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) setTimeout(() => signedIn(session, event), 0); });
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
    for (const field of paymentFields) {
      $(field + '-checkout').addEventListener('click', () => {
        const project = selected;
        if (!user || admin || project?.status !== 'active' || !isInvoice(project[field + '_invoice_url'])) return;
        window.NSPortalCheckout?.open(field, checkoutRequest(project, { field }));
      });
    }
    $('direct-payment-form').addEventListener('submit', async event => {
      event.preventDefault();
      const project = selected;
      const generation = authGeneration;
      const form = $('direct-payment-form');
      if (!user || admin || project?.status !== 'active' || form.hidden || !form.reportValidity()) return;
      const amount = Math.round($('direct-payment-amount').valueAsNumber * 100);
      if (!Number.isSafeInteger(amount) || amount < 50 || amount > 1_000_000) return;
      const payment = `${project.id}:${amount}`;
      if (!directAttempts.has(payment)) directAttempts.set(payment, crypto.randomUUID());
      const attemptId = directAttempts.get(payment);
      await window.NSPortalCheckout?.open('direct', checkoutRequest(project, { field: 'direct', amount, attemptId }), {
        amount,
        onPaid() {
          if (isCurrent(generation, project) && directAttempts.get(payment) === attemptId) {
            directAttempts.delete(payment);
            form.reset();
          }
        },
      });
    });
    $('payment-form').addEventListener('submit', async event => {
      event.preventDefault();
      if (!admin || !selected || loading || mutation) return;
      const project = selected; const generation = authGeneration;
      const links = Object.fromEntries(paymentFields.map(field => [field + '_invoice_url', $(field + '-invoice-url').value.trim() || null]));
      if (Object.values(links).some(value => value && !isInvoice(value))) {
        status('Paste the hosted invoice link copied from Stripe, or leave the field blank.', true); return;
      }
      if (links.deposit_invoice_url && links.deposit_invoice_url === links.balance_invoice_url) {
        status('Use a different Stripe invoice for the deposit and final balance, or leave one field blank.', true); return;
      }
      if (Object.keys(links).every(key => (project[key] ?? null) === links[key])) return;
      if (project.status === 'active' && !window.confirm('Save these invoice settings for this client project? Saving does not send an email.')) return;
      const button = $('save-invoices');
      mutation = true; busy(button, true, 'Saving…');
      for (const field of paymentFields) $(field + '-invoice-url').disabled = true;
      try {
        const { data, error } = await client.from('portal_projects').update(links).eq('id', project.id).select(projectColumns).single();
        if (error) throw error;
        if (!isCurrent(generation, project)) return;
        projects = projects.map(item => item.id === project.id ? data : item); selected = data;
        renderPayments(data); status('Invoice links saved.');
      } catch (error) { if (isCurrent(generation, project)) fail(error, 'Invoice links could not be saved. Please try again.'); }
      finally {
        mutation = false; busy(button, false, 'Save invoice links');
        for (const field of paymentFields) $(field + '-invoice-url').disabled = false;
      }
    });
    $('upload-form').addEventListener('submit', async event => {
      event.preventDefault(); const files = [...$('project-files').files]; const project = selected;
      if (!user || !project || project.status !== 'active' || loading || mutation || !files.length) return;
      if (files.some(file => file.size <= 0 || file.size > cfg.maxBytes || !allowed.test(file.name))) { status('Please choose supported files between 1 byte and 50 MB each.', true); return; }
      const folder = admin ? $('upload-destination').value : 'uploads'; const button = $('upload-files'); const generation = authGeneration;
      const clientUpload = !admin;
      const uploadedIds = [];
      const notes = clientUpload ? uploadNoteFields.map(field => field.value.trim()) : [];
      mutation = true; busy(button, true, 'Uploading…'); let completed = 0;
      $('project-files').disabled = true; $('upload-destination').disabled = true;
      try {
        for (const file of files) {
          if (!user || generation !== authGeneration) throw Error('Signed out');
          status(`Uploading ${completed + 1} of ${files.length}: ${file.name}`);
          const path = `${project.id}/${folder}/${crypto.randomUUID()}--${cleanName(file.name)}`;
          const note = notes[completed];
          const { data, error } = await client.storage.from(cfg.bucket).upload(path, file, {
            upsert: false, cacheControl: '0', contentType: file.type || 'application/octet-stream',
            ...(note ? { metadata: { upload_note: note } } : {})
          });
          if (error) throw error;
          if (clientUpload && data?.id) uploadedIds.push(data.id);
          completed++;
        }
        if (!isCurrent(generation, project)) return;
        $('upload-form').reset(); resetUploadNotes();
        try { await loadFiles(); }
        catch (error) { if (isCurrent(generation, project)) fail(error, 'Your files were uploaded, but the list could not refresh. Use “Refresh files” to see them.'); return; }
        if (folder === 'review' && isCurrent(generation, project)) {
          void renderReviews(project);
          void renderInvoiceReview(project);
        }
        if (isCurrent(generation, project)) status(`${completed} file${completed === 1 ? '' : 's'} uploaded successfully.`);
      } catch (error) {
        if (!isCurrent(generation, project)) return;
        if (completed) { $('project-files').value = ''; resetUploadNotes(); }
        fail(error, `${completed} of ${files.length} files uploaded. Refresh the file list, then choose only the files that are missing.`);
      }
      finally {
        if (clientUpload && uploadedIds.length && isCurrent(generation, project)) {
          try {
            for (let offset = 0; offset < uploadedIds.length; offset += 100) {
              const { data, error } = await client.functions.invoke('portal-notify', {
                body: { projectId: project.id, kind: 'client_upload', items: uploadedIds.slice(offset, offset + 100) }
              });
              if (error || (!data?.sent && !data?.alreadyClaimed)) throw error || Error('Upload notification not sent');
            }
          } catch {
            if (isCurrent(generation, project) && completed === files.length) status('Files uploaded. The studio email could not be confirmed.');
          }
        }
        mutation = false; busy(button, false, 'Upload files');
        $('project-files').disabled = false; $('upload-destination').disabled = !admin;
      }
    });
    $('project-form').addEventListener('submit', async event => {
      event.preventDefault(); if (!admin || loading || mutation) return; const button = $('create-project'); busy(button, true, 'Creating…');
      try {
        const result = await client.from('portal_projects').insert({ title: $('new-project-title').value.trim(), client_name: $('new-client-name').value.trim(), client_email: $('new-client-email').value.trim().toLowerCase() }).select().single();
        if (result.error) throw result.error;
        $('project-form').reset(); await loadProjects(); await openProject(result.data); status('Project created. Use “Send client invitation” when you are ready to email the client.');
      } catch (error) { fail(error, 'The project could not be created. Check the fields and try again.'); }
      finally { busy(button, false, 'Create private project'); }
    });
    $('invite-client').addEventListener('click', async () => {
      if (!admin || selected?.status !== 'active' || loading || mutation || $('invite-client').disabled || !window.confirm(`Send a private sign-in invitation to ${selected.client_email}?`)) return;
      const button = $('invite-client'); busy(button, true, 'Sending…');
      try { const project = selected; await invite(project); if (selected?.id === project.id) renderAdditionalInvite(project); status('Client invitation sent.'); }
      catch (error) { fail(error, 'The invitation could not be sent. The project is saved; check the email sender settings before trying again.'); }
      finally { busy(button, false, 'Send client invitation'); }
    });
    $('archive-project').addEventListener('click', async () => {
      if (!admin || !selected || loading || mutation) return;
      const project = selected; const generation = authGeneration; const active = project.status === 'active';
      if (!window.confirm(active ? 'Archive this project? The client will lose access; files will be retained.' : 'Reopen this project and restore client access?')) return;
      const button = $('archive-project');
      mutation = true; busy(button, true);
      let updated;
      try {
        const { data, error } = await client.from('portal_projects').update({ status: active ? 'archived' : 'active' }).eq('id', project.id).select(projectColumns).single();
        if (error) throw error;
        updated = data;
      } catch (error) { if (isCurrent(generation, project)) fail(error, 'The project could not be updated.'); }
      finally { mutation = false; busy(button, false); }
      if (!updated || !isCurrent(generation, project)) return;
      projects = projects.map(item => item.id === project.id ? updated : item);
      await openProject(updated);
      if (isCurrent(generation, updated)) status(active ? 'Project archived. Client access is closed.' : 'Project reopened.');
    });
  }
  init().catch(() => status('The client area could not start. Please refresh or email Nicolette.', true));
})();
