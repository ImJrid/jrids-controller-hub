#if VELOPACK_TEST
using System.Reflection;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Velopack;
using Velopack.Sources;

namespace JridsControllerHub;

// Private installer trial. Production never uses this local test feed.
internal static class PreviewDistribution
{
#if BOARD_PREVIEW
    internal const string Title = "Jrids Controller Hub Board Preview";
#elif DESIGN_PREVIEW
    internal const string Title = "Jrids Controller Hub Preview";
#elif MIGRATION_TEST
    internal const string Title = "Jrids Controller Hub Migration Test";
#else
    internal const string Title = "Jrids Controller Hub Test";
#endif
    internal const string Channel = "win-preview";
    internal static string Version => Assembly.GetExecutingAssembly()
        .GetCustomAttribute<AssemblyInformationalVersionAttribute>()!.InformationalVersion.Split('+')[0];
    internal static string SmokeMode { get; private set; } = "";
    internal static bool IsSmokeTest => SmokeMode.Length != 0;
    internal static void Configure(string[] args)
    {
        SmokeMode = args.Length == 1 && args[0] is "--test-update-smoke" or "--test-update-verify"
            ? args[0] : "";
#if BOARD_PREVIEW
        if (args.Length == 1 && args[0] is "--test-board-smoke" or "--test-suiovoi") SmokeMode = args[0];
#endif
#if BOARD_PREVIEW || DESIGN_PREVIEW
        if (args.Length == 1 && args[0] == "--test-cluck-hub") SmokeMode = args[0];
#endif
#if MIGRATION_TEST
        if (args.Length == 0 && File.Exists(Path.Combine(HubProfile.Root, "migration-test.json")) && Version == "1.0.23-test.1")
            SmokeMode = "--test-migration-verify";
#endif
    }

    internal static string FeedDirectory => Path.Combine(HubProfile.Root, "Updates");

    internal static UpdateManager CreateManager() => new(
        new SimpleFileSource(new DirectoryInfo(FeedDirectory)),
        new UpdateOptions { ExplicitChannel = Channel });

    internal static void PrepareBundledFeed()
    {
        var bundled = Path.Combine(AppContext.BaseDirectory, "test-feed");
        Directory.CreateDirectory(FeedDirectory);
        if (!Directory.Exists(bundled)) return;
        // The second build has no bundled feed. Persist this outside 'current' so an
        // update cannot remove it. Publish the manifest only after its package exists.
        // vpk excludes nested .nupkg files, so the bundled copy has a .payload suffix.
        foreach (var path in Directory.EnumerateFiles(bundled, "*.payload"))
            CopyAtomic(path, Path.GetFileNameWithoutExtension(path) + ".nupkg");
        foreach (var path in Directory.EnumerateFiles(bundled, "releases.*.json"))
            CopyAtomic(path);
    }

    private static void CopyAtomic(string source, string? destinationName = null)
    {
        var destination = Path.Combine(FeedDirectory, destinationName ?? Path.GetFileName(source));
        if (File.Exists(destination)) return;
        var temporary = destination + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.Copy(source, temporary);
            try { File.Move(temporary, destination); }
            catch (IOException) when (File.Exists(destination)) { }
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }

    internal static void WriteSmokeResult(object result)
    {
        Directory.CreateDirectory(HubProfile.Root);
        File.WriteAllText(Path.Combine(HubProfile.Root, "smoke-result.json"),
            JsonSerializer.Serialize(result, new JsonSerializerOptions { WriteIndented = true }));
    }
}

