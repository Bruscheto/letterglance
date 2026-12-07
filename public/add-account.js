const redirect = chrome.identity.getRedirectURL();
const status = document.querySelector('[role="status"]');
const button = document.querySelector('button');
async function chooseAccount() {
  button.disabled = true;
  let client = localStorage.getItem('webClientId');
  try {
    const response = await fetch('account-picker.json');
    if (response.ok) client = (await response.json()).clientId || client;
  } catch {}
  if (!client) {
    status.textContent = 'The account picker has not been configured for this build.';
    button.hidden = true;
    return;
  }
  const state = crypto.randomUUID();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  // Reconnecting a known account passes ?email= so Google can skip the account chooser.
  const hint = new URLSearchParams(location.search).get('email');
  url.search = new URLSearchParams({client_id:client,redirect_uri:redirect,response_type:'token',
    scope:'https://www.googleapis.com/auth/gmail.modify',state,
    ...(hint ? {login_hint:hint} : {prompt:'select_account'})});
  button.disabled = true;
  try {
    const result = new URL(await chrome.identity.launchWebAuthFlow({url:url.href,interactive:true}));
    const params = new URLSearchParams(result.hash.slice(1));
    if (result.origin + result.pathname !== redirect || params.get('state') !== state) throw Error('Could not verify the sign-in response.');
    const token = params.get('access_token');
    if (!token || !params.get('scope')?.split(' ').includes('https://www.googleapis.com/auth/gmail.modify')) throw Error('Gmail access was not granted.');
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress',
      {headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw Error('Could not verify this Gmail account.');
    const {emailAddress} = await response.json();
    await chrome.storage.session.set({['grant:'+emailAddress]:{token,expires:Date.now()+Number(params.get('expires_in'))*1000}});
    localStorage.setItem('webClientId',client);
    localStorage.setItem('account:'+emailAddress,emailAddress);
    localStorage.setItem('selectedInbox',emailAddress);
    localStorage.removeItem('signinStartedAt');
    localStorage.removeItem('signinError');
    status.textContent = emailAddress+' is connected. Click the Letterglance icon in the toolbar to see its mail. You can close this tab.';
    button.hidden = true;
  } catch(e) {
    localStorage.removeItem('signinStartedAt');
    localStorage.setItem('signinError', "Google sign-in didn't finish, so that account isn't connected. Choose an account to try again.");
    status.textContent = e.message + ' Try again, and choose Allow when Google asks about Gmail.';

  } finally { button.disabled = false; }
}
button.onclick = chooseAccount;
chooseAccount();
