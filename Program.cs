using System.ComponentModel;
using System.Diagnostics;
using System.IO.Pipes;
using System.Text.Json.Nodes;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace JridsControllerHub;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
#if VELOPACK_TEST
        // Process installer hooks before WinForms or either USB capture helper starts.
        Velopack.VelopackApp.Build().SetAutoApplyOnStartup(false).Run();
        PreviewDistribution.Configure(args);
#endif
        if (args.Length >= 1 && args[0] == "--usb-poll")
        {
            var output = args.Length >= 2
                ? args[1]
                : Path.Combine(Path.GetTempPath(), "jrids-usb-poll.json");
            UsbKernelPoll.CaptureToFile(output, 8);
            return;
        }

        if (args.Length == 2 && args[0] == "--live-poll")
        {
            LiveUsbPoll.Run(args[1]);
            return;
        }

        ApplicationConfiguration.Initialize();
        Application.Run(new HubForm());
    }
}

internal sealed partial class HubForm : Form
{
    private const int WmNclButtonDown = 0xA1;
    private const int HtCaption = 0x2;
    private const string AppHost = "jrids.hub";

    private readonly WebView2 _webView = new()
    {
        Dock = DockStyle.Fill,
        DefaultBackgroundColor = Color.FromArgb(11, 12, 14)
    };

    private readonly WebView2 _embedView = new()
    {
        Visible = false,
        DefaultBackgroundColor = Color.FromArgb(11, 12, 14)
    };

    private readonly Panel _configBar = new()
    {
        Visible = false,
        BackColor = Color.FromArgb(14, 16, 19)
    };

    private readonly Label _configTitle = new()
    {
        AutoSize = true,
        ForeColor = Color.White,
        Font = new Font("Segoe UI", 10, FontStyle.Bold),
        Margin = new Padding(12, 11, 0, 10)
    };

    private readonly Button _configAction = CreateConfigButton("Launch USB Cache Cleaner");
    private readonly Button _seidrAction = CreateConfigButton("Launch seiðr");
    private string? _configActionId;
    private bool _embedReady;

    public HubForm()
    {
        Text = "Jrids Controller Hub";
#if VELOPACK_TEST
        Text += " Test";
        if (PreviewDistribution.IsSmokeTest)
        {
            ShowInTaskbar = false;
            Opacity = 0;
        }
#endif
        Width = 1360;
        Height = 860;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.None;
        BackColor = Color.FromArgb(11, 12, 14);
        MinimumSize = new Size(980, 640);
        DoubleBuffered = true;

        var logoPath = Path.Combine(WebRoot, "assets", "jrids-logo.png");
        if (File.Exists(logoPath))
        {
            using var bitmap = new Bitmap(logoPath);
            Icon = Icon.FromHandle(bitmap.GetHicon());
        }

        ConfigureConfigBar();
        Controls.Add(_webView);
        Controls.Add(_embedView);
        Controls.Add(_configBar);
        Layout += (_, _) => LayoutConfigView();
        FormClosing += (_, _) => StopLivePoll();
        Load += async (_, _) =>
        {
            try
            {
                await InitializeWebViewAsync();
            }
            catch (WebView2RuntimeNotFoundException)
            {
                MessageBox.Show(
                    "Microsoft Edge WebView2 Runtime is required to run Jrids Controller Hub.\n\nInstall it from Microsoft, then open the app again.",
                    "Jrids Controller Hub",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning);
                Close();
            }
        };
    }

    protected override void WndProc(ref Message m)
    {
        const int wmNcHitTest = 0x84;
        const int htLeft = 10;
        const int htRight = 11;
        const int htTop = 12;
        const int htTopLeft = 13;
        const int htTopRight = 14;
        const int htBottom = 15;
        const int htBottomLeft = 16;
        const int htBottomRight = 17;
        const int grip = 8;

        if (m.Msg == wmNcHitTest && WindowState == FormWindowState.Normal)
        {
            var cursor = PointToClient(Cursor.Position);
            bool left = cursor.X <= grip;
            bool right = cursor.X >= ClientSize.Width - grip;
            bool top = cursor.Y <= grip;
            bool bottom = cursor.Y >= ClientSize.Height - grip;

            if (top && left) { m.Result = htTopLeft; return; }
            if (top && right) { m.Result = htTopRight; return; }
            if (bottom && left) { m.Result = htBottomLeft; return; }
            if (bottom && right) { m.Result = htBottomRight; return; }
            if (left) { m.Result = htLeft; return; }
            if (right) { m.Result = htRight; return; }
            if (top) { m.Result = htTop; return; }
            if (bottom) { m.Result = htBottom; return; }
        }

        base.WndProc(ref m);
    }

