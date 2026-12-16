# DevOps interview test script (rohit-edits)

A full check of everything on the `rohit-edits` branch, run as a mock DevOps interview. It takes about 60 to 75 minutes. Run it on macOS, top to bottom.

- **The interviewer is your Mac.** `bash scripts/interviewer.sh <ID>` speaks each line through the speakers, so Gemini Live hears it as it would hear a real call. Run `bash scripts/interviewer.sh list` to see every line.
- **The screen is the practice files** in `docs/testing/fixtures/`. Never test with a private window visible: a 📷 answer sends your screen to the answer model.
- Each step lists what you do, what you should see, and the log line that proves it. Tick the result table at the end.

## 0. Setup (10 min)

1. Get the latest branch and run the automated checks. All must pass.

    ```bash
    git checkout rohit-edits && git pull
    npm ci
    npm test            # 104 tests, 0 fail
    npm run typecheck   # no output = pass
    ```

2. Choose how to run the app. **A** is easier to watch.
    - **A. From source:** `npm start`. Logs print in the terminal.
    - **B. Packaged:** `PATH=/usr/local/bin:$PATH npm run package`, then copy `out/Personalized Notetaker-darwin-arm64/Personalized Notetaker.app` into Applications. Logs go to `~/Library/Logs/Personalized Notetaker/main.log`.

3. Keep a second terminal showing only the lines that matter:

    ```bash
    # A (from source): pipe npm start through grep instead
    npm start 2>&1 | grep -E '\[screen\]|\[answer\]|Coding prompt'
    # B (packaged)
    tail -f ~/Library/Logs/"Personalized Notetaker"/main.log | grep -E '\[screen\]|\[answer\]|Coding prompt'
    ```

4. **Back up your real meeting context.** Part 6 replaces it with a sample.

    ```bash
    python3 -c "import json,os;p=os.path.expanduser('~/Library/Application Support/cheating-daddy-config/preferences.json');open('/tmp/my-meeting-context.md','w').write(json.load(open(p)).get('meetingContext',''))"
    ```

5. Set up the app:
    - **Start screen:** Use your API keys, with the Gemini and OpenRouter keys filled in. Answer Model: **Claude Haiku 5.5** (cheap). Thinking: **Low**.
    - **AI Customization:** Profile **Job Interview**. Custom Instructions: your interview prompt (`docs/prompts/interview-prompt.txt`).
    - **Settings:** Audio Mode **Speaker Only**. Screen Context ticked, Sensitivity **Balanced**.

6. Volume up, Mac speakers on, headphones off: the app must hear `say`. Open the five fixture files in TextEdit or your editor, but keep them out of view for now.

**Packaged app only:** `codesign -dr - "/Applications/Personalized Notetaker.app"` must say `certificate leaf`, not `cdhash`. Then rebuild once more and confirm Accessibility and Screen Recording are still granted.

## 1. Overlay (5 min)

Press **Start Session**.

| ID  | Do                                                                         | Expect                                                                    |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| O1  | Look at the bottom of the overlay                                          | No message box. A round ⚡ button sits at the bottom right.               |
| O2  | Click on an answer area, type `hello`                                      | The box appears holding `hello`. **Esc** closes it, and the text is gone. |
| O3  | Copy any text, click the overlay, press ⌘V                                 | The box opens with the pasted text. Clear it and click away: it closes.   |
| O4  | Drag the right edge left by about 200 px, then the bottom-left corner down | The window follows smoothly. It can't shrink below about 320×240.         |
| O5  | Drag the top bar somewhere else                                            | The window moves.                                                         |
| O6  | End the session (back arrow) and start a new one                           | It opens at the size and place you left it.                               |
| O7  | Make it narrower than 600 px                                               | The top bar hides the status and the clock; the tabs and `[hide]` stay.   |
| O8  | Tap Option on its own, then ⌘\                                             | The overlay hides, then comes back.                                       |

Leave the overlay about 850 px wide before going on.

## 2. Job Interview, spoken questions (15 min)

Run each line, wait for the answer, then check it. **"Quick"** and **"think"** come from the `[screen] jev …` log line.

| ID  | Run                                   | Expect on screen                                                                              | Expect in the log                         |
| --- | ------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------- |
| I1  | `bash scripts/interviewer.sh I1`      | One short sentence on Main                                                                    | `quick`, first text about 1 s             |
| I2  | `… I2`                                | An answer about you, from your Custom Instructions, on Main                                   | `quick`                                   |
| I3  | `… I3`                                | A definition on **Main**. No 📷.                                                              | `jev no …, quick`                         |
| I4  | `… I4`                                | The overlay **jumps to Follow-ups**. The first sentence is a direct answer you can say as is. | `side`, `quick`                           |
| I5  | `… I5`                                | **Nothing** appears                                                                           | `no answer needed` or no line at all      |
| I6  | `… I6` (it pauses 2.5 s mid-question) | **One** card answering the whole question                                                     | One `[answer]` line for the full question |
| I7  | `… I7`                                | A comparison answer on Main                                                                   | `quick`                                   |

