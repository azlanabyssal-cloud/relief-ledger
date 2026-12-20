// Sign-in screen for the signed-in drive. The server puts this file in front of app.js only when SIGN_IN=cognito,
// together with window.RL_AUTH. The password goes from this page straight to Cognito: the app never receives it.
// Hiding a button here is a convenience, not the rule: API Gateway and the app check every request.
(() => {
  const claims = (t) => { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; } };
  const real = window.fetch.bind(window);
  const cognito = async (flow, parameters) => {
    const r = await real(window.RL_AUTH.endpoint, { method: 'POST', headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AWSCognitoIdentityProviderService.InitiateAuth' }, body: JSON.stringify({ ClientId: window.RL_AUTH.clientId, AuthFlow: flow, AuthParameters: parameters }) });
    const out = await r.json();
    if (!out.AuthenticationResult) throw new Error(out.message || 'sign-in is not complete for this account: ask the coordinator');
    return out.AuthenticationResult;
  };
  const keep = (a) => { localStorage.setItem('rl_token', a.AccessToken); if (a.RefreshToken) localStorage.setItem('rl_refresh', a.RefreshToken); };
  const leave = () => { localStorage.removeItem('rl_token'); localStorage.removeItem('rl_refresh'); location.reload(); };

  const token = claims(localStorage.getItem('rl_token') || '');
  const role = ['coordinator', 'volunteer'].find((r) => token?.['cognito:groups']?.includes(r));
  if (token?.username && role) window.RL_USER = { name: token.username, role };

  // One renewal at a time: the page reads every two seconds, and the hourly token runs out in the middle of that.
  let renewing = null;
  const renew = () => (renewing ||= cognito('REFRESH_TOKEN_AUTH', { REFRESH_TOKEN: localStorage.getItem('rl_refresh') }).then(keep).finally(() => { renewing = null; }));
  window.fetch = async (url, options = {}) => {
    const r = await real(url, options);
    if (r.status !== 401 || !String(url).startsWith('/api/') || !window.RL_USER) return r;
    try { await renew(); } catch { leave(); return r; }
    return real(url, { ...options, headers: { ...options.headers, authorization: 'Bearer ' + localStorage.getItem('rl_token') } });
  };

  const box = document.createElement('div');
  if (!window.RL_USER) {
    box.id = 'signin';
    box.innerHTML = `<form><h1>Relief Ledger</h1><p>Sign in to this drive. Your coordinator gives you the account.</p>
      <label for="su">Name</label><input id="su" autocomplete="username" required>
      <label for="sp">Password</label><input id="sp" type="password" autocomplete="current-password" required>
      <button class="go">Sign in</button><p id="se" role="alert"></p><p class="small">Your password goes straight to Amazon Cognito. This app never receives it.</p></form>`;
    document.body.append(box);
    box.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const button = box.querySelector('button'), error = box.querySelector('#se');
      button.disabled = true; error.textContent = '';
      try { keep(await cognito('USER_PASSWORD_AUTH', { USERNAME: box.querySelector('#su').value.trim(), PASSWORD: box.querySelector('#sp').value })); location.reload(); }
      catch (x) { error.textContent = x.message; button.disabled = false; }
    };
  } else {
    document.body.classList.add(window.RL_USER.role);
    const out = document.createElement('button');
    out.className = 'warn'; out.textContent = `Sign out ${window.RL_USER.name} (${window.RL_USER.role})`; out.onclick = leave;
    document.querySelector('.top').append(out);
    document.querySelector('#myName').closest('.actions').querySelector('.mute').textContent = 'From your account. Everyone signed in to this drive can see it.';
  }
  const style = document.createElement('style');
  style.textContent = `#signin{position:fixed;inset:0;z-index:20;background:#232f3e;display:flex;align-items:center;justify-content:center;padding:16px}
    #signin form{background:#fff;border-radius:10px;border-top:5px solid #ff9900;padding:28px;width:100%;max-width:380px;display:flex;flex-direction:column;gap:8px}
    #signin h1{margin:0;font-size:22px}#signin p{margin:0 0 6px}#signin label{font-weight:700;color:#16191f}
    #signin input{border:1px solid #879596;border-radius:4px;padding:10px;font:inherit;min-height:44px}#signin button{min-height:44px;margin-top:8px}
    #se{color:#d91515;font-weight:700}#signin .small{font-size:12px;color:#5f6b7a}
    body.volunteer .lede,body.volunteer nav.path,body.coordinator .lede,body.coordinator nav.path{display:none}
    body.volunteer #reset,body.volunteer #addSection,body.volunteer #needs button,body.volunteer #needs ~ .actions,body.volunteer [data-cut]{display:none}`;
  document.head.append(style);
})();