    private static string WebRoot
    {
        get
        {
            var nextToExe = Path.Combine(AppContext.BaseDirectory, "wwwroot");
            if (Directory.Exists(nextToExe))
            {
                return nextToExe;
            }

            return Path.Combine(AppContext.BaseDirectory, "..", "..", "..");
        }
    }

    private async Task InitializeWebViewAsync()
    {
        var userData = Path.Combine(HubProfile.Root, "WebView2");
        Directory.CreateDirectory(userData);

        var env = await CoreWebView2Environment.CreateAsync(null, userData);
        await _webView.EnsureCoreWebView2Async(env);

        _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
        _webView.CoreWebView2.Settings.AreDevToolsEnabled = false;
        _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
        _webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
            AppHost,
            Path.GetFullPath(WebRoot),
            CoreWebView2HostResourceAccessKind.Allow);

        _webView.CoreWebView2.WebMessageReceived += OnWebMessage;
        _webView.CoreWebView2.NewWindowRequested += (_, args) =>
        {
            args.Handled = true;
            OpenExternal(args.Uri);
        };
        _webView.CoreWebView2.NavigationStarting += (_, args) =>
        {
            if (args.Uri.StartsWith($"https://{AppHost}/", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            args.Cancel = true;
            OpenExternal(args.Uri);
        };

#if VELOPACK_TEST
        var buildInfo = System.Text.Json.JsonSerializer.Serialize(new { version = PreviewDistribution.Version, test = true });
        await _webView.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync($"window.jridsBuild = {buildInfo};");
        if (PreviewDistribution.IsSmokeTest)
            _webView.CoreWebView2.NavigationCompleted += RunPreviewSmokeTest;
#endif
        _webView.CoreWebView2.Navigate($"https://{AppHost}/index.html");
    }

    private void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        string type;
        string? toolId = null;
        string? configUrl = null;
        string? configTitle = null;
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(args.WebMessageAsJson);
            type = doc.RootElement.GetProperty("type").GetString() ?? "";
            if (doc.RootElement.TryGetProperty("id", out var idEl))
            {
                toolId = idEl.GetString();
            }
            if (doc.RootElement.TryGetProperty("url", out var urlEl))
            {
                configUrl = urlEl.GetString();
            }
            if (doc.RootElement.TryGetProperty("title", out var titleEl))
            {
                configTitle = titleEl.GetString();
            }
        }
        catch
        {
            return;
        }

        if (type == "check-update")
        {
            _ = CheckForUpdatesAsync(apply: false);
            return;
        }

        if (type == "install-update")
        {
            _ = CheckForUpdatesAsync(apply: true);
            return;
        }

        if (type == "usb-poll")
        {
            _ = StartUsbPollAsync();
            return;
        }

        if (type == "live-poll-start" && !string.IsNullOrWhiteSpace(toolId) && toolId.Length <= 80)
        {
            StopLivePoll();
            _ = StartLivePollAsync(toolId);
            return;
        }

        if (type == "live-poll-stop")
        {
            StopLivePoll();
            return;
        }

        if (type == "launch-tool")
        {
            BeginInvoke(() => LaunchBundledTool(toolId));
            return;
        }

        if (type == "open-config")
        {
            _ = OpenConfigAsync(configUrl, configTitle);
            return;
        }

        if (type == "close-config")
        {
            BeginInvoke(CloseConfig);
            return;
        }

