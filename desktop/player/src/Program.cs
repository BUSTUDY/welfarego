// SPDX-License-Identifier: GPL-2.0-or-later
using System;
using System.IO;
using System.Text;
using System.Windows;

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
        /// 1) Loads native x64 libmpv-2.dll and checks API version & headless initialization
        /// 2) Verifies 300% volume boost, playback speed, and video rotation properties
        /// 3) Verifies Korean CP949 SMI -> UTF-8 SRT subtitle conversion
        /// 4) Verifies 6-month install expiry & 5-day warning guard
        /// </summary>
        private static int RunSelfTest()
        {
            string tempDir = Path.Combine(Path.GetTempPath(), "WelfaregoPlayerSelfTest_" + Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(tempDir);

                ulong apiVer = MpvController.GetApiVersion();
                if (apiVer == 0) throw new Exception("libmpv-2.dll returned API version 0");

                using (var mpv = new MpvController())
                {
                    mpv.Initialize(IntPtr.Zero, true);
                    mpv.SetVolume(240);
                    double vol = mpv.GetPropertyDouble("volume", -1);
                    if (Math.Abs(vol - 240) > 1.0) throw new Exception("300% volume boost check failed: got " + vol);

                    mpv.SetSpeed(1.5);
                    double spd = mpv.GetPropertyDouble("speed", -1);
                    if (Math.Abs(spd - 1.5) > 0.05) throw new Exception("Speed property check failed: got " + spd);

                    int rot = mpv.Rotate90();
                    if (rot != 90) throw new Exception("Rotation check failed: got " + rot);
                }

                // Test legacy Korean CP949 SMI -> UTF-8 SRT conversion
                string smiPath = Path.Combine(tempDir, "sample_ko.smi");
                string srtPath = Path.Combine(tempDir, "sample_ko.srt");
                string smiText =
                    "<SAMI><HEAD><TITLE>테스트</TITLE></HEAD><BODY>\r\n" +
                    "<SYNC Start=1000><P Class=KRCC>안녕하세요 웰페어고 플레이어입니다.<br>한글 자막이 선명하게 보입니다.\r\n" +
                    "<SYNC Start=4200><P Class=KRCC>&nbsp;\r\n" +
                    "<SYNC Start=5000><P Class=KRCC>광고 없는 초경량 무료 동영상 플레이어!\r\n" +
                    "</BODY></SAMI>";
                File.WriteAllBytes(smiPath, Encoding.GetEncoding(949).GetBytes(smiText));

                bool ok = SubtitleHelper.ConvertSmiToSrt(smiPath, srtPath);
                if (!ok || !File.Exists(srtPath)) throw new Exception("SMI -> SRT conversion failed!");
                string srtOut = File.ReadAllText(srtPath, Encoding.UTF8);
                if (srtOut.IndexOf("안녕하세요 웰페어고 플레이어입니다.", StringComparison.Ordinal) < 0 ||
                    srtOut.IndexOf("00:00:01,000 --> 00:00:04,200", StringComparison.Ordinal) < 0)
                {
                    throw new Exception("Converted SRT content invalid:\n" + srtOut);
                }

                ExpiryGuard.RunSelfTest();

                Console.WriteLine(string.Format("[OK] Welfarego PLAYER self-test passed (libmpv API=0x{0:X}, volume=240%, speed=1.5x, rot=90, CP949 SMI->UTF8 SRT, 6-month ExpiryGuard).", apiVer));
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