Then check:

- ⌘⌥← and ⌘⌥→ switch between Main and Follow-ups, each keeping its scroll position.
- ⌘[ and ⌘] step through the answers.

### Screen context (Jev)

Put `deployment.yaml` full screen in TextEdit. No other window should be visible.

| ID  | Run                                   | Expect                                                                                                                                                                                                            | Log                    |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| I8  | `… I8`                                | The card is labelled **📷**. The answer names the real bugs: the readiness and liveness probes use port 8081 while the container listens on 8080, the memory limit is very low, and liveness fails after one try. | `[screen] keyword`     |
| I9  | `… I9` (no keyword in it)             | **📷**. The answer explains the risks of the `:latest` tag.                                                                                                                                                       | `jev now 0.9x`         |
| I10 | `… I10`                               | A short reply or nothing. **No 📷.**                                                                                                                                                                              | `jev wait`             |
| —   | Now bring `design-doc.md` full screen |                                                                                                                                                                                                                   |                        |
| I11 | `… I11`                               | **📷**. The answer talks about the dual write and the stepped 5/25/50/100% rollout from section two.                                                                                                              | `pending share`        |
| I12 | Back to Job Interview topics: `… I12` | A deeper design answer. The status shows **Thinking...**                                                                                                                                                          | `think`, slower start  |
| I13 | `… I13`                               | A short follow-up answer                                                                                                                                                                                          | `quick`                |
| I14 | `… I14`                               | A corrected design. A "that's wrong" line always thinks.                                                                                                                                                          | `think`                |
| I15 | Click the round **⚡** button         | A card about what's on screen                                                                                                                                                                                     | screen analysis answer |

**Switch off:** Settings → untick Screen Context, then re-run `… I9`. You should get **no 📷**, and the log should say `jev off, quick`. Tick it again afterwards.

## 3. Coding Round (15 min)

1. AI Customization → Profile **Coding Round (DSA)**, then start a new session.
2. Put `problem-top-k-errors.txt` full screen.
3. Run `… C1`, then press **⌘⌥1**.

| ID  | Do                                                                      | Expect                                                                                                                                                                                                                                                        |
| --- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| K1  | ⌘⌥1                                                                     | The overlay widens to about 1100 px. **Part 1** shows explanation and walkthrough on the **left**, and real **Java** (not pseudocode) on the **right**. The walkthrough is a plain block on the left, not in the code column. Each column scrolls on its own. |
| K2  | `… C2`                                                                  | **Part 2** opens with "I can relate this to **hash map + heap**" or "**bucket sort**", because …. It shows a trace of the example and the full Java, and the log says `think`.                                                                                |
| K3  | `… C3`                                                                  | **Follow-ups**: the first line is a direct answer, then a simple explanation. The log says `quick`.                                                                                                                                                           |
| K4  | `… C4`                                                                  | A changed constraint, so the log says `think`. The answer may add a **"Changed after …"** card on Main.                                                                                                                                                       |
| K5  | ⌘⌥3, then ⌘⌥4 twice                                                     | One code step per press, each split into explanation and code. Lines already printed are reused word for word.                                                                                                                                                |
| K6  | ⌘⌥5                                                                     | The full code                                                                                                                                                                                                                                                 |
| K7  | `… C5` or ⌘⌥6                                                           | A dry run, with the trace on the left                                                                                                                                                                                                                         |
| K8  | Make the overlay narrower than 760 px                                   | The card stacks: explanation above code.                                                                                                                                                                                                                      |
| K9  | ⌘⌥9                                                                     | Coding mode ends and the width goes back to the normal overlay size.                                                                                                                                                                                          |
| K10 | Type `give me code for merge sort` and press Enter (not in coding mode) | Explanation and walkthrough on the left, Java on the right. **The walkthrough must not be in the code column.**                                                                                                                                               |
| K11 | AI Customization → **Edit round prompt**                                | The DSA prompt file opens in your editor.                                                                                                                                                                                                                     |

## 4. LLD Interview (5 min)

Profile **LLD Interview**, new session.

| ID  | Do               | Expect                                                                                                                                                                                           |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L1  | `… L1`, then ⌘⌥1 | **Part 1: use cases**: 4 to 6 use cases, one out-of-scope line, at most one question, then a pause for the interviewer.                                                                          |
| L2  | ⌘⌥2              | Objects and their jobs on the left. The class sketch and relationships on the right. One flow as a trace on the left. A pattern line only if one fits, for example "token bucket" or "Strategy". |
| L3  | `… L2`           | Follow-ups: a direct first line about locking or atomic updates.                                                                                                                                 |
| L4  | ⌘⌥3              | One class of Java code.                                                                                                                                                                          |

## 5. HLD / System Design (5 min)

Profile **HLD / System Design**, new session.

