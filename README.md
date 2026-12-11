# Jrids Controller Hub

Windows launcher and gamepad tester created by [Jrids](https://x.com/imjrid).

## Screenshots — v1.0.14

Current app-owned pages captured from the released interface in a browser at 1600 × 1000. The controller tester, DeepPoll and LivePoll use simulated example data to illustrate the interface; these are not hardware benchmark results.

**Home**

![Jrids Controller Hub home](docs/screenshots/home.png)

**Marius — Setup and seiðr**

![Marius launcher selection](docs/screenshots/marius.png)

**Gamepad Tester — simulated input**

![Jrids gamepad tester with example data](docs/screenshots/tester.png)

**Polling Rate Checker — choose DeepPoll or LivePoll**

![Polling Rate Checker selection](docs/screenshots/usbpoll.png)

**DeepPoll — simulated benchmark results**

![DeepPoll example timing distribution](docs/screenshots/deeppoll.png)

**LivePoll — automatic controller selection and simulated rolling measurements**

![LivePoll example rolling graph](docs/screenshots/livepoll.png)

**Controller Sellers**

![Jrids Controller Hub sellers](docs/screenshots/sellers.png)

**Changelog**

![Jrids Controller Hub changelog](docs/screenshots/changelog.png)

**Settings — accent, background and updates**

![Jrids Controller Hub settings](docs/screenshots/settings.png)

**Custom background image — example**

![Home with a sample user-uploaded background](docs/screenshots/home-custom-background.png)

**Legal notice**

![Jrids Controller Hub legal notice](docs/screenshots/settings-legal.png)

### Earlier native Windows captures

The vendor configurators open in a separate native WebView2 surface. The original screenshots are kept here as references; they have not been recaptured for v1.0.14.

- [Hyperstrike configurator](docs/screenshots/hyperstrike.png)
- [Firebird configurator](docs/screenshots/firebird.png)
- [Earlier Suiovoi setup page](docs/screenshots/suiovoi.png)

## Install

1. Download **JridsControllerHubSetup.exe** from [Releases](../../releases).
2. Run the installer.
3. Open **Jrids Controller Hub** from the Start menu.

In the app, open **Settings** and use **Check for updates**.

Windows 10/11 64-bit. If Windows shows **Windows protected your PC**, choose **More info** → **Run anyway** (the app is not code-signed yet).

You can also run `release/Jrids Controller Hub.exe` without installing.

## What it includes

- Hyperstrike, Firebird, Suiovoi, and Marius setup/update launchers
- Jrids gamepad tester
- Polling Rate Checker (original DeepPoll and continuous LivePoll), controller sellers, and built-in changelog
- Theme colors, photo backgrounds, and app info

## Socials

- [X](https://x.com/imjrid)
- [YouTube](https://www.youtube.com/@imjrid)
- [Twitch](https://www.twitch.tv/JrLd)

## Build from source

Needs [Git](https://git-scm.com/), [.NET 10 SDK](https://dotnet.microsoft.com/download), and [Inno Setup](https://jrsoftware.org/isinfo.php) for the installer.

```bat
dotnet publish JridsControllerHub.csproj -c Release -o release
"C:\Program Files (x86)\Inno Setup 6\ISCC.exe" installer\JridsControllerHub.iss
```
