# t3-chat-sync

Hourly import of the coding-agent chats saved on a Linux machine (Claude Code, Codex and whatever else
T3 Code's importer finds) into [T3 Code](https://github.com/pingdotgg/t3code), so they show up in the T3
desktop and phone apps.

It does not write to T3's database. It asks the running T3 server to do the import with T3's own built-in
importer, over its local connection. No npm dependencies.

> Unofficial. It relies on T3's internal interface, so a T3 update can break it. Tested with T3 Code 0.1.18
> on RHEL 9 with Node 24.

## Needs

- Linux with systemd
- T3 Code running as the user service `t3code.service`, with data in `~/.t3`
- Node 22 or newer
- Your project folders already added as projects in T3

## Install

```sh
git clone https://github.com/adityap333/t3-chat-sync.git
cd t3-chat-sync
./install.sh
```

Preview first (imports nothing):

```sh
node ~/.local/share/t3-chat-sync/sync.mjs
```

Back up T3's data before the first import, then turn on the hourly run:

```sh
systemctl --user daemon-reload && systemctl --user enable --now t3-chat-sync.timer
```

To keep it running after a reboot without logging in:

```sh
sudo loginctl enable-linger "$USER"
```

## Use

| Task | Command |
|---|---|
| Sync now | `systemctl --user start t3-chat-sync.service` |
| Next run | `systemctl --user list-timers t3-chat-sync.timer` |
| Recent output | `journalctl --user-unit t3-chat-sync.service -n 20` |
| Turn off | `systemctl --user disable --now t3-chat-sync.timer` |
| Clear a start-limit block | `systemctl --user reset-failed t3-chat-sync.service` |

The service allows 10 starts in 30 minutes, manual and hourly together. Past that, systemd refuses to start it
(`start-limit-hit`) until the window passes or you clear it with `reset-failed`.

## Limits (set by T3's importer, v0.1.18)

- Only chats changed in the last 30 days, up to 200 messages each.
- Only chats started in the exact project folder or its linked git worktrees.
- A chat you continued inside T3 is no longer updated from the terminal (counted as "skipped").
- An imported chat you delete in T3 comes back on the next run. Archive or settle it instead.
- "new threads" counts new chats only. New messages in existing imports arrive without being counted.
- Imported chats open with full access. Take care before continuing one.

## Security

Each run issues a 15-minute local T3 login (read and operate), used only against `127.0.0.1`/`localhost`.
The token is not written to disk or logged by this script.

## Uninstall

```sh
systemctl --user disable --now t3-chat-sync.timer
rm ~/.config/systemd/user/t3-chat-sync.{service,timer}
rm -r ~/.local/share/t3-chat-sync
systemctl --user daemon-reload
```

The imported chats stay in T3.
