Browser Profiles binds a Chrome profile to a Paseo workspace (or a directory path) so that agents using Claude in Chrome drive the right browser.

When you have several Chrome profiles that each run the Claude in Chrome extension, every extension reports the same default name, and an agent cannot tell which one to use. This plugin reads each profile's extension device ID on the daemon machine and, when an agent opens in a bound workspace, appends an instruction to its system prompt: call `list_connected_browsers`, then `select_browser` with that device ID, and never use another profile's browser.

## Usage

- Use the "Browser" button in the workspace header to pick a profile for that workspace, or clear it. The popover has a refresh button to re-read the profiles.
- In the plugin settings, review the detected profiles (picture, name, account, extension, display name, device ID). Each profile's Google account picture and color are read from the local Chrome profile directory to make the lists easier to scan and add path bindings that apply to every workspace under a directory. A workspace binding wins over a path binding; among path bindings the longest match wins.
- Changes apply to agents opened afterwards.

## Limits

- Google Chrome on macOS only. The Chrome profile directory is only read, never written.
- The device ID comes from the extension's local storage. If it cannot be read (for example, a value Chrome has not flushed to disk yet), the instruction falls back to the profile name and display name.
- The device ID changes only when the extension is reinstalled.
- If the bound profile's Chrome is not running, the agent is told to ask you to open it instead of using another browser.
