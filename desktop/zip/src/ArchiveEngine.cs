// SPDX-License-Identifier: MPL-2.0
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Welfarego.Zip
{
    internal sealed class ArchiveEntry
    {
        public string RawPath { get; set; }
        public string DisplayPath { get; set; }
        public string FileName { get; set; }
        public string Extension { get; set; }
        public long Size { get; set; }
        public long PackedSize { get; set; }
        public string Modified { get; set; }
        public bool IsFolder { get; set; }
        public bool IsEncrypted { get; set; }
        public bool IsDangerous { get; set; }
        public string RiskReason { get; set; }

        public string SizeDisplay
        {
            get { return IsFolder ? "<폴더>" : ArchiveEngine.FormatBytes(Size); }
        }

        public string PackedDisplay
        {
            get { return IsFolder ? "" : ArchiveEngine.FormatBytes(PackedSize); }
        }

        public string TypeDisplay
        {
            get
            {
                if (IsFolder) return "폴더";
                if (string.IsNullOrEmpty(Extension)) return "파일";
                return Extension.TrimStart('.').ToUpperInvariant() + " 파일";
            }
        }

        public string NoteDisplay
        {
            get
            {
                var parts = new List<string>();
                if (IsDangerous) parts.Add("주의: " + RiskReason);
                if (IsEncrypted) parts.Add("암호화");
                return string.Join(" · ", parts.ToArray());
            }
        }
    }

    internal sealed class ArchiveListResult
    {
        public List<ArchiveEntry> Entries { get; set; }
        public string UsedCodePage { get; set; }
        public bool AutoFixedKorean { get; set; }
        public int DangerousCount { get; set; }
        public long TotalSize { get; set; }
        public long TotalPacked { get; set; }
        public bool RequiresPassword { get; set; }
        public string ErrorMessage { get; set; }
    }

    internal sealed class OperationResult
    {
        public bool Success { get; set; }
        public bool Cancelled { get; set; }
        public bool WrongPassword { get; set; }
        public string Message { get; set; }
        public string OutputPath { get; set; }
    }

    internal static class ArchiveEngine
    {
        private static readonly HashSet<string> DangerousExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".exe", ".bat", ".cmd", ".com", ".vbs", ".vbe", ".js", ".jse",
            ".wsf", ".wsh", ".ps1", ".scr", ".pif", ".hta", ".msi", ".msp",
            ".reg", ".lnk", ".cpl", ".jar"
        };

        private static readonly HashSet<string> DecoyExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".pdf", ".hwp", ".hwpx", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
            ".txt", ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".mp4", ".mp3", ".zip"
        };

        public static readonly HashSet<string> SupportedArchiveExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".zip", ".7z", ".rar", ".tar", ".gz", ".tgz", ".bz2", ".tbz2",
            ".xz", ".txz", ".iso", ".cab", ".zst", ".lzma", ".wim", ".arj", ".lzh", ".cpio"
        };

        private static readonly Regex PercentRegex = new Regex(@"(?:^|\s)(\d{1,3})%", RegexOptions.Compiled);

        public static string GetSevenZipPath()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string local = Path.Combine(baseDir, "7z.exe");
            if (File.Exists(local)) return local;

            string sub = Path.Combine(baseDir, "engine", "7z.exe");
            if (File.Exists(sub)) return sub;

            string pf = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "7-Zip", "7z.exe");
            if (File.Exists(pf)) return pf;

            return local;
        }

        public static bool IsArchiveFile(string path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            string ext = Path.GetExtension(path);
            return !string.IsNullOrEmpty(ext) && SupportedArchiveExtensions.Contains(ext);
        }

        public static string FormatBytes(long bytes)
        {
            if (bytes < 0) bytes = 0;
            if (bytes < 1024) return bytes.ToString(CultureInfo.InvariantCulture) + " B";
            double kb = bytes / 1024.0;
            if (kb < 1024) return kb.ToString("0.0", CultureInfo.InvariantCulture) + " KB";
            double mb = kb / 1024.0;
            if (mb < 1024) return mb.ToString("0.00", CultureInfo.InvariantCulture) + " MB";
            double gb = mb / 1024.0;
            return gb.ToString("0.00", CultureInfo.InvariantCulture) + " GB";
        }

        private static string QuoteArg(string value)
        {
            if (value == null) return "\"\"";
            if (value.Length == 0) return "\"\"";
            string escaped = value.Replace("\"", "\\\"");
            if (escaped.EndsWith("\\")) escaped += "\\";
            return "\"" + escaped + "\"";
        }

        private static bool LooksMojibake(List<ArchiveEntry> entries)
        {
            int suspect = 0;
            int hangul = 0;
            for (int i = 0; i < entries.Count; i++)
            {
                string p = entries[i].DisplayPath;
                if (string.IsNullOrEmpty(p)) continue;
                for (int j = 0; j < p.Length; j++)
                {
                    char c = p[j];
                    if (c >= '\uAC00' && c <= '\uD7A3') hangul++;
                    else if ((c >= '\u00A1' && c <= '\u00FF') || (c >= '\u2500' && c <= '\u257F') || c == '\uFFFD')
                    {
                        suspect++;
                    }
                }
            }
            return suspect >= 2 && hangul == 0;
        }

        private static int CountHangul(List<ArchiveEntry> entries)
        {
            int hangul = 0;
            for (int i = 0; i < entries.Count; i++)
            {
                string p = entries[i].DisplayPath;
                if (string.IsNullOrEmpty(p)) continue;
                for (int j = 0; j < p.Length; j++)
                {
                    char c = p[j];
                    if (c >= '\uAC00' && c <= '\uD7A3') hangul++;
                }
            }
            return hangul;
        }

        private static void EvaluateRisk(ArchiveEntry entry)
        {
            if (entry.IsFolder) return;
            string ext = entry.Extension ?? "";
            if (!DangerousExtensions.Contains(ext)) return;

            entry.IsDangerous = true;
            string stem = Path.GetFileNameWithoutExtension(entry.FileName) ?? "";
            string innerExt = Path.GetExtension(stem);
            if (!string.IsNullOrEmpty(innerExt) && DecoyExtensions.Contains(innerExt))
            {
                entry.RiskReason = "이중 확장자 위장 실행파일 (" + innerExt + ext + ")";
            }
            else
            {
                entry.RiskReason = "실행 가능 파일 (" + ext + ")";
            }
        }

        public static ArchiveListResult ListArchive(string archivePath, string codePageMode, string password)
        {
            string mode = string.IsNullOrEmpty(codePageMode) ? "auto" : codePageMode;
            bool isZip = string.Equals(Path.GetExtension(archivePath), ".zip", StringComparison.OrdinalIgnoreCase);

            if (mode == "auto")
            {
                ArchiveListResult first = RunListOnce(archivePath, null, password);
                if (!string.IsNullOrEmpty(first.ErrorMessage) || !isZip)
                {
                    return first;
                }
                if (LooksMojibake(first.Entries))
                {
                    ArchiveListResult cp949 = RunListOnce(archivePath, "949", password);
                    if (string.IsNullOrEmpty(cp949.ErrorMessage) && CountHangul(cp949.Entries) > CountHangul(first.Entries))
                    {
                        cp949.AutoFixedKorean = true;
                        return cp949;
                    }
                }
                return first;
            }
            if (mode == "cp949")
            {
                return RunListOnce(archivePath, isZip ? "949" : null, password);
            }
            if (mode == "utf8")
            {
                return RunListOnce(archivePath, isZip ? "65001" : null, password);
            }
            return RunListOnce(archivePath, null, password);
        }

        private static ArchiveListResult RunListOnce(string archivePath, string codePage, string password)
        {
            var result = new ArchiveListResult
            {
                Entries = new List<ArchiveEntry>(),
                UsedCodePage = string.IsNullOrEmpty(codePage) ? "auto" : codePage
            };

            string exe = GetSevenZipPath();
            if (!File.Exists(exe))
            {
                result.ErrorMessage = "7-Zip 엔진(7z.exe)을 찾을 수 없습니다: " + exe;
                return result;
            }

            var args = new StringBuilder();
            args.Append("l -slt -sccUTF-8 -y");
            if (!string.IsNullOrEmpty(codePage))
            {
                args.Append(" -mcp=").Append(codePage);
            }
            if (password != null)
            {
                args.Append(" -p").Append(QuoteArg(password));
            }
            else
            {
                args.Append(" -p\"\"");
            }
            args.Append(" -- ").Append(QuoteArg(archivePath));

            var psi = new ProcessStartInfo
            {
                FileName = exe,
                Arguments = args.ToString(),
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };

            string stdout;
            string stderr;
            int exitCode;
            using (var proc = Process.Start(psi))
            {
                stdout = proc.StandardOutput.ReadToEnd();
                stderr = proc.StandardError.ReadToEnd();
                proc.WaitForExit();
                exitCode = proc.ExitCode;
            }

            if (exitCode != 0)
            {
                string combined = (stderr + "\n" + stdout).Trim();
                if (combined.IndexOf("Wrong password", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    combined.IndexOf("Can not open encrypted archive", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    result.RequiresPassword = true;
                    result.ErrorMessage = "암호가 설정된 압축 파일입니다. 비밀번호를 입력해 주세요.";
                }
                else
                {
                    result.ErrorMessage = "압축 파일을 열 수 없습니다.\n" + combined;
                }
                return result;
            }

            bool inEntries = false;
            Dictionary<string, string> block = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            using (var sr = new StringReader(stdout))
            {
                string line;
                while ((line = sr.ReadLine()) != null)
                {
                    if (!inEntries)
                    {
                        if (line.Trim() == "----------")
                        {
                            inEntries = true;
                        }
                        continue;
                    }
                    if (line.Trim().Length == 0)
                    {
                        FlushEntryBlock(block, result);
                        block.Clear();
                        continue;
                    }
                    int eq = line.IndexOf('=');
                    if (eq > 0)
                    {
                        string k = line.Substring(0, eq).Trim();
                        string v = line.Substring(eq + 1).Trim();
                        block[k] = v;
                    }
                }
                FlushEntryBlock(block, result);
            }

            return result;
        }

        private static void FlushEntryBlock(Dictionary<string, string> block, ArchiveListResult result)
        {
            string rawPath;
            if (!block.TryGetValue("Path", out rawPath) || string.IsNullOrEmpty(rawPath)) return;

            string folderVal;
            bool isFolder = block.TryGetValue("Folder", out folderVal) && folderVal == "+";
            string attrVal;
            if (!isFolder && block.TryGetValue("Attributes", out attrVal) && attrVal.IndexOf('D') >= 0)
            {
                isFolder = true;
            }

            string displayPath = rawPath.Replace('\\', '/');
            try { displayPath = displayPath.Normalize(NormalizationForm.FormC); } catch { }

            string trimmed = displayPath.TrimEnd('/');
            int slash = trimmed.LastIndexOf('/');
            string fileName = slash >= 0 ? trimmed.Substring(slash + 1) : trimmed;

            long size = 0;
            string sVal;
            if (block.TryGetValue("Size", out sVal)) long.TryParse(sVal, out size);

            long packed = 0;
            string pVal;
            if (block.TryGetValue("Packed Size", out pVal)) long.TryParse(pVal, out packed);

            string modified = "";
            string mVal;
            if (block.TryGetValue("Modified", out mVal))
            {
                modified = mVal.Length >= 16 ? mVal.Substring(0, 16) : mVal;
            }

            string encVal;
            bool isEnc = block.TryGetValue("Encrypted", out encVal) && encVal == "+";

            var entry = new ArchiveEntry
            {
                RawPath = rawPath,
                DisplayPath = displayPath,
                FileName = fileName,
                Extension = isFolder ? "" : Path.GetExtension(fileName),
                Size = size,
                PackedSize = packed,
                Modified = modified,
                IsFolder = isFolder,
                IsEncrypted = isEnc
            };
            EvaluateRisk(entry);
            result.Entries.Add(entry);

            if (!isFolder)
            {
                result.TotalSize += size;
                result.TotalPacked += packed;
            }
            if (entry.IsDangerous) result.DangerousCount++;
        }

        public static string StripArchiveExtension(string archivePath)
        {
            string name = Path.GetFileNameWithoutExtension(archivePath) ?? "extracted";
            string ext = Path.GetExtension(archivePath) ?? "";
            if ((ext.Equals(".gz", StringComparison.OrdinalIgnoreCase) ||
                 ext.Equals(".bz2", StringComparison.OrdinalIgnoreCase) ||
                 ext.Equals(".xz", StringComparison.OrdinalIgnoreCase) ||
                 ext.Equals(".zst", StringComparison.OrdinalIgnoreCase)) &&
                name.EndsWith(".tar", StringComparison.OrdinalIgnoreCase))
            {
                name = name.Substring(0, name.Length - 4);
            }
            return string.IsNullOrEmpty(name) ? "extracted" : name;
        }

        public static string MakeUniqueDirectory(string baseDir, string folderName)
        {
            string candidate = Path.Combine(baseDir, folderName);
            if (!Directory.Exists(candidate) && !File.Exists(candidate)) return candidate;
            for (int i = 2; i < 1000; i++)
            {
                string next = Path.Combine(baseDir, string.Format("{0} ({1})", folderName, i));
                if (!Directory.Exists(next) && !File.Exists(next)) return next;
            }
            return candidate + "_" + DateTime.Now.ToString("yyyyMMddHHmmss");
        }

        public static string ComputeSmartExtractTarget(string archivePath, List<ArchiveEntry> entries)
        {
            string parentDir = Path.GetDirectoryName(archivePath);
            if (string.IsNullOrEmpty(parentDir)) parentDir = Environment.CurrentDirectory;

            var topItems = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < entries.Count; i++)
            {
                string p = entries[i].DisplayPath.Trim('/');
                if (string.IsNullOrEmpty(p)) continue;
                int idx = p.IndexOf('/');
                string root = idx >= 0 ? p.Substring(0, idx) : p;
                if (root.Equals("__MACOSX", StringComparison.OrdinalIgnoreCase)) continue;
                if (root.Equals(".DS_Store", StringComparison.OrdinalIgnoreCase)) continue;
                topItems.Add(root);
            }

            if (topItems.Count == 1)
            {
                return parentDir;
            }
            return MakeUniqueDirectory(parentDir, StripArchiveExtension(archivePath));
        }

        public static OperationResult ExtractArchive(
            string archivePath,
            string destinationDir,
            List<string> selectedRawPaths,
            string codePageMode,
            string password,
            Action<int, string> onProgress,
            CancellationToken token)
        {
            Directory.CreateDirectory(destinationDir);
            bool isZip = string.Equals(Path.GetExtension(archivePath), ".zip", StringComparison.OrdinalIgnoreCase);

            var args = new StringBuilder();
            args.Append("x -y -bsp1 -sccUTF-8 -scsUTF-8");
            if (isZip)
            {
                if (codePageMode == "cp949") args.Append(" -mcp=949");
                else if (codePageMode == "utf8") args.Append(" -mcp=65001");
            }
            if (!string.IsNullOrEmpty(password))
            {
                args.Append(" -p").Append(QuoteArg(password));
            }
            else
            {
                args.Append(" -p\"\"");
            }
            args.Append(" -o").Append(QuoteArg(destinationDir));

            string listFile = null;
            try
            {
                if (selectedRawPaths != null && selectedRawPaths.Count > 0)
                {
                    listFile = Path.Combine(Path.GetTempPath(), "wgzip_sel_" + Guid.NewGuid().ToString("N") + ".txt");
                    File.WriteAllLines(listFile, selectedRawPaths.ToArray(), new UTF8Encoding(false));
                    args.Append(" -i@").Append(QuoteArg(listFile));
                }
                args.Append(" -- ").Append(QuoteArg(archivePath));

                OperationResult res = RunSevenZipCommand(args.ToString(), onProgress, token);
                res.OutputPath = destinationDir;
                if (res.Success)
                {
                    NormalizeExtractedTree(destinationDir);
                    res.Message = "압축 해제가 완료되었습니다: " + destinationDir;
                }
                return res;
            }
            finally
            {
                if (listFile != null && File.Exists(listFile))
                {
                    try { File.Delete(listFile); } catch { }
                }
            }
        }

        private static void NormalizeExtractedTree(string rootDir)
        {
            try
            {
                string[] files = Directory.GetFiles(rootDir, "*", SearchOption.AllDirectories);
                for (int i = 0; i < files.Length; i++)
                {
                    string f = files[i];
                    string dir = Path.GetDirectoryName(f);
                    string name = Path.GetFileName(f);
                    string norm = name.Normalize(NormalizationForm.FormC);
                    if (!string.Equals(name, norm, StringComparison.Ordinal))
                    {
                        string dst = Path.Combine(dir, norm);
                        if (!File.Exists(dst)) File.Move(f, dst);
                    }
                }
            }
            catch
            {
                // Best-effort macOS NFD -> NFC normalization
            }
        }

        public static OperationResult CompressFiles(
            List<string> inputPaths,
            string outputArchive,
            string format,
            int level,
            string password,
            bool encryptHeaders,
            string splitVolume,
            Action<int, string> onProgress,
            CancellationToken token)
        {
            if (inputPaths == null || inputPaths.Count == 0)
            {
                return new OperationResult { Success = false, Message = "압축할 파일이나 폴더를 선택해 주세요." };
            }

            string outDir = Path.GetDirectoryName(outputArchive);
            if (!string.IsNullOrEmpty(outDir)) Directory.CreateDirectory(outDir);

            string fmt = string.IsNullOrEmpty(format) ? "zip" : format.ToLowerInvariant();
            var args = new StringBuilder();
            args.Append("a -y -bsp1 -sccUTF-8 -scsUTF-8 -t").Append(fmt);
            args.Append(" -mx=").Append(Math.Max(0, Math.Min(9, level)));
            if (fmt == "zip")
            {
                args.Append(" -mcu=on");
            }
            if (!string.IsNullOrEmpty(password))
            {
                args.Append(" -p").Append(QuoteArg(password));
                if (fmt == "zip") args.Append(" -mem=AES256");
                if (fmt == "7z" && encryptHeaders) args.Append(" -mhe=on");
            }
            if (!string.IsNullOrEmpty(splitVolume))
            {
                args.Append(" -v").Append(splitVolume.Trim());
            }

            string listFile = Path.Combine(Path.GetTempPath(), "wgzip_add_" + Guid.NewGuid().ToString("N") + ".txt");
            try
            {
                File.WriteAllLines(listFile, inputPaths.ToArray(), new UTF8Encoding(false));
                args.Append(" -i@").Append(QuoteArg(listFile));
                args.Append(" -- ").Append(QuoteArg(outputArchive));
                OperationResult res = RunSevenZipCommand(args.ToString(), onProgress, token);
                res.OutputPath = outputArchive;
                if (res.Success)
                {
                    res.Message = "압축이 완료되었습니다: " + outputArchive;
                }
                return res;
            }
            finally
            {
                try { if (File.Exists(listFile)) File.Delete(listFile); } catch { }
            }
        }

        public static OperationResult TestArchive(
            string archivePath,
            string password,
            Action<int, string> onProgress,
            CancellationToken token)
        {
            var args = new StringBuilder();
            args.Append("t -y -bsp1 -sccUTF-8");
            if (!string.IsNullOrEmpty(password))
            {
                args.Append(" -p").Append(QuoteArg(password));
            }
            else
            {
                args.Append(" -p\"\"");
            }
            args.Append(" -- ").Append(QuoteArg(archivePath));

            OperationResult res = RunSevenZipCommand(args.ToString(), onProgress, token);
            if (res.Success)
            {
                res.Message = "압축 파일 무결성 검사 완료 — 손상된 파일이 없습니다.";
            }
            return res;
        }

        public static string ExtractSingleForPreview(
            string archivePath,
            string rawEntryPath,
            string tempRoot,
            string codePageMode,
            string password)
        {
            string outDir = Path.Combine(tempRoot, Guid.NewGuid().ToString("N"));
            OperationResult res = ExtractArchive(
                archivePath,
                outDir,
                new List<string> { rawEntryPath },
                codePageMode,
                password,
                null,
                CancellationToken.None);
            if (!res.Success) return null;

            string[] files = Directory.GetFiles(outDir, "*", SearchOption.AllDirectories);
            return files.Length > 0 ? files[0] : null;
        }

        private static OperationResult RunSevenZipCommand(
            string arguments,
            Action<int, string> onProgress,
            CancellationToken token)
        {
            string exe = GetSevenZipPath();
            if (!File.Exists(exe))
            {
                return new OperationResult { Success = false, Message = "7-Zip 엔진(7z.exe)을 찾을 수 없습니다: " + exe };
            }

            var psi = new ProcessStartInfo
            {
                FileName = exe,
                Arguments = arguments,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };

            var errBuf = new StringBuilder();
            var outTail = new StringBuilder();
            using (var proc = new Process { StartInfo = psi })
            {
                proc.Start();

                var errThread = new Thread(delegate()
                {
                    try
                    {
                        string text = proc.StandardError.ReadToEnd();
                        lock (errBuf) { errBuf.Append(text); }
                    }
                    catch { }
                });
                errThread.IsBackground = true;
                errThread.Start();

                var reader = proc.StandardOutput;
                var lineBuf = new StringBuilder();
                int ch;
                while ((ch = reader.Read()) != -1)
                {
                    if (token.IsCancellationRequested)
                    {
                        try { if (!proc.HasExited) proc.Kill(); } catch { }
                        return new OperationResult { Success = false, Cancelled = true, Message = "작업이 취소되었습니다." };
                    }
                    if (ch == '\r' || ch == '\n')
                    {
                        string line = lineBuf.ToString().Trim();
                        lineBuf.Length = 0;
                        if (line.Length > 0)
                        {
                            outTail.AppendLine(line);
                            if (outTail.Length > 4000) outTail.Remove(0, outTail.Length - 2000);
                            Match m = PercentRegex.Match(line);
                            if (m.Success && onProgress != null)
                            {
                                int pct;
                                if (int.TryParse(m.Groups[1].Value, out pct))
                                {
                                    onProgress(Math.Max(0, Math.Min(100, pct)), line);
                                }
                            }
                        }
                    }
                    else
                    {
                        lineBuf.Append((char)ch);
                    }
                }

                proc.WaitForExit();
                errThread.Join(1500);

                if (token.IsCancellationRequested)
                {
                    return new OperationResult { Success = false, Cancelled = true, Message = "작업이 취소되었습니다." };
                }

                if (proc.ExitCode == 0)
                {
                    if (onProgress != null) onProgress(100, "완료");
                    return new OperationResult { Success = true, Message = "작업이 완료되었습니다." };
                }

                string combined = (errBuf.ToString() + "\n" + outTail.ToString()).Trim();
                bool wrongPw = combined.IndexOf("Wrong password", StringComparison.OrdinalIgnoreCase) >= 0 ||
                               combined.IndexOf("Data Error in encrypted file", StringComparison.OrdinalIgnoreCase) >= 0 ||
                               combined.IndexOf("Can not open encrypted archive", StringComparison.OrdinalIgnoreCase) >= 0;
                return new OperationResult
                {
                    Success = false,
                    WrongPassword = wrongPw,
                    Message = wrongPw
                        ? "비밀번호가 올바르지 않습니다. 다시 입력해 주세요."
                        : ("작업 중 오류가 발생했습니다 (코드 " + proc.ExitCode + ").\n" + combined)
                };
            }
        }
    }
}
