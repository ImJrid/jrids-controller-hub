using System.Text.Json;

namespace JridsControllerHub;

internal sealed partial class HubForm
{
    private bool _boardScanBusy;
    private string? _nextBoardScan;
    private readonly BoardLayouts _layouts = new();
    private readonly ShellColors _shellColors = new(Path.Combine(HubProfile.Root,
#if SHELL_PREVIEW
        PreviewDistribution.SmokeMode == "--test-shell-detect" ? "Fresh-" + Guid.NewGuid().ToString("N") :
#endif
        "ShellColors"));
    private HashSet<string> _shellIds = [];

    private void HandleShellColor(string id, int request, ShellColors.Finish? value)
    {
        // Only the Hub's own Overview can request a color for an enumerated board.
        try
        {
            if (!_shellIds.Contains(id)) throw new ArgumentException("Unknown board.");
            if (value != null) _shellColors.Save(id, value);
            var finish = value ?? _shellColors.Read(id);
            PostWebJson(new { type = "shell-color", id, request, color = finish.Color, layout = finish.Layout,
                physicalLayout = finish.PhysicalLayout, style = finish.Style,
                stickColor = finish.StickColor, transparency = finish.Transparency });
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            PostWebJson(new { type = "shell-color", id, request, error = true });
        }
    }

    private async Task ReadControllerBoardsAsync(string requestId)
    {
        if (_updateLifetime.IsCancellationRequested) return;
        if (_boardScanBusy)
        {
            // A swap can invalidate a scan in flight. Only its newest replacement matters.
            _nextBoardScan = requestId;
            return;
        }
        _boardScanBusy = true;
        try
        {
            var canQuery = !_embedView.Visible && _livePollCancellation == null;
            var devices = await Task.Run(() =>
            {
                var connected = ControllerBoards.Read();
                _layouts.Refresh(connected, canQuery && !_updateLifetime.IsCancellationRequested);
                return connected;
            });
            var inventory = devices.Select(d => {
                var description = BoardModels.Describe(d);
                return new {
                    key = d.Key, vendorId = d.VendorId, productId = d.ProductId,
                    product = d.Product, board = description.Board, label = description.Name,
                    model = description.Model, boardLayout = _layouts.For(d), shellId = ShellColors.Identifier(d),
                    portBound = d.Key.Split('\\').Last().Contains('&')
                };
            }).ToArray();
            _shellIds = inventory.Select(d => d.shellId).Where(id => id.Length > 0).ToHashSet();
            Send(new { type = "controller-boards", id = requestId, devices = inventory });
        }
        catch
        {
            _shellIds.Clear();
            Send(new { type = "controller-boards", id = requestId, error = true });
        }
        finally
        {
            _boardScanBusy = false;
            if (_nextBoardScan is { } next)
            {
                _nextBoardScan = null;
                _ = ReadControllerBoardsAsync(next);
            }
        }

        void Send(object message)
        {
            // The continuation runs on the form thread. Closing the window must
            // never post to an already disposed WebView or leave a polling task.
            if (!_updateLifetime.IsCancellationRequested && !IsDisposed && !Disposing
                && _webView.CoreWebView2 is { } core)
                core.PostWebMessageAsJson(JsonSerializer.Serialize(message));
        }
    }
}
