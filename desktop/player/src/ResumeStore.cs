// SPDX-License-Identifier: GPL-2.0-or-later
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;

namespace Welfarego.Player
{
    internal static class ResumeStore
    {
        private static readonly string StorePath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "WelfaregoPlayer",
            "resume.tsv");

        public static double GetPosition(string mediaPath)
        {
            if (string.IsNullOrEmpty(mediaPath) || !File.Exists(StorePath)) return 0;
            try
            {
                string key = mediaPath.ToLowerInvariant();
                string[] lines = File.ReadAllLines(StorePath, Encoding.UTF8);
                for (int i = lines.Length - 1; i >= 0; i--)
                {
                    int tab = lines[i].IndexOf('\t');
                    if (tab <= 0) continue;
                    string path = lines[i].Substring(0, tab);
                    if (string.Equals(path, key, StringComparison.OrdinalIgnoreCase))
                    {
                        double sec;
                        if (double.TryParse(lines[i].Substring(tab + 1), NumberStyles.Float, CultureInfo.InvariantCulture, out sec))
                        {
                            return sec > 5.0 ? sec : 0;
                        }
                    }
                }
            }
            catch { }
            return 0;
        }

        public static void SavePosition(string mediaPath, double seconds, double duration)
        {
            if (string.IsNullOrEmpty(mediaPath) || duration <= 20) return;
            try
            {
                string dir = Path.GetDirectoryName(StorePath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

                var entries = new List<KeyValuePair<string, double>>();
                string key = mediaPath.ToLowerInvariant();

                if (File.Exists(StorePath))
                {
                    string[] lines = File.ReadAllLines(StorePath, Encoding.UTF8);
                    for (int i = 0; i < lines.Length; i++)
                    {
                        int tab = lines[i].IndexOf('\t');
                        if (tab <= 0) continue;
                        string p = lines[i].Substring(0, tab);
                        if (string.Equals(p, key, StringComparison.OrdinalIgnoreCase)) continue;
                        double sec;
                        if (double.TryParse(lines[i].Substring(tab + 1), NumberStyles.Float, CultureInfo.InvariantCulture, out sec))
                        {
                            entries.Add(new KeyValuePair<string, double>(p, sec));
                        }
                    }
                }

                if (seconds >= 5.0 && seconds < duration * 0.96)
                {
                    entries.Add(new KeyValuePair<string, double>(key, Math.Round(seconds, 1)));
                }

                if (entries.Count > 300)
                {
                    entries.RemoveRange(0, entries.Count - 300);
                }

                var sb = new StringBuilder();
                for (int i = 0; i < entries.Count; i++)
                {
                    sb.Append(entries[i].Key).Append('\t')
                      .Append(entries[i].Value.ToString("0.0", CultureInfo.InvariantCulture))
                      .AppendLine();
                }
                File.WriteAllText(StorePath, sb.ToString(), new UTF8Encoding(false));
            }
            catch { }
        }
    }
}
