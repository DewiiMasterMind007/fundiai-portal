

// ===== FundiAI Portal — Apps Script API =====

function getProps() {
  return PropertiesService.getScriptProperties();
}

function supabaseHeaders() {
  const key = getProps().getProperty('SUPABASE_SERVICE_ROLE_KEY');
  return {
    'apikey': key,
    'Authorization': 'Bearer ' + key,
    'Content-Type': 'application/json'
  };
}

function supabaseUrl() {
  return getProps().getProperty('SUPABASE_URL');
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---------- GET requests ----------

function doGet(e) {
  const action = e.parameter.action;
  try {
    if (action === 'folders') return jsonResponse(getFolders(e.parameter.folderId));
    if (action === 'image') return serveImage(e.parameter.fileId);
    if (action === 'files') return jsonResponse(getFiles(e.parameter.folderId));
    if (action === 'schedule') return jsonResponse(getSchedule(e.parameter.sheetId, e.parameter.tab));
    if (action === 'approve') return jsonResponse(approvePost(e.parameter.sheetId, e.parameter.tab, e.parameter.row));
    return jsonResponse({ error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse({ error: err.toString() });
  }
}

function serveImage(fileId) {
  try {
    const file = DriveApp.getFileById(fileId);
    const blob = file.getBlob();
    const base64 = Utilities.base64Encode(blob.getBytes());
    return jsonResponse({
      success: true,
      base64: base64,
      mimeType: blob.getContentType(),
      fileName: file.getName()
    });
  } catch (err) {
    return jsonResponse({ success: false, error: err.toString() });
  }
}

function getFolders(folderId) {
  const parent = DriveApp.getFolderById(folderId);
  const folders = parent.getFolders();
  const result = [];
  while (folders.hasNext()) {
    const f = folders.next();
    result.push({ id: f.getId(), name: f.getName() });
  }
  result.sort((a, b) => a.name.localeCompare(b.name));
  return { folders: result };
}

function getFiles(folderId) {
  const folder = DriveApp.getFolderById(folderId);
  const files = folder.getFiles();
  const result = [];
  while (files.hasNext()) {
    const f = files.next();
    result.push({
      id: f.getId(),
      name: f.getName(),
      thumbnailUrl: 'https://drive.google.com/thumbnail?id=' + f.getId() + '&sz=w400',
      viewUrl: 'https://drive.google.com/uc?export=view&id=' + f.getId(),
      sizeKB: Math.round(f.getSize() / 1024)
    });
  }
  return { files: result };
}

function getSchedule(sheetId, tab) {
  const sheet = SpreadsheetApp.openById(sheetId).getSheetByName(tab);
  if (!sheet) return { posts: [], error: 'Tab not found: ' + tab };
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return { posts: [] };
  const headers = data[0];
  const posts = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row[0]) continue;
    const post = {};
    headers.forEach((h, idx) => { post[h] = row[idx]; });
    if (post.status === 'deleted') continue;
    post.rowNumber = i + 1;
    if (post.date instanceof Date) {
      post.date = Utilities.formatDate(post.date, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    }
    if (post.time instanceof Date) {
      post.time = Utilities.formatDate(post.time, Session.getScriptTimeZone(), 'h:mm a');
    }
    posts.push(post);
  }
  return { posts: posts };
}

function createPost(sheetId, tab, fields) {
  const sheet = SpreadsheetApp.openById(sheetId).getSheetByName(tab);
  if (!sheet) return { success: false, error: 'Tab not found: ' + tab };
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const newRow = headers.map(h => fields[h] !== undefined ? fields[h] : '');
  sheet.appendRow(newRow);
  return { success: true, rowNumber: sheet.getLastRow() };
}

function updatePost(sheetId, tab, rowNumber, fields) {
  const sheet = SpreadsheetApp.openById(sheetId).getSheetByName(tab);
  if (!sheet) return { success: false, error: 'Tab not found: ' + tab };
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  Object.keys(fields).forEach(key => {
    const colIdx = headers.indexOf(key);
    if (colIdx > -1) {
      sheet.getRange(parseInt(rowNumber), colIdx + 1).setValue(fields[key]);
    }
  });
  return { success: true };
}

function deletePost(sheetId, tab, rowNumber) {
  return updatePost(sheetId, tab, rowNumber, { status: 'deleted' });
}

function approvePost(sheetId, tab, rowNumber) {
  const sheet = SpreadsheetApp.openById(sheetId).getSheetByName(tab);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const statusCol = headers.indexOf('status') + 1;
  if (statusCol > 0) {
    sheet.getRange(parseInt(rowNumber), statusCol).setValue('approved');
  }
  return { success: true };
}


// ---------- Client notification on completed ticket ----------

function sendTicketCompletedEmail(clientEmail, requestSummary) {
  const portalUrl = 'https://workspace.fundiai.co.za/notifications';
  const html = '<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif; max-width:500px; margin:0 auto; padding:24px;">' +
    '<h2 style="color:#1D2733;">Your request is ready for review</h2>' +
    '<p style="color:#344054; background:#F7F8FA; border-left:3px solid #29ABE2; padding:12px 16px; border-radius:8px;">' + requestSummary + '</p>' +
    '<p style="color:#667085;">Please log in to approve it or let us know if changes are still needed.</p>' +
    '<a href="' + portalUrl + '" style="display:inline-block; background:#29ABE2; color:#fff; padding:10px 24px; border-radius:20px; text-decoration:none; margin-top:12px;">Review Now</a>' +
    '</div>';
  MailApp.sendEmail({ to: clientEmail, subject: 'FundiAI — Your request is ready for review', htmlBody: html });
  return { success: true };
}

// ---------- POST requests (tickets + learning updates) ----------

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const type = body.type || 'ticket';

    if (type === 'learn') return handleLearnUpdate(body);
    if (type === 'provision_client') return jsonResponse(provisionClient(body.business_name));
    if (type === 'ticket_completed_email') return jsonResponse(sendTicketCompletedEmail(body.client_email, body.request_summary));
    if (type === 'create_post') return jsonResponse(createPost(body.sheet_id, body.tab, body.fields));
if (type === 'update_post') return jsonResponse(updatePost(body.sheet_id, body.tab, body.row_number, body.fields));
if (type === 'delete_post') return jsonResponse(deletePost(body.sheet_id, body.tab, body.row_number));

    // ticket logic
    const clientEmail = body.client_email;
    const bot = body.bot;
    const summary = body.summary;

    if (!clientEmail || !bot || !summary) {
      return jsonResponse({ error: 'Missing client_email, bot, or summary' });
    }

    const ticketRes = UrlFetchApp.fetch(supabaseUrl() + '/rest/v1/tickets', {
      method: 'post',
      headers: supabaseHeaders(),
      payload: JSON.stringify({ client_email: clientEmail, bot: bot, request_summary: summary }),
      muteHttpExceptions: true
    });

    const teamEmail = getProps().getProperty('TEAM_EMAIL');
    MailApp.sendEmail({
      to: teamEmail,
      subject: 'New FundiAI Ticket — ' + bot + ' — ' + clientEmail,
      body: 'Client: ' + clientEmail + '\nBot: ' + bot + '\n\nRequest:\n' + summary
    });

    return jsonResponse({ success: true, supabaseStatus: ticketRes.getResponseCode() });
  } catch (err) {
    return jsonResponse({ error: err.toString() });
  }
}

