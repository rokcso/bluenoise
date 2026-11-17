# BlueNoise Privacy Policy

Last updated: 2026-11-17

BlueNoise is an open-source browser extension that visually filters noisy replies on X (Twitter). This policy explains the limited data the extension handles.

## Data collection

BlueNoise does not collect, sell, share, transmit, or use personal data for advertising, analytics, profiling, or tracking. It does not use telemetry or remote code, and it never sends the content of a post anywhere.

## Local extension data

Your settings — appearance, the master switch, display mode, and which filter sources are enabled — are stored in `chrome.storage.sync`. They are not sent to the developer or any third party, but if you have browser sync turned on they are stored in your browser account along with your other synced Chrome data.

Everything else stays in this browser's local extension storage (`chrome.storage.local`) and is never synced: your custom keywords, whitelist and account lists, the downloaded keyword and account-list snapshots, the reply-farm history, cached model verdicts, your API key (local storage only: never synced, never included in a rules export), and the optional debug log. The debug log records rule names, counters and timings — never the text of a post.

## X account and page access

BlueNoise runs only on X pages to inspect reply text already rendered in your browser and apply reversible visual styling. It does not read cookies, access your X account credentials, call X APIs, block or mute accounts, post content, or change account settings.

## Network requests

BlueNoise makes limited outbound requests only to download public filter lists:

- `raw.githubusercontent.com`: public keyword lists from the community projects shown in its settings page.
- `x.zuoluo.tv`: the public community account blacklist/whitelist from the Make X Great Again project, only when you enable external account lists in settings.

- **A model endpoint you configure yourself**, only after you switch on AI-flavour detection and enter an OpenAI-compatible URL, a model name and your own API key. What is sent: the text of replies that no rule matched, plus the post each one answers (you can turn that part off), plus the names of the writing patterns found on this device. What is never sent: your X handle, your account, post authors, page URLs, or anything about your browsing.

  Nothing leaves the browser until you configure an endpoint and switch the feature on. The endpoint is whatever you typed; BlueNoise chooses no third party for you.

The reply-farm detector is not a network feature: it compares post times already present in the page and keeps a bounded per-account history in local storage for up to 24 hours. Nothing is uploaded, and no model is called.

Downloads happen when a list is first obtained, on a low-frequency scheduled refresh (every 12 hours for keyword lists, every 6 hours for account lists), or when you explicitly choose to sync. These requests do not include your X account data, custom keywords, whitelist, or browsing history.

## Data retention and control

You can edit or remove locally stored rules at any time in the extension's settings. Removing the extension removes its local extension storage according to your browser's normal extension-data behavior.

## Changes to this policy

If BlueNoise adds data collection, telemetry, or a new network capability, this policy and the extension permissions will be updated before that capability is released.

## Contact and source code

The source code and issue tracker are available at https://github.com/rokcso/bluenoise.
