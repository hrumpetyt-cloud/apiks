# APIK's — free Netlify + Firebase edition

No Google Cloud Secret Manager, Firebase Functions or Blaze upgrade is required.
Firebase keeps authentication and chat data. Netlify runs the server and stores private AI credentials. Free hosting and model quotas are limited. Keep provider accounts on free plans with no paid billing enabled, and use only accounts you are eligible to use. No real secrets are included.

## Setup (all through a browser)
1. Extract the ZIP. Create a private personal GitHub repository at https://github.com/new. Upload the extracted files AND folders at the repository root (package.json and netlify.toml must be at the root). Never upload real API keys or .env files.
2. In https://app.netlify.com/start, import your GitHub repository. Build command: npm run build. Publish directory: dist. Functions directory: netlify/functions. The included netlify.toml sets these automatically. Keep the Free plan. Do not use Netlify Drop for this full-stack project.
3. In https://console.firebase.google.com/project/auspicious-principle-0drm3/authentication/users, copy the UID of your own verified Google sign-in account. If it is not listed, sign into your existing APIK's app first. In Authentication > Settings > Authorized domains, add the hostname of the Netlify site (e.g. your-site.netlify.app). Google sign-in must be enabled. Existing Firebase project config is preserved.
4. Netlify > Project configuration > Environment variables > Add variable. Add APIKS_OWNER_UID (the copied UID), ADMIN_ACCESS_CODE (a new strong private passphrase), SESSION_SECRET (a separate long random secret), and at least one of the eligible free-tier provider keys:
   - GEMINI_API_KEY (gemini-2.5-flash-lite, availability subject to provider account/model lifecycle)
   - GROQ_API_KEY (llama-3.3-70b-versatile, free account quota)
   - OPENROUTER_API_KEY (openrouter/free router)
   Revoke exposed old keys first. Do not use VITE_ prefixes. Do not enable billing. Do not paste keys in the chat or repository.
5. Deploy or redeploy from the Deploys page. Open https://YOUR-SITE.netlify.app/api/health to check that the backend returns JSON with ok:true. Open the website, sign into the authorized account, and try a short prompt with low effort. An actual provider response is the live connection test.

## Notes and limits
- API requests require a verified Firebase ID token belonging to the configured owner UID. The public bootstrap endpoint exposes only non-secret configuration; no provider credentials are returned. The admin passphrase remains required for administrative operations. Initial admin claim and project export routes are disabled.
- Paid providers, custom endpoints, demo responses and admin-based key changes are disabled in this edition. Rotate keys in Netlify. Admin appearance and role configuration is still temporary per serverless instance. Chat history continues to use the original Firebase integration and local storage.
- The inherited orchestration pipeline can exceed Netlify's synchronous function time limit. Its event stream may be buffered by the Netlify Express wrapper; real-time animation and cancellation are not guaranteed. The current pipeline and UI are preserved, not certified production-ready. Netlify and provider free allowances can change. If a request errors due to a model change, update the model ID in src/core/constants.ts to an eligible free model, then redeploy. Avoid billing upgrades.
- Source syntax and archive checks were performed. Dependency installation, full compilation, deployment, Firebase identity verification against your account and live AI calls have not been tested here.
