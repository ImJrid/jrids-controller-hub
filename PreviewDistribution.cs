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
#if SHELL_PREVIEW
    internal const string Title = "Jrids Controller Hub Shell Preview";
#elif BOARD_PREVIEW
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
#if SHELL_PREVIEW
        if (args.Length == 1 && args[0] == "--test-proshock") SmokeMode = args[0];
        if (args.Length == 1 && args[0] is "--test-shell-save" or "--test-shell-verify" or "--test-shell-swap" or "--test-shell-detect" or "--test-suiovoi") SmokeMode = args[0];
#elif BOARD_PREVIEW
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
#if SHELL_PREVIEW
            if (PreviewDistribution.SmokeMode == "--test-proshock")
            {
                // Exercise the actual embedded site without asking for access to a controller.
                await _webView.CoreWebView2.ExecuteScriptAsync("""
                    document.getElementById('welcome-start').click();
                    document.querySelector('.nav-btn[data-view="software"]').click();
                    document.querySelector('#view-software [data-config-title="ProShock 8K"]').click();
                    """);
                for (int attempt = 0; attempt < 80; attempt++)
                {
                    await Task.Delay(250);
                    if (_embedView.CoreWebView2 is not { } browser ||
                        _embedView.Source?.Host != "dash.proshock.pro") continue;
                    var ready = await browser.ExecuteScriptAsync("""
                        location.origin === 'https://dash.proshock.pro' &&
                        document.readyState === 'complete' && !!document.querySelector('#app')?.innerText.trim() &&
                        window.isSecureContext && typeof navigator.hid?.requestDevice === 'function' &&
                        typeof navigator.hid?.getDevices === 'function'
                        """);
                    if (ready != "true") continue;
                    if (!_embedView.Visible || _configTitle.Text != "PROSHOCK 8K CONFIG" ||
                        _configAction.Visible || _seidrAction.Visible)
                        throw new InvalidOperationException("Unexpected ProShock configuration toolbar.");
                    PreviewDistribution.WriteSmokeResult(new { ok = true, version = PreviewDistribution.Version,
                        title = _configTitle.Text, url = browser.Source, webHid = true });
                    CloseConfig();
                    Close();
                    return;
                }
                throw new InvalidOperationException("ProShock did not load with WebHID available.");
            }
            if (PreviewDistribution.SmokeMode is "--test-shell-save" or "--test-shell-verify" or "--test-shell-swap" or "--test-shell-detect")
            {
                // Only the dedicated smoke directory is used here. No USB writes.
                var web = _webView.CoreWebView2;
                async Task WaitFor(string expression, string description, int attempts = 80)
                {
                    for (var attempt = 0; attempt < attempts; attempt++)
                    {
                        await Task.Delay(125);
                        if (await web.ExecuteScriptAsync(expression) == "true") return;
                    }
                    throw new InvalidOperationException("Timed out waiting for " + description);
                }
                await web.ExecuteScriptAsync("document.getElementById('welcome-start').click()");
                await WaitFor("""
                    !!document.getElementById('home-board-setup').dataset.configTitle &&
                    !document.querySelector('.hero-controller').hasAttribute('data-loading')
                    """, "a connected board");
                var board = await web.ExecuteScriptAsync("document.getElementById('home-board-setup').dataset.configTitle");
                var boardName = await web.ExecuteScriptAsync("document.getElementById('home-controller-name').textContent");
                if (PreviewDistribution.SmokeMode == "--test-shell-detect")
                {
                    // Exercise the one-time choice only on the ambiguous HyperStrike
                    // test unit. Suiovoi must resolve without any layout click.
                    bool assigned = JsonSerializer.Deserialize<string>(boardName) == "HyperStrike";
                    if (assigned)
                    {
                        await WaitFor("""
                            !document.getElementById('shell-choices').hidden &&
                            document.querySelectorAll('[data-choose-shell]').length === 3
                            """, "the first-use shell picker");
                        await web.ExecuteScriptAsync("document.querySelector('[data-choose-shell=ps4]').click()");
                    }
                    await WaitFor("""
                        !document.querySelector('.hero-controller').hasAttribute('data-loading') &&
                        !document.getElementById('home-controller-image').hidden &&
                        document.getElementById('home-controller-image').naturalWidth > 0 &&
                        document.getElementById('shell-choices').hidden &&
                        document.getElementById('shell-assign').hidden
                        """, "automatic artwork with an empty appearance directory");
                    await web.ExecuteScriptAsync("document.getElementById('shell-edit').click()");
                    await WaitFor("""
                        document.getElementById('shell-dialog').open &&
                        document.querySelector('[data-shell-layout="auto"]').getAttribute('aria-pressed') === 'true'
                        """, "Auto selection");
                    var stored = _shellColors.Read(_shellIds.Single());
                    if (stored.Layout != "auto" || stored.PhysicalLayout != (assigned ? "ps4" : ""))
                        throw new InvalidOperationException("Unexpected saved assignment in the clean profile.");
                    var result = await web.ExecuteScriptAsync("""
                        ({ name: document.getElementById('home-controller-name').textContent,
                           artwork: document.getElementById('home-controller-image').getAttribute('src'),
                           family: document.getElementById('home-controller-image').dataset.family })
                        """);
                    PreviewDistribution.WriteSmokeResult(new { ok = true, version = PreviewDistribution.Version,
                        layout = "auto", fresh = true, assigned, detected = JsonSerializer.Deserialize<JsonElement>(result) });
                    Close();
                    return;
                }
                await web.ExecuteScriptAsync("document.getElementById('shell-edit').click()");
                await WaitFor("""
                    document.getElementById('shell-dialog').open &&
                    /^(Saved|Changes save|The board does not report)/.test(document.getElementById('shell-status').textContent)
                    """, "native shell storage");
                var save = PreviewDistribution.SmokeMode == "--test-shell-save";
                // Both physical test fixtures use PS4 shells. This is test data
                // only. A production model cannot be determined from the brand.
                var testAuto = JsonSerializer.Deserialize<string>(boardName) is "Suiovoi" or "HyperStrike";
                var family = testAuto ? "ps4" : "ps5";
                var layout = testAuto ? "auto" : "ps5";
                if (save)
                    await web.ExecuteScriptAsync($$"""
                        document.getElementById('shell-reset').click();
                        document.querySelector('[data-shell-layout="{{family}}"]').click();
                        document.querySelector('[data-shell-layout="{{layout}}"]').click();
                        document.querySelector('[data-shell-color="#FFB4CE"]').click();
                        document.querySelector('[data-shell-style="translucent"]').click();
                        document.querySelector('[data-stick-color="#386BFF"]').click();
                        document.getElementById('shell-transparency').value = 72;
                        document.getElementById('shell-transparency').dispatchEvent(new Event('input'));
                        document.getElementById('shell-transparency').dispatchEvent(new Event('change'));
                        """);
                await WaitFor($$"""
                    document.getElementById('shell-status').textContent.startsWith('Saved') &&
                    document.getElementById('shell-hex').value === '#FFB4CE' &&
                    document.querySelector('[data-shell-style="translucent"]').getAttribute('aria-pressed') === 'true' &&
                    document.getElementById('stick-hex').value === '#386BFF' &&
                    document.getElementById('shell-transparency').value === '72' &&
                    document.getElementById('home-controller-image').dataset.family === '{{family}}' &&
                    document.querySelector('[data-shell-layout="{{layout}}"]').getAttribute('aria-pressed') === 'true' &&
                    !document.getElementById('shell-tint').hidden
                    """, save ? "saving the shell" : "restoring the shell");
                if (PreviewDistribution.SmokeMode == "--test-shell-swap")
                {
                    // Start after --test-shell-save on the PS4 HyperStrike and
                    // --test-shell-verify on the PS4 Suiovoi. Keep one WebView alive.
                    if (JsonSerializer.Deserialize<string>(boardName) != "HyperStrike")
                        throw new InvalidOperationException("Expected the HyperStrike test controller first.");
                    await web.ExecuteScriptAsync("document.getElementById('shell-done').click()");
                    PreviewDistribution.WriteSmokeResult(new { ready = true, first = "HyperStrike", family, layout });
                    await WaitFor("""
                        document.getElementById('home-controller-name').textContent === 'Suiovoi' &&
                        !document.querySelector('.hero-controller').hasAttribute('data-loading') &&
                        document.getElementById('home-controller-image').dataset.family === 'ps4' &&
                        !document.getElementById('home-controller-image').hidden &&
                        document.getElementById('shell-tint').hidden && document.getElementById('shell-assign').hidden
                        """, "the Suiovoi fixture with its own PS4 appearance", 960);
                    await web.ExecuteScriptAsync("document.getElementById('shell-edit').click()");
                    await WaitFor("""
                        document.querySelector('[data-shell-layout="auto"]').getAttribute('aria-pressed') === 'true' &&
                        document.getElementById('shell-hex').value === '' &&
                        document.getElementById('stick-hex').value === '#000000'
                        """, "Suiovoi Auto settings");
                    PreviewDistribution.WriteSmokeResult(new { ok = true, version = PreviewDistribution.Version,
                        first = "HyperStrike", second = "Suiovoi", family, layout });
                    Close();
                    return;
                }
                if (!save)
                {
                    await web.ExecuteScriptAsync("document.getElementById('shell-reset').click()");
                    await WaitFor("""
                        /^(Changes save|The board does not report)/.test(document.getElementById('shell-status').textContent) &&
                        document.querySelector('[data-shell-style="solid"]').getAttribute('aria-pressed') === 'true' &&
                        document.getElementById('stick-hex').value === '#000000' &&
                        document.querySelector('[data-shell-layout="auto"]').getAttribute('aria-pressed') === 'true' &&

                        document.getElementById('shell-transparency').value === '60' &&
                        document.getElementById('shell-tint').hidden &&
                        (!document.getElementById('home-controller-image').hidden || !document.getElementById('shell-assign').hidden)
                        """, "original artwork after reset");
                }
                if (boardName != await web.ExecuteScriptAsync("document.getElementById('home-controller-name').textContent"))
                    throw new InvalidOperationException("Layout changed board name.");
                PreviewDistribution.WriteSmokeResult(new { ok = true, version = PreviewDistribution.Version,
                    board = JsonSerializer.Deserialize<string>(board), name = JsonSerializer.Deserialize<string>(boardName),
                    family, layout, saved = save, restoredAndReset = !save });
                Close();
                return;
            }
#endif
#if BOARD_PREVIEW || SHELL_PREVIEW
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
#endif
#if BOARD_PREVIEW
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