| ID  | Do               | Expect                                                                                                    |
| --- | ---------------- | --------------------------------------------------------------------------------------------------------- |
| H1  | `… H1`, then ⌘⌥1 | Requirements, then **Scale** numbers, each multiplication shown on its own line.                          |
| H2  | ⌘⌥2              | A text box diagram, the API, the data, and one request as a trace.                                        |
| H3  | `… H2`           | An answer about buffering, a queue (Kafka or Kinesis) or backpressure, with a reason tied to the numbers. |
| H4  | ⌘⌥4              | **Deep dive 1 of n**                                                                                      |

## 6. Tech Meeting (10 min)

1. AI Customization → Profile **Tech Meeting**.
2. **Your name in meetings:** `Bharat`.
3. **Meeting context:** paste all of `docs/testing/fixtures/meeting-context-sample.md`.
4. Start a new session.

| ID  | Run                                                                            | Expect                                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | `… M1`                                                                         | A first line you can say as is: dual write behind `ledger_v2`, the retry budget, the pool raised to 50.                                                                                                                 |
| M2  | `… M2`                                                                         | **Nothing**. It's addressed to someone else.                                                                                                                                                                            |
| M3  | `… M3`                                                                         | **Nothing**, and **no 📷**.                                                                                                                                                                                             |
| —   | Put `app-errors.log` full screen                                               |                                                                                                                                                                                                                         |
| M4  | `… M4`                                                                         | **📷**. The answer points at the log: the `db_pool` is exhausted (waiting 37, then 61) and the backfill job is running. It links this to the known issue in the context and doesn't blame the release without evidence. |
| M5  | `… M5`                                                                         | **No 📷**. "Flip `ledger_v2` off …", from the context.                                                                                                                                                                  |
| M6  | `… M6`                                                                         | **Nothing**.                                                                                                                                                                                                            |
| M7  | `… M7`                                                                         | The release window **isn't in the context**, so it says something like "I'd need to confirm that".                                                                                                                      |
| M8  | Click the **Context** tab and add the line `Release window: Thursday 7 PM ET.` | Typing goes into the panel; the message box does **not** open. The answers are hidden behind the panel.                                                                                                                 |
| M9  | Click **Main**, then run `… M7` again                                          | "Thursday 7 PM ET", from the edit, with no restart.                                                                                                                                                                     |

The log should show `[answer] … meeting …`, and `jev no` for M5.

**Restore your real context:**

```bash
python3 -c "import json,os;p=os.path.expanduser('~/Library/Application Support/cheating-daddy-config/preferences.json');d=json.load(open(p));d['meetingContext']=open('/tmp/my-meeting-context.md').read();json.dump(d,open(p,'w'),indent=2)"
```

## 7. Models and thinking (10 min)

Profile **Job Interview**. Change one start-screen setting per session (they apply from the next session). Run `… I3` (quick) and `… I12` (think) each time, and note the `first text` times from `[answer]`.

| ID  | Answer Model / Thinking                 | Expect                                                                                            |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------------------- |
| T1  | Haiku / Low                             | I3 about 1 s. I12 a few seconds.                                                                  |
| T2  | GPT-6 Astra / Low                       | I3 about 1 to 2 s. I12 about 2 to 3 s.                                                            |
| T3  | GPT-6 Astra / Medium                    | I3 still quick. I12 is slower (about 11 s seen before) and deeper.                                |
| T4  | Any model, with Screen Context unticked | Every answer is `quick` and Jev is never called (`jev off`).                                      |
| T5  | Any model, with a wrong OpenRouter key  | Gemini Flash answers instead, and the log shows the OpenRouter error. **Put the right key back.** |

## 8. Wrap-up checks

- **History** in the sidebar lists the sessions you just ran, with their profiles (Job Interview, Coding Round, LLD, HLD, Tech Meeting).
- **Settings → Restore all settings** resets Screen Context to ticked and Balanced. Do this last, or not at all.
- Reset the overlay size if you like by dragging it back.

## Results

| Part                                | Pass / fail | Notes (time, wrong card, missing 📷, …) |
| ----------------------------------- | ----------- | --------------------------------------- |
| 0 Setup, tests, signing             |             |                                         |
| 1 Overlay O1–O8                     |             |                                         |
| 2 Interview I1–I7                   |             |                                         |
| 2 Screen context I8–I15, switch off |             |                                         |
| 3 Coding K1–K11                     |             |                                         |
| 4 LLD L1–L4                         |             |                                         |
| 5 HLD H1–H4                         |             |                                         |
| 6 Tech Meeting M1–M9                |             |                                         |
| 7 Models and thinking T1–T5         |             |                                         |
| 8 History, restore                  |             |                                         |

**If something fails, note:**

- the step ID
- the `[screen]` and `[answer]` lines around it
- a screenshot of the overlay
- whether the transcription was right (Live sometimes mishears names and numbers)

A wrong transcription is a Live problem, not a bug in the step.
