# Earshot for Spicetify

The [Spicetify](https://spicetify.app) extension of [Earshot](https://github.com/davidxx04/earshot), which lets you hear
your Windows PC on your Android phone from anywhere. With this extension the phone also gets:

- **likes**, shuffle, repeat, seek and volume;
- **your playlists**: open one, play it all or one song;
- **search**: play, queue or like any song;
- a long press on a song to add it to a playlist.

![Earshot on the phone](preview.png)

## Install

You need [Earshot](https://github.com/davidxx04/earshot#quick-start) on the PC and
[Spicetify](https://spicetify.app/docs/getting-started).

**From Earshot (easiest).** Open the Earshot panel from its icon next to the clock. The *Overview* offers the extension:
press **Install**. Earshot downloads the latest release, checks that it is signed by the author, turns off the stock
`webnowplaying.js`, turns this one on and restarts the player.

**From the Marketplace.** In the player, open *Marketplace*, search for **Earshot** and press *Install*. Then turn off the
stock extension: `spicetify config extensions webnowplaying.js-` and `spicetify apply`.

**By hand.** Put `earshot.js` from the [latest release](https://github.com/davidxx04/earshot-spicetify/releases/latest) in
`%APPDATA%\spicetify\Extensions`, then in PowerShell:

```powershell
spicetify config extensions webnowplaying.js-
spicetify config extensions earshot.js
spicetify apply
```

It works when the Earshot panel says *Spicetify extension: Connected* and the phone shows **Playlists** and **Search**.

### Why turn off webnowplaying.js

This extension does everything the stock one does, and more. Both talk to Earshot on the same port, so with both on they
fight for it. Earshot's installer turns it off for you.

## Uninstall

```powershell
spicetify config extensions earshot.js-
spicetify apply
```

From the Marketplace, uninstall it there.

## Privacy

It only talks to Earshot on your own PC (`ws://127.0.0.1:8974`). It sends nothing to the internet.

## Notes

- It uses internal parts of the player that can change with its updates. If something stops working, open an issue with the
  versions of the player and of Spicetify.
- Each release is signed with the key of Earshot, and Earshot only installs a file with that signature.
- The protocol is documented in [PLAYER-BRIDGE.md](https://github.com/davidxx04/earshot/blob/main/docs/PLAYER-BRIDGE.md).
- Not affiliated with Spicetify or with any music service.

## License

MIT
