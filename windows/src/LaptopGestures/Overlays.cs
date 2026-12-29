using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;

namespace LaptopGestures;

/// <summary>A window over everything on the monitor the pointer is on, without a frame.</summary>
abstract class Overlay : Window
{
    protected Overlay(bool glass)
    {
        WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.NoResize; ShowInTaskbar = false; Topmost = true; AllowsTransparency = glass; Background = glass ? Brushes.Transparent : Brushes.Black;
        WindowStartupLocation = WindowStartupLocation.Manual; FontFamily = new FontFamily("Segoe UI Variable Text, Segoe UI"); FontSize = 14.67; Foreground = Brushes.White; Left = Top = -20000; Width = Height = 10;
    }
    protected void Place(Native.RECT where, bool activate)
    {
        ShowActivated = activate; Show();
        var h = new WindowInteropHelper(this).Handle;
        Native.SetWindowLong(h, -20, Native.GetWindowLong(h, -20) | 0x80);      // not in Alt+Tab
        for (int i = 0; i < 2; i++) Native.SetWindowPos(h, -1, where.L, where.T, where.W, where.H, activate ? 0u : 0x10u);      // twice: the first may move it to a monitor with another scale
        if (activate) { Native.Activate(h); Activate(); Focus(); }
    }
}

/// <summary>The quick-access panel: pinned apps and a few buttons at the side of the screen. A port of panel.js.</summary>
sealed class QuickPanel
{
    static readonly (string Icon, string Text, string Action)[] Buttons =
    [
        ("camera-photo", "Screenshot", "key:<Super><Shift>s"), ("view-app-grid", "All apps", "app-grid"), ("document-edit", "Quick note", "quick-note"),
        ("utilities-system-monitor", "Task Manager", "task-manager"), ("emblem-system", "Settings", "app:ms-settings:"), ("system-lock-screen", "Lock", "lock"),
    ];
    PanelWindow? _open;

    public void Toggle(bool right, Action<string> run)
    {
        if (_open != null) { _open.Close(); return; }
        _open = new PanelWindow(right, run); _open.Closed += (_, _) => _open = null; _open.Open();
    }

    sealed class PanelWindow : Overlay
    {
        readonly bool _right; bool _closing;
        readonly Border _panel; readonly TranslateTransform _slide = new();
        public PanelWindow(bool right, Action<string> run) : base(true)
        {
            _right = right;
            var pinned = new StackPanel();
            foreach (var (name, icon, link) in Pinned()) pinned.Children.Add(Item(new Image { Source = icon, Width = 24, Height = 24 }, name, () => AppHost.Open(link)));
            var rest = new StackPanel { Children = { new Rectangle { Height = 1, Margin = new(6, 8, 6, 8), Fill = new SolidColorBrush(Color.FromArgb(36, 255, 255, 255)) } } };
            foreach (var (icon, text, action) in Buttons) rest.Children.Add(Item(new Adw.Icon(icon, 20) { Foreground = Brushes.White }, text, () => run(action)));
            DockPanel.SetDock(rest, Dock.Bottom);
            _panel = new Border
            {
                Width = 260, CornerRadius = new(20), Padding = new(10), BorderThickness = new(1), BorderBrush = new SolidColorBrush(Color.FromArgb(26, 255, 255, 255)), Background = new SolidColorBrush(Color.FromArgb(247, 36, 36, 40)),
                VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = right ? HorizontalAlignment.Right : HorizontalAlignment.Left, Margin = new(12), RenderTransform = _slide, Opacity = 0,
                Child = new DockPanel { Children = { rest, new ScrollViewer { Content = pinned, VerticalScrollBarVisibility = ScrollBarVisibility.Hidden } } },
            };
            Content = new Grid { Background = new SolidColorBrush(Color.FromArgb(1, 0, 0, 0)), Children = { _panel } };      // almost clear, but it takes clicks
            MouseDown += (_, e) => { if (!_panel.IsMouseOver) Close(); };
            PreviewKeyDown += (_, e) =>
            {
                if (e.Key == Key.Escape) { Close(); e.Handled = true; }
                if (e.Key is Key.Up or Key.Down) { (System.Windows.Input.Keyboard.FocusedElement as UIElement)?.MoveFocus(new(e.Key == Key.Up ? FocusNavigationDirection.Previous : FocusNavigationDirection.Next)); e.Handled = true; }
            };
            Deactivated += (_, _) => { if (!_closing) Close(); };
            Closing += (_, _) => _closing = true;
        }

