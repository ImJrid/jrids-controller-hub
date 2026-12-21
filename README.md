# Jrids Controller Hub

Test your controller, check USB polling and open board software on Windows 10 or 11 (64-bit). Created by [Jrids](https://x.com/imjrid).

[Install](#install) · [View all screenshots](#screenshots) · [Polling rate](#polling-rate)

![Jrids Controller Hub 1.0.30 Overview with a Marius MH5, a Cherry Blossom PS5 shell, testing tools and board shortcuts](docs/screenshots/v1.0.30/overview.png)

## Install

1. [Download JridsControllerHubSetup.exe](https://github.com/ImJrid/jrids-controller-hub/releases/latest/download/JridsControllerHubSetup.exe).
2. Run the installer and open **Jrids Controller Hub** from the Start menu.

Already installed? Open **Settings → Update**. For the portable ZIP and release notes, see [the latest release](https://github.com/ImJrid/jrids-controller-hub/releases/latest).

The installer is unsigned, so Windows may show a publisher warning.

## What it includes

- Test buttons, triggers, vibration, stick movement and circularity.
- Check USB timing continuously with LivePoll or run an eight-second DeepPoll capture.
- Choose a PS4, PS5 or Xbox layout and customize the shell and thumbstick colors.
- Open board software, find controller shops and personalize the Hub with accent colors and photo backgrounds.

## Screenshots

These screenshots show Jrids Controller Hub versions **1.0.30** through **1.0.32** with simulated controller connections, inputs and USB readings. Select a screenshot to see it full size.

### Controller tester

Press buttons and squeeze the triggers to check their readings. Select **Test circularity** and rotate both sticks to see the average error in the center of each graph.

![Controller tester in 1.0.32 with the average error centered over both fully colored circularity graphs](docs/screenshots/v1.0.32/controller-tester.png)

### Polling rate

Connect a wired controller, open **Polling** and choose a test. Allow the Windows administrator prompt when it appears.

![LivePoll and DeepPoll options with USB and administrator requirements](docs/screenshots/v1.0.30/polling.png)

#### LivePoll

Watch the rolling USB completion rate on a 30-second graph. The readings below show interval jitter and the number of reports in the current window.

![LivePoll graph with simulated USB completion rates and interval statistics](docs/screenshots/v1.0.30/livepoll.png)

#### DeepPoll

Run an eight-second capture to see the sample count and how the readings are distributed across polling rates.

![DeepPoll timing distribution for a simulated eight-second capture](docs/screenshots/v1.0.30/deeppoll.png)

### Controller layouts and shell colors

Select the pencil on **Overview** to open **Shell appearance**. Leave **Physical layout** on **Auto** or choose the shell you use.

| PS4 | PS5 | Xbox |
| :---: | :---: | :---: |
| ![PS4 layout on Overview with the edit pencil](docs/screenshots/v1.0.30/layout-ps4.png) | ![PS5 layout on Overview with the edit pencil](docs/screenshots/v1.0.30/layout-ps5.png) | ![Xbox layout on Overview with the edit pencil](docs/screenshots/v1.0.30/layout-xbox.png) |

**Cherry Blossom** uses a white shell. **Translucent** lets you pick a color and adjust the transparency. The Hub saves your choices locally for each controller it can identify.

| Cherry Blossom | Translucent |
| :---: | :---: |
| ![Shell appearance with Cherry Blossom selected on a white PS5 shell](docs/screenshots/v1.0.30/shell-cherry-blossom.png) | ![Shell appearance with a teal PS4 shell and the transparency slider at 80%](docs/screenshots/v1.0.30/shell-translucent.png) |

### Board detection and software

Overview shows the board name and physical shell separately. If the Hub recognizes your HyperStrike or Suiovoi board but can’t confirm the shell, choose the matching picture once. **Auto** remembers it on this PC.

| Suiovoi with a detected PS4 shell | HyperStrike with a choice of layouts |
| :---: | :---: |
| ![Suiovoi on Overview with PS4 artwork and a shortcut to choose a driver](docs/screenshots/v1.0.30/suiovoi-auto.png) | ![HyperStrike on Overview offering PS4, PS5 and Xbox shell choices](docs/screenshots/v1.0.30/hyperstrike-layout.png) |

**Software** highlights recognized boards and opens the HyperStrike, Firebird, Suiovoi and Marius setup tools. In **1.0.31**, select **ProShock 8K** under **Board software** to open its configurator inside the Hub. Cluck Hub is available under **Multi-brand software**.

![Software in 1.0.31 showing the ProShock 8K card, Suiovoi marked as detected, and Cluck Hub below the board tools](docs/screenshots/v1.0.31/board-software.png)

| Suiovoi drivers | Marius setup |
| :---: | :---: |
| ![Suiovoi Stable Driver and Test Driver choices](docs/screenshots/v1.0.30/suiovoi-drivers.png) | ![Marius Setup and seiðr launch buttons](docs/screenshots/v1.0.30/marius-setup.png) |

### Controller shops

Filter the directory by board to find compatible shops and their contact links.

![Controller shops with all six listings and filters for HeliumStrike 2, Firebird, Suiovoi and Marius](docs/screenshots/v1.0.30/controller-shops.png)

### Welcome, updates and settings

![First launch and the steps to connect a controller](docs/screenshots/v1.0.30/welcome.png)

| Updates | Settings |
| :---: | :---: |
| ![Update history showing the shell detection changes in 1.0.30](docs/screenshots/v1.0.30/updates.png) | ![Settings showing version 1.0.30, the Update button, accent colors and backgrounds](docs/screenshots/v1.0.30/settings.png) |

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
