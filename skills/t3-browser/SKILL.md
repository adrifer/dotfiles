---
name: t3-browser
description: Test, inspect, and authenticate web apps using T3 Code's shared preview browser (`preview_*`), including local dev servers, persistent profiles, responsive/theme checks, and WSL/Linux headless quirks like WebAuthn/FIDO2 and Microsoft Entra ID login bypass. Use when testing UI changes in T3's browser window, authenticating a session for future automated checks, or debugging T3 preview browser issues.
---

# T3 Browser

Workflow for leveraging T3 Code's shared preview browser (`preview_*`) across personal and work projects.

## Mental model (especially on WSL / remote `t3-server`)

The preview browser (`chrome-headless-shell`) runs **on the `t3-server` host** (for example, NixOS-WSL or a remote Linux box) and streams video and input to the T3 desktop app.

- **Network:** It reaches `localhost`, `127.0.0.1`, and `/etc/hosts` dev hostnames on the server host directly.
- **Persistence:** Cookies and storage live on the server host inside named profiles (`default` persists across tabs and threads; `incognito` gives a clean slate).
- **No client OS auth dialogs:** Windows Hello, macOS Touch ID, and client-side USB passkeys cannot pop up inside headless Linux/WSL Chromium.

## Core workflow

1. **Inspect first:** Call `preview_status` before opening a tab. Reuse an agent-owned or unclaimed tab when appropriate; never hijack a tab owned by the user (read it with `preview_snapshot` only).
   - **Shared (`●`) vs manual (`+`) tabs:** Only tabs opened via `preview_open` in the current thread (marked with a dot `●` and the *"Agent has control / Take control"* mini-preview) appear in `preview_status`. Tabs the user opens manually with `+` share the same `default` browser profile cookies, but are not exposed to the agent—ask for the URL or navigate inside a `●` tab instead.
2. **Choose profile and target deliberately:**
   - Authenticated apps: `profileId: "default"` so SSO/cookies carry over across tabs and future threads.
   - Clean-slate / logged-out checks: `profileId: "incognito"`.
   - Local dev server on a port: `target: { kind: "environment-port", port, path }` (or `url` for custom local HTTPS hostnames and deployed environments).
   - If navigation hits `ERR_CONNECTION_REFUSED`, verify the dev server is actually running before assuming a browser problem.
3. **Target elements reliably:**
   - Use `preview_snapshot` and `locator: "aria-ref=<ref>"` (not raw coordinates). Refs invalidate on navigation, a fresh snapshot, or handoff.
   - Use `preview_wait_for` (`urlIncludes`, `text`, `locator`, or `selector`) instead of sleeping.
   - Verify the final URL/origin after redirects before diagnosing missing elements.
   - When a full accessibility snapshot is huge or truncated, use `preview_evaluate` to inspect the specific state, URL, or DOM text you need.
4. **Verify UI thoroughly:**
   - Check responsive layouts with `preview_resize` (`preset`, `freeform`, or `fill`).
   - Check dark/light themes with `preview_set_appearance` (`dark`, `light`, `system`).
   - When visual proof is requested, capture with `preview_snapshot` (`save: true`) and embed `![alt](screenshotPath)`.
5. **Clean up:** Close tabs you opened before replying unless the user asked to keep them open or is actively using them.

## Authenticated flows (human-in-the-loop)

- Try the target URL in `profileId: "default"` first — an existing session often loads directly with no prompts.
- Never ask for or inspect passwords, MFA codes, cookies, or auth tokens. Open the tab visibly (`open: true`) and let the user sign in directly in the T3 browser window.
- Ask the user to accept **"Stay signed in?"** when prompted so the `default` profile retains the session.

### Bypassing WebAuthn / FIDO2 hangs in WSL / Linux headless Chrome

If a login page hangs on a passkey / Windows Hello / security key prompt that cannot open in headless Linux:

- **General sites:** Cancel or back out to password + authenticator/TOTP, or delete `window.PublicKeyCredential` before submitting email so the site falls back to non-FIDO auth.
- **Microsoft Entra ID (`login.microsoftonline.com`):** Deleting `window.PublicKeyCredential` alone is not enough because Entra reads `window.$Config` and sends `isFidoSupported: true` in `POST /common/GetCredentialType`. Use this 3-step sequence:

  1. **If already stuck on `login.microsoft.com/organizations/bridge/fido?cancelUrl=...`**, navigate to `cancelUrl` to return to `login.microsoftonline.com`:
     ```js
     (() => {
       const cancelUrl = new URL(location.href).searchParams.get('cancelUrl');
       if (cancelUrl) location.href = cancelUrl;
       return cancelUrl;
     })()
     ```
  2. **On `login.microsoftonline.com`, before clicking Next**, patch `$Config` and rewrite `GetCredentialType` requests so Entra routes to **Enter password**:
     ```js
     (() => {
       if (window.$Config) {
         window.$Config.fIsFidoSupported = false;
         window.$Config.fIsPasskeySupportEnabled = false;
         window.$Config.fIsPasskey = false;
         window.$Config.fPasskeyAssertionRedirect = false;
       }
       try { delete window.PublicKeyCredential; } catch {}

       const rewrite = (body) =>
         body
           .replace(/"isFidoSupported"\s*:\s*true/g, '"isFidoSupported":false')
           .replace(/"isPasskeySupported"\s*:\s*true/g, '"isPasskeySupported":false');

       const origSend = XMLHttpRequest.prototype.send;
       XMLHttpRequest.prototype.send = function (body) {
         if (typeof body === 'string' && body.includes('isFidoSupported')) {
           body = rewrite(body);
         }
         return origSend.call(this, body);
       };

       const origFetch = window.fetch;
       window.fetch = async function (input, init) {
         if (init && typeof init.body === 'string' && init.body.includes('isFidoSupported')) {
           init = { ...init, body: rewrite(init.body) };
         }
         return origFetch.call(this, input, init);
       };
       return 'patched';
     })()
     ```
     Click `#idSIButton9` (**Next**), then let the user enter their password and click **Sign in**.
  3. **If MFA redirects to `login.microsoft.com/common/fido/get`**, click `#idBtn_Back` (the back arrow next to the email). Entra posts to `login.microsoftonline.com/common/resume` and opens **Verify your identity** with **Microsoft Authenticator** and **Use a verification code**. Let the user finish MFA and accept **"Stay signed in?"**.

## Troubleshooting & fallbacks

- **Browser fails to launch on NixOS / WSL with missing `.so` libraries:** Run `ldd` on `~/.t3/tools/chrome-headless-shell/linux64/*/chrome-headless-shell` and add missing packages to `nix-ld` in dotfiles (do not patch `/nix/store`).
- **Local HTTPS dev server fails with `ERR_CERT_AUTHORITY_INVALID` on Linux / WSL:** Chromium on Linux reads user-trusted CAs (such as `mkcert`'s `rootCA.pem`) from `~/.pki/nssdb`. Ensure `nssTools` (`certutil`) is installed, run `mkcert -install` to register the CA into `~/.pki/nssdb`, and restart/reopen the headless browser so it reloads `nssdb`.
- **Switching to Playwright MCP or Chrome DevTools MCP:** Only switch if `preview_*` tools are absent/unsupported, the user asks, or two preview calls fail on the same step (quote the error). Note that Playwright MCP and Chrome DevTools each have their own browser profiles separate from T3's `default` profile, and after dotfiles env-var changes (`PLAYWRIGHT_MCP_BROWSER`, `PLAYWRIGHT_MCP_EXECUTABLE_PATH`, `CHROME_PATH`), `t3code.service` must be restarted with the updated environment to pick them up.