function handleLearnUpdate(body) {
  const clientEmail = body.client_email;
  const bot = body.bot;
  const docUrl = body.doc_url;
  const additionText = body.addition_text;

  const match = docUrl.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  if (!match) return jsonResponse({ error: 'Invalid fundi.file URL' });
  const docId = match[1];

  const doc = DocumentApp.openById(docId);
  const body_ = doc.getBody();
  body_.appendParagraph('');
  const header = body_.appendParagraph('--- Learned (' + bot + ', ' + new Date().toDateString() + ') ---');
  header.setBold(true);
  body_.appendParagraph(additionText);
  doc.saveAndClose();

  UrlFetchApp.fetch(supabaseUrl() + '/rest/v1/fundi_file_learnings', {
    method: 'post',
    headers: supabaseHeaders(),
    payload: JSON.stringify({ client_email: clientEmail, bot: bot, addition_text: additionText }),
    muteHttpExceptions: true
  });

  return jsonResponse({ success: true });
}

// ---------- Create a new client, Google folder, Sheet & Doc ----------
function provisionClient(businessName) {
  const props = getProps();
  const rootFolderId = props.getProperty('CLIENTS_ROOT_FOLDER_ID');
  const parent = rootFolderId ? DriveApp.getFolderById(rootFolderId) : DriveApp.getRootFolder();

  const clientFolder = parent.createFolder(businessName);
  const subfolderNames = [
    '00_Content Review', '01_Content Queue', '02_Blog Drafts',
    '03_Social_Media_Captions', '04_Product_Images',
    '05_Report_Dashboards', '06_Processed_Posts'
  ];
  subfolderNames.forEach(name => clientFolder.createFolder(name));

  const doc = DocumentApp.create(businessName + ' — Fundi File');
  const body = doc.getBody();
  body.appendParagraph(businessName + ' FundiFile v1.0').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendParagraph('Company Overview').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph('Business Name: ' + businessName);
  body.appendParagraph('Industry: ');
  body.appendParagraph('Country: ');
  body.appendParagraph('What We Do: ');
  body.appendParagraph('Brand Personality: ').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph('Voice Rules: ').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph('Key Facts to Know: ').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph('Contacts: ').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  doc.saveAndClose();

  DriveApp.getFileById(doc.getId()).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const ss = SpreadsheetApp.create(businessName + ' Schedule');
  const scheduleHeaders = ['date','title','caption','status','image_url','time','notified_new','reminder_96h_sent','reminder_72h_sent','auto_approved'];

  const firstSheet = ss.getSheets()[0];
  firstSheet.setName('facebook');
  firstSheet.getRange(1, 1, 1, scheduleHeaders.length).setValues([scheduleHeaders]);

  ['instagram', 'blog'].forEach(tabName => {
    const sheet = ss.insertSheet(tabName);
    sheet.getRange(1, 1, 1, scheduleHeaders.length).setValues([scheduleHeaders]);
  });

  return {
    success: true,
    driveFolderId: clientFolder.getId(),
    driveFolderUrl: clientFolder.getUrl(),
    fundiFileUrl: 'https://docs.google.com/document/d/' + doc.getId() + '/edit',
    scheduleSheetId: ss.getId(),
    scheduleSheetUrl: ss.getUrl()
  };
}


