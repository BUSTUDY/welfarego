// SPDX-License-Identifier: GPL-2.0-or-later
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Welfarego.Player
{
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

        private static readonly string[] SubtitleExtensions = { ".smi", ".srt", ".ass", ".ssa", ".vtt" };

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

        private static string CleanSmiFragment(string html)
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
            return string.Join("\r\n", cleanLines.ToArray());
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

        /// <summary>
        /// Converts Korean SAMI (.smi) subtitle (CP949 / EUC-KR / UTF-8) into crisp UTF-8 SRT.
        /// </summary>
        public static bool ConvertSmiToSrt(string smiPath, string outSrtPath)
        {
            byte[] raw = File.ReadAllBytes(smiPath);
            string content = DecodeBestKoreanText(raw);
            content = StyleBlockRegex.Replace(content, "");

            MatchCollection matches = SyncRegex.Matches(content);
            if (matches.Count == 0) return false;

            var rawCues = new List<KeyValuePair<long, string>>();
            for (int i = 0; i < matches.Count; i++)
            {
                long startMs;
                if (!long.TryParse(matches[i].Groups[1].Value, out startMs)) continue;
                int bodyStart = matches[i].Index + matches[i].Length;
                int bodyEnd = (i + 1 < matches.Count) ? matches[i + 1].Index : content.Length;
                string body = content.Substring(bodyStart, Math.Max(0, bodyEnd - bodyStart));
                string cleaned = CleanSmiFragment(body);
                rawCues.Add(new KeyValuePair<long, string>(startMs, cleaned));
            }

            var sb = new StringBuilder();
            int seq = 1;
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

                sb.AppendLine(seq.ToString(CultureInfo.InvariantCulture));
                sb.Append(FormatSrtTime(startMs)).Append(" --> ").AppendLine(FormatSrtTime(endMs));
                sb.AppendLine(text);
                sb.AppendLine();
                seq++;
            }

            if (seq == 1) return false;
            string dir = Path.GetDirectoryName(outSrtPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllText(outSrtPath, sb.ToString(), new UTF8Encoding(false));
            return true;
        }

        public static string PrepareSubtitleForMpv(string subPath, string tempDir)
        {
            if (string.IsNullOrEmpty(subPath) || !File.Exists(subPath)) return null;
            string ext = (Path.GetExtension(subPath) ?? "").ToLowerInvariant();
            Directory.CreateDirectory(tempDir);

            if (ext == ".smi")
            {
                string outSrt = Path.Combine(tempDir, Path.GetFileNameWithoutExtension(subPath) + "_" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".srt");
                if (ConvertSmiToSrt(subPath, outSrt))
                {
                    return outSrt;
                }
                return subPath;
            }

            if (ext == ".srt" || ext == ".vtt" || ext == ".ass" || ext == ".ssa")
            {
                try
                {
                    byte[] raw = File.ReadAllBytes(subPath);
                    string decoded = DecodeBestKoreanText(raw);
                    string outSub = Path.Combine(tempDir, Path.GetFileNameWithoutExtension(subPath) + "_" + Guid.NewGuid().ToString("N").Substring(0, 8) + ext);
                    File.WriteAllText(outSub, decoded, new UTF8Encoding(false));
                    return outSub;
                }
                catch
                {
                    return subPath;
                }
            }
            return subPath;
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
