// SPDX-License-Identifier: MPL-2.0
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows;

namespace Welfarego.Zip
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                if (args != null && args.Length > 0 && args[0].Equals("--self-test", StringComparison.OrdinalIgnoreCase))
                {
                    return RunSelfTest();
                }

                if (!ExpiryGuard.CheckOrPrompt())
                {
                    return 0;
                }

                if (args != null && args.Length > 0)
                {
                    string cmd = args[0];
                    if (cmd.Equals("--smart-extract", StringComparison.OrdinalIgnoreCase) && args.Length >= 2)
                    {
                        return RunQuickExtract(args[1], "smart");
                    }
                    if (cmd.Equals("--extract-here", StringComparison.OrdinalIgnoreCase) && args.Length >= 2)
                    {
                        return RunQuickExtract(args[1], "here");
                    }
                    if (cmd.Equals("--extract-folder", StringComparison.OrdinalIgnoreCase) && args.Length >= 2)
                    {
                        return RunQuickExtract(args[1], "folder");
                    }
                    if (cmd.Equals("--compress-zip", StringComparison.OrdinalIgnoreCase) && args.Length >= 2)
                    {
                        return RunQuickCompress(SliceArgs(args, 1));
                    }
                    if (cmd.Equals("--compress-dialog", StringComparison.OrdinalIgnoreCase) && args.Length >= 2)
                    {
                        var appDlg = new Application();
                        var win = new MainWindow(null);
                        win.Loaded += delegate
                        {
                            var opt = Dialogs.ShowCreateDialog(win, SliceArgs(args, 1));
                            if (opt != null)
                            {
                                var r = Dialogs.RunWithProgress(win, "압축 중", Path.GetFileName(opt.OutputPath),
                                    delegate(Action<int, string> p, CancellationToken t)
                                    {
                                        return ArchiveEngine.CompressFiles(opt.Inputs, opt.OutputPath, opt.Format, opt.Level,
                                            opt.Password, opt.EncryptHeaders, opt.SplitVolume, p, t);
                                    });
                                MessageBox.Show(win, r.Message, "Welfarego ZIP", MessageBoxButton.OK,
                                    r.Success ? MessageBoxImage.Information : MessageBoxImage.Error);
                            }
                            win.Close();
                        };
                        appDlg.Run(win);
                        return 0;
                    }
                }

                var app = new Application();
                string initial = (args != null && args.Length > 0 && File.Exists(args[0])) ? args[0] : null;
                var mainWin = new MainWindow(initial);
                app.Run(mainWin);
                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show("Welfarego ZIP 실행 오류:\n" + ex.Message, "Welfarego ZIP", MessageBoxButton.OK, MessageBoxImage.Error);
                return 1;
            }
        }

        private static List<string> SliceArgs(string[] args, int start)
        {
            var list = new List<string>();
            for (int i = start; i < args.Length; i++) list.Add(args[i]);
            return list;
        }

        private static int RunQuickExtract(string archivePath, string mode)
        {
            if (!File.Exists(archivePath)) return 1;
            var app = new Application();
            string password = null;

            ArchiveListResult listed = ArchiveEngine.ListArchive(archivePath, "auto", null);
            if (listed.RequiresPassword)
            {
                password = Dialogs.PromptPassword(null, Path.GetFileName(archivePath) + "\n암호를 입력하세요.");
                if (password == null) return 0;
                listed = ArchiveEngine.ListArchive(archivePath, "auto", password);
            }

            string parent = Path.GetDirectoryName(archivePath) ?? Environment.CurrentDirectory;
            string dest;
            if (mode == "here")
            {
                dest = parent;
            }
            else if (mode == "folder")
            {
                dest = ArchiveEngine.MakeUniqueDirectory(parent, ArchiveEngine.StripArchiveExtension(archivePath));
            }
            else
            {
                dest = ArchiveEngine.ComputeSmartExtractTarget(archivePath, listed.Entries);
            }

            string cpMode = listed.AutoFixedKorean ? "cp949" : "auto";
            OperationResult res = Dialogs.RunWithProgress(
                null,
                "압축 푸는 중",
                Path.GetFileName(archivePath) + " → " + dest,
                delegate(Action<int, string> onProgress, CancellationToken token)
                {
                    return ArchiveEngine.ExtractArchive(archivePath, dest, null, cpMode, password, onProgress, token);
                });

            if (res.WrongPassword)
            {
                password = Dialogs.PromptPassword(null, "암호가 올바르지 않습니다. 다시 입력해 주세요.");
                if (password == null) return 0;
                res = Dialogs.RunWithProgress(
                    null,
                    "압축 푸는 중",
                    Path.GetFileName(archivePath) + " → " + dest,
                    delegate(Action<int, string> onProgress, CancellationToken token)
                    {
                        return ArchiveEngine.ExtractArchive(archivePath, dest, null, cpMode, password, onProgress, token);
                    });
            }

            if (!res.Success && !res.Cancelled)
            {
                MessageBox.Show(res.Message, "Welfarego ZIP", MessageBoxButton.OK, MessageBoxImage.Error);
                return 1;
            }
            if (res.Success && Directory.Exists(dest))
            {
                Process.Start("explorer.exe", dest);
            }
            return 0;
        }

        private static int RunQuickCompress(List<string> inputs)
        {
            if (inputs.Count == 0) return 1;
            var app = new Application();
            string first = inputs[0].TrimEnd('\\', '/');
            string parent = Path.GetDirectoryName(first) ?? Environment.CurrentDirectory;
            string stem = Directory.Exists(first) ? Path.GetFileName(first) : Path.GetFileNameWithoutExtension(first);
            string outZip = Path.Combine(parent, stem + ".zip");
            int seq = 2;
            while (File.Exists(outZip))
            {
                outZip = Path.Combine(parent, string.Format("{0} ({1}).zip", stem, seq++));
            }

            OperationResult res = Dialogs.RunWithProgress(
                null,
                "ZIP 압축 중",
                Path.GetFileName(outZip),
                delegate(Action<int, string> onProgress, CancellationToken token)
                {
                    return ArchiveEngine.CompressFiles(inputs, outZip, "zip", 5, "", false, "", onProgress, token);
                });

            if (!res.Success && !res.Cancelled)
            {
                MessageBox.Show(res.Message, "Welfarego ZIP", MessageBoxButton.OK, MessageBoxImage.Error);
                return 1;
            }
            return 0;
        }

        /// <summary>
        /// Windows CI end-to-end automated self-test (compression, Korean filenames, AES-256,
        /// 7Z, security scanner, Smart Extract, and byte-exact verification).
        /// </summary>
        private static int RunSelfTest()
        {
            string work = Path.Combine(Path.GetTempPath(), "WelfaregoZipSelfTest_" + Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(work);
                string srcDir = Path.Combine(work, "테스트원본");
                Directory.CreateDirectory(Path.Combine(srcDir, "하위폴더"));

                string f1 = Path.Combine(srcDir, "회의록_2026.txt");
                string f2 = Path.Combine(srcDir, "하위폴더", "안내문.txt");
                string f3 = Path.Combine(srcDir, "위장문서.pdf.exe");
                File.WriteAllText(f1, "웰페어고 ZIP 한국어 테스트 본문 2026", Encoding.UTF8);
                File.WriteAllText(f2, "하위 폴더 한글 파일 검증", Encoding.UTF8);
                File.WriteAllText(f3, "dummy", Encoding.ASCII);

                // 1. Compress ZIP (multiple top-level files -> Smart Extract should create subfolder)
                string zipPath = Path.Combine(work, "한국어_테스트.zip");
                OperationResult cZip = ArchiveEngine.CompressFiles(
                    new List<string> { f1, Path.Combine(srcDir, "하위폴더"), f3 },
                    zipPath, "zip", 5, "", false, "", null, CancellationToken.None);
                if (!cZip.Success || !File.Exists(zipPath)) throw new Exception("ZIP compress failed: " + cZip.Message);

                // 2. List & verify Korean filenames + security detection
                ArchiveListResult listed = ArchiveEngine.ListArchive(zipPath, "auto", null);
                if (!string.IsNullOrEmpty(listed.ErrorMessage)) throw new Exception("List failed: " + listed.ErrorMessage);
                if (listed.DangerousCount < 1) throw new Exception("Security detector missed double-extension .pdf.exe!");
                bool foundKorean = false;
                for (int i = 0; i < listed.Entries.Count; i++)
                {
                    if (listed.Entries[i].DisplayPath.IndexOf("회의록_2026.txt", StringComparison.Ordinal) >= 0)
                        foundKorean = true;
                }
                if (!foundKorean) throw new Exception("Korean filename missing in archive listing!");

                // 3. Smart Extract & verify content
                string smartDest = ArchiveEngine.ComputeSmartExtractTarget(zipPath, listed.Entries);
                if (smartDest == work) throw new Exception("Smart Extract should create subfolder for multi-root archive!");
                OperationResult xZip = ArchiveEngine.ExtractArchive(zipPath, smartDest, null, "auto", null, null, CancellationToken.None);
                if (!xZip.Success) throw new Exception("Smart Extract failed: " + xZip.Message);
                string extractedText = File.ReadAllText(Path.Combine(smartDest, "회의록_2026.txt"), Encoding.UTF8);
                if (extractedText != "웰페어고 ZIP 한국어 테스트 본문 2026") throw new Exception("Extracted content mismatch!");

                // 4. Encrypted AES-256 ZIP test
                string encZip = Path.Combine(work, "암호테스트.zip");
                OperationResult cEnc = ArchiveEngine.CompressFiles(
                    new List<string> { f1 }, encZip, "zip", 5, "Welfarego2026!", false, "", null, CancellationToken.None);
                if (!cEnc.Success) throw new Exception("AES-256 ZIP compress failed: " + cEnc.Message);
                OperationResult badTest = ArchiveEngine.TestArchive(encZip, "WrongPass", null, CancellationToken.None);
                if (badTest.Success) throw new Exception("Wrong password unexpectedly passed!");
                OperationResult goodTest = ArchiveEngine.TestArchive(encZip, "Welfarego2026!", null, CancellationToken.None);
                if (!goodTest.Success) throw new Exception("Valid AES-256 password test failed: " + goodTest.Message);

                // 5. 7Z high compression test
                string s7z = Path.Combine(work, "고압축.7z");
                OperationResult c7z = ArchiveEngine.CompressFiles(
                    new List<string> { srcDir }, s7z, "7z", 5, "", false, "", null, CancellationToken.None);
                if (!c7z.Success || !File.Exists(s7z)) throw new Exception("7Z compress failed: " + c7z.Message);

                // 6. 6-month install expiry & 5-day warning self-test
                ExpiryGuard.RunSelfTest();

                Console.WriteLine("[OK] Welfarego ZIP self-test passed (ZIP, 7Z, Korean UTF-8, Security Scan, Smart Extract, AES-256, 6-month ExpiryGuard).");
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("[FAIL] " + ex.Message);
                return 2;
            }
            finally
            {
                try { if (Directory.Exists(work)) Directory.Delete(work, true); } catch { }
            }
        }
    }
}
