using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

internal interface IFrameSource : IDisposable
{
    string Backend { get; }
    bool TryCapture(byte[] destination);
}

internal sealed class CaptureTargetEndedException : Exception
{
    public CaptureTargetEndedException(string message) : base(message) { }
}

internal sealed class CaptureTarget
{
    private readonly Screen screen;
    private readonly Rectangle region;
    private readonly CaptureWindow window;
    public readonly Size Size;

    private CaptureTarget(Screen screen, Rectangle region, CaptureWindow window, Size size)
    {
        this.screen = screen;
        this.region = region;
        this.window = window;
        Size = size;
    }

    public static CaptureTarget ForMonitor(Screen screen)
    {
        return new CaptureTarget(screen, Rectangle.Empty, null, screen.Bounds.Size);
    }

    public static CaptureTarget ForRegion(Screen screen, Rectangle region)
    {
        if (region.Width < 32 || region.Height < 32 || !new Rectangle(Point.Empty, screen.Bounds.Size).Contains(region))
            throw new InvalidOperationException("모니터 안에서 가로·세로 32픽셀 이상으로 영역을 다시 지정하세요.");
        return new CaptureTarget(screen, region, null, region.Size);
    }

    public static CaptureTarget ForWindow(CaptureWindow window)
    {
        if (Environment.OSVersion.Version.Build < 18362)
            throw new InvalidOperationException("창 녹화는 Windows 10 버전 1903 이상에서 사용할 수 있습니다.");
        Rectangle bounds;
        if (window == null || !window.Exists)
            throw new InvalidOperationException("녹화할 창을 다시 선택하세요.");
        if (!window.IsShowing || !window.TryGetBounds(out bounds))
            throw new InvalidOperationException("녹화할 창을 먼저 화면에 띄워 주세요.");
        return new CaptureTarget(null, Rectangle.Empty, window, bounds.Size);
    }

    public IFrameSource Open(VideoFormat format)
    {
        if (window != null) return ScreenCapture.OpenWindow(window, format.Width, format.Height);
        return new ScreenCapture(screen, format.Width, format.Height, region: region);
    }
}

internal sealed class CaptureWindow
{
    public readonly IntPtr Handle;
    public readonly string Title;
    private readonly uint process, thread;

    private CaptureWindow(IntPtr handle, string title, uint process, uint thread)
    {
        Handle = handle;
        Title = title;
        this.process = process;
        this.thread = thread;
    }

    public bool Exists
    {
        get
        {
            uint id;
            return GetWindowThreadProcessId(Handle, out id) == thread && id == process;
        }
    }

    public bool IsShowing { get { return IsWindowVisible(Handle) && !IsIconic(Handle) && !IsCloaked(Handle); } }

    public bool TryGetBounds(out Rectangle bounds)
    {
        NativeRect rect;
        if (DwmGetWindowAttribute(Handle, 9, out rect, 16) < 0 && !GetWindowRect(Handle, out rect))
        {
            bounds = Rectangle.Empty;
            return false;
        }
        bounds = Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom);
        return bounds.Width >= 16 && bounds.Height >= 16;
    }

    public static List<CaptureWindow> List()
    {
        var list = new List<CaptureWindow>();
        uint self;
        using (Process current = Process.GetCurrentProcess()) self = (uint)current.Id;
        EnumWindows(delegate(IntPtr handle, IntPtr parameter)
        {
            uint process;
            uint thread = GetWindowThreadProcessId(handle, out process);
            if (thread == 0 || process == self || !IsWindowVisible(handle) || IsCloaked(handle)) return true;
            int styles = GetWindowLong(handle, -20);
            if ((styles & 0x80) != 0 && (styles & 0x40000) == 0) return true;
            if (handle == GetShellWindow()) return true;
            var title = new StringBuilder(512);
            if (GetWindowText(handle, title, title.Capacity) == 0) return true;
            string caption = title.ToString().Trim();
            if (caption.Length > 0) list.Add(new CaptureWindow(handle, caption, process, thread));
            return true;
        }, IntPtr.Zero);
        return list;
    }

    public override string ToString() { return Title + (IsIconic(Handle) ? " (최소화됨)" : ""); }

    private static bool IsCloaked(IntPtr window)
    {
        int cloaked;
        return DwmGetWindowAttribute(window, 14, out cloaked, 4) >= 0 && cloaked != 0;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRect { public int Left, Top, Right, Bottom; }

    private delegate bool WindowCallback(IntPtr window, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out NativeRect bounds);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder title, int capacity);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out NativeRect data, int size);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int data, int size);
}
