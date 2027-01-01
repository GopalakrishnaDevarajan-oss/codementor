# CodeMentor

An online AI coding tutor for Python and SQL that tests its code before showing it.

## Features
- Five modes: write code, fix code, explain, SQL, and practice challenges with automatic checking
- Answers are run first (Python and SQL in the browser); failures go back to the AI to be corrected
- Conversion to C, C++, Java, JavaScript, TypeScript, C#, Go, Rust, R, PHP and Swift, compiled online before display
- Editable code with auto-indent, program input, copy and download
- Simple explanations at three levels, with flow charts
- Gmail sign-in, AES-256-GCM encrypted history and API key, automatic deletion, search and export
- Voice typing, light and dark themes, mobile layout

## Deploy (free)
1. Create a public GitHub repository and upload all these files.
2. **Settings > Pages > Deploy from a branch**: `main`, `/ (root)`.
3. Open `https://YOUR-USERNAME.github.io/REPOSITORY/`.

## Gmail login
In https://console.cloud.google.com set up the Google Auth Platform (External, published), create a
**Web application** client, add `https://YOUR-USERNAME.github.io` as an authorised JavaScript origin,
and paste the Client ID into `config.js`. Without it the site offers a demo profile.

## API key
Each user creates a free key at https://aistudio.google.com/apikey and pastes it in Settings.
Never put a key in the code or on GitHub. Free limits and Google's terms (including age limits) apply.

## Privacy and security
- Questions and code go to Google. Converted code also goes to Wandbox (wandbox.org) to be compiled.
- History and key are encrypted on your device with your passphrase. They do not sync between devices.
- Google sign-in separates users in the interface; with no server, the passphrase protects the data.
- No website is hack-proof. Use a strong passphrase and two-factor authentication on GitHub.

## Limits
A passing test means the code ran, not that it is certainly correct. Wandbox and Google are outside
services that can be slow, limited or unavailable.

## Structure
`app.js` interface, `ai.js` Gemini, `compile.js` running and compiling, `runner.js` Python worker,
`vault.js` encrypted storage, `ui.js` editor and flow chart.
