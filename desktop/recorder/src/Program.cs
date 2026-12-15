using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args != null && args.Length > 0 && args[0].Equals("--self-test", StringComparison.OrdinalIgnoreCase))
            return RunSelfTest();

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool first;
        using (var instance = new Mutex(true, @"Local\WelfaregoRecorder-v1", out first))
        {
            if (!first)
            {
                IntPtr existing = FindWindow(null, RecorderWindow.WindowTitle);
                if (existing != IntPtr.Zero) PostMessage(existing, RecorderWindow.ShowMessage, IntPtr.Zero, IntPtr.Zero);
                return 0;
            }
            if (!ExpiryGuard.CheckOrPrompt()) return 0;
            string settingsFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "WelfaregoRecorder", "settings.xml");
            Application.Run(new RecorderWindow(settingsFile));
        }
        return 0;
    }

    // CI end-to-end check (no GUI, no capture device needed): expiry rules, settings round trip, branding.
    private static int RunSelfTest()
    {
        string temporary = Path.Combine(Path.GetTempPath(), "WelfaregoRecorderSelfTest_" + Guid.NewGuid().ToString("N"));
        try
        {
            ExpiryGuard.RunSelfTest();

            if (RecorderWindow.WindowTitle != "화면녹화기") throw new Exception("Unexpected window title");
            if (RecordingQuality.Presets.Length < 4) throw new Exception("Quality presets are missing");

            string file = Path.Combine(temporary, "settings.xml");
            var saved = new RecorderSettings();
            saved.Quality = 2;
            saved.FrameRate = 45;
            saved.Microphone = true;
            saved.Save(file);
            RecorderSettings loaded = RecorderSettings.Load(file);
            if (loaded.Quality != 2 || loaded.FrameRate != 45 || !loaded.Microphone)
                throw new Exception("Settings round trip failed");

            Console.WriteLine("[OK] 화면녹화기 self-test passed (6-month ExpiryGuard, settings, presets).");
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("[FAIL] " + error.Message);
            return 2;
        }
        finally
        {
            try { if (Directory.Exists(temporary)) Directory.Delete(temporary, true); } catch (Exception) { }
        }
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string className, string windowName);

    [DllImport("user32.dll")]
    private static extern bool PostMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
}
