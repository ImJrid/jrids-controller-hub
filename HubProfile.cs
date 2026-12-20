namespace JridsControllerHub;

internal static class HubProfile
{
    internal static string Root => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
#if SHELL_PREVIEW
        PreviewDistribution.IsSmokeTest ? "JridsControllerHubShellSmoke" : "JridsControllerHubShellPreview"
#elif BOARD_PREVIEW
        PreviewDistribution.SmokeMode == "--test-cluck-hub" ? "JridsControllerHubCluckSmoke" :
        PreviewDistribution.SmokeMode == "--test-suiovoi" ? "JridsControllerHubSuiSmoke" :
        PreviewDistribution.IsSmokeTest ? "JridsControllerHubBoardPreviewSmoke" : "JridsControllerHubBoardPreview"
#elif DESIGN_PREVIEW
        PreviewDistribution.IsSmokeTest ? "JridsControllerHubDesignPreviewSmoke" : "JridsControllerHubDesignPreview"
#elif MIGRATION_TEST
        "JridsControllerHubMigrationTest"
#elif VELOPACK_TEST
        PreviewDistribution.IsSmokeTest ? "JridsControllerHubTestSmoke" : "JridsControllerHubTest"
#else
        "JridsControllerHub"
#endif
    );
}
