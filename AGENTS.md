# AGENTS.md

Handover notes for the next coding agent. Read the whole file before you change anything.

Last updated: 2026-10-06, on the owner's Mac (macOS arm64). Next step: the owner runs this repo on a Windows PC, and an agent on that PC diagnoses the Windows failure live.

## 1. Status

- The app works on macOS. A "Use your API keys" (BYOK) session captures system audio, Gemini Live (`gemini-3.8-live`) transcribes it, and the answer model picked on the start screen (GPT-6 Astra by default, through OpenRouter, with `gemini-3.8-flash` as the fallback) writes every answer (section 3.2).
- The app does not work on Windows. Nobody has observed the exact Windows symptom yet. It could fail at install, at launch, at session start, or later by never answering.
- No Windows code fix has been applied yet. This was deliberate. Confirm which failure happens on the real machine, then apply the matching fix from section 6.
- Your job on Windows: follow the runbook in section 5, identify the failing stage, apply the matching fix, verify it, commit it, and add an entry to the status log in section 11.

## 2. What this repo is

- An Electron desktop app in plain JavaScript. The main process uses CommonJS. The UI uses Lit web components (ES modules) plus one classic renderer script. There is no React, TypeScript or build step for app code.
- Electron 44.3.0 and Electron Forge 7.11.2 (`npm start`, `npm run package`, `npm run make`).
- It shows an always-on-top overlay, captures system audio (optionally the microphone) and screenshots, sends them to an AI model and shows the answers. Profiles: job interview, experience / resume, DSA coding, LLD, HLD, DevOps / SRE, sales, tech meeting, presentation, negotiation, exam.
- License: GPL-3.0, inherited from upstream. The repository has been private since 2026-10-09; it was public before, so anything committed earlier may exist in other people's copies.

Provenance:

| Repo                                                  | Role                           | Head                                    |
| ----------------------------------------------------- | ------------------------------ | --------------------------------------- |
| https://github.com/sohzm/cheating-daddy               | Original upstream              | `3cccc36`, v0.8.0, 2026-07-23           |
| https://github.com/RohitRathiii/cheatingdaddymodified | Fork this repo was copied from | `8c49d85`                               |
| https://github.com/raghav-rathi/PersonalizedNotetaker | This repo                      | `8c49d85` plus the commits in section 7 |

Rohit's fork is upstream v0.7.0 (merge-base `5dfdc12`, 2026-02-09) plus 15 commits. It has none of upstream's 7 newer commits (section 4.7). To compare, add the other repos as remotes:

```powershell
git remote add rohit https://github.com/RohitRathiii/cheatingdaddymodified.git
git remote add upstream https://github.com/sohzm/cheating-daddy.git
git fetch rohit
git fetch upstream
```

## 3. How the app works

### 3.1 Key files

