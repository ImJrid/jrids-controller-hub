#if VELOPACK_TEST
using System.Reflection;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Velopack;
using Velopack.Sources;

namespace JridsControllerHub;

// Private installer trial. The production build neither links Velopack nor uses this feed.
internal static class PreviewDistribution
{
    internal const string Channel = "win-preview";
    internal static string Version => Assembly.GetExecutingAssembly()
        .GetCustomAttribute<AssemblyInformationalVersionAttribute>()!.InformationalVersion.Split('+')[0];
    internal static string SmokeMode { get; private set; } = "";
    internal static bool IsSmokeTest => SmokeMode.Length != 0;
    internal static void Configure(string[] args)
    {
        SmokeMode = args.Length == 1 && args[0] is "--test-update-smoke" or "--test-update-verify"
            ? args[0] : "";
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
    private readonly SemaphoreSlim _previewUpdateLock = new(1, 1);
    private readonly CancellationTokenSource _previewLifetime = new();
    private bool _previewRestarting;

    private async Task CheckForPreviewUpdatesAsync(bool apply)
    {
        if (_previewRestarting) return;
        await _previewUpdateLock.WaitAsync();
        try
        {
            if (_previewRestarting || IsDisposed) return;
            await Task.Run(PreviewDistribution.PrepareBundledFeed);
            var manager = PreviewDistribution.CreateManager();
            if (!manager.IsInstalled || manager.IsPortable)
                throw new InvalidOperationException("Run the Jrids Controller Hub Test installer before testing updates.");
            var update = await manager.CheckForUpdatesAsync();
            var tag = update?.TargetFullRelease.Version.ToString() ?? PreviewDistribution.Version;
            PostWebJson(new { type = "update-result", tag, newer = update != null, installing = apply && update != null });
            if (!apply || update == null) return;

            await manager.DownloadUpdatesAsync(update, cancelToken: _previewLifetime.Token);
            if (IsDisposed || _previewLifetime.IsCancellationRequested) return;
            var restartArgs = PreviewDistribution.IsSmokeTest
                ? new[] { "--test-update-verify" } : Array.Empty<string>();
            manager.WaitExitThenApplyUpdates(update.TargetFullRelease, silent: true, restart: true, restartArgs: restartArgs);
            _previewRestarting = true;
            // Normal FormClosing stops LivePoll; disposing WebViews flushes preferences
            // and releases files before Update.exe replaces this installation.
            Close();
        }
        catch (Exception ex)
        {
            if (!IsDisposed && !_previewLifetime.IsCancellationRequested)
                PostWebJson(new { type = "update-result", error = $"Test update failed: {ex.Message} Close and reopen the test app, then try Update again." });
            if (PreviewDistribution.IsSmokeTest)
            {
                PreviewDistribution.WriteSmokeResult(new { ok = false, version = PreviewDistribution.Version, error = ex.ToString() });
                Close();
            }
        }
        finally { _previewUpdateLock.Release(); }
    }

    // Exercises the actual WebView button and settings across a real installer update.
    // Only compiled into this private test edition, using a separate smoke profile.
    private async void RunPreviewSmokeTest(object? sender, CoreWebView2NavigationCompletedEventArgs e)
    {
        _webView.CoreWebView2.NavigationCompleted -= RunPreviewSmokeTest;
        try
        {
            if (!e.IsSuccess) throw new InvalidOperationException($"WebView navigation failed: {e.WebErrorStatus}");
            await _previewUpdateLock.WaitAsync();
            _previewUpdateLock.Release();
            if (PreviewDistribution.SmokeMode == "--test-update-smoke")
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
                    && state.RootElement.GetProperty("title").GetString() == "Jrids Controller Hub Test"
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

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _previewLifetime.Cancel();
        _webView.Dispose();
        _embedView.Dispose();
        base.OnFormClosed(e);
    }
}
#endif
