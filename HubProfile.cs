namespace JridsControllerHub;

internal static class HubProfile
{
    internal static string Root => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
#if MIGRATION_TEST
        "JridsControllerHubMigrationTest"
#elif VELOPACK_TEST
        PreviewDistribution.IsSmokeTest ? "JridsControllerHubTestSmoke" : "JridsControllerHubTest"
#else
        "JridsControllerHub"
#endif
    );
}
