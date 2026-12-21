# Local CC for YouTube

Save one SRT or WebVTT file per video. The extension adds **Upload local subtitles** to the YouTube settings menu and a **Local subtitles** choice to YouTube’s own caption list. YouTube renders the text, including your usual caption styling and CC shortcut. There is no separate overlay.

[Download the latest release](https://github.com/aytekaksu/YouTube-Local-CC/releases/latest)

## Install on desktop

1. Download the **local-cc** ZIP release asset. Extract it to a permanent folder.
2. Open the extensions page in Vivaldi (`vivaldi://extensions`), Chrome (`chrome://extensions`) or Edge (`edge://extensions`). Enable **Developer mode**.
3. Choose **Load unpacked** and select the extracted folder containing `manifest.json`. Keep that folder in place.
4. Disable any other script that injects local CC tracks. Reload open YouTube tabs.

The signed CRX is for installations that allow off-store packages. Chrome on Windows and macOS restricts direct CRX installs. Use the ZIP instructions above. For updates, replace the files in the same folder and click **Reload** in the extensions page. Export your library before changing installation method or uninstalling.

## Use it

- **From a video** — Open a desktop YouTube watch page. Choose **Settings → Upload local subtitles** and pick a UTF-8 SRT or VTT. Selecting a new file here replaces that video's local track. You can switch back to YouTube’s tracks at any time.
- **From the library** — Click the extension icon, enter a YouTube URL or 11-character video ID, choose a file and save. Use the file name to reopen that video. You can search by file name or ID, replace a file, save a copy or remove it.
- **On return** — The local track is automatically selected by default. Uncheck the selection preference in the library to offer the track in the CC menu without requesting automatic selection. Changing the preference applies on subsequent visits.
- **Move your collection** — Export a JSON backup, then import it in the other browser. You will see how many existing matches would be replaced. Removing a track clears the local copy. Refresh an already open player to clear its cached menu entry.

Desktop watch pages are the playback target. Links to Shorts and completed livestreams can be saved using the library and opened as normal watch pages. Active livestreams, embeds and the Shorts player are outside the playback scope. Files are limited to 5 MB each. Use UTF-8 or UTF-16 with a byte order mark.

## Privacy and compatibility

The public release ships with an empty library. The extension stores copies of the files, their names and IDs in the current browser profile using `chrome.storage.local`. The `unlimitedStorage` permission allows collections over the usual storage quota. Backups contain the subtitle text and should be kept private. The extension does not send files to a server, load remote code, or use analytics.

The site permission covers only `https://www.youtube.com/*`. YouTube navigates between pages without a full reload, so the extension watches for video changes. The active video’s captions are visible to scripts running in that YouTube page. The library itself has no web-accessible endpoint. No captions are published to the channel.

The extension relies on undocumented YouTube player interfaces. Adding a track can briefly reinitialize playback or trigger another ad. If the menu is missing, refresh the watch page and check that site access is enabled. If a browser update or YouTube change breaks integration, disable the extension and refresh YouTube.

## Development

The runtime is plain JavaScript with no build-time dependencies for loading the extension folder directly.

- Run `node --test test/tracks.test.mjs` with Node 22 or newer.
- For the isolated browser test, run `npm install --no-save --package-lock=false playwright@1.58.2`, `npx playwright install chromium`, then `node --test test/browser.mjs`. The test uses a stub player and a temporary browser profile. It does not exercise the live YouTube service.
- Run `python3 tools/build.py` from the repository root to build the ZIP from the current commit. The builder reads an explicit file list and rejects a nonempty library.

## Credits

The native player bridge and parts of the parser adapt [FaQxD233’s YouTube Local Subtitles 2.0.2](https://github.com/FaQxD233/YouTube-Local-Subtitle-Loader-for-Tampermonkey/tree/a35676e224851d8d26163f774b6a81bdd0ce8aad), licensed MIT. The extension adds per-video persistence, a library, backups and isolated file handling. See [LICENSE](LICENSE).
