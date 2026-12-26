# sitetouch

![sitetouch: click your site, change its code](docs/images/cover.png)

**English** | [한국어](README.ko.md)

![Pick something on your site, change it, save, check, then apply](docs/images/overview.en.png)

Click anything on a site you're building, change how it looks or what it says, and get the change in your code. It works from a phone too.

Simple text edits are made right away. Everything else becomes a precise request that your coding agent can carry out, such as Claude Code or Codex. sitetouch then opens the page and checks that the result matches what you asked for.

## How it works at a glance

<img src="docs/tour-en/tour.gif" alt="Click your site, change its code — Change your running site. The edit is checked, then goes into your code" width="960">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/tour-en/map-dark.png">
  <img src="docs/tour-en/map-light.png" alt="Click your site, change its code — Change your running site. The edit is checked, then goes into your code">
</picture>

## Try it

You need macOS or Linux (on Windows, use WSL), Python 3.9+, git, Node 18+, and Google Chrome.

```sh
git clone https://github.com/kims6305-bjk/sitetouch
cd sitetouch
npm install
python3 server.py demo
```

Open <http://127.0.0.1:8920/>, press **Edit**, and click the headline.

Node and Chrome are only used for before and after photos and automatic checks. Without them you can still edit, but nothing is saved directly and results are marked **Not checked**.

## Connect your site

```sh
python3 server.py add ~/projects/my-site
python3 server.py serve
```

`add` recognizes Next.js, Vite, Astro, dev scripts that use `$PORT`, and folders with an `index.html`. Install the site's own packages first. For anything else, say how to start it and which files may be edited:

```sh
python3 server.py add ~/projects/my-site --run "make dev PORT={port}" --sources "templates/**/*.html,static/**/*.css"
```

## When it's useful

| Situation | What you do |
|---|---|
| "Make this a bit bigger" is hard to describe in chat | Click it and set the size. The agent gets the exact element, old value, and new value |
| You spot a typo on your phone | Fix the wording and save. No agent needed if the text appears once in the code |
| You want the same change on every card | Choose **All N similar** |
| You're not sure how to fix it | Leave a note in plain words on the element |
| An agent says it's done | Look at the before and after photos and the checked values |

It isn't a site builder. It edits sites whose code you already have.

## What happens when you save

1. sitetouch works on a copy of your project. Your own folder doesn't change.
2. If you only changed wording, and that text can be found in exactly one place, the code in the copy is edited right away. If the page doesn't show the new text afterward, the edit is undone and handed to the agent.
3. For anything else, you get one sentence to paste into your agent. It points to a file with the full request.
4. When the agent runs the finish command from that file, sitetouch opens the page and compares the values. A check that couldn't run is never reported as passed.
   You can also edit popups, tabs, and collapsed sections. Open them with editing off, then turn editing on. sitetouch remembers what you pressed to get there and presses it again when it checks. If the thing you changed isn't visible on the page, it isn't reported as passed, even when the values match.
5. Press **Apply to source** to copy the changes into your folder. It makes a backup first and stops if you changed the same file in the meantime.

If you pass `--deploy "npm run deploy"` to `add`, the last step also runs your deploy command.

To skip the pasting, set `SCREEN_EDITOR_WEBHOOK` and requests are sent there as `POST {"text": "..."}`.

## Use it on your phone

Put both devices on [Tailscale](https://tailscale.com), then start sitetouch on that address:

```sh
SCREEN_EDITOR_HOST=$(tailscale ip -4) python3 server.py serve
```

Only devices signed in to your own Tailscale account can open it.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `SCREEN_EDITOR_HOST` | `127.0.0.1` | Address to listen on |
| `SCREEN_EDITOR_PORT` | `8920` | Port of the site list. Sites use the ports after it |
| `SCREEN_EDITOR_DATA` | `data/` | Working copies, requests, backups, and logs |
| `SCREEN_EDITOR_SITES` | `sites.json` | Connected sites. See `sites.example.json` |
| `SCREEN_EDITOR_LANG` | system language | `en` or `ko`, for the command line and request files |
| `SCREEN_EDITOR_WEBHOOK` | none | Where to send requests |
| `SCREEN_EDITOR_WEBHOOK_TOKEN_FILE` | none | File holding a bearer token for the webhook |
| `SCREEN_EDITOR_CHROME` | installed Chrome | Path to Chrome or Chromium |
| `SCREEN_EDITOR_CHROME_ARGS` | none | Extra Chrome arguments, such as `--no-sandbox` in a container |

## Safety

- It listens only on your computer by default, and refuses to start on `0.0.0.0`.
- Other websites can't send it changes. Every write needs a matching host, origin, and header.
- On your own computer, anyone logged in to that computer can open it. Keep that in mind on shared machines.
- It runs your site's dev server and, if you set one, your deploy command. Only connect projects you trust.
- Page text is passed to the agent as data, separate from your notes. That lowers the risk of a page tricking the agent, but doesn't remove it. Read the diff before you apply.
- Checks press buttons again. Buttons that look hard to undo (send, save, delete, pay, log in, and so on), form submits, and links to other addresses are never remembered or pressed, and what you type is never recorded. Once the presses start, the page can't send write requests, open windows, download files, or navigate away.
- Not blocked: addresses that change data on a plain GET, and WebSockets opened inside a web worker. Requests your site sends by itself while first loading still go out, as before.
- Views that these rules keep closed, or that only open by keyboard or hover, end up as **Needs a check**. Look at them yourself and confirm.
- `data/` holds copies of your project and page photos. Git ignores it, so keep it that way.

## Tested

- 54 server tests and 29 browser tests pass on macOS (Chrome). The version before popup and tab support also passed on Debian Linux (Chromium).
- New Next.js, Vite + React, and Astro projects were each taken through add, edit, save, check, and apply on macOS.
- Not tested yet: a real Android or iOS device (phone tests use Chrome's phone mode), WSL, and Safari or Firefox.

```sh
npm test
```

## For agents

[SKILL.md](SKILL.md) explains how an agent should handle requests. Copy or link this folder into your agent's skills folder to use it.

## License

[MIT](LICENSE)
