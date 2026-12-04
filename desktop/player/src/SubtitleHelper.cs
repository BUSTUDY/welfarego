// SPDX-License-Identifier: MIT
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Welfarego.Player
{
    internal sealed class SubtitleCue
    {
        public double StartSec { get; set; }
        public double EndSec { get; set; }
        public string Text { get; set; }
    }

    internal static class SubtitleHelper
    {
        private static readonly Regex SyncRegex = new Regex(
            @"<SYNC\b[^>]*\bStart\s*=\s*[""']?(\d+)[""']?[^>]*>",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Regex BrRegex = new Regex(@"<br\s*/?>", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex TagRegex = new Regex(@"<[^>]+>", RegexOptions.Compiled);
        private static readonly Regex StyleBlockRegex = new Regex(@"<style\b[^>]*>.*?</style>", RegexOptions.IgnoreCase | RegexOptions.Singleline | RegexOptions.Compiled);
        private static readonly Regex CommentRegex = new Regex(@"<!--.*?-->", RegexOptions.Singleline | RegexOptions.Compiled);
        private static readonly Regex NumEntityRegex = new Regex(@"&#(\d+);", RegexOptions.Compiled);
        private static readonly Regex AssOverrideRegex = new Regex(@"\{[^}]*\}", RegexOptions.Compiled);

        private static readonly Regex TimeRangeRegex = new Regex(
            @"(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})[,\.](\d{1,3})\s*-->\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})[,\.](\d{1,3})",
            RegexOptions.Compiled);

        private static readonly string[] SubtitleExtensions = { ".smi", ".srt", ".vtt", ".ass", ".ssa" };

        public static string DecodeBestKoreanText(byte[] raw)
        {
            if (raw == null || raw.Length == 0) return "";
            if (raw.Length >= 3 && raw[0] == 0xEF && raw[1] == 0xBB && raw[2] == 0xBF)
            {
                return Encoding.UTF8.GetString(raw, 3, raw.Length - 3);
            }
            if (raw.Length >= 2 && raw[0] == 0xFF && raw[1] == 0xFE)
            {
                return Encoding.Unicode.GetString(raw, 2, raw.Length - 2);
            }
            if (raw.Length >= 2 && raw[0] == 0xFE && raw[1] == 0xFF)
            {
                return Encoding.BigEndianUnicode.GetString(raw, 2, raw.Length - 2);
            }
            try
            {
                var strictUtf8 = new UTF8Encoding(false, true);
                return strictUtf8.GetString(raw);
            }
            catch
            {
                return Encoding.GetEncoding(949).GetString(raw);
            }
        }

        private static string CleanHtmlFragment(string html)
        {
            if (string.IsNullOrEmpty(html)) return "";
            string s = CommentRegex.Replace(html, "");
            s = BrRegex.Replace(s, "\n");
            s = TagRegex.Replace(s, "");
            s = s.Replace("&nbsp;", " ")
                 .Replace("&lt;", "<")
                 .Replace("&gt;", ">")
                 .Replace("&amp;", "&")
                 .Replace("&quot;", "\"")
                 .Replace("&#39;", "'");
            s = NumEntityRegex.Replace(s, delegate(Match m)
            {
                int code;
                if (int.TryParse(m.Groups[1].Value, out code) && code > 0 && code < 0xFFFF)
                {
                    return ((char)code).ToString();
                }
                return "";
            });

            string[] lines = s.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            var cleanLines = new List<string>();
            for (int i = 0; i < lines.Length; i++)
            {
                string trimmed = lines[i].Trim();
                if (trimmed.Length > 0) cleanLines.Add(trimmed);
            }
            return string.Join("\n", cleanLines.ToArray());
        }

        private static string FormatSrtTime(long ms)
        {
            if (ms < 0) ms = 0;
            long hours = ms / 3600000;
            long rem = ms % 3600000;
            long mins = rem / 60000;
            rem %= 60000;
            long secs = rem / 1000;
            long millis = rem % 1000;
            return string.Format(CultureInfo.InvariantCulture, "{0:00}:{1:00}:{2:00},{3:000}", hours, mins, secs, millis);
        }

        private static List<SubtitleCue> ParseSmiContent(string content)
        {
            var result = new List<SubtitleCue>();
            if (string.IsNullOrEmpty(content)) return result;

            string cleanedContent = StyleBlockRegex.Replace(content, "");
            MatchCollection matches = SyncRegex.Matches(cleanedContent);
            if (matches.Count == 0) return result;

            var rawCues = new List<KeyValuePair<long, string>>();
            for (int i = 0; i < matches.Count; i++)
            {
                long startMs;
                if (!long.TryParse(matches[i].Groups[1].Value, out startMs)) continue;
                int bodyStart = matches[i].Index + matches[i].Length;
                int bodyEnd = (i + 1 < matches.Count) ? matches[i + 1].Index : cleanedContent.Length;
                string body = cleanedContent.Substring(bodyStart, Math.Max(0, bodyEnd - bodyStart));
                string cleaned = CleanHtmlFragment(body);
                rawCues.Add(new KeyValuePair<long, string>(startMs, cleaned));
            }

            for (int i = 0; i < rawCues.Count; i++)
            {
                string text = rawCues[i].Value;
                if (string.IsNullOrEmpty(text)) continue;

                long startMs = rawCues[i].Key;
                long endMs = startMs + 4500;
                if (i + 1 < rawCues.Count && rawCues[i + 1].Key > startMs)
                {
                    endMs = rawCues[i + 1].Key;
                    if (endMs - startMs > 12000) endMs = startMs + 7000;
                }
                if (endMs <= startMs) endMs = startMs + 1500;

                result.Add(new SubtitleCue
                {
                    StartSec = startMs / 1000.0,
                    EndSec = endMs / 1000.0,
                    Text = text
                });
            }
            return result;
        }

        private static double ParseHmsMs(string hStr, string mStr, string sStr, string msStr)
        {
            int h = 0;
            int m = 0;
            int s = 0;
            int ms = 0;
            if (!string.IsNullOrEmpty(hStr)) int.TryParse(hStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out h);
            int.TryParse(mStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out m);
            int.TryParse(sStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out s);
            if (!string.IsNullOrEmpty(msStr))
            {
                string padded = msStr.PadRight(3, '0').Substring(0, 3);
                int.TryParse(padded, NumberStyles.Integer, CultureInfo.InvariantCulture, out ms);
            }
            return h * 3600.0 + m * 60.0 + s + (ms / 1000.0);
        }

        private static List<SubtitleCue> ParseSrtOrVttContent(string content)
        {
            var result = new List<SubtitleCue>();
            if (string.IsNullOrEmpty(content)) return result;

            string normalized = content.Replace("\r\n", "\n").Replace('\r', '\n');
            string[] lines = normalized.Split('\n');
            int i = 0;
            while (i < lines.Length)
            {
                Match m = TimeRangeRegex.Match(lines[i]);
                if (!m.Success)
                {
                    i++;
                    continue;
                }
                double start = ParseHmsMs(m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value, m.Groups[4].Value);
                double end = ParseHmsMs(m.Groups[5].Value, m.Groups[6].Value, m.Groups[7].Value, m.Groups[8].Value);
                if (end <= start) end = start + 1.5;

                i++;
                var bodyLines = new List<string>();
                while (i < lines.Length && !string.IsNullOrWhiteSpace(lines[i]))
                {
                    if (TimeRangeRegex.IsMatch(lines[i])) break;
                    bodyLines.Add(lines[i]);
                    i++;
                }
                string cleaned = CleanHtmlFragment(string.Join("\n", bodyLines.ToArray()));
                if (!string.IsNullOrEmpty(cleaned))
                {
                    result.Add(new SubtitleCue
                    {
                        StartSec = start,
                        EndSec = end,
                        Text = cleaned
                    });
                }
            }
            return result;
        }

        private static double ParseAssTime(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return -1;
            string[] parts = raw.Trim().Split(':');
            if (parts.Length != 3) return -1;
            int h, m;
            double s;
            if (!int.TryParse(parts[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out h)) return -1;
            if (!int.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out m)) return -1;
            if (!double.TryParse(parts[2], NumberStyles.Float, CultureInfo.InvariantCulture, out s)) return -1;
            return h * 3600.0 + m * 60.0 + s;
        }

        private static List<SubtitleCue> ParseAssContent(string content)
        {
            var result = new List<SubtitleCue>();
            if (string.IsNullOrEmpty(content)) return result;

            string normalized = content.Replace("\r\n", "\n").Replace('\r', '\n');
            string[] lines = normalized.Split('\n');
            for (int i = 0; i < lines.Length; i++)
            {
                string line = lines[i].Trim();
                if (!line.StartsWith("Dialogue:", StringComparison.OrdinalIgnoreCase)) continue;
                string rest = line.Substring(9);
                string[] cols = rest.Split(new[] { ',' }, 10);
                if (cols.Length < 10) continue;

                double start = ParseAssTime(cols[1]);
                double end = ParseAssTime(cols[2]);
                if (start < 0 || end <= start) continue;

                string text = AssOverrideRegex.Replace(cols[9], "");
                text = text.Replace("\\N", "\n").Replace("\\n", "\n").Replace("\\h", " ").Trim();
                if (!string.IsNullOrEmpty(text))
                {
                    result.Add(new SubtitleCue
                    {
                        StartSec = start,
                        EndSec = end,
                        Text = text
                    });
                }
            }
            return result;
        }

        /// <summary>
        /// Loads Korean/UTF-8 subtitle cues from .smi, .srt, .vtt, .ass, or .ssa into memory for native WPF overlay rendering.
        /// </summary>
        public static List<SubtitleCue> LoadSubtitleCues(string subPath)
        {
            var cues = new List<SubtitleCue>();
            if (string.IsNullOrEmpty(subPath) || !File.Exists(subPath)) return cues;

            byte[] raw = File.ReadAllBytes(subPath);
            string content = DecodeBestKoreanText(raw);
            string ext = (Path.GetExtension(subPath) ?? "").ToLowerInvariant();

            if (ext == ".smi")
            {
                cues = ParseSmiContent(content);
            }
            else if (ext == ".ass" || ext == ".ssa")
            {
                cues = ParseAssContent(content);
            }
            else
            {
                cues = ParseSrtOrVttContent(content);
                if (cues.Count == 0 && content.IndexOf("<SYNC", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    cues = ParseSmiContent(content);
                }
            }

            cues.Sort(delegate(SubtitleCue a, SubtitleCue b)
            {
                int cmp = a.StartSec.CompareTo(b.StartSec);
                return cmp != 0 ? cmp : a.EndSec.CompareTo(b.EndSec);
            });
            return cues;
        }

        /// <summary>
        /// Returns active subtitle text at the given playback time (seconds) with optional sync offset (seconds).
        /// Positive offset delays subtitles; negative offset advances them.
        /// </summary>
        public static string FindActiveCueText(List<SubtitleCue> cues, double positionSec, double offsetSec)
        {
            if (cues == null || cues.Count == 0) return "";
            double lookup = positionSec - offsetSec;
            if (lookup < 0) return "";

            var active = new List<string>();
            for (int i = 0; i < cues.Count; i++)
            {
                SubtitleCue c = cues[i];
                if (c.StartSec > lookup) break;
                if (lookup >= c.StartSec && lookup <= c.EndSec && !string.IsNullOrEmpty(c.Text))
                {
                    active.Add(c.Text);
                }
            }
            if (active.Count == 0) return "";
            return string.Join("\n", active.ToArray());
        }

        /// <summary>
        /// Converts Korean SAMI (.smi) subtitle (CP949 / EUC-KR / UTF-8) into crisp UTF-8 SRT.
        /// </summary>
        public static bool ConvertSmiToSrt(string smiPath, string outSrtPath)
        {
            byte[] raw = File.ReadAllBytes(smiPath);
            string content = DecodeBestKoreanText(raw);
            List<SubtitleCue> cues = ParseSmiContent(content);
            if (cues.Count == 0) return false;

            var sb = new StringBuilder();
            for (int i = 0; i < cues.Count; i++)
            {
                long startMs = (long)Math.Round(cues[i].StartSec * 1000.0);
                long endMs = (long)Math.Round(cues[i].EndSec * 1000.0);
                sb.AppendLine((i + 1).ToString(CultureInfo.InvariantCulture));
                sb.Append(FormatSrtTime(startMs)).Append(" --> ").AppendLine(FormatSrtTime(endMs));
                sb.AppendLine(cues[i].Text.Replace("\n", "\r\n"));
                sb.AppendLine();
            }

            string dir = Path.GetDirectoryName(outSrtPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllText(outSrtPath, sb.ToString(), new UTF8Encoding(false));
            return true;
        }

        public static string FindMatchingSubtitle(string mediaPath)
        {
            if (string.IsNullOrEmpty(mediaPath) || !File.Exists(mediaPath)) return null;
            string dir = Path.GetDirectoryName(mediaPath);
            string stem = Path.GetFileNameWithoutExtension(mediaPath);
            if (string.IsNullOrEmpty(dir) || string.IsNullOrEmpty(stem)) return null;

            string[] suffixes = { "", ".ko", ".kor", ".kr" };
            for (int s = 0; s < suffixes.Length; s++)
            {
                for (int e = 0; e < SubtitleExtensions.Length; e++)
                {
                    string candidate = Path.Combine(dir, stem + suffixes[s] + SubtitleExtensions[e]);
                    if (File.Exists(candidate)) return candidate;
                }
            }
            return null;
        }
    }
}
