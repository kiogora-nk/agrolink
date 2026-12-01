/**
 * BioFarm Fruits - send the website's emails from the shop's own Gmail account.
 *
 * Why: Render's free plan blocks email (SMTP) ports, so the website cannot log
 * in to Gmail directly. This script runs inside Google instead and the website
 * calls it over HTTPS. Mail goes out from the Gmail account that deploys it.
 *
 * Setup (once, about 5 minutes) - signed in as the shop's Gmail account:
 *  1. script.google.com -> New project. Delete the sample code, paste this file.
 *  2. Project Settings (gear) -> Script Properties -> Add property:
 *       SECRET = the same long random value as GMAIL_SCRIPT_SECRET on Render.
 *  3. Deploy -> New deployment -> type "Web app".
 *       Execute as: Me.   Who has access: Anyone.
 *     Authorise when Google asks (Advanced -> Go to project -> Allow).
 *  4. Copy the Web app URL (ends in /exec). That is GMAIL_SCRIPT_URL on Render.
 *  5. Choose "authorize" in the function list next to Run and click Run once;
 *     allow the Gmail permission. (Without this, sending fails with "The script
 *     does not have permission".) Then Deploy -> Manage deployments -> Edit ->
 *     New version -> Deploy.
 *
 * "Anyone" only means the URL can be called; without the secret every request
 * is refused. Free Gmail allows about 100 recipients a day from scripts.
 * After editing this file: Deploy -> Manage deployments -> Edit -> New version.
 */
function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    if (!secret || req.secret !== secret) return reply_({ ok: false, error: 'unauthorised' });

    var to = [].concat(req.to || []).join(',');
    if (!to || !req.subject) return reply_({ ok: false, error: 'missing to/subject' });

    var options = { name: req.name || 'BioFarm Fruits' };
    if (req.html) options.htmlBody = req.html;
    if (req.attachments && req.attachments.length) {
      options.attachments = req.attachments.map(function (a) {
        return Utilities.newBlob(Utilities.base64Decode(a.data), a.contentType, a.filename);
      });
    }
    GmailApp.sendEmail(to, req.subject, req.text || '', options);
    return reply_({ ok: true, remaining: MailApp.getRemainingDailyQuota() });
  } catch (err) {
    return reply_({ ok: false, error: String(err && err.message || err) });
  }
}

/** Health check: opening the URL in a browser shows {"ok":true,"service":"biofarm-mail"}. */
function doGet() {
  return reply_({ ok: true, service: 'biofarm-mail' });
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Run this once from the editor (function list -> authorize -> Run). It uses
 * Gmail, so Google asks for the send-mail permission the web app needs.
 */
function authorize() {
  GmailApp.getAliases();
  Logger.log('Gmail access OK. Emails left today: ' + MailApp.getRemainingDailyQuota());
}