// ---------- Scheduled automation: reminders & auto-approval ----------

function dailyScheduleAutomationCheck() {
  const clients = getAllClientsForAutomation();
  const tabs = ['facebook', 'instagram', 'blog'];

  clients.forEach(client => {
    if (!client.schedule_sheet_id) return;
    const ss = SpreadsheetApp.openById(client.schedule_sheet_id);

    const digest = { newContent: [], reminder96: [], reminder72: [], autoApproved: [] };

    tabs.forEach(tabName => {
      const sheet = ss.getSheetByName(tabName);
      if (!sheet) return;
      processScheduleTab(sheet, client, tabName, digest);
    });

    sendDigestIfNeeded(client, digest);
  });
}

function getAllClientsForAutomation() {
  const url = supabaseUrl() + '/rest/v1/clients?select=email,business_name,bot_assigned,schedule_sheet_id';
  const res = UrlFetchApp.fetch(url, { headers: supabaseHeaders(), muteHttpExceptions: true });
  return JSON.parse(res.getContentText());
}

function processScheduleTab(sheet, client, tabName, digest) {
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return;
  const headers = data[0];
  const col = {};
  headers.forEach((h, idx) => { col[h] = idx; });

  const requiredCols = ['notified_new', 'reminder_96h_sent', 'reminder_72h_sent', 'auto_approved'];
  requiredCols.forEach(c => {
    if (col[c] === undefined) {
      sheet.getRange(1, headers.length + 1).setValue(c);
      col[c] = headers.length;
      headers.push(c);
    }
  });

  const now = new Date();

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row[col['date']]) continue;
    const rowNum = i + 1;

    const postDateTime = combineDateAndTime(row[col['date']], col['time'] !== undefined ? row[col['time']] : null);
    if (!postDateTime) continue;

    const hoursUntilPost = (postDateTime.getTime() - now.getTime()) / (1000 * 60 * 60);
    const notifiedNew = row[col['notified_new']] === true;
    const reminder96Sent = row[col['reminder_96h_sent']] === true;
    const reminder72Sent = row[col['reminder_72h_sent']] === true;
    const autoApproved = row[col['auto_approved']] === true;
    const currentStatus = col['status'] !== undefined ? row[col['status']] : '';
    const postTitle = col['title'] !== undefined && row[col['title']] ? row[col['title']] : (tabName + ' post');
    const item = { platform: tabName, title: postTitle, date: postDateTime.toDateString() };

    // Only treat as "New" if there's still genuinely meaningful lead time.
    // If we're seeing this row for the first time but it's already close to
    // its post date, skip straight to the real urgency bucket below instead
    // of misleadingly calling it "new" when it's already due soon.
    if (!notifiedNew) {
      sheet.getRange(rowNum, col['notified_new'] + 1).setValue(true);
      if (hoursUntilPost > 96) {
        digest.newContent.push(item);
        continue;
      }
    }

    const responded = checkResponseExists(client.schedule_sheet_id, tabName, rowNum) || currentStatus === 'approved';
    if (responded) continue;

    if (hoursUntilPost <= 96 && hoursUntilPost > 72 && !reminder96Sent) {
      digest.reminder96.push(item);
      sheet.getRange(rowNum, col['reminder_96h_sent'] + 1).setValue(true);
    } else if (hoursUntilPost <= 72 && hoursUntilPost > 48 && !reminder72Sent) {
      digest.reminder72.push(item);
      sheet.getRange(rowNum, col['reminder_72h_sent'] + 1).setValue(true);
    } else if (hoursUntilPost <= 48 && !autoApproved) {
      if (col['status'] !== undefined) sheet.getRange(rowNum, col['status'] + 1).setValue('approved');
      sheet.getRange(rowNum, col['auto_approved'] + 1).setValue(true);
      digest.autoApproved.push(item);
    }
  }
}

