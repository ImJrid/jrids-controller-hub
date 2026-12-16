using System.Reflection;
using Velopack;
using Velopack.Sources;

namespace JridsControllerHub;

internal static class HubDistribution
{
    internal const string Repository = "https://github.com/ImJrid/jrids-controller-hub";
    internal const string ReleasePage = Repository + "/releases/latest";
    internal static string Version => Assembly.GetExecutingAssembly()
        .GetCustomAttribute<AssemblyInformationalVersionAttribute>()!.InformationalVersion.Split('+')[0];
#if DESIGN_PREVIEW
    internal static bool IsDesignPreview => true;
#else
    internal static bool IsDesignPreview => false;
#endif
#if BOARD_PREVIEW
    internal static bool IsBoardPreview => true;
#else
    internal static bool IsBoardPreview => false;
#endif
#if VELOPACK_TEST
    internal static bool IsTest => true;
    internal static UpdateManager CreateManager() => PreviewDistribution.CreateManager();
#else
    internal static bool IsTest => false;
    internal static UpdateManager CreateManager() => new(
        new GithubSource(Repository, accessToken: null, prerelease: false),
        new UpdateOptions { ExplicitChannel = "win" });
#endif
}

internal sealed partial class HubForm
{
    private readonly SemaphoreSlim _updateLock = new(1, 1);
    private readonly CancellationTokenSource _updateLifetime = new();
    private bool _updateRestarting;

    private async Task CheckForUpdatesAsync(bool apply)
    {
        if (_updateRestarting || IsDisposed) return;
        await _updateLock.WaitAsync();
        try
        {
            if (_updateRestarting || IsDisposed || _updateLifetime.IsCancellationRequested) return;
            if (HubDistribution.IsDesignPreview || HubDistribution.IsBoardPreview)
            {
                PostWebJson(new { type = "update-result", tag = HubDistribution.Version, newer = false });
                return;
            }
#if VELOPACK_TEST
            await Task.Run(PreviewDistribution.PrepareBundledFeed);
#endif
            var manager = HubDistribution.CreateManager();
            if (!manager.IsInstalled || manager.IsPortable)
            {
                PostWebJson(new { type = "update-result", manual = true, html = HubDistribution.ReleasePage });
                return;
            }
            var update = await manager.CheckForUpdatesAsync();
            if (IsDisposed || _updateLifetime.IsCancellationRequested) return;
            var tag = update?.TargetFullRelease.Version.ToString() ?? HubDistribution.Version;
            PostWebJson(new { type = "update-result", tag, html = HubDistribution.ReleasePage,
                newer = update != null, installing = apply && update != null });
            if (!apply || update == null) return;

            await manager.DownloadUpdatesAsync(update, cancelToken: _updateLifetime.Token);
            if (IsDisposed || _updateLifetime.IsCancellationRequested) return;
            string[] restartArgs = [];
#if VELOPACK_TEST
            if (PreviewDistribution.IsSmokeTest) restartArgs = ["--test-update-verify"];
#endif
            manager.WaitExitThenApplyUpdates(update.TargetFullRelease, silent: true, restart: true, restartArgs: restartArgs);
            _updateRestarting = true;
            // FormClosing stops LivePoll. WebView disposal flushes preferences and
            // releases files before the updater replaces the current installation.
            Close();
        }
        catch (Exception ex)
        {
            if (!IsDisposed && !_updateLifetime.IsCancellationRequested)
                PostWebJson(new { type = "update-result", error = apply
                    ? "The update could not be installed. Close and reopen the hub, then try Update again. Your current version is still available."
                    : "Couldn't check for updates. Check your internet connection and try again." });
#if VELOPACK_TEST
            if (PreviewDistribution.IsSmokeTest)
            {
                PreviewDistribution.WriteSmokeResult(new { ok = false, version = HubDistribution.Version, error = ex.ToString() });
                Close();
            }
#else
            System.Diagnostics.Debug.WriteLine(ex);
#endif
        }
        finally { _updateLock.Release(); }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _updateLifetime.Cancel();
        _webView.Dispose();
        _embedView.Dispose();
        base.OnFormClosed(e);
    }
}