        public void Open()
        {
            Place(Native.MonitorHere().Work, true);
            var ease = new QuadraticEase { EasingMode = EasingMode.EaseOut }; var took = TimeSpan.FromMilliseconds(180);
            _slide.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(_right ? 40 : -40, 0, took) { EasingFunction = ease });
            _panel.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, took) { EasingFunction = ease });
            _panel.MoveFocus(new(FocusNavigationDirection.First));
        }

        Button Item(FrameworkElement icon, string text, Action clicked)
        {
            icon.Margin = new(0, 0, 12, 0);
            var face = new FrameworkElementFactory(typeof(Border)); face.Name = "face"; face.SetValue(Border.CornerRadiusProperty, new CornerRadius(12)); face.SetValue(Border.PaddingProperty, new Thickness(12, 8, 12, 8)); face.SetValue(Border.BackgroundProperty, Brushes.Transparent);
            face.AppendChild(new FrameworkElementFactory(typeof(ContentPresenter)));
            var look = new ControlTemplate(typeof(Button)) { VisualTree = face };
            foreach (var when in new[] { UIElement.IsMouseOverProperty, UIElement.IsKeyboardFocusedProperty })
                look.Triggers.Add(new Trigger { Property = when, Value = true, Setters = { new Setter(Border.BackgroundProperty, new SolidColorBrush(Color.FromArgb(31, 255, 255, 255)), "face") } });
            var b = new Button { Template = look, FocusVisualStyle = null, Foreground = Brushes.White, Content = new DockPanel { Children = { icon, new TextBlock { Text = text, VerticalAlignment = VerticalAlignment.Center, TextTrimming = TextTrimming.CharacterEllipsis } } } };
            System.Windows.Automation.AutomationProperties.SetName(b, text);
            b.Click += (_, _) => { Close(); Dispatcher.BeginInvoke(clicked, DispatcherPriority.Background); };
            return b;
        }

        /// <summary>The apps pinned to the taskbar, which is what comes closest to GNOME's favourites.</summary>
        static List<(string Name, ImageSource? Icon, string Link)> Pinned()
        {
            var all = new List<(string, ImageSource?, string)>();
            AppHost.Try("pinned apps", () =>
            {
                var folder = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), @"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar");
                if (Directory.Exists(folder)) foreach (var link in Directory.GetFiles(folder, "*.lnk").Take(12)) all.Add((System.IO.Path.GetFileNameWithoutExtension(link), IconOf(link), link));
            });
            if (all.Count == 0) { var explorer = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"); all.Add(("File Explorer", IconOf(explorer), explorer)); }
            return all;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SHFILEINFO { public nint Icon; public int Index; public uint Attributes; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)] public string Type; }
        [DllImport("shell32", CharSet = CharSet.Unicode)] static extern nint SHGetFileInfo(string path, uint attributes, ref SHFILEINFO info, int size, uint flags);
        [DllImport("user32")] static extern bool DestroyIcon(nint icon);
        static ImageSource? IconOf(string path)
        {
            var info = new SHFILEINFO(); if (SHGetFileInfo(path, 0, ref info, Marshal.SizeOf<SHFILEINFO>(), 0x100) == 0 || info.Icon == 0) return null;
            try { var s = Imaging.CreateBitmapSourceFromHIcon(info.Icon, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions()); s.Freeze(); return s; } finally { DestroyIcon(info.Icon); }
        }
    }
}

/// <summary>The windows of the app in front, side by side. Windows has no such view of its own.</summary>
sealed class AppWindows : Overlay
{
    static AppWindows? _open;
    readonly List<nint> _windows; readonly List<nint> _thumbs = [];
    readonly Canvas _canvas = new();