function sendDigestIfNeeded(client, digest) {
  const total = digest.newContent.length + digest.reminder96.length + digest.reminder72.length + digest.autoApproved.length;
  if (total === 0) return;

  const portalUrl = 'https://workspace.fundiai.co.za/schedule';
  const logoUrl = 'https://workspace.fundiai.co.za/FundiAI_Long_White.png'; // <-- fill this in

  let html = '<div style="background:#F1F2F4; padding:32px 16px; font-family:-apple-system,Segoe UI,Roboto,sans-serif;">';
  html += '<div style="max-width:600px; margin:0 auto; background:#ffffff; border-radius:16px; overflow:hidden;">';

  html += '<div style="background:#1D2733; padding:20px 28px;">';
  html += '<table width="100%" cellpadding="0" cellspacing="0"><tr>';
  html += '<td><img src="' + logoUrl + '" height="26" alt="FundiAI" style="display:block;"></td>';
  html += '<td align="right">';
  if (digest.newContent.length) html += countPill(digest.newContent.length, 'New');
  if (digest.reminder96.length) html += countPill(digest.reminder96.length, '48h');
  if (digest.reminder72.length) html += countPill(digest.reminder72.length, '24h');
  if (digest.autoApproved.length) html += countPill(digest.autoApproved.length, 'Auto');
  html += '</td></tr></table></div>';

  const poppieImageUrl = 'https://workspace.fundiai.co.za/Poppie_Notification.png'; // <-- fill this in

html += '<div style="padding:28px;">';
html += '<table cellpadding="0" cellspacing="0" style="margin-bottom:26px;"><tr>';
html += '<td style="width:100px; vertical-align:bottom;"><img src="' + poppieImageUrl + '" width="92" alt="Poppie" style="display:block;"></td>';
html += '<td style="vertical-align:middle; padding-left:14px;">';
html += '<div style="background:#29ABE2; border-radius:18px; padding:14px 18px; display:inline-block;">';
html += '<div style="margin:0 0 4px 0; font-size:17px; font-weight:700; color:#ffffff;">Hi ' + escapeHtml(client.business_name) + ',</div>';
html += '<div style="margin:0; color:#E8F6FD; font-size:13px;">Here\'s what needs your attention on your content schedule today.</div>';
html += '</div></td>';
html += '</tr></table>';

  html += buildDigestSection('New Content Ready for Review', digest.newContent, '#29ABE2');
  html += buildDigestSection('Reminder — 48 Hours Left to Review', digest.reminder96, '#F5A623');
  html += buildDigestSection('Final Reminder — 24 Hours Left', digest.reminder72, '#E8590C');
  html += buildDigestSection('Auto-Approved (No Response Received)', digest.autoApproved, '#8C93A0');

  html += '<div style="text-align:center; margin-top:10px;">';
  html += '<a href="' + portalUrl + '" style="display:inline-block; background:#29ABE2; color:#ffffff; font-weight:600; padding:12px 32px; border-radius:24px; text-decoration:none; font-size:14px;">Review in FundiAI Portal</a>';
  html += '</div></div>';

  html += '<div style="background:#F7F8FA; padding:16px 28px; text-align:center; color:#98A2B3; font-size:12px;">FundiAI · Cape Town, South Africa</div>';
  html += '</div></div>';

  MailApp.sendEmail({
    to: client.email,
    subject: 'FundiAI Daily Summary — ' + total + (total === 1 ? ' item needs' : ' items need') + ' your attention',
    htmlBody: html
  });

  const bot = getPrimaryBotForClient(client.email);
  const summaryMessage = total + (total === 1 ? ' item needs' : ' items need') + ' your attention on your content schedule.';
  insertNotification(client.email, bot, summaryMessage, '/schedule');
}

