# Jrids Controller Hub

Test your controller, check USB polling and open board software on Windows 10 or 11 (64-bit). Created by [Jrids](https://x.com/imjrid).

![Jrids Controller Hub 1.0.26 Overview with a Marius MH5 Analog example, controller tools and setup shortcuts](docs/screenshots/v1.0.26/home.png)

<details>
<summary><strong>See 10 more screenshots from version 1.0.26</strong></summary>

These screenshots use simulated controller connections, inputs and polling data to show how the tools work.

| Controller tester | Software and Cluck Hub |
| --- | --- |
| ![Button pressure and analog stick tests](docs/screenshots/v1.0.26/tester.png) | ![Board software and controllers supported by Cluck Hub](docs/screenshots/v1.0.26/software.png) |
| **LivePoll** | **DeepPoll** |
| ![Example rolling USB completion rate](docs/screenshots/v1.0.26/livepoll.png) | ![Example timing distribution](docs/screenshots/v1.0.26/deeppoll.png) |
| **Polling tools** | **Controller shops** |
| ![Choosing a continuous or eight-second capture](docs/screenshots/v1.0.26/usbpoll.png) | ![HeliumStrike 2 shops including DemonWorkshop](docs/screenshots/v1.0.26/sellers.png) |
| **PS5 controller artwork** | **Marius setup** |
| ![Overview with PS5 artwork and a blue accent](docs/screenshots/v1.0.26/home-ps5.png) | ![Marius Setup and seiðr](docs/screenshots/v1.0.26/marius.png) |
| **Updates** | **Settings** |
| ![Release history for version 1.0.26](docs/screenshots/v1.0.26/changelog.png) | ![Theme, background and update controls](docs/screenshots/v1.0.26/settings.png) |

</details>

## Install

1. [Download JridsControllerHubSetup.exe](https://github.com/ImJrid/jrids-controller-hub/releases/latest/download/JridsControllerHubSetup.exe).
2. Run the installer and open **Jrids Controller Hub** from the Start menu.

Already installed? Open **Settings → Update**. For the portable ZIP and release notes, see [the latest release](https://github.com/ImJrid/jrids-controller-hub/releases/latest).

The installer is unsigned, so Windows may show a publisher warning.

## What it includes

- Controller testing for buttons, triggers, analog sticks and vibration
- LivePoll for continuous USB readings and DeepPoll for an eight-second capture
- Hyperstrike, Firebird, Suiovoi, Marius and Cluck Hub setup tools
- Controller shops by board, theme colors and photo backgrounds

## Socials

- [X](https://x.com/imjrid)
- [YouTube](https://www.youtube.com/@imjrid)
- [Twitch](https://www.twitch.tv/JrLd)

## Build from source

Needs [Git](https://git-scm.com/), [.NET 10 SDK](https://dotnet.microsoft.com/download), and PowerShell 7. The build script installs the pinned Velopack packaging tool.

```bat
pwsh -File installer/Build-Release.ps1
```

Installer, portable ZIP and update packages are written to `dist-velopack/assets`.