        BeginInvoke(() =>
        {
            switch (type)
            {
                case "min":
                    WindowState = FormWindowState.Minimized;
                    break;
                case "max":
                    WindowState = WindowState == FormWindowState.Maximized
                        ? FormWindowState.Normal
                        : FormWindowState.Maximized;
                    break;
                case "close":
                    Close();
                    break;
                case "drag":
                    ReleaseCapture();
                    _ = SendMessage(Handle, WmNclButtonDown, HtCaption, 0);
                    break;
            }
        });
    }

    private bool _updateInProgress;
    private bool _usbPollBusy;

    private CancellationTokenSource? _livePollCancellation;

    private void StopLivePoll()
    {
        var current = _livePollCancellation;
        _livePollCancellation = null;
        current?.Cancel();
    }

    private async Task StartLivePollAsync(string runId)
    {
        var cancellation = new CancellationTokenSource();
        _livePollCancellation = cancellation;
        var token = cancellation.Token;
        var pipeName = "JridsLivePoll-" + Guid.NewGuid().ToString("N");
        Process? child = null;
        Task? localCapture = null;
        bool captureError = false;

        void Send(object message)
        {
            if (ReferenceEquals(_livePollCancellation, cancellation) && !IsDisposed && !Disposing)
                PostWebJson(message);
        }

        try
        {
            // The helper may be elevated while the hub is not. Verify the connecting PID
            // instead of CurrentUserOnly, which also checks the Windows elevation level.
            using var server = new NamedPipeServerStream(pipeName, PipeDirection.In, 1,
                PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
            int expectedPid;
            if (UsbKernelPoll.IsAdministrator())
            {
                expectedPid = Environment.ProcessId;
                localCapture = Task.Run(() => LiveUsbPoll.Run(pipeName, token));
            }
            else
            {
                Send(new { type = "live-poll-status", id = runId, message = "Administrator permission is required. Choose Yes in the Windows prompt to start LivePoll." });
                child = Process.Start(new ProcessStartInfo
                {
                    FileName = Environment.ProcessPath ?? Application.ExecutablePath,
                    Arguments = "--live-poll " + pipeName,
                    UseShellExecute = true,
                    Verb = "runas",
                    WindowStyle = ProcessWindowStyle.Hidden
                });
                if (child is null) throw new InvalidOperationException("Could not start LivePoll.");
                expectedPid = child.Id;
            }

            using (var timeout = CancellationTokenSource.CreateLinkedTokenSource(token))
            {
                timeout.CancelAfter(TimeSpan.FromSeconds(45));
                await server.WaitForConnectionAsync(timeout.Token);
            }

            if (!GetNamedPipeClientProcessId(server.SafePipeHandle, out var actualPid)
                || actualPid != (uint)expectedPid)
                throw new InvalidOperationException("LivePoll helper could not be verified.");

            using var reader = new StreamReader(server);
            while (!token.IsCancellationRequested)
            {
                var line = await reader.ReadLineAsync(token);
                if (line is null) break;
                var payload = JsonNode.Parse(line)?.AsObject();
                if (payload is null) continue;
                payload["id"] = runId;
                if (payload["type"]?.GetValue<string>() == "live-poll-error") captureError = true;
                Send(payload);
            }
            if (!token.IsCancellationRequested && !captureError)
                Send(new { type = "live-poll-status", id = runId, stopped = true, message = "Capture ended. Click Reconnect. If it fails again, close the hub and reopen it with Run as administrator." });
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { }
        catch (OperationCanceledException)
        {
            Send(new { type = "live-poll-error", id = runId, message = "LivePoll helper did not connect. Click Reconnect and allow the Windows prompt. If it still fails, close the hub, right-click Jrids Controller Hub and choose Run as administrator." });
        }
        catch (Win32Exception ex) when (ex.NativeErrorCode == 1223)
        {
            Send(new { type = "live-poll-error", id = runId, message = "Administrator permission was declined. LivePoll requires it. Click Reconnect and choose Yes, or close the hub and reopen it with Run as administrator." });
        }
        catch (Exception ex)
        {
            Send(new { type = "live-poll-error", id = runId, message = "LivePoll could not start: " + ex.Message + " Close the hub, right-click Jrids Controller Hub and choose Run as administrator, then retry." });
        }
        finally
        {
            if (ReferenceEquals(_livePollCancellation, cancellation)) _livePollCancellation = null;
            cancellation.Cancel();
            if (localCapture is not null)
            {
                try { await localCapture.WaitAsync(TimeSpan.FromSeconds(3)); } catch { }
            }
            child?.Dispose();
            cancellation.Dispose();
        }
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetNamedPipeClientProcessId(
        Microsoft.Win32.SafeHandles.SafePipeHandle pipe, out uint clientProcessId);

    private async Task StartUsbPollAsync()
    {
        if (_usbPollBusy)
        {
            return;
        }

        _usbPollBusy = true;
        PostWebJson(new { type = "usb-poll-progress" });
        var output = Path.Combine(Path.GetTempPath(), $"jrids-usb-poll-{Guid.NewGuid():N}.json");
        try
        {
            if (UsbKernelPoll.IsAdministrator())
            {
                await Task.Run(() => UsbKernelPoll.CaptureToFile(output, 8));
            }
            else
            {
                var exe = Environment.ProcessPath ?? Application.ExecutablePath;
                var start = new ProcessStartInfo
                {
                    FileName = exe,
                    Arguments = $"--usb-poll \"{output}\"",
                    UseShellExecute = true,
                    Verb = "runas",
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                using var process = Process.Start(start);
                if (process is null)
                {
                    PostWebJson(new { type = "usb-poll-result", error = "Could not start the USB capture." });
                    return;
                }

                await process.WaitForExitAsync();
            }

            if (!File.Exists(output))
            {
                PostWebJson(new { type = "usb-poll-result", error = "Capture did not finish. Allow the admin prompt and keep the pad plugged in." });
                return;
            }

            var payload = System.Text.Json.Nodes.JsonNode.Parse(await File.ReadAllTextAsync(output))!.AsObject();
            payload["type"] = "usb-poll-result";
            var json = payload.ToJsonString();
            BeginInvoke(() => _webView.CoreWebView2.PostWebMessageAsJson(json));
        }
        catch (Win32Exception)
        {
            PostWebJson(new { type = "usb-poll-result", error = "Admin prompt was cancelled. Kernel USB 8K capture needs administrator." });
        }
        catch (Exception ex)
        {
            PostWebJson(new { type = "usb-poll-result", error = ex.Message });
        }
        finally
        {
            _usbPollBusy = false;
            try
            {
                File.Delete(output);
            }
            catch
            {
                // Ignore leftover temp JSON.
            }
        }
    }

    private async Task CheckForUpdatesAsync(bool apply)
    {
#if VELOPACK_TEST
        await CheckForPreviewUpdatesAsync(apply);
#else
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) };
            http.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "JridsControllerHub");
            http.DefaultRequestHeaders.TryAddWithoutValidation("Accept", "application/vnd.github+json");
            var json = await http.GetStringAsync("https://api.github.com/repos/ImJrid/jrids-controller-hub/releases/latest");
            using var doc = System.Text.Json.JsonDocument.Parse(json);
            var tag = doc.RootElement.GetProperty("tag_name").GetString() ?? "";
            var html = doc.RootElement.GetProperty("html_url").GetString() ?? "";
            var setupUrl = FindSetupAssetUrl(doc.RootElement)
                ?? $"https://github.com/ImJrid/jrids-controller-hub/releases/download/{tag}/JridsControllerHubSetup.exe";
            var newer = IsNewerThanCurrent(tag);
            var installing = apply && newer && CanInstallUpdate() && !_updateInProgress;
            PostWebJson(new { type = "update-result", tag, html, newer, installing });

            if (!installing)
            {
                return;
            }

            _updateInProgress = true;
            var setupPath = Path.Combine(Path.GetTempPath(), "JridsControllerHubSetup.exe");
            await using (var output = File.Create(setupPath))
            await using (var input = await http.GetStreamAsync(setupUrl))
            {
                await input.CopyToAsync(output);
            }

            BeginInvoke(() =>
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = setupPath,
                    Arguments = "/VERYSILENT /NORESTART /SUPPRESSMSGBOXES /CLOSEAPPLICATIONS",
                    UseShellExecute = true
                });
                Close();
            });
        }
        catch
        {
            _updateInProgress = false;
            const string payload = """{"type":"update-result","error":"offline"}""";
            BeginInvoke(() => _webView.CoreWebView2.PostWebMessageAsJson(payload));
        }
