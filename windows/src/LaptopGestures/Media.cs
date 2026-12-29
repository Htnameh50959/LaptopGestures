using Windows.Media.Control;
using Status = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus;

namespace LaptopGestures;

/// <summary>Asks media players directly: a single video in a browser has no other track to skip to, and a tap on
/// the touchpad also clicks the video, which pauses or plays it. A port of media.js.</summary>
static class Media
{
    static readonly TimeSpan Jump = TimeSpan.FromSeconds(10);
    static GlobalSystemMediaTransportControlsSessionManager? _manager;

    static async Task<List<GlobalSystemMediaTransportControlsSession>> Players() => [.. (_manager ??= await GlobalSystemMediaTransportControlsSessionManager.RequestAsync()).GetSessions()];
    static bool Playing(GlobalSystemMediaTransportControlsSession p) => p.GetPlaybackInfo()?.PlaybackStatus == Status.Playing;

    /// <summary>Jumps 10 seconds when what's playing can't change track. False when the media key should do it.</summary>
    public static async Task<bool> JumpInstead(bool forward)
    {
        var players = await Players(); var playing = players.Where(Playing).ToList();
        if (playing.Count > 0) players = playing;
        if (players.Any(p => p.GetPlaybackInfo()?.Controls is { } c && (forward ? c.IsNextEnabled : c.IsPreviousEnabled))) return false;
        if (players.FirstOrDefault(p => p.GetPlaybackInfo()?.Controls?.IsPlaybackPositionEnabled == true) is not { } player) return false;
        var line = player.GetTimelineProperties(); var at = line.Position;
        if (Playing(player) && line.LastUpdatedTime.Year > 2000) at += DateTimeOffset.UtcNow - line.LastUpdatedTime;       // players only report now and then
        at += forward ? Jump : -Jump;
        if (at > line.EndTime && line.EndTime > TimeSpan.Zero) at = line.EndTime;
        if (at < line.StartTime) at = line.StartTime;
        return await player.TryChangePlaybackPositionAsync(at.Ticks);
    }

    /// <summary>For a tap, which also clicks whatever the pointer is on. Call it at once; the function it gives, called when
    /// that click has landed, puts right what the click did. Null when there's no single player to tell.</summary>
    public static async Task<Func<Task>?> AfterClick(bool toggle)
    {
        var players = await Players(); var playing = players.Where(Playing).ToList(); var paused = players.Where(p => p.GetPlaybackInfo()?.PlaybackStatus == Status.Paused).ToList();
        var player = playing.Count == 1 ? playing[0] : playing.Count == 0 && paused.Count == 1 ? paused[0] : null;
        if (player == null) return null;
        bool wanted = Playing(player) != toggle;
        return async () => { if (Playing(player) != wanted) { if (wanted) await player.TryPlayAsync(); else await player.TryPauseAsync(); } };
    }
}