function countPill(count, label) {
  return '<span style="display:inline-block; margin-left:8px; background:rgba(255,255,255,0.14); color:#ffffff; padding:4px 10px; border-radius:12px; font-size:12px; font-family:-apple-system,Segoe UI,Roboto,sans-serif;">' + count + ' ' + label + '</span>';
}

function buildDigestSection(title, items, color) {
  if (items.length === 0) return '';
  let html = '<table cellpadding="0" cellspacing="0" style="margin-bottom:8px;"><tr>';
  html += '<td style="width:4px; background:' + color + '; border-radius:2px; font-size:0;">&nbsp;</td>';
  html += '<td style="padding-left:8px; font-size:14px; font-weight:700; color:#1D2733; font-family:-apple-system,Segoe UI,Roboto,sans-serif;">' + escapeHtml(title) + '</td>';
  html += '</tr></table>';
  items.forEach(item => {
    html += '<table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:6px;"><tr>';
    html += '<td style="background:#F7F8FA; border-left:3px solid ' + color + '; border-radius:8px; padding:12px 16px; font-family:-apple-system,Segoe UI,Roboto,sans-serif;">';
    html += platformBadge(item.platform) + '<span style="font-size:13px; color:#344054;">' + escapeHtml(item.title) + '</span>';
    html += '<div style="font-size:11px; color:#98A2B3; margin-top:2px;">' + escapeHtml(item.date) + '</div>';
    html += '</td></tr></table>';
  });
  html += '<div style="height:12px; line-height:12px;">&nbsp;</div>';
  return html;
}

function platformBadge(platform) {
  const colors = { facebook: '#1877F2', instagram: '#C13584', blog: '#6B7280' };
  const labels = { facebook: 'FB', instagram: 'IG', blog: 'Blog' };
  const c = colors[platform] || '#6B7280';
  const l = labels[platform] || platform;
  return '<span style="display:inline-block; background:' + c + '; color:#ffffff; font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px; margin-right:8px; vertical-align:middle;">' + l + '</span>';
}

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function getPrimaryBotForClient(email) {
  const url = supabaseUrl() + '/rest/v1/client_bots?client_email=eq.' + encodeURIComponent(email) + '&select=bot';
  const res = UrlFetchApp.fetch(url, { headers: supabaseHeaders(), muteHttpExceptions: true });
  const rows = JSON.parse(res.getContentText());
  if (!Array.isArray(rows) || rows.length === 0) return 'poppie';
  return rows.some(r => r.bot === 'poppie') ? 'poppie' : rows[0].bot;
}

function combineDateAndTime(dateVal, timeVal) {
  let d;
  if (dateVal instanceof Date) d = new Date(dateVal.getTime());
  else if (typeof dateVal === 'string') d = new Date(dateVal + 'T00:00:00');
  else return null;
  if (timeVal instanceof Date) d.setHours(timeVal.getHours(), timeVal.getMinutes(), 0, 0);
  else d.setHours(9, 0, 0, 0);
  return d;
}

function checkResponseExists(sheetId, tab, rowNumber) {
  const url = supabaseUrl() + '/rest/v1/schedule_reviews?sheet_id=eq.' + sheetId + '&tab=eq.' + tab + '&row_number=eq.' + rowNumber + '&select=id&limit=1';
  const res = UrlFetchApp.fetch(url, { headers: supabaseHeaders(), muteHttpExceptions: true });
  const rows = JSON.parse(res.getContentText());
  return Array.isArray(rows) && rows.length > 0;
}

function sendClientEmail(email, subject, body) {
  MailApp.sendEmail({ to: email, subject: subject, body: body });
}

function insertNotification(email, bot, message, link) {
  UrlFetchApp.fetch(supabaseUrl() + '/rest/v1/notifications', {
    method: 'post',
    headers: supabaseHeaders(),
    payload: JSON.stringify({ client_email: email, bot: bot, message: message, link: link || null }),
    muteHttpExceptions: true
  });
}

// ---------- Manual: team sends a notification ----------
// Run this from the editor (select function, click Run) to push
// a notification into a client's dashboard.

function sendClientNotification() {
  const email = 'chad@fundiai.co.za';
  const bot = 'poppie';
  const message = 'Your Christmas content is ready for review!';
  const link = '';

  const res = UrlFetchApp.fetch(supabaseUrl() + '/rest/v1/notifications', {
    method: 'post',
    headers: supabaseHeaders(),
    payload: JSON.stringify({ client_email: email, bot: bot, message: message, link: link || null }),
    muteHttpExceptions: true
  });
  Logger.log(res.getContentText());
}