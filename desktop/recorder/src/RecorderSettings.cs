using System;
using System.IO;
using System.Xml.Linq;

internal sealed class RecorderSettings
{
    public string Monitor = "auto";
    public string Shortcut = "ctrl-shift-f9";
    public string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyVideos), "화면 녹화");
    public string LastFile = "";
    public int Quality = 1;
    public int ResolutionHeight;
    public int FrameRate;
    public bool SystemSound = true;
    public bool Microphone = false;
    public bool HideOnRecord = true;
    public bool Hardware = true;

    public static RecorderSettings Load(string path)
    {
        var settings = new RecorderSettings();
        try
        {
            if (!File.Exists(path)) return settings;
            XElement data = XElement.Load(path);
            settings.Monitor = Value(data, "monitor", settings.Monitor);
            settings.Shortcut = Value(data, "shortcut", settings.Shortcut);
            settings.Folder = Value(data, "folder", settings.Folder);
            settings.LastFile = Value(data, "lastFile", settings.LastFile);
            int quality;
            if (int.TryParse(Value(data, "quality", "1"), out quality))
                settings.Quality = Math.Min(RecordingQuality.Presets.Length - 1, Math.Max(0, quality));
            int resolutionHeight;
            if (int.TryParse(Value(data, "resolutionHeight", "0"), out resolutionHeight) &&
                Array.IndexOf(RecordingQuality.ResolutionChoices, resolutionHeight) >= 0)
                settings.ResolutionHeight = resolutionHeight;
            int fps;
            if (int.TryParse(Value(data, "frameRate", "0"), out fps) &&
                fps >= RecordingQuality.MinimumFps && fps <= RecordingQuality.MaximumFps)
                settings.FrameRate = fps;
            settings.SystemSound = Flag(data, "systemSound", settings.SystemSound);
            settings.Microphone = Flag(data, "microphone", settings.Microphone);
            settings.HideOnRecord = Flag(data, "hideOnRecord", settings.HideOnRecord);
            settings.Hardware = Flag(data, "hardware", settings.Hardware);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        catch (System.Xml.XmlException) { }
        return settings;
    }

    public void Save(string path)
    {
        var xml = new XElement("recorder",
            new XElement("monitor", Monitor), new XElement("shortcut", Shortcut),
            new XElement("folder", Folder), new XElement("lastFile", LastFile), new XElement("quality", Quality),
            new XElement("resolutionHeight", ResolutionHeight), new XElement("frameRate", FrameRate),
            new XElement("systemSound", SystemSound), new XElement("microphone", Microphone),
            new XElement("hideOnRecord", HideOnRecord), new XElement("hardware", Hardware));
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        string temporary = path + ".new";
        xml.Save(temporary);
        if (File.Exists(path)) File.Replace(temporary, path, null);
        else File.Move(temporary, path);
    }

    private static string Value(XElement data, string key, string fallback)
    {
        XElement element = data.Element(key);
        return element == null || string.IsNullOrWhiteSpace(element.Value) ? fallback : element.Value;
    }

    private static bool Flag(XElement data, string key, bool fallback)
    {
        bool result;
        return bool.TryParse(Value(data, key, ""), out result) ? result : fallback;
    }
}