| File                                                                       | Role                                                                                                                                                                                                                        |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.js`                                                             | Main entry. Squirrel guard, Chromium switches per platform, tray, renderer crash recovery (the window reloads by itself, no dialog), the uncaught-error handler, storage and general IPC handlers.                          |
| `src/utils/window.js`                                                      | Creates the BrowserWindow, the screen-capture request handler (line 149), content protection, Windows z-order and taskbar handling, global shortcuts.                                                                       |
| `src/utils/overlayVisibility.js`                                           | Per-platform window helpers: opaque window on Windows, Alt as the Windows hide key.                                                                                                                                         |
| `src/utils/optionTapMonitor.js`                                            | Global Alt/Option tap detection through the native module `uiohook-napi`.                                                                                                                                                   |
| `src/utils/gemini.js` | Gemini Live, text answers and the two screens (`streamLanedAnswer`), coding mode (`handleCodingCommand`), the session rounds' conversation (`roundSession`, `sendRoundTurn`: the DevOps incident or the experience interview), audio routing, SystemAudioDump and session IPC handlers. |
| `src/utils/geminiLiveSessionConfig.js`, `src/utils/geminiLiveTransport.js` | Live setup message and the raw WebSocket transport.                                                                                                                                                                         |
| `src/utils/liveAudioGapFiller.js`, `src/utils/liveTurnWatchdog.js`         | Keep Gemini 3.8 Live turns closing (see cause B4).                                                                                                                                                                          |
| `src/utils/questionMerge.js`                                               | Joins a spoken question that Live split at a pause, so it gets one answer card, but only while that answer is not being read yet.                                                                                           |
| `src/utils/answerModel.js`                                                 | The answer models on the start screen (`ANSWER_MODELS`), the OpenRouter request and stream, and the fallback to Gemini Flash.                                                                                               |
| `src/utils/answerLanes.js`                                                 | The `LANE:` line that puts each answer on the main screen or the follow-up screen, the "okay"/"mm-hmm" filter, and the merge rule.                                                                                          |
| `src/utils/codingSession.js`, `src/prompts/*-skill.md` | Coding keeps one conversation per problem; a session round keeps a separate one per session. `loadCodingSkill('devops')` still loads DSA; `loadSessionSkill('devops')` loads `devops-skill.md` and `loadSessionSkill('experience')` loads `experience-skill.md`. A settings-folder copy wins. |
| `src/utils/sessionRounds.js` | The two session rounds (`devops`, `experience`) with their prompt files, and `startBlocker`, the rule for when one may start. Loaded by the main process and by the start screen. |
| `src/utils/mySpeech.js` | The "Speaker + My Microphone" audio mode: cuts my microphone into utterances, ignores it while the interviewer's audio plays, writes it down with `gemini-3.1-flash-lite`, drops echo, and holds the rules the answer model gets (`MY_SPEECH_INSTRUCTION`). |
| `src/components/views/profiles.js` | Profile names shared by the start screen's Mode picker, AI Customization, answer placeholders and History. |
| `src/components/views/selectStyles.js`                                     | Dropdown lists drawn inside the app window (`appearance: base-select`), where screen sharing can't see them. Every `<select>` must use these styles.                                                                        |
| `src/utils/renderer.js`                                                    | Renderer glue loaded by `index.html`. Storage wrappers, provider start, audio capture (`startCapture`, line 691), screenshots, the `window.cheatingDaddy` API.                                                              |
| `src/audio-worklet.js`                                                     | AudioWorklet that turns captured audio into 40 ms 16-bit frames.                                                                                                                                                            |
| `src/components/**`                                                        | Lit UI. `CheatingDaddyApp.js` is the root and starts meetings. `MainView.js` is the start screen.                                                                                                                           |
| `src/storage.js`                                                           | JSON files in the per-OS config folder.                                                                                                                                                                                     |
| `src/utils/localai.js`, `src/utils/cloud.js`                               | Local mode (Ollama and Whisper) and Cloud mode (cheatingdaddy.com).                                                                                                                                                         |
| `forge.config.js`, `package.json`                                          | Packaging, makers, native-module rebuild settings, dependencies.                                                                                                                                                            |

The window uses `nodeIntegration: true` and `contextIsolation: false`. Renderer `require()` paths resolve from `src/index.html`, so they are written as `./utils/x`.

### 3.2 AI modes

- `cloud`: the cheatingdaddy.com invite-code service. The code falls back to this mode when no `providerMode` is saved (cause B1).
- `byok` ("Use your API keys"): Gemini Live `gemini-3.8-live` over `wss://generativelanguage.googleapis.com/...` listens and transcribes. Every answer, spoken or typed, comes from a text model (`streamLanedAnswer` in `gemini.js`) using the full system prompt, which includes the custom instructions. With `openrouterKey` saved, the model picked under **Answer Model** on the start screen answers through OpenRouter (`answerModel.js`): GPT-6 Astra (`openai/gpt-6-astra`, the default), Claude Opus 5.5 (`anthropic/claude-opus-5.5`), Claude Sonnet 5.5, GPT-6.1 Sol, DeepSeek V4.1 Flash or Claude Haiku 5.5 (the cheapest, for testing). Whether the model thinks is chosen per question by Jev: quick for small talk and follow-ups, think for a new problem, code, a dry run, a changed constraint or "that's wrong". Coding hotkeys always think. With Jev switched off in Settings, every spoken or typed answer is quick. A quick answer uses the model's own setting (`reasoning.quick` in `answerModel.js`); a thinking answer uses the effort picked under **Thinking** on the start screen (`reasoningEffort` in `preferences.json`: low, the default, medium or high; `THINKING_EFFORTS`, section 7, change 17). Otherwise `gemini-3.8-flash` answers. If the OpenRouter request fails or shows no text within the model's limit (`firstTextMs` in `answerModel.js`: 8 s to 20 s, and at least 30 s at medium and 60 s at high), Gemini Flash answers instead. Live's own spoken reply is hidden unless both fail. Each answer starts with a `LANE:` line that puts it on the main screen or the follow-up screen, or drops it (`answerLanes.js`, section 7, change 11). Speech that continues a question within 12 s re-answers it in the same card only while that answer is empty or under 5 s old (`questionMerge.js`). Coding mode runs the round prompt for the selected profile (`coding` or any non-round profile: `dsa-coding-skill.md`; `lld`: `lld-skill.md`; `hld`: `hld-skill.md`) as one conversation per problem (`codingSession.js`). Screen analysis outside coding mode uses `gemini-3.8-flash`. An optional Groq key is only used when there is no Live session.

    DevOps / SRE Round is the BYOK exception to the automatic screen and ordinary answer paths above. It starts one incident conversation with the session. Manual Analyze Screen captures use the selected answer model and Thinking effort, with every earlier incident capture and reply included; screenshots are not capped. Spoken and typed questions use the quick setting without Jev or a new screenshot. Follow-ups use SIDE; captures use MAIN. Live's spoken fallback stays off for incident answers. Custom Instructions are not sent with incident answers. DSA uses a separate conversation and the existing Python prompt, then returns to the incident on exit. See changes 20 and 21.

    Experience / Resume Round is the other session round. It answers questions about the user's own work from **My background**, the resume, projects and history pasted in AI Customization (`experienceContext`). The answer model gets `src/prompts/experience-skill.md` plus that text under today's date, read on every answer, and the whole interview is one conversation. Custom Instructions and the coding instruction are not sent, and Live gets a short listener prompt without the background. Spoken and typed questions use the quick setting without Jev or an automatic screenshot; Analyze Screen adds the screenshot at the selected Thinking effort. A fact the background lacks comes back as a `FILL IN:` line plus a gap in square brackets. The mode starts only in BYOK and only with a background saved. See change 22.

    "Speaker + My Microphone" (`audioMode: 'both'`) is how answers learn what the user actually said. The microphone has its own capture node and IPC channel (`send-mic-frame`); it never reaches Live and never triggers an answer. Each utterance is written down and added to the active conversation as `I said: ...` (a session round or coding conversation), or to `mySpeechHistory` for normal answers, where the context labels each turn `Question:` / `Suggested answer:` and each utterance `I said:`. Every answer then gets `MY_SPEECH_INSTRUCTION`: what I said wins over the suggestion, and a follow-up is about what I said. A question waits up to 2.5 s for what I said just before it. See change 23.

    Why: every Live model can only answer by speaking, so the overlay used to show a short transcript of speech. In a 2026-10-07 comparison with the same prompt, Live models gave 114 to 367 words, `gemini-3.8-flash` gave 365 to 412 words with more depth, and `gemini-3.1-pro-preview` took 13 to 18 s to start. `gemini-3.8-live-extended-thinking` refuses this app's setup unless `thinkingConfig` is set and the `search_meeting` tool is `NON_BLOCKING`.

- `local`: Ollama plus Whisper through `@huggingface/transformers`.

### 3.3 Audio: macOS and Windows use different code

This is the most important fact for the Windows problem. The working Mac setup never runs the Windows audio path.

```text
macOS (works):
  SystemAudioDump binary (24 kHz stereo) -> main: startMacOSAudioCapture (gemini.js:1445)
      -> enqueueLivePcm -> Gemini Live
  plus liveGapFiller.start() (gemini.js:1480), which adds a low noise floor when frames stop

Windows (never run on Windows):
  renderer: getLoopbackStream() -> navigator.mediaDevices.getDisplayMedia (renderer.js:633)
      -> main: setDisplayMediaRequestHandler -> { video: sources[0], audio: 'loopback' } (window.js:149)
      -> AudioContext + AudioWorklet (renderer.js:650, src/audio-worklet.js)
      -> IPC 'send-audio-frame' -> validateAudioFrame -> routeAudioFrame (gemini.js:1755)
      -> enqueueLivePcm -> Gemini Live
  no gap filler

Microphone in "Speaker + My Microphone" (both platforms, checked on macOS only):
  renderer: getMicrophoneStream() -> its own AudioWorklet node -> IPC 'send-mic-frame'
      -> main: SpeechSegmenter (mySpeech.js), ignored while enqueueLivePcm sees interviewer audio
      -> gemini-3.1-flash-lite transcript -> "I said: ..." in the conversation; never Live
```

### 3.4 Where data lives on Windows

- Settings: `%APPDATA%\cheating-daddy-config\` (`config.json`, `credentials.json`, `preferences.json`, `keybinds.json`, `limits.json`, `history\`). `credentials.json` holds API keys in plain text (`apiKey` for Gemini, `openrouterKey`, `groqApiKey`). Never commit or upload it.
- `preferences.json` also holds `experienceContext`, the background the Experience / Resume Round answers from. Paste it again on each machine.
- Performance diagnostics: `app.getPath('logs')\diagnostics\performance.jsonl`, normally `%APPDATA%\cheating-daddy\logs\diagnostics\` in a dev run. A line is written every 15 s and includes `global.getMeetingDiagnostics()` (`gemini.js:246`): provider mode, audio queue, `audioGapsFilled`, `liveUnansweredTurns`, `liveStalledTurns`.
- Settings are per machine. On a new Windows PC, enter the Gemini and OpenRouter keys and paste the custom prompt again.

## 4. Windows investigation (2026-10-06)

### 4.1 How it was investigated

The Mac session could not run Windows. Seven agents worked in parallel on the code, the git history, the upstream diff, all 367 upstream issues and 116 pull requests, and Mac-side reproductions: npm installs that simulate Windows, and an Electron 44 harness that forced the Windows capture path. Their raw JSON reports are in `docs/windows-investigation/`. This file is the reviewed summary. Where a raw report disagrees with this file, trust this file. For example, some reports call the `git+ssh` lockfile entry a risk, but a reproduction showed it is not.

### 4.2 Key facts

- None of the fork's Windows work has run on Windows. `docs/windows-performance-report.md` says "Windows visibility and two-hour readiness remain unverified". `tests/windows-smoke.spec.js` skips itself outside Windows. The Windows commits were written and checked on a Mac.
- Most upstream "does not work on Windows" issues were not Windows bugs. #168 (41 comments), #176, #318, #452 and #339 came from Google retiring Gemini models. This repo already avoids that by using `gemini-3.8-live` and `gemini-3.8-flash`.

### 4.3 Stage A: the app does not open (running from source)

A1. `npm start` compiles `uiohook-napi` from C++ source. Likely blocker, introduced by the fork.

- `forge.config.js:30` has `rebuildConfig: {}`, so `electron-forge start` runs `@electron/rebuild` 3.7.2 on native modules before it opens a window.
- `@electron/rebuild` only accepts prebuilt binaries named `electron.napi.node` or `node.napi.node` (`node_modules/@electron/rebuild/lib/module-type/prebuildify.js:49-50`). `uiohook-napi` ships `prebuilds/win32-x64/uiohook-napi.node`, so the lookup fails and it compiles libuiohook with node-gyp.
- That needs Visual Studio 2019 or 2022 with the "Desktop development with C++" workload, plus Python. The bundled `@electron/node-gyp` 10.2.0-electron.1 only recognises VS 2017, 2019 and 2022 (`lib/find-visualstudio.js`), so a machine with only VS 2026 fails too.
- A rebuild error aborts `npm start` at "Preparing native dependencies" (`node_modules/@electron-forge/core/dist/api/start.js`). No window appears.
- Proof that the compile happens: on the Mac, Xcode built `node_modules/uiohook-napi/build/Release/uiohook_napi.node` for Electron 44.3.0, and every `npm start` printed "Preparing native dependencies: 1 / 1".
- `uiohook-napi` was added in commit `17e6740`. Upstream has no native modules, so upstream does not hit this.
- Fix: F1.

A2. Node older than 22.12 cannot download Electron 44. Likely blocker, introduced by the fork.

- Electron 44.3.0 requires Node 22.12 or newer. It downloads its binary lazily on the first `require('electron')`, using ESM-only packages.
- On Node 20.18.1, `npm ci` succeeds with only `EBADENGINE` warnings. The first `npm start` then fails with `ERR_REQUIRE_ESM` and "Electron failed to install correctly". This was reproduced.
- Commit `309fadf` moved Electron from 30 to 44.3.0. Upstream is still on Electron `^30.0.5`.
- Fix: F2.

A3. Windows 11 Smart App Control can block Electron's unzip step. Possible.

- `@electron-internal/extract-zip` loads an unsigned native `.node` file. With Smart App Control on, Windows can refuse to load it (electron/electron#52481), so `node_modules\electron\dist` never appears.
- Workaround: unzip `electron-v44.3.0-win32-x64.zip` from `%LOCALAPPDATA%\electron\Cache` into `node_modules\electron\dist` and write `electron.exe` into `node_modules\electron\path.txt`.

### 4.4 Stage B: the app opens but never answers

B1. A fresh Windows profile starts in Cloud mode. Likely if nobody switched modes.

- `providerMode` is missing from `DEFAULT_PREFERENCES` (`src/storage.js:20-35`). `CheatingDaddyApp.js:748`, `MainView.js:541` and `renderer.js:697` fall back to `'cloud'`.
- Cloud mode needs a cheatingdaddy.com invite code and never uses the Gemini key. The Mac already has `"providerMode": "byok"` saved.
- Upstream changed the default to `byok` in `cdedc66`. This repo does not have that change.
- Workaround: click "Use your API keys" on the start screen. Fix: F3.

B2. Start can hang forever in the screen-capture handler. Possible, depends on the machine.

- `window.js:149-156` calls `desktopCapturer.getSources({ types: ['screen'] }).then(sources => callback({ video: sources[0], audio: 'loopback' }))` with no `.catch` and no check for an empty list.
- If `getSources` rejects or returns nothing (two graphics cards, Remote Desktop, driver problems), `getDisplayMedia` never settles. `startCapture` never returns, the session stays in "starting", and every later Start says a meeting is already starting until the app restarts.
- The hang was reproduced on Electron 44 on the Mac with the handler forced on. The Mac never reaches this code in normal use.
- `{ useSystemPicker: true }` only does anything on macOS 15+ and is ignored on Windows.
- Upstream has fixes in PRs #431, #298 and #279. None are merged. Fix: F4.

B3. Windows loopback records only the default playback device. Possible.

- Chromium's Windows `loopback` capture uses the default console render endpoint. If Zoom, Teams or a Bluetooth headset in hands-free mode plays through another device, Gemini hears silence and no error appears.
- This matches upstream #161 (no audio on three Windows PCs).
- Workaround: set the meeting app's speaker to the Windows default output device. Code idea: warn when several seconds of frames are all zero.

B4. Turn ending only works on Mac. Possible, unverified.

- `src/utils/liveAudioGapFiller.js:1-3` says Gemini 3.8 Live only closes a turn while trailing audio keeps arriving, ignores `audioStreamEnd`, and that digital zeros are avoided on purpose.
- Commit `9043400` removed the old `audioStreamEnd` signal, which ran on all platforms, and added the gap filler. The filler only starts in the Mac path (`gemini.js:1480`).
- On Windows the AudioWorklet keeps sending a frame every 40 ms, and silence arrives as exact zeros (confirmed in the harness). If Gemini does not close a turn on zeros, Windows transcribes the question but never answers.
- Since 2026-10-07, answers are triggered by Live's input transcription, not by Live finishing its own reply, which lowers this risk. Input transcription still waits for Live to detect the end of speech, so the risk is not gone.
- Fix: F5. Apply it only after confirming the symptom (runbook 5.6).

B5. Audio failures are hidden.

- If loopback capture fails, `startCapture` still returns success and only sets the status "Audio unavailable — text and Analyze Screen still work" (`renderer.js:734-737`). The meeting looks active but can never answer.
- Fix: F6.

### 4.5 Smaller Windows issues

- Local mode can crash on Windows. Whisper uses `device: 'auto'` (`src/utils/localai.js:184`), which tries DirectML (upstream #239, #421, #373; PRs #298, #315, #434). Fix: F7.
- A single tap of Alt hides the overlay (`overlayVisibility.js:23-25`). The hidden window is not on the taskbar, so it can look like the app vanished. `Ctrl+\` and the tray "Show" item bring it back.
- The default Windows shortcuts take Ctrl+Arrows, Ctrl+M, Ctrl+Enter, Ctrl+[, Ctrl+], Ctrl+Shift+Up/Down and Ctrl+Shift+E in every app (`window.js:249-264`). `globalShortcut.register` return values are ignored, so a shortcut that another app already owns fails silently.
- The 1 fps desktop video track from `getDisplayMedia` stays alive for the whole meeting, although nothing uses it (`renderer.js:635`). Stopping the video tracks after the stream opens keeps audio working (tested on Electron 44).
- Fixed 2026-11-26 (change 23): "Both Speaker and Microphone" used to average the two sources in the worklet, which halved each level. The microphone now has its own node and channel.
- The main-process WebSockets ignore the Windows system proxy. On a corporate network that requires a proxy, the Live socket cannot open.
- IPC handlers are registered after the tray and diagnostics start (`src/index.js:113-118`). If either throws, the window loads but every IPC call fails.
- All platforms: `gemma-3-27b-it` is retired (upstream `998a056` renamed it to `gemma-4-26b-a4b-it`). It is still used at `gemini.js:871,892` and `src/storage.js:40,315,335`, only in the non-Live Gemma fallback. Fix: F8.

### 4.6 Checked and fine (do not re-investigate)

- `npm ci` works without GitHub SSH keys and without git. npm fetches the `git+ssh` `@electron/node-gyp` lockfile entry over HTTPS.
- npm 11's "install scripts not yet covered by allowScripts" message is only a warning. The scripts still run.
- Windows prebuilt binaries exist for `uiohook-napi` (win32-x64 and win32-arm64), `onnxruntime-node` and sharp (`@img/sharp-win32-x64`).
- Window creation on Windows (opaque window, `show: true`, skipTaskbar, screen-saver level), the tray `.ico`, the settings path and history file names are fine.
- `pkill` and SystemAudioDump only run on macOS.
- The four earlier Windows fixes (`1a26363`, `79d63b2`, `133406a`, `309fadf`) are intact on master. The renderer `require()` paths resolve.
- The Windows audio IPC contract matches. In the forced harness the main process accepted 144 of 144 frames at 16 kHz.
- All 66 unit tests pass on macOS (`npm test`).

### 4.7 Upstream comparison

| Upstream commit              | What it does                                                                                         | Matters here                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `cdedc66` cleanup            | Default provider `byok`, converts `cloud` to `byok`, window size changes                             | Yes, cause B1                                                    |
| `998a056` (#385)             | `gemma-3-27b-it` to `gemma-4-26b-a4b-it`, Live model to `gemini-3.1-flash-live-preview`              | Only the Gemma name is stale here (F8). This repo uses 3.8 Live. |
| `c85ff3e` uwu                | BYOK models configurable in `config.json`, transport event logger                                    | No                                                               |
| `800df4d` yay                | Native llama.cpp/whisper.cpp runtime replaces Ollama and transformers.js; removes those dependencies | Local mode only (F7)                                             |
| `23c8a84` cleanup            | UI cleanup                                                                                           | No                                                               |
| `452cf2d`                    | Version 0.8.0                                                                                        | No                                                               |
| `3cccc36` fix: refine window | Window behaviour tweak                                                                               | No net change on Windows                                         |

The fork's own big changes: Electron 30 to 44.3.0 (A2), `uiohook-napi` (A1), the opaque Windows window, Alt hide, the tray, the AudioWorklet audio path, Gemini 3.8 Live, code cards and the Mac-only gap filler (B4). This repo has every merged upstream PR except #385.

Upstream Windows issue patterns:

| Pattern                                         | Issues                       | Known fix                                     | Here                               |
| ----------------------------------------------- | ---------------------------- | --------------------------------------------- | ---------------------------------- |
| No system audio                                 | #161, #117, #126, #207, #462 | PR #186 (not merged), use the default speaker | Partly                             |
| Screen capture fails, Start or screenshots hang | #198, #172, #177, #366       | PRs #298, #431, #279 (not merged)             | No (F4)                            |
| Setup.exe install fails                         | #206, #383, #422, #165       | None documented                               | Source runs have A1 and A2 instead |
| Local AI crash                                  | #239, #421, #373             | PRs #434, #315 (not merged)                   | No (F7)                            |
| Taskbar and stealth                             | #204, #223, #217             | skipTaskbar                                   | Taskbar fixed                      |

## 5. Windows runbook: diagnose live

Run everything in PowerShell from the repo folder. Keep the terminal output, because main-process logs only appear there.

### 5.1 Check prerequisites

```powershell
node -v          # must be v22.12.0 or newer (cause A2). Node 24 LTS is recommended.
npm -v
git --version
python --version # only needed if native modules get compiled (cause A1)
# Visual Studio C++ tools: 16.x = VS 2019, 17.x = VS 2022, 18.x = VS 2026 (not supported by the bundled node-gyp)
& "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationVersion
# Smart App Control: 0 = off, 1 = on, 2 = evaluation (cause A3). A missing value means it is not present.
Get-ItemProperty HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy -Name VerifiedAndReputablePolicyState
```

### 5.2 Install and start

```powershell
git clone https://github.com/raghav-rathi/PersonalizedNotetaker.git
cd PersonalizedNotetaker
npm ci
npm start 2>&1 | Tee-Object -FilePath start.log
```

| What you see                                                              | Cause                  | Next                                                                                      |
| ------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------- |
| Stops at "Preparing native dependencies" with gyp or Visual Studio errors | A1                     | Apply F1, run `npm start` again                                                           |
| "Electron failed to install correctly" or `ERR_REQUIRE_ESM`               | A2 (or A3 on new Node) | Install Node 22.12 or newer, delete `node_modules\electron`, run `npm ci` again, apply F2 |
| The Electron zip downloads but never extracts                             | A3                     | Manual unzip (4.3, A3)                                                                    |
| A window opens                                                            | Stage A is fine        | Go to 5.3                                                                                 |

Quick A1 check without changing code: `npx electron .` starts the app without Forge's rebuild step. If that opens the app and `npm start` does not, A1 is confirmed.

### 5.3 First run in the app

1. On the start screen, check the title. "Cheating Daddy Cloud" means cause B1. Click "Use your API keys".
2. Paste the Gemini API key.
3. Open AI Context, then Custom Instructions, and paste `docs/prompts/interview-prompt.txt`.
4. Leave Settings, Audio Mode on "Speaker Only (Interviewer)".
5. Press the Start button or Ctrl+Enter.

### 5.4 After pressing Start

| What you see                                                                   | Cause                        | Next                                                    |
| ------------------------------------------------------------------------------ | ---------------------------- | ------------------------------------------------------- |
| Stays on the start screen, and pressing Start again says a meeting is starting | B2                           | Apply F4                                                |
| Status "Audio unavailable — text and Analyze Screen still work"                | Loopback failed (B2, B3, B5) | Read the warning in the status bar, open DevTools (5.5) |
| "Listening", but nothing happens when audio plays                              | B3 or B4                     | Go to 5.6                                               |
| Answers appear                                                                 | Audio path works             | Test Analyze Screen, typed questions, hide and show     |

### 5.5 Renderer logs (DevTools)

The app has no DevTools shortcut. For a debug run, temporarily add this line after `mainWindow.loadFile(...)` in `src/utils/window.js`. Do not commit it.

```js
mainWindow.webContents.openDevTools({ mode: 'detach' });
```

Another option: start with `npx electron . --remote-debugging-port=9222` and open `edge://inspect` in Edge.

### 5.6 Audio device (B3) or turn ending (B4)?

1. In Windows Settings, System, Sound, note the default output device. Set Zoom, Teams or the browser to play through it. Avoid Bluetooth hands-free.
2. Play a recorded interview question, for example a YouTube video, through those speakers.
3. To see what reaches Gemini, temporarily add logs. Do not commit them.
    - In `ingestLiveInputTranscription` (`gemini.js:123`): `console.log('[live input]', incoming);`
    - In `routeAudioFrame` (`gemini.js:1755`): count frames whose samples are all zero, and log the count every 100 frames.
4. Read the result:
    - Every frame is zero while audio plays: B3. Fix the device routing.
    - Input transcription appears, but no answer and no "Saved conversation turn" line: B4. Apply F5.
    - No transcription and no non-zero frames: capture failed (B2 or B5). Check the DevTools console.

On the Mac, every turn logs "Gemini Live answer stalled without turnComplete; finishing the turn". That is normal with `gemini-3.8-live`. The watchdog closes the turn 3 s after the last answer text.

## 6. Fixes (apply after confirming the cause)

F1 (A1). Stop Forge from compiling `uiohook-napi`. In `forge.config.js`:

```js
    // uiohook-napi ships N-API prebuilds (prebuilds/win32-x64/uiohook-napi.node) that load in Electron 44.
    // @electron/rebuild 3.7.2 does not recognise that file name and would compile it, which needs MSVC and Python.
    rebuildConfig: { ignoreModules: ['uiohook-napi'] },
```

Upstream PR #474 uses `rebuildConfig: { onlyModules: [] }` and was tested in a packaged Windows x64 app. Either works. If a failed compile left a `node_modules\uiohook-napi\build` folder, delete it, because node-gyp-build prefers `build\Release` over the prebuilds. Verify: `npm start` no longer compiles anything, the log has no "uiohook-napi unavailable; Option tap hide is disabled" warning, and a single Alt tap hides the window.

F2 (A2). Enforce Node 22.12 or newer. Add `"engines": { "node": ">=22.12.0" }` to `package.json` and a `.npmrc` containing `engine-strict=true`, and mention it in the README. npm then fails early with a clear message, not later at `npm start`.

F3 (B1). Default to BYOK, as upstream `cdedc66` does. Add `providerMode: 'byok',` to `DEFAULT_PREFERENCES` in `src/storage.js`. `getPreferences()` merges the defaults (`src/storage.js:254-257`). Also change the three `|| 'cloud'` fallbacks (`CheatingDaddyApp.js:748`, `MainView.js:541`, `renderer.js:697`) to `|| 'byok'`.

F4 (B2). Make the capture handler always answer. In `src/utils/window.js`:

```js
session.defaultSession.setDisplayMediaRequestHandler(
    (request, callback) => {
        desktopCapturer
            .getSources({ types: ['screen'] })
            .then(sources => {
                if (!sources.length) throw new Error('No screen source available');
                callback({ video: sources[0], audio: 'loopback' });
            })
            .catch(error => {
                console.error('Display media request failed:', error);
                try {
                    callback({});
                } catch {}
            });
    },
    { useSystemPicker: process.platform === 'darwin' }
);
```

`callback({})` makes the renderer's `getDisplayMedia` reject with `AbortError`, and the next request works. It can also throw in the main process, which is why it is wrapped. Also add a timeout to `getLoopbackStream` (`renderer.js:633`), so a hung request turns into "Audio unavailable":

```js
async function getLoopbackStream(sampleRate, timeoutMs = 8000) {
    const request = navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 1, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: { sampleRate, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
            request.then(stopStream).catch(() => {});
            reject(new Error('System audio capture timed out'));
        }, timeoutMs);
    });
    try {
        return await Promise.race([request, timeout]);
    } finally {
        clearTimeout(timer);
    }
}
```

F5 (B4, only if confirmed). Make turn ending work on every platform.

1. Start the filler when a BYOK Live session starts. In the `initialize-gemini` handler (`gemini.js:1797`), after `geminiSessionRef.current = session;`, add `liveGapFiller.start();`. `close-session` already stops it through `stopMacOSAudioCapture()`, which has no platform check.
2. In `routeAudioFrame` (`gemini.js:1755`), do not forward frames that are exact digital silence. The filler then sees a gap and sends its noise floor.

```js
function isDigitalSilence(pcm) {
    for (let offset = 0; offset + 1 < pcm.length; offset += 2) {
        if (pcm.readInt16LE(offset) !== 0) return false;
    }
    return true;
}
// In routeAudioFrame, before enqueueLivePcm:
//     if (isDigitalSilence(pcmBuffer)) return { success: true, provider: 'gemini', skipped: 'silence' };
```

Verify: play a question through the default speakers, an answer arrives, and `audioGapsFilled` rises in the diagnostics file.

F6 (B5). Make audio failures visible. When `startCapture` ends with no `system` input in `speaker_only` mode, show a persistent error card with the warning text (the DOMException name and message), not only the status line. Log it too.

F7. Local mode on Windows: `device: process.platform === 'win32' ? 'cpu' : 'auto'` in `src/utils/localai.js:184`.

F8. Replace `gemma-3-27b-it` with `gemma-4-26b-a4b-it` in `src/utils/gemini.js` (lines 871 and 892) and `src/storage.js` (lines 40, 315 and 335).

Optional: stop the unused video track right after `getLoopbackStream` resolves: `mediaStream.getVideoTracks().forEach(track => track.stop())`.

After any fix, run `npm test`, then repeat the matching runbook step on Windows.

## 7. Changes in this handover, and why

Commits on top of Rohit's `8c49d85`:

1. `e310efb feat: let custom instructions set interview answer length` (`README.md`, `src/utils/prompts.js`, `src/utils/geminiLiveSessionConfig.js`). These edits were already uncommitted in the Mac working copy before the Windows investigation. They were committed unchanged.
    - What: the Job Interview profile no longer forces answers of 1 to 3 sentences and follows the length in Custom Instructions. The code-card instruction no longer tells Gemini to keep the spoken answer to "two or three short sentences". The README explains how to ask for long answers.
    - Why: the owner wants long spoken answers, about 6 to 7 minutes for behavioral questions.
2. `6cab7a2 docs: add long-answer ASD-STE100 interview prompt` (`docs/prompts/interview-prompt-ste100.txt`, 1,207 words). Replaced on 2026-10-07 by change 5.
    - What: the owner's custom instructions. They ask for long answers (13 to 14 paragraphs for behavioral questions), ASD-STE100 Simplified Technical English, a six-part story structure and truth rules, and they map the owner's resume stories to common behavioral questions.
    - Why: answers were too short. The previous 67,792-word custom prompt told the model to use 180 to 350 words, and its appendix said 60 to 120 seconds. It was also too large for the live model to follow.
    - Results on the Mac: with earlier, longer versions of this prompt, direct Gemini Live tests gave behavioral answers of 377, 716, 889, 685 and 511 words. They did not reliably reach 900 words, and some included details that are not in the owner's record. In a real session with this final version, technical questions got answers of 90 to 150 words, because its length rules only cover behavioral questions. The STE rules are only partly followed.
    - The app stores it in `preferences.json` (`customPrompt`). Paste it into AI Context, Custom Instructions on each new machine.
3. `134f5ff docs: add raw Windows investigation reports` (`docs/windows-investigation/*.json`).
4. `docs: rewrite AGENTS.md as Windows handover` (this file). The previous AGENTS.md said there were no automated tests and presented React, shadcn and TypeScript rules as current. Both were out of date. Its long-term plans are kept in section 10.
5. 2026-10-07 `feat: answer every question with gemini-3.8-flash` and `docs: replace interview prompt with a long, natural-voice version`.
    - What: in BYOK mode every question goes to `gemini-3.8-flash` (section 3.2). The old code-only card, the typed-question queue (`boundedTurnQueue.js`), the "no answer for a typed turn" timer and the `needsCodeAnswer` heuristic were removed, because every question now gets a text answer. Typed questions go straight to the text model. `docs/prompts/interview-prompt.txt` (3,434 words) replaces the STE prompt.
    - Why: the owner wants two to three minutes of natural, human-sounding speech for every question. Live's spoken answers were 114 to 367 words and sounded scripted.
    - Prompt rules: 400 to 450 words for every real question (never under 370), contractions and plain speech, no bullet lists, banned resume and AI phrases, stories told only from listed facts with "Not in my facts" notes per story, a present-tense "how I usually work" pattern for missing details, no invented disagreement or mistake stories, placeholders for "why are you leaving" and strengths and weaknesses, and the owner's coding mode (SAY / CODE / LINE COACH / COMPLEXITY).
    - Tests on the Mac: a 13-question prompt battery gave 367 to 537 words for every real question, with no bullet lists or dashes. In the real app, spoken and typed questions got 391 to 534-word answers, and the first text showed 2.4 to 4 s after the question ended. A question spoken in two parts with a 2.5 s pause was merged into one 399-word answer in one card. "Can you hear me?" got one short sentence. Remaining issue: the model still sometimes adds details that are not in the owner's facts, so answers must be read before they are spoken.

6. 2026-10-07 `fix: make interview answers sound like spoken English`.
    - What: rewrote `docs/prompts/interview-prompt.txt` (4,627 words) and the Job Interview profile text in `src/utils/prompts.js`. The profile text now only says to write what the user says out loud and to follow the custom instructions. The old profile text asked for complete, technically grounded answers covering mechanism, data flow, tradeoffs and validation, and to use the candidate's experience. That pushed answers toward essays and resume mentions.
    - Why: the owner said answers still sounded machine-generated, not like a mid-level engineer speaking, and that the resume should come up only when necessary.
    - Prompt rules: five rules at the top (short sentences, contractions, plain words, resume only when the question is about me, 430 to 480 words). A "how I talk" section with plain-word replacements, a bad and a good answer to the same Terraform question, a DaemonSet example, and voice examples for experience, "why are you leaving" and coding answers. A section on when to bring up my background. No lists of three, no essay transitions, and no lessons or habits that aren't in the facts.
    - Tests on the Mac, same 12 questions, old prompt versus new: average sentence length 22.3 to 13.8 words, sentences over 20 words 57% to 14%, Flesch-Kincaid grade 12.2 to 6.6, resume mentioned in 5 of 6 general questions to 0 of 6, average length 401 to 422 words. A blind comparison by a separate model preferred the new answers in 20 of 20 pairs. In the real app, the spoken Terraform question got a 448-word answer with no resume mention, and "Have you worked with HPC or GPUs?" got a 350-word answer built on the listed facts.
    - Remaining issues: "why are you leaving" answers run shorter (323 to 349 words) because the reasons aren't filled in yet. The model still sometimes adds a small detail that isn't in the facts, or a technical claim that's slightly off.

7. 2026-10-07 `docs: fit interview answer length to the question`.
    - What: `docs/prompts/interview-prompt.txt` (about 8,500 words) now sets the answer length by question type instead of two to three minutes for everything. It adds practiced answers for seven likely questions (Terraform vs Python, HPC and GPU experience, why Kubernetes alone falls short for training, gang scheduling, DaemonSet, an on-call story, tell me about yourself), more "Not in my facts" lines, banned endings and openers, and corrections for technical details that came out wrong in testing.
    - Why: the owner said a 400-word answer to "what does a DaemonSet do?" sounds generated. A first version with short answers (about 20 words to name something, 65 for a definition, 140 for a why question) was then too short, so the lengths were set in between.
    - Length policy (about 150 words per minute): naming something 40 to 80 words, definition 100 to 160, why, how and experience 200 to 260, follow-up 60 to 130, story 300 to 380, tell me about yourself 230 to 300, small talk one sentence.
    - How it was tuned: agents wrote 30 realistic, messy test questions (16 for tuning, 14 held back for the final check), a simulated interviewer and a web research agent proposed lengths, and three review rounds by simulated interviewers (a staff SRE, a manager who looks for read answers, an interview coach) scored every answer and proposed prompt changes.
    - Results with the final prompt, two samples each: median words were 62 to name something, 166 for definitions, 190 for why questions, 146 for experience questions, 92 for follow-ups and 220 for stories. Answers about general topics never mentioned the owner's background (0 of 44). In the last review round, 9% of tuning answers and 14% of held-back answers were flagged for an invented detail, down from 25% in the first round. In the real app, the five likely questions and two quick questions spoken back to back with simulated reading time gave seven separate cards, with first text 3.7 to 5.5 s after the question ended. The 12 s question-merge window did not join any of them.
    - Remaining issues: experience questions with few listed facts get 80 to 160 words, some definitions reach about 190 words, longer answers still contain a list of three about 40% of the time, and follow-ups about the owner's own work sometimes add a reason or setting that isn't in his facts.

8. 2026-10-07 `feat: answer with GPT-6 Astra through OpenRouter`.
    - What: when an OpenRouter key is saved (new field on the main screen, stored as `openrouterKey`), `sendTextAnswer` streams the answer from `openai/gpt-6-astra` at low reasoning effort through OpenRouter's chat completions API (`src/utils/answerModel.js`). Gemini Live still listens. If OpenRouter fails or shows no text within 8 s, `gemini-3.8-flash` answers instead; if both fail, Live's spoken answer is shown as before. A request whose answer was replaced by a newer question is cancelled, so it stops being billed. The main screen's unused OpenAI key field was replaced by the OpenRouter field.
    - Why: the owner said the answers themselves were not good enough. Thinking longer did not help Gemini: on 12 interview questions, a blind grader scored `gemini-3.8-flash` at LOW and MEDIUM, `gemini-3.7-flash` and `gemini-3.1-pro-preview` about the same, and the slower ones took 19 to 66 s to start.
    - Model choice: the same 12 questions with the real prompt, graded blind by three judges from different companies (Claude Opus 5.5, GPT-6.1 Sol, Gemini 3.8 Flash). Each candidate was compared with the current model in both orders. GPT-6 Astra was preferred in 83% of comparisons (every judge, including Gemini's), GPT-6.1 Sol in 72% and Claude Sonnet 5.5 in 62%, while GPT-6 Luna lost every comparison. Through OpenRouter, Astra's first text took 1.7 s (median) and 2.6 s (p90), against 3.1 s and 5.7 s for Gemini Flash that day.
    - Cost: each Astra answer cost $0.025 to $0.041 in the real app. A 1.5-hour interview is about $3 of answers plus about $2 of Gemini Live listening (measured at 2 to 4 cents per interviewer turn, because Live re-bills the 12,600-token prompt every turn and speaks a hidden 30 s reply).
    - Tests: 10 new unit tests in `answerModel.test.js` (stream parsing across chunk boundaries, cost reporting, a failure mid-stream, a rejected key, screenshot attachment, the fallback cases, the first-text timeout and cancellation). In the real app, five spoken interview questions, one more spoken question and one typed question were all answered by Astra, one card each, with first text 2.7 to 6.0 s after the question ended. With an invalid OpenRouter key, Gemini answered both test questions and the log recorded the 401.

9. 2026-10-07 `docs: shorten interview answers by about a fifth`.
    - What: the length targets in `docs/prompts/interview-prompt.txt` went down about 25% (naming something 30 to 60 words, definition 80 to 120, why/how and experience 150 to 200, scenario 170 to 230, story 200 to 280, tell me about yourself 160 to 220), and the practiced answers were trimmed to match.
    - Why: the owner asked for slightly shorter answers.
    - Tests: the same 14 interview questions answered by GPT-6 Astra before and after. Total length went from 3,048 to 2,417 words (21% shorter), and 13 of 14 answers landed inside their new range.

10. 2026-10-07 `docs: add the deeper-answer prompt draft`.
    - What: `docs/prompts/interview-prompt-deeper-draft.txt`, a prompt written from scratch around what interviewers reward (answer first, the mechanism underneath with real component names, one concrete scenario, the tradeoff), combined with the current voice rules, background facts and practiced answers. It is not installed.
    - Results: 14 questions answered by GPT-6 Astra with the current prompt and with this draft, compared blind in both orders by Claude Opus 5.5. The draft gave the stronger interview answer in 17 of 28 comparisons, but sounded more like a real person in only 6 of 28. Its length targets and practiced answers predate change 9, so they need shortening before use.

11. 2026-10-09 `feat: add a follow-up screen, a DSA coding mode and an answer model switch`.
    - Two answer screens (`answerLanes.js`, `CheatingDaddyApp.js`, `AssistantView.js`). Every text answer starts with `LANE: MAIN`, `LANE: SIDE` or `LANE: NONE`, which the app strips. Main answers and coding steps go to the main screen. Follow-up questions get short answers on a second screen, and the overlay jumps there; Cmd+Option+Left and Cmd+Option+Right (Alt+Shift+Left/Right on Windows) switch screens. Each screen keeps its focused card and scroll position. A NONE reply is cancelled as soon as its first line arrives, and "okay", "mm-hmm" and similar never reach a model (`isBackchannel`). A new main answer cancels the main and follow-up answers still streaming; a follow-up cancels only an older follow-up.
    - Question merge: speech joins the previous question only while its answer is empty or under 5 s old (`isReplaceableAnswer`), so the card being read is never rewritten. A merged question picks its screen again.
    - Coding mode (`codingSession.js`; `src/prompts/dsa-coding-skill.md` is the app's version of the owner's DSA skill, and his original file stays unchanged outside the repo). Cmd+Option+1 takes a screenshot and starts Part 1. Cmd+Option+2 to 6 are Part 2, start coding, next step, full code and dry run, and Cmd+Option+9 or typing `exit` leaves. Typing `new problem` with pasted text also starts it. Interviewer speech goes in as `they said:`, hotkeys and typing as `command:`, and Analyze Screen as `screen:` with the screenshot. Each problem is one conversation, sent in full every turn so the prompt cache keeps hitting. A follow-up that changes printed code adds an `UPDATE:` part, shown on the main screen as a "Changed after ..." card without moving the user's place. Live's spoken fallback is off in coding mode.
    - Answer model switch on the start screen (`ANSWER_MODELS` in `answerModel.js`, saved as `answerModel` in `preferences.json`, read when a session starts). Each model goes to its maker's servers first (`provider.order`), and the system prompt is a cache breakpoint; for Opus the newest coding turn is one too, because Anthropic only caches up to a marked block.
    - Display: SAY, SPEAK and WRITE labels are hidden, and LISTEN, ACTION, CODE, LINE COACH and COMPLEXITY become small labels (`formatAnswerForDisplay`). Cards are labelled with the question that produced them.
    - Why: the owner reads answers aloud while he types in the interview editor, so an interruption must not replace the answer he is reading. He used to run the coding skill by hand in ChatGPT.
    - Tests: 91 unit tests. In the real app with GPT-6.1 Sol, a main question went to the main screen, a follow-up jumped to the follow-up screen, Cmd+Option+Left returned to the same card, "Okay, makes sense" produced nothing, and a new topic went back to the main screen. The coding round has not been completed in the real app: the test screenshot showed another window, so the model asked for the problem. In a direct comparison with the app's prompts (16 interview answers and 7 coding steps per model), Astra showed its first text after a median 1.4 s (p90 2.8 s) at 2.4 cents per answer, and Opus at medium effort after a median 5.2 s (p90 13.8 s, slowest 20.7 s) at 1.5 cents. Opus put 2 of 23 replies on the wrong screen and wrote longer follow-up answers.
    - Known risks: while the app runs, Cmd+Enter in any app triggers Analyze Screen, and a test capture sent a LinkedIn page that way. Cmd+Shift+E (Emergency Erase) is also VS Code's Show Explorer. The Windows keys are untested.

12. 2026-10-09 `feat: add type-along for coding steps`.
    - What: in coding mode, the focused card on the main screen is split into the lines inside its fenced blocks, code and pads (`typeAlong.js`). A strip under the answers shows the current line large, with the line before and after it. Each plain Enter pressed in any app moves it one line on: `optionTapMonitor.js` passes Enter from the existing `uiohook-napi` key hook, but only while the overlay reports the strip as showing (`type-along-active` IPC). Cmd+Option+Up/Down (Alt+Shift+Up/Down) step back and forward. Each card keeps its own line, so a follow-up question or going back to an older card doesn't lose the place. A new answer now also stays pinned to the top of the view while it streams in. Before, it was revealed once while still too short to scroll there, so it stayed at the bottom.
    - Why: the owner reads code off the overlay while typing it in the interview editor. One line at a time, with its reason, keeps his eyes in one place, lets him explain each line as he types it, like someone coding for real, and needs no key press beyond Enter.
    - Tests: 94 unit tests. In the real app with GPT-6 Astra and TextEdit standing in for the editor (the problem shown in TextEdit, Cmd+Option+1 for a new problem, then Part 2, start coding and next step, with each line typed by System Events): every Enter moved the strip one line; Cmd+Option+Down and Up moved it as expected. A spoken counter-question switched to the follow-up screen and hid the strip, and Cmd+Option+Left brought it back on the same line. Typing all 10 lines of hop 1 showed "all 10 lines typed", and the next step started again at line 1. No Enter reached the app before coding mode or after exit. Every new card started at the top of the view. Five Astra answers cost $0.16.
    - Limits: an Enter that doesn't add a line (accepting an autocomplete suggestion, for example) also moves the strip, and Cmd+Option+Up puts it back. Without the macOS Accessibility permission or `uiohook-napi`, only the Cmd+Option+Up/Down keys move it.
    - Removed on 2026-10-16 by change 13: the strip took space the owner wanted for the answer.

13. 2026-10-16 `feat: add LLD and HLD rounds, split code cards and more answer models`.
    - Round profiles. AI Customization lists **Coding Round (DSA)**, **LLD Interview** and **HLD / System Design**. The profile picks the prompt that runs the Cmd+Option+1 to 6 steps (`loadCodingSkill(profile)` in `codingSession.js`). Other profiles keep the DSA prompt. New `src/prompts/lld-skill.md` (use cases, objects and one flow, code one class per hop) and `src/prompts/hld-skill.md` (requirements and scale, box diagram and one request, deep dives). Coding mode still starts only from the hotkey.
    - Editable prompts. **Edit round prompt** in AI Customization copies the built-in prompt into the settings folder on first use (`ensureUserSkillFile`) and opens it (`open-round-prompt` IPC). The file is read on every turn, so edits apply from the next reply, also in the packaged app. The owner's Mac has `dsa-coding-skill.md` there as a symlink to the repo file, so repo edits apply live.
    - Split cards. A card with code shows the explanation and `trace` walkthroughs on the left and every other fenced block on the right, each column scrolling on its own (`splitCodeColumn` in `answerFormatting.js`, `_setCardBody` in `AssistantView.js`). Same on both screens. The overlay widens from 850 to 1100 px while coding mode is on (`coding-layout` IPC in `window.js`).
    - Prompt shape (all three round prompts). A main step starts with "I can relate this to <approach>, because ..." only when a well-known approach (DSA), pattern (LLD) or architecture (HLD) fits. Part 1 and Part 2 give complete Java, not pseudocode pads. Walkthroughs go in a `trace` block. A follow-up starts with one sentence that can be said as is, then the simple explanation; the "They asked" header is gone. The TEACH lesson cards on the follow-up screen are gone (`splitMainLesson` removed), because the left column now explains the step. Normal-mode follow-ups get the same first-sentence rule (`LANE_INSTRUCTION`).
    - Type-along removed: the strip, the Enter forwarding in `optionTapMonitor.js`, the `type-along-*` IPC and the Cmd+Option+Up/Down keys. A stored keybind for them is ignored.
    - Answer models. Added Claude Sonnet 5.5, DeepSeek V4.1 Flash (DeepSeek V4 Pro can't read screenshots) and Claude Haiku 5.5 (the "cheapest, for testing" label moved from Sol to Haiku). Prices on 2026-10-16 per million tokens in/out: Haiku $0.10/$0.50, DeepSeek Flash $0.04/$0.68, Sonnet $2/$10, Astra $10/$50. The Gemini fallback is unchanged.
    - Tests: 95 unit tests. Direct calls with the real prompts: Haiku on DSA Part 1 started in 1.6 s and cost $0.0012; Sonnet and Haiku follow-ups took 6 to 10 s to start; DeepSeek Flash started in 4 s but took 17 to 68 s to finish; Haiku gave correct LLD and HLD Part 1 shapes. In the real app (Playwright, Coding profile, Haiku): a typed BST problem asking for the optimal answer gave Part 2 with "I can relate this to BST in-order traversal", the explanation and trace on the left and Java on the right; start coding gave a split hop; a typed follow-up opened with a direct answer; the window went 850 to 1100 to 850; first text 2.8 to 11.9 s (the screenshot turn was slowest).
    - Not tested: the LLD and HLD rounds in the real app, spoken questions in a round, and Windows.

14. 2026-10-16 `feat: let the overlay take less screen`.
    - Resizing. The live overlay has invisible handles on its left, right and bottom edges and both bottom corners (`CheatingDaddyApp.js`, `_startResize`). They send screen-coordinate deltas over `overlay-resize-*` IPC, and `window.js` applies `resizeBounds` (`windowBounds.js`) clamped to the work area, at least 320×240. The window stays `resizable: false`, because Electron doesn't promise edge resizing for the transparent macOS panel. The size and place are saved per mode in `preferences.json` as `overlayBounds: {live, coding}` after a resize or a move (`moved` event, debounced), and `view-changed` / `coding-layout` restore them. With nothing saved, live is 850×400 at the top centre and coding is 1100 wide.
    - Layout. Below 760 px a split card stacks, explanation above code; below 600 px the live bar drops the status and the clock. Code in the code column is 0.75em and doesn't wrap.
    - Typing. The message box is hidden in every profile until a printable key or Cmd/Ctrl+V reaches the overlay; that key lands in the box (`_openInputOnType` in `AssistantView.js`). Enter sends and closes it, Escape or leaving it empty closes it. Analyze Screen is a 40 px round button that always floats at the bottom right; its waveform animation already handles a circle.
    - Why: the owner needs to see the problem and the editor while the overlay is up.
    - Tests: 97 unit tests (`resizeBounds`). In the real app (Playwright, Coding profile, Haiku): the right-edge drag took live from 850 to 700 and coding from 1100 to 680, a bottom-left drag moved x by 60 and added 80 px of height, exit and re-entry restored each mode's own bounds, a restart restored the live bounds, typing "h" "i" opened the box holding "hi" and Escape closed it, a typed "new problem ..." plus Enter started coding mode, the 680 px card stacked, and clicking the round button produced an answer. The handles weren't tried with a real mouse.

15. 2026-10-16 `feat: let Jev decide when a question needs the screen`.
    - What: every spoken or typed question, in every profile and in coding mode, goes through `askWithScreenContext` (`gemini.js`). It takes a screenshot locally (`captureScreenStill`), starts the answer without it, and asks Jev (`typesafe/jev-1.14`, OpenRouter Decisions API, `src/utils/screenDecision.js`) for `now` / `wait` / `no` from the question text and the recent heard lines. On `now` (`probabilities.now` ≥ the sensitivity threshold: more 0.3, balanced 0.5, fewer 0.7) the same turn is answered again with the screenshot while the card is still replaceable (`cancelTurn` + resend). A line that announces sharing (`wait`, or `wait` ≥ 0.2) makes the next question within 2 minutes attach a fresh screenshot at once; so does a `VISUAL_TRIGGER_KEYWORDS` match. Cards that got a screenshot are labelled 📷. Settings → Screen Context has the switch (`autoScreenContext`) and the sensitivity (`screenContextSensitivity`), read on every question. With the switch off or no OpenRouter key, the old keyword rule applies.
    - Why: questions like "what about section two?" after a shared doc, or "why a hashmap on line twenty?", need the screen but match no keyword, and the old rule reused an old screenshot.
    - Tests: 101 unit tests (`screenDecision.test.js`). Jev probes: 9 of 10 lines right at 0.5 s and $0.00002 each; the miss, "I'm sharing my Kibana dashboard now", is covered by the share hint. In the real app with Haiku: a knowledge question got `jev no` and no 📷, "why a hashmap on line seven?" got `jev now 0.96` and 📷, "I'm sharing a doc, open it" got `jev wait`, the next question got `pending share` and 📷, and with the switch off the same question got no 📷. In the app Jev took 0.6 to 1.1 s, so its limit is 2 s. The test screen showed the editor, not the planned sample file, so whether answers read the screenshot well wasn't judged.

16. 2026-10-16 `feat: add the Tech Meeting profile with editable meeting context`.
    - What: `profilePrompts.meeting` (shown as **Tech Meeting**) replaces the generic Business Meeting prompt.
        - When it answers (MAIN or SIDE): a question to the user by name (`meetingName`, with fuzzy spellings), a question about the user's own work in the context, or the team stuck on a technical problem. Everything else gets LANE: NONE.
        - Answer shape: a first line that can be said as is, 40 to 120 words, queries in code blocks.
        - Truth rules: only facts from the context or the screen, keep the context's stated limits, say "I'd need to confirm" otherwise.
        - Where the context lives: `meetingName` and `meetingContext` in `preferences.json`, edited in AI Customization (in place of Custom Instructions) or in the overlay's **Context** tab (`_contextOpen` in `CheatingDaddyApp.js`, saved 400 ms after typing stops).
        - `sendNormalAnswer` rebuilds the meeting prompt from preferences on every answer (`buildMeetingContextBlock` in `prompts.js`), so edits apply from the next answer. Gemini Live gets the meeting prompt without the context, because it only transcribes and re-bills its prompt every turn.
        - Jev in meetings (`MEETING_SCREEN_QUESTION` in `screenDecision.js`): `now` only when the answer has to point at something on the shared screen. There is no keyword fast path and no pending-share auto-attach, because meetings share screens and say "can you see my screen?" all the time.
        - `_openInputOnType` now ignores keys typed into other fields.
    - Why: the owner wanted help in work meetings, such as a release review, from a context they can edit inside the app.
    - Tests: 102 unit tests.
        - Jev meeting probe: 11 of 11 after one wording change. A question about what a ticket changed first scored `now` 0.63; with the change, questions about what a ticket did are `no`.
        - Answer probe with the owner's release context, Haiku and Astra, 6 lines each: both models got all six right: answers kept the context's limits (a PROD check still needed, a scenario not seen in UAT, two tickets not to be confused), a log query came in a code block, and a request to someone else and "moving on" got NONE. Haiku first text 0.8 to 1.7 s at $0.0001 to $0.0009; Astra 1.8 to 3.7 s, and each NONE line still cost about $0.0045 on Astra.
        - Real app (Playwright, Haiku, screenshots off): a line typed in the Context tab was saved and used by the very next answer, typing there didn't open the message box, and "Okay thanks, moving on" got no answer.
    - The owner's release context is stored only in their local preferences, never in the repo.

17. 2026-10-18 `feat: pick how hard the answer model thinks on the start screen`.
    - What: a **Thinking** choice under **Answer Model** on the start screen: Low (the default), Medium or High, saved as `reasoningEffort` in `preferences.json` and read when a session starts (`answerModelById(id, effort)` in `answerModel.js`). It sets the reasoning effort of every thinking answer: a new problem, code, a dry run, a changed constraint, "that's wrong", the coding hotkeys and Analyze Screen. Quick answers keep each model's own setting (reasoning off on Haiku and DeepSeek, low on the others). The fixed think settings per model (Astra and Opus at medium, the others at low) are gone. Medium and High give the model at least 30 s and 60 s to show its first text before Gemini answers instead. High adds 12,288 tokens to `max_tokens`: thinking counts against it, and OpenRouter gives an Anthropic model 80% of `max_tokens` to think at high, which would leave an 8,192-token answer about 1,600 tokens. Gemini Flash, the fallback, still thinks at low.
    - Why: the owner wants to choose. Astra at medium took 11.4 s to start a new DSA problem, against 1.4 to 2.8 s at low (the measurements in `answerModel.js`), and low was the owner's earlier choice for Astra (change 8).
    - Tests: 105 unit tests. In the real app with a throwaway settings folder, a fake OpenRouter key, and every OpenRouter answer request caught and refused inside the app, so Gemini answered and nothing was billed: the start screen showed Low, Medium and High with Low selected; picking High saved `reasoningEffort: "high"`; the session logged `thinking: high`; a typed question that Jev couldn't decide asked Astra for `effort: "high"` with `max_tokens` 20,480; with Jev switched off, the next question asked for `effort: "low"` with 8,192. Gemini Flash answered both, but its first text took 54 and 84 s that day.
    - Not measured: how long Medium and High take on each model, so the 30 s and 60 s waits are allowances.

18. 2026-10-19 `fix: keep dropdowns, tooltips and error popups out of screen sharing`.
    - What: content protection (`setContentProtection`) covers only the app window itself. Anything the system draws as a separate window shows in a screen share: a native `<select>` list, a `title` tooltip, a dialog, Electron's uncaught-error box.
        - Every `<select>` draws its list inside the app window with `appearance: base-select` (`inPageSelectStyles` in `selectStyles.js`, used by `MainView.js` and `sharedPageStyles.js`). The open list has a solid theme background. The keys work as before: Space, Enter or an arrow opens it, the arrows move, Enter picks, Escape closes, and typing on a closed list jumps to the matching option.
        - The six `title` tooltips are `aria-label`s now (the sidebar items, End session, the window buttons, Analyze Screen).
        - A crashed or frozen window reloads by itself instead of asking in a dialog. Until the reloaded page reports ready, another failure is only logged, so a page that can't load doesn't reload forever (`recoverFromRendererFailure` in `index.js`).
        - An uncaught main-process error goes to the log and the status bar (`process.on('uncaughtException')`) instead of Electron's modal error box.
        - The Windows tray tooltip shows the product name (`app.getName()`, "Personalized Notetaker") instead of "Cheating Daddy".
    - Why: the owner shared his screen in Google Meet on Windows, and a start-screen dropdown list showed up in the share although the app window didn't. The same fix is on the `devops-mode` branch (`c2287e3`); it came here without DevOps mode.
    - Tests: 105 unit tests and the type check pass. A throwaway Playwright check on the Mac asked the window server which windows the app owns (`CGWindowListCopyWindowInfo`; sharing state 0 is hidden from capture, 1 is captured). Before the fix, seen on `devops-mode` with the same dropdown code, an open list added a captured pop-up menu window, a renderer crash added a captured dialog, and `screencapture` showed the list over the invisible app window. On this branch after the fix:
        - The 9 `<select>` elements on the start screen, AI Customization and Settings computed `appearance: base-select`, and none of those pages has a `title` left. The 10th, the Whisper model list in Local mode, uses the same `MainView.js` rule.
        - With the Answer Model list open, the window server listed only the protected app window, and Playwright's page capture shows the list inside the page.
        - Space, three Down presses and Enter picked GPT-6.1 Sol and saved it; typing `d`, then `g` after a pause, picked DeepSeek, then GPT-6 Astra.
        - Neither an uncaught error nor a renderer crash opened a window, and the crashed window came back by itself.
    - Still visible by design: the Windows tray icon and its right-click menu (a native menu), and whatever the app opens on purpose (Edit round prompt opens a text editor, links open the browser).
    - Not tested: Windows. Blink draws the list inside the page on every platform, so Windows should behave the same.

19. 2026-10-19 `feat: write code in Python instead of Java`.
    - What: the DSA and LLD round prompts (`src/prompts/dsa-coding-skill.md`, `lld-skill.md`) and the coding instruction for normal answers (`CODING_ANSWER_INSTRUCTION` in `prompts.js`) ask for Python. That means `python` code blocks, `#` comments, plain interview Python (loops and conditionals, lists, dicts and sets, `collections.deque` or `heapq` when needed; no clever one-liners, dense comprehensions or lambdas) and descriptive snake_case names. A DSA answer is a plain function with type hints on its signature, or keeps the signature the editor already shows (such as a `class Solution` method).
        - The five DSA examples are rewritten in Python with the same traces. LLD code uses small classes with `__init__`, type hints and an `Enum` for fixed states, and the LLD pads use snake_case names and Python types (`Playlist -> list[Song]`).
        - The LLD profile's "use Java for Amazon" default is gone. A language shown in the editor, written in the custom context or asked for in a command still wins.
    - Why: the owner codes in Python.
    - Tests: 105 unit tests. Gemini 3.8 Flash with the app's own prompts answered in Python in all three paths: a DSA new problem (a `python` block with type hints and `#` comments, then the `trace`), a coding question in a normal interview answer, and an LLD "start coding" step (classes with `__init__`, type hints and an `Enum`).
    - A round prompt copied to the settings folder with **Edit round prompt** before this change still asks for Java and wins over the built-in file. Delete it to get the Python version.

20. 2026-10-28 `feat: add capture-based DevOps incidents on rohit-edits`.
    - The owner now wants DevOps on `rohit-edits`, alongside Python DSA. This is a targeted integration, not a merge of the separate `devops-mode` branch. The start screen has a Mode picker, with DevOps also in AI Customization and History. Cloud and Local cannot start this profile.
    - The loop needs only the existing Analyze Screen button or Cmd+Enter on Mac, Ctrl+Enter on Windows. Each capture appends to `incidentSession` in `gemini.js`, uses the selected answer model and goes to MAIN. Spoken and typed follow-ups reuse the incident on SIDE. No new incident or clipboard shortcuts were added. Ending the session clears incident memory; DSA temporarily uses a separate conversation and preserves the incident for return.
    - `src/prompts/devops-skill.md` adapts the supplied `SKILL_platformsecurityengineer.md`. Natural first-person SDE-2 answers, one ASK NEXT request, flexible evidence order, no premature provider diagnosis or recovery claim, and the source's 400/server_fatal/429, role/issuer, JWT and metric distinctions. Reference facts are preparation only, not already-revealed evidence. Explicit typed study, mock and evaluation requests remain available but are not required for the normal loop.
    - `loadIncidentSkill()` reads the prompt each turn. Edit round prompt uses the DevOps file, while `loadCodingSkill('devops')` still uses Python DSA. A settings-folder DevOps override from the older branch takes priority; remove it to get this built-in version.
    - Verification: 106 unit tests and type check passed. An isolated Electron smoke used synthetic screenshots, intercepted model replies and no network. The Mode selection persisted and computed `base-select`; the button and the existing capture-shortcut callback added two captures to one history; a simulated spoken follow-up went to SIDE while both MAIN answers stayed intact. A DSA detour used a separate Python prompt/history and returned to the two incident screenshots. No new shortcut registrations appeared.
    - One real Gemini Flash probe used the built-in incident prompt and an opening-question image. It returned two sentences with MAIN and ASK NEXT, without later-stage spoilers: 8,623 input tokens, 57 answer tokens and 79 thinking tokens. No paid multi-stage drill, live audio capture or Windows test was run. The offline UI check proves routing and history, not model accuracy over a full interview.

21. 2026-10-28 `fix: make DevOps answers sound spoken and keep them on the incident`.
    - What: incident answers no longer append Custom Instructions as an "About me" block (`sendIncidentTurn` in `gemini.js`); the AI Customization hint for DevOps says so, and the Live prompt (`profilePrompts.devops`) no longer refers to user context. `src/prompts/devops-skill.md` gained a "How it should sound" section with rules from the interview prompt that worked in change 6: short sentences, contractions, evidence said in words instead of log syntax, no markdown or backticks in speech, no essay connectors or lists of three, no repeated points, a read-aloud self-check, and a machine-sounding versus spoken answer to Evidence D. Every reference card now has a spoken "Sounds like" example in that voice. The ASK NEXT lines for stages 0, 1 and 4 are the skill's own again; stage 4 asks for both the OCI validation change and a known-good versus failing header comparison, so the answer doesn't blame the vendor early. Screenshots stay uncapped at the owner's request.
    - Also fixed from the change 20 review: the LLD and HLD prompt assertions in `codingSession.test.js` are back, and the start screen's Thinking hint covers every mode again.
    - Why: the owner said DevOps answers sounded machine-generated, and wanted them about the incident only, with the full screenshot history.
    - Tests: 106 unit tests and the type check pass. The Mac's OpenRouter key expired on 2026-10-26, so the voice check used Gemini Flash, the app's fallback, with two calls per round: the opening question, then a volume and latency card that isn't in the reference case. The first prompt draft gave sentences averaging 16.3 words, one of 31 words and a "First," opener. After tightening the rules, the final round averaged 14.1 and 11.1 words per sentence, with the longest at 23. Neither final answer had backticks, banned phrases or later-stage facts, and the opening asked for the trend and the diff as the skill does. Not checked: GPT-6 Astra, which needs a new OpenRouter key, and Windows.

22. 2026-11-25 `feat: add the Experience / Resume Round`.
    - What: a new profile, `experience`, shown as **Experience / Resume Round** in the Mode picker, AI Customization and History. The user pastes a resume, projects and history once into **My background** in AI Customization (`experienceContext` in `preferences.json`, kept apart from Custom Instructions). The answer model gets `src/prompts/experience-skill.md` plus that text under today's date (`buildExperienceBackground` in `prompts.js`, `roundSystemPrompt` in `gemini.js`), read on every answer. Custom Instructions and the coding instruction aren't sent. Live gets a short listener prompt without the background (`profilePrompts.experience`); its whole setup message was 2,168 characters.
    - One conversation per session. The DevOps conversation object now serves both profiles: `incidentSession` is `roundSession`, `sendIncidentTurn` is `sendRoundTurn`, `loadIncidentSkill()` is `loadSessionSkill(profile)`, and `src/utils/sessionRounds.js` lists the two session rounds for the main process and the start screen. Spoken and typed questions use the quick setting with no Jev call and no automatic screenshot. Analyze Screen adds `screen: This is my screen right now.` with the screenshot at the selected Thinking effort. DevOps behaviour is unchanged.
    - Prompt rules: facts about the user only from the background; three kinds of statement (facts about me, technical knowledge in the present tense, how I work); a list of the small inventions to avoid (how something was noticed, who else was there, timing, feelings); one fact stays one sentence; a reply shape of `LANE` line, optional `FILL IN: <what's missing>` line, blank line, speech; a gap in square brackets where the user says the real fact; lengths by question type and the spoken-voice rules from changes 6 to 9; a private check before sending. `FILL IN` shows as a small label (`DISPLAY_LABELS` in `answerFormatting.js`). A fact typed into the overlay counts as background for the rest of the session.
    - Start rule: the mode needs **Use your API keys** and a non-empty background (`startBlocker` in `sessionRounds.js`, used by `MainView.js` and by `handleStart` in `CheatingDaddyApp.js`, which also covers the start hotkey). The start screen shows the reason.
    - Why: the owner wanted a mode for interviews about their own experience, with no DSA or DevOps steps, answered carefully from a background they paste.
    - Tests: 107 unit tests and the type check pass.
        - Prompt probes used Gemini Flash, the fallback model, called the way the app calls it: about 200 short calls. Two made-up people (a detailed backend background, 16 questions in one conversation; a thin frontend resume, 10 questions; a typed-fact conversation, 4 questions) and an empty background.
        - First draft: all four replies with a missing fact put `FILL IN` above the `LANE` line, which the app would have shown as text on the wrong screen. The incident story added "I was on call when the alerts fired". One answer used "First... Second...".
        - Last round, 34 replies: all started with the `LANE` line. `FILL IN` appeared in the 9 replies that needed it (team size, how a fault was found, a conflict story, the reason for leaving, a missing tool twice, a missed deadline, salary) and in none where the fact was written (notice period 60 days, conversion 61% to 66%). "So you led the migration, right?", with the company name garbled, got "No, I didn't lead it" and the written numbers. "How long have you been there?" gave "about four and a half years" from the dates. A question shown in a screenshot of the meeting chat was answered from the written numbers. An empty background gave only gaps in brackets. 2 of the 34 replies still held a small claim that wasn't in the background ("which really mattered for checkout"); the round before, 8 of 34 did.
        - Still seen: a sentence over 25 words in some answers, an occasional list of three, and a dictionary-style first sentence on a general definition question.
        - Real app, isolated copy (throwaway home folder, fake keys, no network, scripted model, fake Live, invisible window): the mode and its hint on the start screen; Start blocked with an empty background (the button and the method the hotkey calls) and in Cloud mode; the background saved from AI Customization with its word count; Edit round prompt created `experience-skill.md` in the settings folder; the Live setup had no background; the first request held the round prompt, the date and the background at depth `quick` with no Jev call; the follow-up request held the earlier turn and reply, and its card landed on Follow-ups with the FILL IN label; a changed background was in the next request; a typed line went in as `command:`; Analyze Screen went in as `screen:` with the image at depth `think`; "Okay." made no model call and stayed in the record; a new session started empty. In the same run DevOps (its prompt, capture text and status) and Job Interview (its prompt wrapper, Jev asked) behaved as before.
    - Not tested: GPT-6 Astra and the other OpenRouter models (the key on this Mac is expired), a real spoken interview, and Windows.

23. 2026-11-26 `feat: hear what I say without answering it`.
    - Problem: the app heard only the interviewer and treated its own suggestion as what the user said. When the user said something else, like a different project, the follow-up was answered about the suggestion. "Both Speaker and Microphone" mixed the user's voice into the Live stream, so the app answered the user's own voice.
    - What: "Both" is now **Speaker + My Microphone**. The renderer gives the microphone its own AudioWorklet node and channel (`send-mic-frame`, which replaced the unused `send-mic-audio-content` handler). In the main process `SpeechSegmenter` (`mySpeech.js`) cuts it into utterances at 700 ms pauses, or at a short pause after 15 s, and ignores frames from 700 ms after to 400 ms before interviewer audio louder than RMS 300 (seen in `enqueueLivePcm`). Each utterance goes to `gemini-3.1-flash-lite` with a JSON schema (`speech`, `text`); a transcript that repeats 60% of the interviewer's recent word pairs is dropped as echo. The text goes into the active `CodingSession` as `I said: ...` (turns now carry `at` and are inserted in time order), or into `mySpeechHistory` for normal answers (`contextRecords()`), and is saved to the session history as a `transcript` record with `speaker: 'me'`. `buildRelevantContext` now labels turns `Question:` and `Suggested answer:`. `streamLanedAnswer` adds `MY_SPEECH_INSTRUCTION` while the mode runs. `askWithScreenContext`, Analyze Screen and the coding hotkeys wait up to 2.5 s (`settleMySpeech`) for speech still being written down; the round path now uses the same `waitingAsks` guard as the Jev path. The experience prompt and `docs/prompts/interview-prompt.txt` no longer say the earlier replies were all said. A refused microphone in this mode leaves a Notice card. Microphone Only and Speaker Only behave as before.
    - Model choice, on generated speech (`say`, written to files): flash-lite took 1.0 to 1.6 s for 9 to 13 s and wrote "Gvector" for pgvector; `gemini-3.8-flash` took 1.9 to 2.7 s and wrote "Qdrant". Asked for plain text, flash-lite wrote "I'm not sure." for silence, hiss and clicks, and "I'm going to be a star." for clicks when told to write a marker; with the schema it answered `speech: false` for all of them. 25 audio tokens a second.
    - Tests: 114 unit tests (segmenting, echo, transcript parsing, turn order, context labels) and the type check pass.
        - Real Gemini Flash, same conversation with and without the `I said` line, 2 follow-ups in each of 2 modes: the app suggested the research agent, "I said" switched to Braindecode. Without it, all follow-ups were about the research agent; with it, all 4 were about the Braindecode port. The Experience round used the background's facts; Job Interview mode followed the switch but filled in technical details, because the saved Custom Instructions don't have the Braindecode facts.
        - Real app, isolated copy (fake keys, no network, scripted model and transcripts, fake Live and system audio, a synthetic microphone fed into the app's own capture code): one 5.3 s clip gave one 5.8 s utterance and one flash-lite call, no card and no answer request, and nothing reached Live; the follow-up request held `they said`, the suggestion, `I said`, then the new question, plus the rules. The clip played over 7 s of interviewer audio gave no transcription call; after they stopped it was heard again. A question asked 300 ms after the clip ended flushed it and waited for a 1.5 s transcription. Job Interview mode showed `Question:`, `Suggested answer:` and `I said:`. Microphone Only still sent the voice to Live; Speaker Only never asked for the microphone. A refused microphone showed the Notice card.
        - The module's own call on the real 12.8 s clip: one utterance, a correct transcript in 1.6 s; hiss gave nothing.
    - Not tested: a real microphone and a real call (echo levels, thresholds and transcription on real speech), GPT-6 Astra (key expired), and Windows.

Not in git (Mac only): the owner's `preferences.json` and API keys, backups of older prompts (`preferences.backup-before-ste-prompt.json`, `preferences.backup-before-humanistic-prompt.json`), and the downloaded Electron binary.

No app code was changed to fix Windows. Change 5 changes how answers are written on every platform, not a Windows fix. The exact Windows symptom is unknown, and none of these fixes can be tested on a Mac. The plan is to confirm the cause on the Windows PC first, then apply only the fixes it needs.

## 8. Commands, tests and conventions

- Install: `npm ci`. Run: `npm start`. Package: `npm run package`. Installer: `npm run make` (the Squirrel Setup.exe must be built on Windows).
- Unit tests: `npm test` (`node --test src/**/*.test.js`). 114 tests, all passing on macOS on 2026-11-26. Node 22+ expands the glob itself, so it also works from cmd and PowerShell.
- Electron smoke tests: `npm run test:electron` and `npm run test:windows` (Playwright `_electron`; they launch the app from source and check that the window renders and can hide and restore; the Windows one is skipped elsewhere). Neither has run on Windows yet.
- Type check: `npm run typecheck` (`tsc -p jsconfig.performance.json`).
- Format only the files you change: `npx prettier --write <files>`. Settings are in `.prettierrc`: 4-space indent, print width 150, semicolons, single quotes. `src/assets` and `node_modules` are ignored.
- Commit messages: short, with `feat:`, `fix:`, `docs:`, `perf:` or `chore:`.
- Never commit `%APPDATA%\cheating-daddy-config`, `credentials.json`, API keys, `node_modules`, `out/` or temporary debug edits such as DevTools lines and extra logs. The repository is private now, but it was public until 2026-10-09.
- Upstream changes: cherry-pick from sohzm/cheating-daddy, inspect the diff, keep messages short, then run the app.

macOS notes:

- System audio needs Screen & System Audio Recording permission for the app that launches it, for example the terminal or editor. Without it, `src/assets/SystemAudioDump` exits with code 1 and the app keeps showing "Listening".
- If `npm start` reports that Electron is missing, run `node node_modules/electron/install.js` with Node 22.12 or newer.
- Packaged app: build with Node 24. On 2026-11-25 that was `env PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run package` (Node 24.21.0; `/usr/local/bin/node` is v19.4.0 on this Mac), and it packaged in about 20 s into `out/Personalized Notetaker-darwin-arm64/`. On Node 26.7 the package step exits 0 without an app while unzipping Electron. The `postPackage` hook in `forge.config.js` signs the bundle as `com.personalized.notetaker` with a local self-signed certificate made once by `bash scripts/setup-mac-signing.sh` (its own keychain, `~/Library/Keychains/notetaker-signing.keychain-db`, added to the user search list). The signature requirement is then "this bundle id and this certificate", the same on every rebuild, so Accessibility and Screen & System Audio Recording survive rebuilds. The keychain was missing on 2026-11-25, so the script made a new certificate. Permissions granted to older builds no longer match it: `tccutil reset All com.personalized.notetaker` was run, and the app needs both permissions granted once more. Without that certificate the hook signs ad-hoc, whose requirement is the code hash: each rebuild then needs `tccutil reset All com.personalized.notetaker` and new grants. Check with `codesign -dr - "<path>/Personalized Notetaker.app"`: it should say `certificate leaf`, not `cdhash`.
- DMG: `npm run make` was not used, because `appdmg`, which `@electron-forge/maker-dmg` needs, is not in `node_modules`. After `npm run package`, copy the app into an empty folder with `ditto`, add `ln -s /Applications Applications` there, then run `hdiutil create -volname "Personalized Notetaker" -srcfolder <folder> -ov -format UDZO -fs HFS+ "out/make/Personalized Notetaker-0.7.0-arm64.dmg"`. The result is about 269 MB and Apple Silicon only. It is not notarized, so expect Gatekeeper to block it on any Mac that downloads it.
- A terminal run borrows the terminal's permissions; the packaged app has its own. The Option hook now starts as soon as Accessibility is granted, and `Cmd+\` always toggles the overlay.
- The packaged app writes its main-process log to `~/Library/Logs/Personalized Notetaker/main.log` (reset at each launch). `[answer]` lines give first-text and done times.

## 9. Security and privacy notes

- The renderer runs with `nodeIntegration: true` and `contextIsolation: false`. AI answers are rendered as unsanitised HTML (`AssistantView.js`, marked with `sanitize: false`). Text on screen or in audio could inject HTML that runs with Node access. Do not widen this. Fixing it is planned work.
- Screen sharing: content protection (`setContentProtection(true)` in `window.js`) hides only the app window's own surface. Anything drawn as a separate window shows in a share: native `<select>` lists, `title` tooltips, `dialog`, `alert` and `confirm`, notifications, context menus and Electron's uncaught-error box. Every `<select>` must use `inPageSelectStyles` (`selectStyles.js`); use `aria-label`, not `title`; show errors in the overlay, never in a dialog (section 7, change 18). The Windows tray icon and its menu are the remaining exception.
- `credentials.json` stores API keys in plain text.
- The Live session is told to answer everything it hears (`LIVE_ALWAYS_RESPOND_INSTRUCTION` in `geminiLiveSessionConfig.js`), so side conversations also get answers.

## 10. Long-term plans (not started)

These come from the previous AGENTS.md and still apply to future work:

- Local transcription with whisper.cpp (resample to 16 kHz first), dual-stream microphone and system audio capture, tinydiarize speaker labels (`[SPEAKER_TURN]`), voice activity detection, and local note storage linked to meetings.
- Privacy by design: process locally where possible, let users delete their data, document what is stored, and store only what is needed.
- A UI rebuild with shadcn/ui and React 19, TypeScript strict mode for new files, and Jest with React Testing Library. None of this exists yet. The current code is plain JavaScript with Lit.
- Validate and sanitise every IPC parameter, and keep heavy audio work off the UI thread.

## 11. Status log

Add an entry after each session: date, machine, what you ran, what you saw, what you changed.

- 2026-10-06, Mac (macOS arm64): investigation done, no Windows run yet. The app works on the Mac with BYOK `gemini-3.8-live`. Next: run section 5 on the Windows PC, starting with 5.1 and 5.2.
- 2026-10-07, Mac: answers now come from `gemini-3.8-flash` with the new interview prompt (section 7, change 5). Tested end to end on the Mac with spoken and typed questions. Not yet run on Windows.
- 2026-10-07, Mac: plain-voice prompt and profile text (section 7, change 6). Tested with a 12-question battery and in the real app. Not yet run on Windows.
- 2026-10-07, Mac: answer length now depends on the question (section 7, change 7). Tested with 30 interview questions, three simulated interviewer reviews and the real app. Not yet run on Windows.
- 2026-10-07, Mac: answers come from GPT-6 Astra through OpenRouter with a Gemini fallback (section 7, change 8). Tested end to end on the Mac, including the fallback. Not yet run on Windows; the OpenRouter key must be entered there.
- 2026-10-09, Mac: two answer screens, coding mode and the answer model switch (section 7, change 11). Normal questions tested in the real app. Not yet run on Windows.
- 2026-10-09, Mac: type-along for coding steps (section 7, change 12). A full coding round ran in the real app with GPT-6 Astra: new problem from a screenshot, Part 1, Part 2, two code steps, a spoken counter-question and exit. Not yet run on Windows.
- 2026-10-13, Mac: "slow in the app, fast in the terminal". The packaged app was never properly signed and had no Accessibility at launch, so the Option hook never started and a hidden overlay could not come back. Fixed the signing (postPackage hook), the hook retry, the `Cmd+\` fallback and the packaged log file. In the rebuilt app, GPT-6 Astra answers showed first text after 1.7 to 2.7 s, the same as terminal runs. No App Nap throttling was seen in a 30 s probe.
- 2026-10-16, Mac: LLD and HLD round profiles, editable round prompts, split code cards, Java instead of pseudocode, type-along removed, and Sonnet 5.5, DeepSeek V4.1 Flash and Haiku 5.5 added (section 7, change 13). A typed DSA round ran in the real app with Haiku. LLD and HLD were only checked with direct model calls. Not yet run on Windows.
- 2026-10-16, Mac: the overlay resizes from its edges and remembers size per mode, the message box opens when you type, Analyze Screen is a round button, and code is smaller (section 7, change 14). Checked in the real app with Playwright. Not yet run on Windows.
- 2026-10-16, Mac: Jev decides per question whether to attach a fresh screenshot (section 7, change 15). Checked in the real app with Playwright and Haiku. Not yet run on Windows.
- 2026-10-16, Mac: Tech Meeting profile with a meeting context editable in AI Customization and in the overlay's Context tab, and a stricter Jev rule for meetings (section 7, change 16). Checked with probes and in the real app. Not yet run on Windows.
- 2026-10-17, Mac: answers were slow because every request used the model's full thinking setting (Haiku at low thought for 1,450 to 2,250 tokens, so first text took 9 to 13 s). Jev now also decides quick or think per question, in the same call and with no extra cost: 32 of 32 test lines were right, including half-transcribed speech. Quick = reasoning off on Haiku and DeepSeek (Haiku first text 0.8 s), low on Astra, Opus, Sonnet and Sol, which refuse reasoning off. Think = Astra and Opus at medium (Astra about 11 s on a new DSA problem, so its think first-text limit is 20 s), the others at low. Jev starts while the question is still spoken and its calls go through Electron's `net.fetch`, so its answer is ready about 100 ms after the question ends; the answer waits for it and is sent once, with the screenshot if needed. Jev switched off = no Jev calls and quick answers. Unit tests and type check pass and the packaged app was rebuilt. Not yet checked in a live session or on Windows.
- 2026-10-18, Mac: the owner chose to run this branch (`rohit-edits`) instead of master. Added the start screen's **Thinking** choice (section 7, change 17), checked in the real app with Gemini answering and the OpenRouter requests caught locally. Master's 2026-10-13 commits (interview answers as one conversation per session, the SDE prompt without background) are not on this branch. The unfinished side-by-side screens work from master is parked on the local branch `split-screens-wip` (not pushed). Not yet run on Windows.
- 2026-10-19, Mac: the owner saw a start-screen dropdown list in a Google Meet screen share on Windows (on `devops-mode`). The fix for every dropdown, tooltip and error popup came to this branch without DevOps mode (section 7, change 18) and was checked on the Mac with the window server. Not yet run on Windows: pull, restart, and open a dropdown while sharing.
- 2026-10-19, Mac: code in coding answers is Python instead of Java on this branch (section 7, change 19), checked with Gemini Flash on the DSA, normal-interview and LLD prompts. On Windows, delete any round prompt copied to the settings folder before today. Not yet run on Windows.
- 2026-10-28, Mac: added the requested capture-based DevOps flow on `rohit-edits`, preserving Python DSA and separate follow-up answers, section 7 change 20. Local tests and type check passed. Checked the real Electron UI with offline fixture responses and made one two-sentence Gemini Flash probe. No full paid drill or Windows run. Other branches and the earlier commercial-plan document were left unchanged.
- 2026-10-28, Mac: DevOps answers no longer include Custom Instructions and use a spoken voice; the skill's stage 0, 1 and 4 asks are restored (section 7, change 21). The OpenRouter key on this Mac expired on 2026-10-26, so until a new one is saved every answer here comes from Gemini Flash, the fallback. Not yet run on Windows.
- 2026-11-25, Mac: built a DMG from `rohit-edits` at `31b4fc7`: `out/make/Personalized Notetaker-0.7.0-arm64.dmg` (see the macOS notes in section 8). The signing keychain was missing, so `scripts/setup-mac-signing.sh` made a new certificate and the app's old permission records were reset. Checked: the signature verifies with a `certificate leaf` requirement, the DevOps prompt inside `app.asar` matches the repo, the packaged app started from the terminal and showed the start screen with DevOps / SRE Round in the Mode list, `main.log` had no warnings, and the DMG mounts with the app and an Applications shortcut. Not checked: a session in the packaged app, or the DMG on another Mac. The start screen's **Update available** button opens `cheatingdaddy.com/download`, which is the upstream app, not this build.
- 2026-11-25, Mac: two audits of `rohit-edits` at `b56b4ec`, no app code changed (section 12). A third-party audit was checked claim by claim. A second one drove the real app in an isolated copy with scripted model replies and failures, plus six Gemini Flash calls on the DevOps prompt. Found on this Mac: the OpenRouter key is still expired, and `npm start` fails in the default terminal because the Electron binary is missing and the shell's Node is 20.18.1.
- 2026-11-25, Mac: added the Experience / Resume Round on `rohit-edits` (section 7, change 22): answers about the owner's own work from a pasted background, one conversation per session, and FILL IN for facts the background lacks. Probed the prompt with Gemini Flash on made-up backgrounds and checked the real app in an isolated copy. Not yet run with an OpenRouter model, in a real interview or on Windows. On Windows, pull, then paste the background under AI Customization.
- 2026-11-25, Mac: rebuilt the DMG from `710bad8`, so it has the Experience / Resume Round: `out/make/Personalized Notetaker-0.7.0-arm64.dmg`. Checked: the signature verifies with a `certificate leaf` requirement, made with the same signing keychain as the last build; the changed files inside `app.asar` match the repo; the DMG's `app.asar` matches the packaged build; and the packaged app, started with a throwaway home folder, showed the new mode and its start warning. Not checked: a session in the packaged app.
- 2026-11-26, Mac: added **Speaker + My Microphone** (section 7, change 23): the app hears the user's microphone, never answers it, and answers follow-ups from what the user actually said. Checked with unit tests, real Gemini Flash probes and an isolated copy with a synthetic microphone. Not yet tried with a real microphone in a real call, or on Windows. To use it: Settings, Audio Mode, Speaker + My Microphone, and allow the microphone for the terminal.
- 2026-11-26, Mac: rebuilt the DMG from `62439d1`, so it has Speaker + My Microphone: `out/make/Personalized Notetaker-0.7.0-arm64.dmg`. Checked: the signature verifies with the same `certificate leaf` as the last build; the app's `Info.plist` has a microphone usage description and its entitlements allow audio input, with hardened runtime off; the changed files inside `app.asar` match the repo; the DMG's `app.asar` matches the packaged build; and the packaged app, started with a throwaway home folder, showed the new Audio Mode option and its hint. Not checked: the microphone permission prompt, or a session in the packaged app.
- 2026-12-09, Mac: `out/make/` was empty; its timestamp was 2026-12-07 11:46. No app code had changed since `62439d1`, so the DMG was re-created from that commit's packaged build of 2026-11-26: `out/make/Personalized Notetaker-0.7.0-arm64.dmg`. Checked: `hdiutil verify` passed, the app inside verifies with the same `certificate leaf`, its `app.asar` matches the packaged build, and the packaged `src/` matches the repo. The app installed in `/Applications` was still the 2026-11-25 build, without Speaker + My Microphone.
- 2026-12-09, Mac: key check, no code changed. The Gemini key works: model list, a `gemini-3.8-flash` and a `gemini-3.1-flash-lite` call, and a `gemini-3.8-live` connection with the app's settings. The OpenRouter key is still expired (HTTP 401), so answers here come from Gemini Flash; `credentials.json` has not changed since 2026-10-19. It also holds an `openaiKey` that works but that nothing in `src/` reads. No Groq key is saved.

## 12. Audit of `rohit-edits`, 2026-11-25

Nothing in this section is fixed yet. "Reproduced" means seen through the real interface in an isolated copy of the app: a throwaway settings folder, fake keys, no network, a scripted answer model and a fake Live connection (a `boot.cjs` in a temp folder that stubbed `geminiLiveTransport`, `screenStill`, `screenDecision`, `streamOpenRouterAnswer` and `@google/genai` before loading `src/index.js`; it was not kept). "Traced" means read in code only.

### 12.1 State of the Mac

- OpenRouter key: expired (HTTP 401 from `openrouter.ai/api/v1/key`). Since 2026-10-26 every answer here has come from Gemini Flash, and nothing on screen says so.
- `npm start` fails in the default terminal. The login shell's Node is 20.18.1, and `node_modules/electron/dist` has had no `Electron.app` since 2026-11-10, so Electron tries to download itself and stops with `ERR_REQUIRE_ESM` (cause A2). Fix: `env PATH=/opt/homebrew/opt/node@24/bin:$PATH node node_modules/electron/install.js`, then start with Node 22.12 or newer.
- Displays: the external 2560×1440 monitor is the main display, so Analyze Screen never sees the laptop screen. `selectedImageQuality` is `medium`.
- Gemini key: valid. It lists `gemini-3.8-flash`, `gemini-3.8-live` and `gemini-3.1-flash-lite`.

### 12.2 Reproduced

Answer pipeline (`gemini.js`, `answerModel.js`, `answerLanes.js`):

- A reply whose answer starts on the `LANE:` line loses that whole first line (`LANE_HEADER`).
- A reply that is only the `LANE:` line shows nothing and reports nothing.
- A stream that stalls after its first text leaves "Answering..." with no card, no fallback and no timeout. The next question recovers.
- A stream that fails after some text leaves the partial card with no mark and no fallback.
- An older question whose first text arrives late cancels the newer answer mid-sentence and takes focus, because `claimLane` only runs at first text. The newer answer was cut at 829 of 1,550 characters.
- After any failed answer, the next thing heard, even "okay", adds an unlabeled card with Live's own spoken reply. `liveAnswerFallbackPending` is only cleared by a Live turn or session end.
- A rejected OpenRouter key costs two calls per question (OpenRouter, then Gemini), and no card shows which model answered.
- When both models fail, the status is the raw JSON error and it runs under the screen tabs.
- Job Interview memory: with answers of about 270 words, the twelfth question was sent 6,000 characters that began mid-sentence, held only the last three answers and had no summary.
- Raw HTML in an answer ran script in the window. `vector<int>` and `<folder>` disappeared from prose. Clicking a link replaced the overlay with the linked page, which had Node access.

DevOps:

- Speech right after a capture gets its own SIDE answer and moves the overlay to Follow-ups while the capture answer is still arriving. Real Gemini Flash chose SIDE in two of two runs for "So, what do you make of this?" after a capture. It chose NONE in two of two runs for "here's the alert history, tell me what you think" before a capture.
- Each capture repeats up to three minutes of speech that was already sent and answered (`recentHeardText` in the `send-image-content` handler). In two real runs this did not change the capture answer.
- Two quick presses of the capture key give two turns and two stored screenshots, and cut the first answer off.
- A fenced `text` block in a capture answer splits the card, and the block does not wrap.

Coding and session:

- Scrolling the code column while the answer streams snaps back to the top on the next update.
- A bare "yes" calls no model, although the DSA prompt ends steps with yes/no questions.
- A failed start shows nothing once the two-second red flash on the key field ends.
- The capture key with Settings open and no session sent a screenshot to the answer model.
- Ending a session and starting again while Live is still reconnecting opened two Live connections for the new session.
- "Analyzing screen..." stays as the status after a normal Analyze Screen finishes.

Handled well: a dropped Live connection reconnected and answers continued; ending a session mid-answer left no late card; a failed capture showed a notice; evidence that was announced but not yet captured got no reply.

### 12.3 Traced, not run

- Windows keys (`getDefaultKeybinds` in `window.js`): `Ctrl+Left/Right/Up/Down` move the overlay with no clamp and are taken from every app, as are `Ctrl+[`, `Ctrl+]`, `Ctrl+Enter`, `Ctrl+M` and `Ctrl+Shift+Up/Down`. The lone Alt tap cannot be turned off: `startHideShortcut` ignores the saved binding, and a saved `Ctrl+\` is rewritten to Alt at launch. `Alt+Shift` is also the Windows input-language switch.
- Windows focus: `show()` gives the overlay keyboard focus, and `_openInputOnType` puts the next printable key into the message box. Enter then sends it as a question. Check this on the PC.
- Emergency Erase is `Ctrl+Shift+E`, which Microsoft lists as the Teams "toggle share content tray" shortcut.
- Tray "Show" after an Alt hide leaves the window click-through until the next Alt tap. Section 4.5 says it brings the window back. Tray "Stop meeting" quits the app when no session is running.
- `handleLiveInterrupted` drops the heard text without `rememberHeard`, so interrupted speech is missing from "Recently heard" and from history.
- Audio that arrives while Live reconnects is drained into the closed socket and lost. Nothing watches the loopback track or the output device on Windows.
- After the 60 s reconnect limit, or a fatal close, `geminiSessionRef.current` stays set and the status stays on "Reconnecting...".
- `dsa-coding-skill.md` describes an SDE-1 recent graduate. `devops-skill.md` and the owner's Custom Instructions say SDE-2.
- Live still gets the full system prompt and `LIVE_ALWAYS_RESPOND` in Job Interview and Coding Round.
- `README.md` still describes lesson cards, the "They asked" header and type-along (lines 72 to 75 and 91), and names Gemini 2.0 Flash Live.
- Bundle: onnxruntime-node (210 MB), onnxruntime-web (90 MB), transformers (46 MB) and sharp (15 MB) are used by Local mode only. That is about 360 MB of the 686 MB app.

### 12.4 The third-party audit

Its report is in `~/.gemini/antigravity/brain/8396e17e-3d39-4e59-be5f-b74f851c3916/` (section 4 is the bug register). Of about 125 claims, a little over half held as written, about a third were real but overstated, and about ten were wrong.

- Held, and not listed above: Audio Mode "both" interleaves two streams on macOS; the shortcut recorder binds Escape and Backspace as shortcuts; "Restore all settings" clears Custom Instructions without asking; HistoryView shows no transcript or summary records; the top 79 px of the BYOK start form are clipped at 1100×800; one failed history write blocks every later write in that session.

- Wrong: an Anthropic cap of 20 images (the API allows 100 or more; above 20 images each must be at most 2,000 px, and captures are 1,280 px wide); a missing `NSMicrophoneUsageDescription`; Gemini or OpenRouter keys in `main.log`; GoAway closing the old socket first; `start-new-session` wiping the profile (it has no caller).
- Screenshot test with Gemini Flash on 15 synthetic log lines: a 2560×1440 screen at JPEG quality 60 gave 8 lines with a wrong character (`=` read as `-`). Quality 85, or a 1,920 px cap, gave none. A 1920×1080 screen gave none at quality 60.
