namespace Gestures;

/// <param name="Tip">Touching. False in the report that says it lifted.</param>
/// <param name="Finger">False when the touchpad takes it for a palm.</param>
public readonly record struct Contact(int Id, bool Tip, bool Finger, double X, double Y);

/// <summary>Puts a precision touchpad's reports together into whole frames. With more fingers than fit in one
/// report it sends several: the first says how many fingers there are, the others say 0.</summary>
public sealed class Frames
{
    readonly Dictionary<int, Point> _points = [];
    int _missing; bool _button; bool? _news;

    /// <summary>The frame this report completes, or null while more is to come.</summary>
    public (Dictionary<int, Point> Points, bool? Button)? Add(int count, IReadOnlyList<Contact> contacts, bool button)
    {
        if (button != _button) { _button = button; _news = button; }
        if (count > 0) { _points.Clear(); _missing = count; }
        else if (_missing == 0 && _news == null) return null;
        int used = Math.Min(_missing, contacts.Count);      // the rest of a report's places hold old values
        for (int i = 0; i < used; i++) if (contacts[i] is { Tip: true, Finger: true } c) _points[c.Id] = new(c.X, c.Y);
        _missing -= used;
        if (_missing > 0) return null;
        var news = _news; _news = null; return (new(_points), news);
    }

    /// <summary>How long an axis is, from its physical range, HID unit and exponent; 0 when the touchpad doesn't say.</summary>
    public static double Millimetres(int low, int high, uint unit, int exponent)
    {
        if (exponent is > 7 and < 16) exponent -= 16;       // Windows may hand over the raw four bits
        double mm = (unit & 0xFF) switch { 0x11 => 10, 0x13 => 25.4, _ => 0 };
        return Math.Max(0, (high - (double)low) * mm * Math.Pow(10, exponent));
    }
}