#endif
    }

    private void PostWebJson(object payload)
    {
        var json = System.Text.Json.JsonSerializer.Serialize(payload);
        BeginInvoke(() => _webView.CoreWebView2.PostWebMessageAsJson(json));
    }

    private void LaunchBundledTool(string? id)
    {
        if (!string.Equals(id, "usb-cache-cleaner", StringComparison.Ordinal))
        {
            return;
        }

        var dir = Path.GetDirectoryName(Environment.ProcessPath ?? Application.ExecutablePath)
            ?? AppContext.BaseDirectory;
        var path = Path.Combine(dir, "UsbCacheCleaner.exe");
        if (!File.Exists(path))
        {
            MessageBox.Show(
                this,
                "USB Cache Cleaner is missing from the install folder. Reinstall Jrids Controller Hub with Setup.",
                "Suiovoi",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information);
            return;
        }

        Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
    }

    // Linked by the existing official Marius updater, verified 2026-12-04.
    internal const string SeidrUrl = "https://devsetup.mariusboard.com/";

    private void ConfigureConfigBar()
    {
        var close = CreateConfigButton("Close config");
        close.Click += (_, _) => CloseConfig();
        var reload = CreateConfigButton("↻  Reload");
        reload.Click += (_, _) => _embedView.CoreWebView2?.Reload();
        _configAction.Visible = false;
        _configAction.Click += async (_, _) =>
        {
            if (_configActionId == "usb-cache-cleaner")
                LaunchBundledTool("usb-cache-cleaner");
            else if (_configActionId == "marius-update")
                await OpenConfigAsync("https://update.mariusheier.com/", "Marius Update");
            else if (_configActionId == "marius-setup")
                await OpenConfigAsync("https://setup.mariusheier.com/", "Marius");
        };

        _seidrAction.Visible = false;
        _seidrAction.Click += async (_, _) => await OpenConfigAsync(SeidrUrl, "seiðr");
        _configBar.Controls.Add(_seidrAction);
        _configBar.Controls.Add(_configTitle);
        _configBar.Controls.Add(_configAction);
        _configBar.Controls.Add(reload);
        _configBar.Controls.Add(close);
        _configBar.Layout += (_, _) =>
        {
            close.Location = new Point(_configBar.ClientSize.Width - close.Width - 12, 7);
            reload.Location = new Point(close.Left - reload.Width - 8, 7);
            _configAction.Location = new Point(reload.Left - _configAction.Width - 8, 7);
            _seidrAction.Location = new Point(_configAction.Left - _seidrAction.Width - 8, 7);
        };
    }

    private static Button CreateConfigButton(string text) => new()
    {
        Text = text,
        AutoSize = true,
        FlatStyle = FlatStyle.Flat,
        ForeColor = Color.Gainsboro,
        BackColor = Color.FromArgb(24, 27, 32),
        Padding = new Padding(10, 5, 10, 5),
        Margin = new Padding(0),
        Cursor = Cursors.Hand
    };

    private async Task OpenConfigAsync(string? url, string? title)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp))
        {
            return;
        }

        if (!_embedReady)
        {
            var userData = Path.Combine(HubProfile.Root, "ConfigWebView2");
            Directory.CreateDirectory(userData);

            var environment = await CoreWebView2Environment.CreateAsync(null, userData);
            await _embedView.EnsureCoreWebView2Async(environment);
            _embedView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
            _embedView.CoreWebView2.Settings.AreDevToolsEnabled = false;
            _embedView.CoreWebView2.Settings.IsStatusBarEnabled = false;
            _embedView.CoreWebView2.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                _embedView.CoreWebView2.Navigate(args.Uri);
            };
            _embedReady = true;
        }

        _configTitle.Text = $"{(string.IsNullOrWhiteSpace(title) ? "Configuration" : title).ToUpperInvariant()} CONFIG";
        _configActionId = uri.Host.ToLowerInvariant() switch
        {
            "sy2.suiovoi.cc" => "usb-cache-cleaner",
            "setup.mariusheier.com" => "marius-update",
            "update.mariusheier.com" => "marius-setup",
            "devsetup.mariusboard.com" => "marius-setup",
            _ => null
        };
        _configAction.Text = _configActionId switch
        {
            "usb-cache-cleaner" => "Launch USB Cache Cleaner",
            "marius-update" => "Launch Updater",
            "marius-setup" => "Back to Setup",
            _ => ""
        };
        _configAction.Visible = _configActionId is not null;
        _seidrAction.Visible = uri.Host is "setup.mariusheier.com" or "update.mariusheier.com";
        _configBar.Visible = true;
        _embedView.Visible = true;
        LayoutConfigView();
        _configBar.BringToFront();
        _embedView.BringToFront();
        _configBar.BringToFront();
        _embedView.CoreWebView2.Navigate(uri.ToString());
    }

    private void CloseConfig()
    {
        _embedView.Visible = false;
        _configBar.Visible = false;
        _webView.BringToFront();
        _webView.CoreWebView2?.PostWebMessageAsJson("{\"type\":\"config-closed\"}");
    }

    private void LayoutConfigView()
    {
        if (!_embedView.Visible && !_configBar.Visible)
        {
            return;
        }

        const int sidebarWidth = 92;
        const int titlebarHeight = 42;
        const int configBarHeight = 46;
        const int statusbarHeight = 28;
        var contentWidth = Math.Max(0, ClientSize.Width - sidebarWidth);
        var contentHeight = Math.Max(0, ClientSize.Height - titlebarHeight - configBarHeight - statusbarHeight);
        _configBar.Bounds = new Rectangle(sidebarWidth, titlebarHeight, contentWidth, configBarHeight);
        _embedView.Bounds = new Rectangle(sidebarWidth, titlebarHeight + configBarHeight, contentWidth, contentHeight);
    }

    private bool CanInstallUpdate() => FindUninstaller() is not null && !Debugger.IsAttached;

    private static string? FindSetupAssetUrl(System.Text.Json.JsonElement release)
    {
        if (!release.TryGetProperty("assets", out var assets) || assets.ValueKind != System.Text.Json.JsonValueKind.Array)
        {
            return null;
        }

        foreach (var asset in assets.EnumerateArray())
        {
            var name = asset.TryGetProperty("name", out var nameEl) ? nameEl.GetString() : null;
            if (!string.Equals(name, "JridsControllerHubSetup.exe", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            return asset.TryGetProperty("browser_download_url", out var urlEl) ? urlEl.GetString() : null;
        }

        return null;
    }

    private static bool IsNewerThanCurrent(string tag)
    {
        var current = typeof(HubForm).Assembly.GetName().Version ?? new Version(0, 0, 0, 0);
        var parts = tag.TrimStart('v', 'V')
            .Split('.', '-', '+')
            .Select(part => int.TryParse(part, out var number) ? number : (int?)null)
            .Where(number => number.HasValue)
            .Select(number => number!.Value)
            .ToList();
        while (parts.Count < 4)
        {
            parts.Add(0);
        }

        return new Version(parts[0], parts[1], parts[2], parts[3]) > current;
    }

    private static string? FindUninstaller()
    {
        try
        {
            var local = Directory.GetFiles(AppContext.BaseDirectory, "unins*.exe")
                .FirstOrDefault(file => Path.GetFileName(file).StartsWith("unins", StringComparison.OrdinalIgnoreCase));
            if (local is not null)
            {
                return local;
            }
        }
        catch
        {
            // Portable copies have no Inno uninstaller beside the exe.
        }

        const string keyPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\{8F3C2A91-4B6E-4D1A-9C7F-2E5A8B0D1C44}_is1";
        foreach (var hive in new[] { Registry.CurrentUser, Registry.LocalMachine })
        {
            try
            {
                using var key = hive.OpenSubKey(keyPath);
                var parsed = ParseUninstallPath(key?.GetValue("UninstallString") as string);
                if (parsed is not null && File.Exists(parsed))
                {
                    return parsed;
                }
            }
            catch
            {
                // Try the other hive.
            }
        }

        return null;
    }

    private static string? ParseUninstallPath(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        value = value.Trim();
        if (value.StartsWith('"'))
        {
            var end = value.IndexOf('"', 1);
            if (end > 1)
            {
                return value[1..end];
            }
        }

        var exe = value.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
        return exe >= 0 ? value[..(exe + 4)].Trim('"') : null;
    }

    private static void OpenExternal(string url)
    {
        if (string.IsNullOrWhiteSpace(url))
        {
            return;
        }

        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, int msg, int wParam, int lParam);
}
