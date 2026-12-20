using System.Text.Json;

namespace JridsControllerHub;

internal sealed partial class HubForm
{
    private bool _boardScanBusy;
    private string? _nextBoardScan;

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
            var devices = await Task.Run(ControllerBoards.Read);
            Send(new { type = "controller-boards", id = requestId, devices = devices.Select(d => new {
                key = d.Key, vendorId = d.VendorId, productId = d.ProductId,
                product = d.Product, board = d.Board, label = d.BoardLabel
            }) });
        }
        catch
        {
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
