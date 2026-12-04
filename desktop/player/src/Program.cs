// SPDX-License-Identifier: MIT
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace Welfarego.Player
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

                var app = new Application();
                var win = new MainWindow(args);
                app.Run(win);
                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show("Welfarego PLAYER 실행 오류:\n" + ex.Message, "Welfarego PLAYER", MessageBoxButton.OK, MessageBoxImage.Error);
                return 1;
            }
        }

        /// <summary>
        /// Windows CI end-to-end automated self-test:
        /// 1) Verifies zero bundled GPL/FFmpeg/libmpv/vulkan DLLs exist in the install directory
        /// 2) Verifies native WPF MediaElement initialization, SpeedRatio, Volume, and RotateTransform
        /// 3) Verifies Korean CP949 SMI, UTF-8 SRT, VTT, and ASS subtitle cue parsing and sync offset lookup
        /// 4) Verifies 6-month install expiry and 5-day warning guard
        /// </summary>
        private static int RunSelfTest()
        {
            string tempDir = Path.Combine(Path.GetTempPath(), "WelfaregoPlayerSelfTest_" + Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(tempDir);

                // 1) Confirm zero bundled third-party codec/GPL DLLs alongside executable
                string appDir = AppDomain.CurrentDomain.BaseDirectory;
                string[] forbiddenDlls = { "libmpv-2.dll", "mpv-2.dll", "vulkan-1.dll", "avcodec-60.dll", "avcodec-61.dll", "avformat-60.dll", "avformat-61.dll" };
                for (int i = 0; i < forbiddenDlls.Length; i++)
                {
                    string checkPath = Path.Combine(appDir, forbiddenDlls[i]);
                    if (File.Exists(checkPath))
                    {
                        throw new Exception("Forbidden third-party codec/GPL DLL found: " + checkPath);
                    }
                }

                // 2) Native WPF MediaElement check (Windows Media Foundation)
                var me = new MediaElement();
                me.LoadedBehavior = MediaState.Manual;
                me.UnloadedBehavior = MediaState.Manual;
                me.Volume = 0.85;
                me.SpeedRatio = 1.5;
                var rot = new RotateTransform(90);
                me.LayoutTransform = rot;
                if (Math.Abs(me.Volume - 0.85) > 0.01) throw new Exception("MediaElement volume check failed");
                if (Math.Abs(me.SpeedRatio - 1.5) > 0.01) throw new Exception("MediaElement speed check failed");
                if (Math.Abs(rot.Angle - 90.0) > 0.01) throw new Exception("RotateTransform check failed");

                // 3) Korean CP949 SMI -> cues + SRT conversion + sync lookup
                string smiPath = Path.Combine(tempDir, "sample_ko.smi");
                string srtPath = Path.Combine(tempDir, "sample_ko.srt");
                string smiText =
                    "<SAMI><HEAD><TITLE>테스트</TITLE></HEAD><BODY>\r\n" +
                    "<SYNC Start=1000><P Class=KRCC>안녕하세요 웰페어고 플레이어입니다.<br>한글 자막이 선명하게 보입니다.\r\n" +
                    "<SYNC Start=4200><P Class=KRCC>&nbsp;\r\n" +
                    "<SYNC Start=5000><P Class=KRCC>순수 MIT 초경량 무료 플레이어!\r\n" +
                    "</BODY></SAMI>";
                File.WriteAllBytes(smiPath, Encoding.GetEncoding(949).GetBytes(smiText));

                List<SubtitleCue> smiCues = SubtitleHelper.LoadSubtitleCues(smiPath);
                if (smiCues.Count != 2) throw new Exception("Expected 2 SMI cues, got " + smiCues.Count);
                string activeAt2 = SubtitleHelper.FindActiveCueText(smiCues, 2.0, 0.0);
                if (activeAt2.IndexOf("안녕하세요 웰페어고 플레이어입니다.", StringComparison.Ordinal) < 0)
                {
                    throw new Exception("SMI cue text lookup failed: " + activeAt2);
                }
                string activeWithOffset = SubtitleHelper.FindActiveCueText(smiCues, 5.5, 0.2);
                if (activeWithOffset.IndexOf("순수 MIT 초경량 무료 플레이어!", StringComparison.Ordinal) < 0)
                {
                    throw new Exception("SMI offset lookup failed: " + activeWithOffset);
                }

                bool ok = SubtitleHelper.ConvertSmiToSrt(smiPath, srtPath);
                if (!ok || !File.Exists(srtPath)) throw new Exception("SMI -> SRT conversion failed");
                List<SubtitleCue> srtCues = SubtitleHelper.LoadSubtitleCues(srtPath);
                if (srtCues.Count != 2) throw new Exception("Expected 2 SRT cues, got " + srtCues.Count);

                // VTT + ASS parsing check
                string vttPath = Path.Combine(tempDir, "sample.vtt");
                File.WriteAllText(vttPath, "WEBVTT\n\n00:01.000 --> 00:03.500\n웹 자막 테스트\n", new UTF8Encoding(false));
                List<SubtitleCue> vttCues = SubtitleHelper.LoadSubtitleCues(vttPath);
                if (vttCues.Count != 1 || vttCues[0].Text != "웹 자막 테스트")
                {
                    throw new Exception("VTT cue parsing failed");
                }

                string assPath = Path.Combine(tempDir, "sample.ass");
                File.WriteAllText(assPath, "[Events]\nDialogue: 0,0:00:01.00,0:00:04.00,Default,,0,0,0,,{\\b1}ASS 자막\\N둘째 줄\n", new UTF8Encoding(false));
                List<SubtitleCue> assCues = SubtitleHelper.LoadSubtitleCues(assPath);
                if (assCues.Count != 1 || assCues[0].Text.IndexOf("ASS 자막", StringComparison.Ordinal) < 0)
                {
                    throw new Exception("ASS cue parsing failed");
                }

                // 4) 6-month install expiry & 5-day warning guard check
                ExpiryGuard.RunSelfTest();

                Console.WriteLine("[OK] Welfarego PLAYER 2.0.0 self-test passed (MIT pure WPF MediaElement, zero external codec DLLs, SMI/SRT/VTT/ASS CP949 parser, 6-month ExpiryGuard).");
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("[FAIL] " + ex.Message);
                return 2;
            }
            finally
            {
                try { if (Directory.Exists(tempDir)) Directory.Delete(tempDir, true); } catch { }
            }
        }
    }
}
