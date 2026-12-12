// One-click email answers.
// Each invited person gets a personal link. The email shows every choose-one question as a row of buttons;
// each button links to /r/<slug>/<token>?q=<question id>&a=<option number>. Opening it saves that answer
// (a later click replaces it) and shows a small "Thanks, got it!" page where the other questions can be answered too.
// Invites (email text + people + their tokens) live in DATA_DIR/invites/<slug>.json.
// Answers go into the survey's normal response file, one record per person, so the results page,
// CSV export and delete buttons all keep working.
module.exports = function oneClick(ctx) {
  const { fs, path, crypto, DATA_DIR, T, esc, page, loadSurvey, loadResponses, writeResponses, baseUrl } = ctx;
  const INV_DIR = path.join(DATA_DIR, 'invites');
  fs.mkdirSync(INV_DIR, { recursive: true });
  const invFile = (slug) => path.join(INV_DIR, slug + '.json');
  const choiceQs = (s) => s.questions.filter((q) => q.type === 'choice');
  // When the first choose-one question has "skipRestWhen" answers (e.g. "Sorry, not this time"), the email shows
  // only that question; the page it opens asks the rest, unless one of those answers was given.
  const gate = (s) => { const f = choiceQs(s)[0]; return f && Array.isArray(f.skipRestWhen) && f.skipRestWhen.length ? f : null; };
  const emailQs = (s) => (gate(s) ? [gate(s)] : choiceQs(s));
  const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

  const loadInvite = (slug, s) => (fs.existsSync(invFile(slug))
    ? JSON.parse(fs.readFileSync(invFile(slug), 'utf8'))
    : { subject: s.title, message: s.subtitle || '', signoff: 'Warm regards,', members: [] });
  const saveInvite = (slug, inv) => { const t = invFile(slug) + '.tmp'; fs.writeFileSync(t, JSON.stringify(inv, null, 2) + '\n'); fs.renameSync(t, invFile(slug)); };
  const tokenOk = (t) => /^[A-Za-z0-9_-]{16}$/.test(t || '');
  const findMember = (inv, token) => (tokenOk(token) ? inv.members.find((m) => m.token === token) : null);
  const firstName = (n) => { const f = String(n).trim().split(/\s+/)[0] || ''; return f.charAt(0).toUpperCase() + f.slice(1); };
  const recordOf = (slug, token) => loadResponses(slug).find((r) => r.token === token);

  // "Name, email" / "Name <email>" / "Name<TAB>email" / just a name, one per line. Keeps each person's link
  // (token) when they are still on the list, matched by email, or by name when there is no email.
  function parseMembers(text, old) {
    const byKey = new Map(old.map((m) => [(m.email || m.name).toLowerCase(), m]));
    const out = [], seen = new Set();
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim(); if (!line) continue;
      let name = line, email = '';
      const em = line.match(/[^\s<>,;]+@[^\s<>,;]+\.[^\s<>,;]+/);
      if (em) { email = em[0].toLowerCase(); name = line.replace(em[0], '').replace(/[<>,;\t]+/g, ' ').trim(); }
      name = str(name || email.split('@')[0], 80);
      const key = (email || name).toLowerCase();
      if (seen.has(key)) continue; seen.add(key);
      const prev = byKey.get(key) || old.find((m) => !m.email && m.name.toLowerCase() === name.toLowerCase());
      out.push({ name, email, token: prev ? prev.token : crypto.randomBytes(12).toString('base64url') });
      if (out.length >= 500) break;
    }
    return out;
  }

  const voteUrl = (base, slug, m, q, i) => `${base}/r/${slug}/${m.token}?q=${encodeURIComponent(q.id)}&a=${i}`;

  // Email body for one person. Plain tables and inline styles only, so it survives pasting into Gmail
  // and looks right in Gmail, Outlook and phone mail apps.
  function emailHtml(s, inv, m, base) {
    // Buttons use dark coloured text on a light tint, never white text: Gmail can drop background colours when an
    // email is pasted into it, and white text would then vanish. This way the worst case is still a readable link.
    const accent = T.full(s.theme).accent;
    const tint = '#' + [1, 3, 5].map((k) => Math.round(parseInt(accent.substr(k, 2), 16) * 0.12 + 255 * 0.88).toString(16).padStart(2, '0')).join('');
    const paras = (t) => String(t || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
      .map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
    const btn = (q, o, i, w) => `<td width="${w}%" valign="top" style="padding:0 6px 10px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
<td bgcolor="${tint}" align="center" style="border:2px solid ${accent};border-radius:8px;background:${tint}"><a href="${esc(voteUrl(base, s.slug, m, q, i))}" target="_blank" style="display:block;padding:12px 10px;background-color:${tint};text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:${accent};text-decoration:none;border-radius:8px">${esc(o)}</a></td>
</tr></table></td>`;
    const qBlock = (q, n) => {
      const rows = [], per = q.options.length <= 3 ? q.options.length : 2, w = Math.floor(100 / per); // 2 or 3 to a row
      for (let i = 0; i < q.options.length; i += per) {
        const cells = q.options.slice(i, i + per).map((o, j) => btn(q, o, i + j, w));
        while (cells.length < per) cells.push(`<td width="${w}%"></td>`);
        rows.push(`<tr>${cells.join('')}</tr>`);
      }
      return `<p style="margin:22px 0 8px;font-weight:bold">${n ? n + '. ' : ''}${esc(q.label)}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px">${rows.join('')}</table>`;
    };
    return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f2430;max-width:560px">
<p style="margin:0 0 14px">Hi ${esc(firstName(m.name))},</p>
${paras(inv.message)}
${emailQs(s).length === 1 ? qBlock(emailQs(s)[0], 0) : emailQs(s).map((q, i) => qBlock(q, i + 1)).join('\n')}
<p style="margin:18px 0 14px;font-size:13px;color:#6b7280">One click saves your answer. Clicked the wrong one? Just click another, and your latest click counts.</p>
${paras(inv.signoff)}
</div>`;
  }

  // ----- public: the page a button opens -----
  function landingPage(req, slug, s, m, saved, pending) {
    const vars = T.themeVars(s.theme);
    const style = vars ? `<style>html:root{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';')}}</style>` : '';
    const answers = { ...((saved && saved.answers) || {}) };
    if (pending) answers[pending.q.id] = pending.value;
    const g = gate(s), stop = !!(g && g.skipRestWhen.includes(answers[g.id]));
    const qs = stop ? [g] : choiceQs(s);
    const done = qs.every((q) => answers[q.id]);
    const left = qs.filter((q) => !answers[q.id]).length;
    const cards = qs.map((q) => `<section class="card"><h3>${esc(q.label)}</h3><div class="choices">${q.options.map((o, i) =>
      `<a class="chip${answers[q.id] === o ? ' on' : ''}" href="/r/${slug}/${m.token}?q=${encodeURIComponent(q.id)}&a=${i}" aria-pressed="${answers[q.id] === o}">${esc(o)}</a>`).join('')}</div></section>`).join('');
    const status = pending
      ? `<p class="note" id="status" role="status">Saving your answer…</p>
         <noscript><form method="post" action="/r/${slug}/${m.token}"><input type="hidden" name="q" value="${esc(pending.q.id)}"><input type="hidden" name="a" value="${pending.i}"><button class="btn">Confirm my answer: ${esc(pending.value)}</button></form></noscript>`
      : (saved ? '<p class="note" id="status" role="status">✓ Your answers are saved. Tap a different button any time to change one.</p>' : '<p class="note" id="status">Tap a button to answer.</p>');
    // The answer is saved by the script below, not by the GET itself, so link scanners in mail systems
    // that open every link don't cast votes on people's behalf.
    const script = pending ? `<script>
      fetch('/api/r/${slug}/${m.token}', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: ${JSON.stringify(pending.q.id)}, a: ${pending.i} }) })
        .then(function (r) { if (!r.ok) throw 0; document.getElementById('status').textContent = '✓ Got it: ' + ${JSON.stringify(pending.value)} + '. ' + ${JSON.stringify(left ? `Just ${left} more quick question${left === 1 ? '' : 's'} below.` : 'Tap a different button any time to change it.')};
          history.replaceState(null, '', '/r/${slug}/${m.token}'); })
        .catch(function () { var st = document.getElementById('status'); st.textContent = 'Sorry, that did not save. Please tap the button again.'; st.className = 'err'; });
    </script>` : '';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(s.title)}</title><link rel="stylesheet" href="/style.css">${style}</head><body><main>
<header class="hero"><h1>Thanks, ${esc(firstName(m.name))}!</h1><p>${esc(s.title)}</p></header>
${status}${cards}
${done ? `<section class="card thanks oc"><div class="tick">✓</div><h2>${esc(s.thanks)}</h2></section>` : ''}
</main>${script}</body></html>`;
  }

  function saveVote(slug, s, m, qid, a) {
    const q = choiceQs(s).find((x) => x.id === qid), i = Number(a);
    if (!q || !Number.isInteger(i) || i < 0 || i >= q.options.length) return null;
    const all = loadResponses(slug);
    let r = all.find((x) => x.token === m.token);
    if (!r) { r = { id: crypto.randomUUID(), at: '', name: m.name, token: m.token, answers: {} }; all.push(r); }
    r.answers[q.id] = q.options[i]; r.at = new Date().toISOString(); r.name = m.name;
    writeResponses(slug, all);
    return q.options[i];
  }

  // ----- admin: invite page -----
  function adminInvite(req, slug, s) {
    const inv = loadInvite(slug, s), base = baseUrl(req), qs = choiceQs(s);
    const recs = new Map(loadResponses(slug).filter((r) => r.token).map((r) => [r.token, r]));
    const answered = inv.members.filter((m) => recs.has(m.token)).length;
    const rows = inv.members.map((m) => {
      const r = recs.get(m.token);
      const gmail = m.email ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(m.email)}&su=${encodeURIComponent(inv.subject)}` : '';
      return `<tr><td><strong>${esc(m.name)}</strong><small>${esc(m.email || 'no email')}</small></td>
        ${qs.map((q) => `<td>${r && r.answers[q.id] ? esc(r.answers[q.id]) : '<span class="muted">–</span>'}</td>`).join('')}
        <td class="acts"><button type="button" class="btn copy" data-token="${m.token}" data-gmail="${esc(gmail)}">${gmail ? 'Copy email &amp; open Gmail' : 'Copy email'}</button>
        <a class="link" href="/r/${slug}/${m.token}" target="_blank" rel="noopener">their page</a></td></tr>`;
    }).join('');
    const preview = inv.members.length ? emailHtml({ ...s, slug }, inv, inv.members[0], base) : '<p class="muted">Add people below to see a preview.</p>';
    return page(`Email – ${s.title}`, `<h1>Email one-click answers</h1>
      <p class="note">Each person gets their own buttons. One click saves their answer, and a later click changes it.
      Answers appear on the <a href="/admin/s/${slug}">results page</a> under each person's name.</p>
      <section class="card"><h2>1. The email</h2>
        <label class="field"><span>Subject</span><input id="subject" maxlength="150" value="${esc(inv.subject)}"></label>
        <label class="field"><span>Message (goes after "Hi first-name,". Leave a blank line between paragraphs.)</span><textarea id="message" rows="10">${esc(inv.message)}</textarea></label>
        <p class="muted">The buttons come next: ${gate(s) ? `the first question only (${esc(gate(s).label)}). The page each button opens asks the rest, except after “${gate(s).skipRestWhen.map(esc).join('” or “')}”.` : `one row for each choose-one question of this survey (${qs.length ? qs.map((q) => esc(q.label)).join(' · ') : '<b>this survey has no choose-one questions yet</b>'}).`}</p>
        <label class="field"><span>Sign-off</span><textarea id="signoff" rows="3">${esc(inv.signoff)}</textarea></label>
      </section>
      <section class="card"><h2>2. Who gets it</h2>
        <label class="field"><span>One person per line, for example <code>Lyn Vu, lyn@example.com</code></span><textarea id="members" rows="8" placeholder="Name, email">${esc(inv.members.map((m) => (m.email ? `${m.name}, ${m.email}` : m.name)).join('\n'))}</textarea></label>
        <p class="muted">People who stay on the list keep their link. Removing someone stops their link working; answers they already gave stay in the results.</p>
      </section>
      <div class="savebar"><span id="status" class="status"></span><button class="btn" id="save" type="button">Save</button></div>
      <section class="card"><h2>3. Send it</h2>
        <p class="muted">${answered} of ${inv.members.length} ${inv.members.length === 1 ? 'person has' : 'people have'} answered.</p>
        <p><b>One at a time from Gmail:</b> click <i>Copy email &amp; open Gmail</i>. Gmail opens a new message with the address and subject filled in. Click in the message body and paste (Ctrl+V, or ⌘V on a Mac). If the buttons turn into plain text, click ⋮ (More options) at the bottom of the Gmail message and untick <i>Plain text mode</i>, then paste again.</p>
        ${inv.members.length ? `<div class="tablewrap"><table class="invites"><thead><tr><th>Person</th>${qs.map((q) => `<th>${esc(q.label)}</th>`).join('')}<th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">Nobody on the list yet.</p>'}
        <p><b>Most reliable: Gmail drafts for everyone.</b> <a href="/admin/s/${slug}/invite/apps-script.txt" target="_blank" rel="noopener">Open the Google Apps Script</a>, copy it all, paste it into a new project at <a href="https://script.google.com" target="_blank" rel="noopener">script.google.com</a> and run <code>createDrafts</code>. Each person's email, buttons included, appears in your Gmail <i>Drafts</i> folder: open each one and click Send. (People without an email address are skipped.)</p>
      </section>
      <section class="card"><h2>Preview${inv.members.length ? ` (as ${esc(inv.members[0].name)} sees it)` : ''}</h2><div class="emailpv">${preview}</div></section>
      <section class="card" id="manual" hidden><h2>Copy this email by hand</h2>
        <p class="muted">Your browser didn't allow automatic copying. Click <b>Select the email</b>, press Ctrl+C (⌘C on a Mac), then paste into the Gmail message.</p>
        <p><button type="button" class="btn" id="manualSelect">Select the email</button> <a class="btn ghost" id="manualGmail" target="_blank" rel="noopener" href="#">Open Gmail</a></p>
        <div class="emailpv" id="manualBody"></div></section>
      <div id="clip" class="clip" aria-hidden="true"></div>
      <script>
        (function () {
          var $ = function (s) { return document.querySelector(s); };
          $('#save').onclick = function () {
            $('#status').textContent = 'Saving…'; $('#status').className = 'status';
            fetch('/api/admin/survey/${slug}/invite', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ subject: $('#subject').value, message: $('#message').value, signoff: $('#signoff').value, members: $('#members').value }) })
              .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save.'); location.reload(); }); })
              .catch(function (e) { $('#status').textContent = e.message; $('#status').className = 'status bad'; });
          };
          var EMAILS = ${JSON.stringify(Object.fromEntries(inv.members.map((m) => [m.token, emailHtml({ ...s, slug }, inv, m, base)]))).replace(/</g, '\\u003c')};
          // Copy as formatted text so pasting into Gmail keeps the buttons. This must run straight away inside the
          // click (browsers refuse clipboard writes after waiting for the network or after another window opens).
          function copyHtml(html) {
            var box = $('#clip'); box.innerHTML = html;
            var plain = box.innerText, done = false;
            var onCopy = function (e) { e.clipboardData.setData('text/html', html); e.clipboardData.setData('text/plain', plain); e.preventDefault(); done = true; };
            document.addEventListener('copy', onCopy);
            try { document.execCommand('copy'); } catch (e) {}
            document.removeEventListener('copy', onCopy);
            if (!done) { // older approach: select the rendered email and copy the selection
              var range = document.createRange(); range.selectNodeContents(box);
              var sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
              try { done = document.execCommand('copy'); } catch (e) {}
              sel.removeAllRanges();
            }
            box.innerHTML = '';
            if (done) return Promise.resolve();
            if (navigator.clipboard && window.ClipboardItem) return navigator.clipboard.write([new ClipboardItem({
              'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
            return Promise.reject();
          }
          function manual(html, gmail) { // last resort: show the email so it can be selected and copied by hand
            $('#manualBody').innerHTML = html; $('#manual').hidden = false;
            $('#manualGmail').hidden = !gmail; $('#manualGmail').href = gmail || '#';
            $('#manual').scrollIntoView({ behavior: 'smooth' });
          }
          $('#manualSelect').onclick = function () {
            var range = document.createRange(); range.selectNodeContents($('#manualBody'));
            var sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
          };
          document.querySelectorAll('.copy').forEach(function (b) { b.onclick = function () {
            var html = EMAILS[b.dataset.token], gmail = b.dataset.gmail;
            if (!html) return location.reload(); // list changed since the page loaded
            copyHtml(html).then(function () {
              b.textContent = 'Copied ✓ now paste in Gmail'; b.classList.add('ghost');
            }, function () { manual(html, gmail); });
            if (gmail) window.open(gmail, '_blank', 'noopener');
          }; });
        })();
      </script>`);
  }

  function appsScript(req, slug, s) {
    const inv = loadInvite(slug, s), base = baseUrl(req);
    const mails = inv.members.filter((m) => m.email).map((m) => ({ to: m.email, name: m.name, html: emailHtml({ ...s, slug }, inv, m, base) }));
    const testHtml = inv.members.length ? emailHtml({ ...s, slug }, inv, inv.members[0], base) : '';
    return `// Puts "${inv.subject.replace(/[\r\n]/g, ' ')}" in your own Gmail, one personal email per person, buttons included.
// 1. Go to https://script.google.com, click "New project", delete what is there and paste all of this.
// 2. Choose createDrafts in the function list at the top and click Run. Allow access when Google asks.
//    Each person's email now waits in your Gmail "Drafts" folder. Open each one, check it and click Send.
//    (Don't click the buttons in a draft: they answer as that person.)
// Or choose sendAll to send them all straight away. Gmail lets a personal account send about 100 a day.
var SUBJECT = ${JSON.stringify(inv.subject)};
var MAILS = ${JSON.stringify(mails, null, 1)};

function sendTestToMe() {
  GmailApp.sendEmail(Session.getActiveUser().getEmail(), '[TEST] ' + SUBJECT, 'Please view this email in HTML.', { htmlBody: ${JSON.stringify(testHtml)} });
}

function createDrafts() {
  MAILS.forEach(function (m) {
    GmailApp.createDraft(m.to, SUBJECT, 'Please view this email in HTML.', { htmlBody: m.html });
    Logger.log('Draft ready for ' + m.name + ' <' + m.to + '>');
  });
}

function sendAll() {
  MAILS.forEach(function (m) {
    GmailApp.sendEmail(m.to, SUBJECT, 'Please view this email in HTML.', { htmlBody: m.html });
    Logger.log('Sent to ' + m.name + ' <' + m.to + '>');
    Utilities.sleep(1000);
  });
}
`;
  }

  // Returns true when it handled the request.
  async function handle(req, p, { send, json, redirect, jsonBody, readBody, isAdmin }) {
    let m;
    // public: a button in the email, or a tap on the page it opens
    if ((m = p.match(/^\/r\/([a-z0-9-]+)\/([^/]+)$/)) && (req.method === 'GET' || req.method === 'POST')) {
      const s = loadSurvey(m[1]), mem = s && findMember(loadInvite(m[1], s), m[2]);
      if (!mem) { send(404, page('Link not found', '<h1>This link has expired</h1><p class="muted">Please use the buttons in your latest email, or reply to the email instead.</p>', { nav: false })); return true; }
      if (req.method === 'POST') { // no-JavaScript fallback
        const f = new URLSearchParams(await readBody(req, 2000));
        saveVote(m[1], s, mem, f.get('q'), f.get('a'));
        redirect(`/r/${m[1]}/${mem.token}`); return true;
      }
      const url = new URL(req.url, 'http://x'), q = choiceQs(s).find((x) => x.id === url.searchParams.get('q')), i = Number(url.searchParams.get('a'));
      const pending = q && Number.isInteger(i) && i >= 0 && i < q.options.length ? { q, i, value: q.options[i] } : null;
      send(200, landingPage(req, m[1], s, mem, recordOf(m[1], mem.token), pending), 'text/html; charset=utf-8', { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      return true;
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/r\/([a-z0-9-]+)\/([^/]+)$/))) {
      const s = loadSurvey(m[1]), mem = s && findMember(loadInvite(m[1], s), m[2]);
      if (!mem) { json(404, { error: 'Link not found' }); return true; }
      const body = await jsonBody(2000);
      const saved = body && saveVote(m[1], s, mem, body.q, body.a);
      saved ? json(200, { ok: true, answer: saved }) : json(400, { error: 'Invalid answer' });
      return true;
    }

    // admin (the caller has already checked the cookie for /admin and /api/admin paths)
    if (!isAdmin) return false;
    if (req.method === 'GET' && (m = p.match(/^\/admin\/s\/([^/]+)\/invite$/))) {
      const s = loadSurvey(m[1]); if (!s) return false;
      send(200, adminInvite(req, m[1], s)); return true;
    }
    if (req.method === 'GET' && (m = p.match(/^\/admin\/s\/([^/]+)\/invite\/apps-script\.txt$/))) {
      const s = loadSurvey(m[1]); if (!s) return false;
      send(200, appsScript(req, m[1], s), 'text/plain; charset=utf-8', { 'Cache-Control': 'no-store' }); return true;
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/admin\/survey\/([^/]+)\/invite\/email\/([^/]+)$/))) {
      const s = loadSurvey(m[1]); if (!s) return false;
      const inv = loadInvite(m[1], s), mem = findMember(inv, m[2]);
      if (!mem) { json(404, { error: 'Not found' }); return true; }
      json(200, { to: mem.email, subject: inv.subject, html: emailHtml({ ...s, slug: m[1] }, inv, mem, baseUrl(req)) }); return true;
    }
    if (req.method === 'PUT' && (m = p.match(/^\/api\/admin\/survey\/([^/]+)\/invite$/))) {
      const s = loadSurvey(m[1]); if (!s) return false;
      const body = await jsonBody(300000); if (!body) { json(400, { error: 'Bad request' }); return true; }
      const old = loadInvite(m[1], s);
      const inv = { subject: str(body.subject, 150) || s.title, message: str(body.message, 5000), signoff: str(body.signoff, 500), members: parseMembers(body.members, old.members) };
      saveInvite(m[1], inv);
      json(200, { ok: true, count: inv.members.length }); return true;
    }
    return false;
  }

  return { handle };
};
