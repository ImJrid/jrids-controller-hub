using System.Text.Json;

namespace JridsControllerHub;

internal sealed partial class HubForm
{
    private bool _boardScanBusy;

    private async Task ReadControllerBoardsAsync(string requestId)
    {
        if (_boardScanBusy || _updateLifetime.IsCancellationRequested) return;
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
        finally { _boardScanBusy = false; }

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