    public static void Toggle(Action<string, string, Action?> notify)
    {
        if (_open != null) { _open.Close(); return; }
        var front = Native.GetForegroundWindow(); var all = Native.Windows();
        if (!all.Contains(front)) front = all.FirstOrDefault();
        if (front == 0) return;
        var app = Native.App(front);
        _open = new AppWindows([.. all.Where(w => Native.App(w) == app)]); _open.Closed += (_, _) => _open = null; _open.Open(front);
    }

    AppWindows(List<nint> windows) : base(false)
    {
        _windows = windows; Background = new SolidColorBrush(Color.FromRgb(0x28, 0x28, 0x2C)); Content = _canvas; bool closing = false;
        MouseDown += (_, _) => Close();
        PreviewKeyDown += (_, e) => { if (e.Key == Key.Escape) { Close(); e.Handled = true; } };
        Closing += (_, _) => closing = true; Deactivated += (_, _) => { if (!closing) Close(); };
        Closed += (_, _) => _thumbs.ForEach(t => Native.DwmUnregisterThumbnail(t));
    }

    void Open(nint front)
    {
        var (area, _, scale) = Native.MonitorAt(Native.MonitorFromWindow(front, 2)); Place(area, true);
        var here = new WindowInteropHelper(this).Handle;
        int n = _windows.Count, across = (int)Math.Ceiling(Math.Sqrt(n)), down = (int)Math.Ceiling(n / (double)across);
        double gap = 32, title = 34, w = (area.W / scale - gap * (across + 1) - 96) / across, h = (area.H / scale - gap * (down + 1) - 96) / down - title;
        for (int i = 0; i < n; i++)
        {
            var window = _windows[i]; int row = i / across, inRow = row == down - 1 ? n - row * across : across;
            double left = (area.W / scale - inRow * w - (inRow - 1) * gap) / 2 + i % across * (w + gap), top = 48 + gap + row * (h + title + gap);
            double tw = w, th = h;
            if (Native.DwmRegisterThumbnail(here, window, out var thumb) == 0)
            {
                _thumbs.Add(thumb); Native.DwmQueryThumbnailSourceSize(thumb, out var size);
                double k = Math.Min(1, Math.Min(w * scale / Math.Max(1, size.X), h * scale / Math.Max(1, size.Y))); tw = Math.Max(120, size.X * k / scale); th = Math.Max(60, size.Y * k / scale);
                double x = left + (w - tw) / 2, y = top + (h - th) / 2;
                var p = new Native.THUMB { Flags = 1 | 4 | 8, Opacity = 255, Visible = 1, Dest = new() { L = (int)(x * scale), T = (int)(y * scale), R = (int)((x + tw) * scale), B = (int)((y + th) * scale) } };
                Native.DwmUpdateThumbnailProperties(thumb, ref p);
            }
            var frame = new Border { Width = tw + 12, Height = th + 12, CornerRadius = new(12), BorderThickness = new(4), BorderBrush = Brushes.Transparent, Background = new SolidColorBrush(Color.FromRgb(0x36, 0x36, 0x3A)), Cursor = Cursors.Hand, Focusable = true, FocusVisualStyle = null };
            var accent = SystemParameters.WindowGlassBrush ?? Brushes.DodgerBlue;
            void Mark() => frame.BorderBrush = frame.IsMouseOver || frame.IsKeyboardFocused ? accent : Brushes.Transparent;
            frame.MouseEnter += (_, _) => Mark(); frame.MouseLeave += (_, _) => Mark(); frame.GotKeyboardFocus += (_, _) => Mark(); frame.LostKeyboardFocus += (_, _) => Mark();
            void Pick() { Close(); Native.Activate(window); }
            frame.MouseLeftButtonUp += (_, _) => Pick(); frame.MouseDown += (_, e) => e.Handled = true; frame.KeyDown += (_, e) => { if (e.Key is Key.Enter or Key.Space) Pick(); };
            System.Windows.Automation.AutomationProperties.SetName(frame, Native.Title(window));
            Canvas.SetLeft(frame, left + (w - tw) / 2 - 6); Canvas.SetTop(frame, top + (h - th) / 2 - 6); _canvas.Children.Add(frame);
            var label = new TextBlock { Text = Native.Title(window), Width = w, TextAlignment = TextAlignment.Center, TextTrimming = TextTrimming.CharacterEllipsis, FontWeight = FontWeights.SemiBold };
            Canvas.SetLeft(label, left); Canvas.SetTop(label, top + (h + th) / 2 + 12); _canvas.Children.Add(label);
            if (i == 0) frame.Loaded += (_, _) => frame.Focus();
        }
    }
}