internal sealed partial class HubForm
{
    // Exercises the actual WebView button and settings across a real installer update.
    // Only compiled into this private test edition, using a separate smoke profile.
    private async void RunPreviewSmokeTest(object? sender, CoreWebView2NavigationCompletedEventArgs e)
    {
        _webView.CoreWebView2.NavigationCompleted -= RunPreviewSmokeTest;
        try
        {
            if (!e.IsSuccess) throw new InvalidOperationException($"WebView navigation failed: {e.WebErrorStatus}");
#if BOARD_PREVIEW || DESIGN_PREVIEW
            if (PreviewDistribution.SmokeMode == "--test-cluck-hub")
            {
                // Opt-in preview check only. Open the real tile without requesting a controller.
                await _webView.CoreWebView2.ExecuteScriptAsync("""
                    document.getElementById('welcome-start').click();
                    document.querySelector('.nav-btn[data-view="software"]').click();
                    document.querySelector('#view-software .cluck-hub').click();
                    """);
                for (int attempt = 0; attempt < 80; attempt++)
                {
                    await Task.Delay(250);
                    if (_embedView.CoreWebView2 is not { } browser ||
                        browser.Source != "https://gs.evua.cc/#/connect") continue;
                    var response = await browser.ExecuteScriptAsync("""
                        ({ url: location.href, hid: typeof navigator.hid?.requestDevice === 'function',
                           models: [...document.querySelectorAll('main img[alt]')].map(i => i.alt).filter(Boolean) })
                        """);
                    using var page = JsonDocument.Parse(response);
                    if (page.RootElement.ValueKind != JsonValueKind.Object ||
                        page.RootElement.GetProperty("models").GetArrayLength() == 0) continue;
                    PreviewDistribution.WriteSmokeResult(new { ok = true, version = PreviewDistribution.Version,
                        title = _configTitle.Text, state = page.RootElement });
                    Close();
                    return;
                }
                throw new InvalidOperationException("Cluck Hub did not load its controller list in the preview.");
            }
#endif
#if BOARD_PREVIEW
            if (PreviewDistribution.SmokeMode == "--test-suiovoi")
            {
                await _webView.CoreWebView2.ExecuteScriptAsync("""
                    document.getElementById('welcome-start').click();
                    document.querySelector('#view-home [data-view="suiovoi"]').click();
                    """);
                foreach (var (name, host) in new[] { ("Stable", "sy2.suiovoi.cc"), ("Test", "test.suiovoi.cc") })
                {
                    var loaded = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
                    void OnLoad(object? _, CoreWebView2NavigationCompletedEventArgs args)
                    {
                        if (_embedView.Source?.Host == host)
                            loaded.TrySetResult(args.IsSuccess && args.HttpStatusCode == 200);
                    }
                    _embedView.NavigationCompleted += OnLoad;
                    try
                    {
                        await _webView.CoreWebView2.ExecuteScriptAsync(
                            $"document.querySelector('#view-suiovoi [data-config-title=\"Suiovoi {name}\"]').click()");
                        if (!await loaded.Task.WaitAsync(TimeSpan.FromSeconds(12)) ||
                            !_configAction.Visible || _configActionId != "usb-cache-cleaner" ||
                            _configTitle.Text != $"SUIOVOI {name.ToUpperInvariant()} CONFIG")
                            throw new InvalidOperationException($"Failed to open the {name} driver with USB tools.");
                    }
                    finally { _embedView.NavigationCompleted -= OnLoad; }
                    CloseConfig();
                }
                PreviewDistribution.WriteSmokeResult(new { ok = true, version = PreviewDistribution.Version,
                    drivers = new[] { "Stable", "Test" } });
                Close();
                return;
            }
            if (PreviewDistribution.SmokeMode == "--test-board-smoke")
            {
                // Real Windows device -> native message -> packaged dashboard.
                // No serial/instance key is written to the diagnostic result.
                await _webView.CoreWebView2.ExecuteScriptAsync("document.getElementById('welcome-start').click();");
                string state = "null";
                for (int attempt = 0; attempt < 40; attempt++)
                {
                    await Task.Delay(250);
                    state = await _webView.CoreWebView2.ExecuteScriptAsync("""
                        ({ board: document.getElementById('home-controller-board').textContent,
                           product: document.getElementById('home-controller-name').textContent,
                           transport: document.getElementById('home-controller-transport').textContent,
                           setup: document.getElementById('home-board-setup').dataset.configTitle || '',
                           version: document.getElementById('home-version').textContent,
                           preview: window.jridsBuild.boards === true })
                        """);
                    using var check = JsonDocument.Parse(state);
                    if (check.RootElement.GetProperty("setup").GetString() is "Marius" or "Suiovoi" or "Hyperstrike") break;
                }
                using var result = JsonDocument.Parse(state);
                var ok = result.RootElement.GetProperty("setup").GetString() is "Marius" or "Suiovoi" or "Hyperstrike"
                    && result.RootElement.GetProperty("preview").GetBoolean()
                    && result.RootElement.GetProperty("version").GetString() == PreviewDistribution.Version;
                PreviewDistribution.WriteSmokeResult(new { ok, state = result.RootElement });
                Close();
                return;
            }
#endif
            await _updateLock.WaitAsync();
            _updateLock.Release();
            if (PreviewDistribution.SmokeMode == "--test-migration-verify")
            {
                var state = await _webView.CoreWebView2.ExecuteScriptAsync("""
                    localStorage.getItem('jrids-theme-color') === '#7c5cff' &&
                    localStorage.getItem('jrids-bg-color') === '#121826' &&
                    localStorage.getItem('jrids-test-sentinel') === 'preserve-across-update'
                    """);
                if (state != "true") throw new InvalidOperationException("Legacy WebView preferences did not survive migration.");
                File.WriteAllText(Path.Combine(HubProfile.Root, "migration-first-run.json"),
                    JsonSerializer.Serialize(new { ok = true, version = PreviewDistribution.Version }));
                PreviewDistribution.WriteSmokeResult(new { ok = false, pending = true, migrated = true });
                await _webView.CoreWebView2.ExecuteScriptAsync("document.getElementById('update-check').click();");
            }
            else if (PreviewDistribution.SmokeMode == "--test-update-smoke")
            {
                PreviewDistribution.WriteSmokeResult(new { ok = false, pending = true, version = PreviewDistribution.Version });
                await _webView.CoreWebView2.ExecuteScriptAsync("""
                    applyTheme('#7c5cff');
                    applyBackground('#121826');
                    localStorage.setItem('jrids-welcome-seen', 'true');
                    localStorage.setItem('jrids-test-sentinel', 'preserve-across-update');
                    document.getElementById('update-check').click();
                    """);
            }
            else
            {
                var stateJson = await _webView.CoreWebView2.ExecuteScriptAsync("""
                    ({ theme: localStorage.getItem('jrids-theme-color'),
                       background: localStorage.getItem('jrids-bg-color'),
                       sentinel: localStorage.getItem('jrids-test-sentinel'),
                       versionLabel: document.getElementById('app-version').textContent,
                       title: document.querySelector('.titlebar-brand span').textContent })
                    """);
                using var state = JsonDocument.Parse(stateJson);
                var manager = PreviewDistribution.CreateManager();
                var next = await manager.CheckForUpdatesAsync();
                var ok = PreviewDistribution.Version == "1.0.23-test.2"
                    && manager.CurrentVersion?.ToString() == PreviewDistribution.Version
                    && state.RootElement.GetProperty("theme").GetString() == "#7c5cff"
                    && state.RootElement.GetProperty("background").GetString() == "#121826"
                    && state.RootElement.GetProperty("sentinel").GetString() == "preserve-across-update"
                    && state.RootElement.GetProperty("versionLabel").GetString() == "Version 1.0.23-test.2"
                    && state.RootElement.GetProperty("title").GetString() == PreviewDistribution.Title
                    && next == null;
                PreviewDistribution.WriteSmokeResult(new { ok, version = PreviewDistribution.Version,
                    installedVersion = manager.CurrentVersion?.ToString(), nextUpdate = next?.TargetFullRelease.Version.ToString(),
                    profile = HubProfile.Root, state = state.RootElement });
                Close();
            }
        }
        catch (Exception ex)
        {
            PreviewDistribution.WriteSmokeResult(new { ok = false, error = ex.ToString() });
            Close();
        }
    }

}
#endif
