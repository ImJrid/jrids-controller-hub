# Jrids Controller Hub

Test your controller, check USB polling and open board software on Windows 10 or 11 (64-bit). Created by [Jrids](https://x.com/imjrid).

![Jrids Controller Hub 1.0.26 Overview with PS5 controller artwork, polling tools and software shortcuts](docs/screenshots/v1.0.26/overview-ps5-0fb3a426.png)

[View all screenshots](#screenshots)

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

## Screenshots

Version 1.0.26 with simulated controller connections, inputs and polling data. Select any screenshot to see it full size.

| Controller tester | Software and Cluck Hub |
| --- | --- |
| ![Button presses, trigger travel and stick circularity](docs/screenshots/v1.0.26/tester-a31c7242.png) | ![Board setup tools and Cluck Hub controller compatibility](docs/screenshots/v1.0.26/software-6eca18de.png) |
| **LivePoll** | **DeepPoll** |
| ![Simulated USB completion rate and graph](docs/screenshots/v1.0.26/livepoll-0d285667.png) | ![Example timing distribution from a simulated capture](docs/screenshots/v1.0.26/deeppoll-326168e1.png) |
| **Polling** | **Controller shops** |
| ![Continuous and eight-second polling options](docs/screenshots/v1.0.26/polling-2654e0cd.png) | ![HeliumStrike 2 sellers including DemonWorkshop](docs/screenshots/v1.0.26/controller-shops-218b1a34.png) |
| **Marius on Overview** | **Marius setup** |
| ![MH5 Analog example with a Marius setup shortcut](docs/screenshots/v1.0.26/overview-marius-7bce3a3e.png) | ![Marius Setup and seiðr launch buttons](docs/screenshots/v1.0.26/marius-60eda0cf.png) |
| **Hyperstrike** | **Firebird** |
| ![Hyperstrike setup panel](docs/screenshots/v1.0.26/hyperstrike-79de0842.png) | ![Firebird setup panel](docs/screenshots/v1.0.26/firebird-ec612de3.png) |
| **Suiovoi** | **Welcome** |
| ![Suiovoi setup and USB tools](docs/screenshots/v1.0.26/suiovoi-a5f45948.png) | ![Getting started with Jrids Controller Hub](docs/screenshots/v1.0.26/welcome-868c1172.png) |
| **Updates** | **Settings** |
| ![Release history for 1.0.26](docs/screenshots/v1.0.26/updates-6fc65fc3.png) | ![Light theme, background and update controls](docs/screenshots/v1.0.26/settings-2cf8c4a1.png) |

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