/// <summary>A black screen with a large clock on every monitor, until anything is touched. It doesn't lock.</summary>
sealed class ClockScreen : Overlay
{
    static readonly List<ClockScreen> Shown = [];
    public static void Open()
    {
        if (Shown.Count > 0) return;
        foreach (var s in System.Windows.Forms.Screen.AllScreens)
        {
            var b = s.Bounds; var w = new ClockScreen(); Shown.Add(w);
            w.Place(new() { L = b.Left, T = b.Top, R = b.Right, B = b.Bottom }, s.Primary);
        }
    }
    static void CloseAll() { foreach (var w in Shown.ToList()) w.Close(); Shown.Clear(); }

    ClockScreen() : base(false)
    {
        Cursor = Cursors.None;
        var time = new TextBlock { FontSize = 96, FontWeight = FontWeights.ExtraLight, HorizontalAlignment = HorizontalAlignment.Center }; var day = new TextBlock { FontSize = 28, HorizontalAlignment = HorizontalAlignment.Center };
        void Say() { time.Text = DateTime.Now.ToString("t"); day.Text = DateTime.Now.ToString("dddd d MMMM"); }
        Say(); Content = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Children = { time, day } };
        var clock = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) }; clock.Tick += (_, _) => Say(); clock.Start(); Closed += (_, _) => clock.Stop();
        var since = Environment.TickCount64; Native.POINT? from = null;
        PreviewKeyDown += (_, e) => { e.Handled = true; CloseAll(); }; MouseDown += (_, _) => CloseAll(); MouseWheel += (_, _) => CloseAll();
        MouseMove += (_, _) =>
        {
            if (Environment.TickCount64 - since < 700) return;      // the fingers are still leaving the touchpad
            Native.GetCursorPos(out var p); from ??= p;
            if (Math.Abs(p.X - from.Value.X) + Math.Abs(p.Y - from.Value.Y) > 12) CloseAll();
        };
    }
}

/// <summary>Circles that spread from where the pointer is.</summary>
sealed class Ripple : Overlay
{
    public static void At()
    {
        Native.GetCursorPos(out var p); var scale = Native.MonitorHere().Scale; int r = (int)(110 * scale);
        new Ripple().Play(new() { L = p.X - r, T = p.Y - r, R = p.X + r, B = p.Y + r });
    }
    Ripple() : base(true) => IsHitTestVisible = false;

    void Play(Native.RECT where)
    {
        Place(where, false);
        var h = new WindowInteropHelper(this).Handle; Native.SetWindowLong(h, -20, Native.GetWindowLong(h, -20) | 0x20 | 0x08000000);       // clicks go through it
        var grid = new Grid(); Content = grid; var colour = Color.FromRgb(0x35, 0x84, 0xE4);
        for (int i = 0; i < 3; i++)
        {
            var grow = new ScaleTransform(0.1, 0.1); var c = new Ellipse { Width = 200, Height = 200, Fill = new SolidColorBrush(Color.FromArgb(70, colour.R, colour.G, colour.B)), Stroke = new SolidColorBrush(colour), StrokeThickness = 3, RenderTransform = grow, RenderTransformOrigin = new(.5, .5), Opacity = 0 };
            grid.Children.Add(c); var at = TimeSpan.FromMilliseconds(i * 130); var took = TimeSpan.FromMilliseconds(700); var ease = new QuadraticEase { EasingMode = EasingMode.EaseOut };
            var size = new DoubleAnimation(0.1, 1, took) { BeginTime = at, EasingFunction = ease }; grow.BeginAnimation(ScaleTransform.ScaleXProperty, size); grow.BeginAnimation(ScaleTransform.ScaleYProperty, size);
            var fade = new DoubleAnimation(1, 0, took) { BeginTime = at }; if (i == 2) fade.Completed += (_, _) => Close(); c.BeginAnimation(OpacityProperty, fade);
        }
    }
}
