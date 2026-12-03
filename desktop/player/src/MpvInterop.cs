// SPDX-License-Identifier: GPL-2.0-or-later
using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace Welfarego.Player
{
    internal sealed class MpvController : IDisposable
    {
        private const int MPV_FORMAT_STRING = 1;
        private const int MPV_FORMAT_FLAG = 3;
        private const int MPV_FORMAT_INT64 = 4;
        private const int MPV_FORMAT_DOUBLE = 5;
        private const int LC_NUMERIC = 4;

        [DllImport("ucrtbase.dll", CallingConvention = CallingConvention.Cdecl, CharSet = CharSet.Ansi)]
        private static extern IntPtr ucrt_setlocale(int category, string locale);

        [DllImport("msvcrt.dll", CallingConvention = CallingConvention.Cdecl, CharSet = CharSet.Ansi, EntryPoint = "setlocale")]
        private static extern IntPtr msvcrt_setlocale(int category, string locale);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern ulong mpv_client_api_version();

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern IntPtr mpv_create();

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int mpv_initialize(IntPtr ctx);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern void mpv_terminate_destroy(IntPtr ctx);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int mpv_set_option(IntPtr ctx, byte[] name, int format, ref long data);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int mpv_set_option_string(IntPtr ctx, byte[] name, byte[] data);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int mpv_command(IntPtr ctx, IntPtr args);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int mpv_set_property_string(IntPtr ctx, byte[] name, byte[] data);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int mpv_set_property(IntPtr ctx, byte[] name, int format, ref double data);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int mpv_set_property(IntPtr ctx, byte[] name, int format, ref int data);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int mpv_get_property(IntPtr ctx, byte[] name, int format, out double data);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int mpv_get_property(IntPtr ctx, byte[] name, int format, out int data);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern IntPtr mpv_get_property_string(IntPtr ctx, byte[] name);

        [DllImport("libmpv-2.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern void mpv_free(IntPtr data);

        private IntPtr handle = IntPtr.Zero;
        private bool disposed;

        public bool IsReady { get { return handle != IntPtr.Zero && !disposed; } }

        private static byte[] ToUtf8Z(string text)
        {
            if (text == null) return new byte[] { 0 };
            int len = Encoding.UTF8.GetByteCount(text);
            byte[] buf = new byte[len + 1];
            Encoding.UTF8.GetBytes(text, 0, text.Length, buf, 0);
            buf[len] = 0;
            return buf;
        }

        private static void EnsureCLocale()
        {
            try { ucrt_setlocale(LC_NUMERIC, "C"); } catch { }
            try { msvcrt_setlocale(LC_NUMERIC, "C"); } catch { }
        }

        public static ulong GetApiVersion()
        {
            EnsureCLocale();
            return mpv_client_api_version();
        }

        public void Initialize(IntPtr videoHostHwnd, bool headlessTest)
        {
            EnsureCLocale();
            handle = mpv_create();
            if (handle == IntPtr.Zero)
            {
                throw new InvalidOperationException("libmpv 인스턴스를 생성하지 못했습니다.");
            }

            if (headlessTest)
            {
                SetOptionString("vo", "null");
                SetOptionString("ao", "null");
            }
            else
            {
                if (videoHostHwnd != IntPtr.Zero)
                {
                    long wid = videoHostHwnd.ToInt64();
                    mpv_set_option(handle, ToUtf8Z("wid"), MPV_FORMAT_INT64, ref wid);
                }
                SetOptionString("vo", "gpu");
                SetOptionString("hwdec", "auto-safe");
            }

            SetOptionString("keep-open", "yes");
            SetOptionString("idle", "yes");
            SetOptionString("osc", "no");
            SetOptionString("input-default-bindings", "no");
            SetOptionString("input-vo-keyboard", "no");
            SetOptionString("volume-max", "300");
            SetOptionString("audio-pitch-correction", "yes");
            SetOptionString("sub-auto", "fuzzy");
            SetOptionString("sub-codepage", "utf8:cp949");
            SetOptionString("sub-font", "Malgun Gothic");
            SetOptionString("sub-font-size", "44");
            SetOptionString("sub-border-size", "2.6");
            SetOptionString("sub-shadow-offset", "1.4");
            SetOptionString("osd-font", "Malgun Gothic");
            SetOptionString("osd-font-size", "34");
            SetOptionString("osd-duration", "1600");
            SetOptionString("screenshot-format", "png");

            int rc = mpv_initialize(handle);
            if (rc < 0)
            {
                mpv_terminate_destroy(handle);
                handle = IntPtr.Zero;
                throw new InvalidOperationException("libmpv 초기화 실패 (오류 코드: " + rc + ")");
            }
        }

        public int SetOptionString(string name, string value)
        {
            if (!IsReady) return -1;
            return mpv_set_option_string(handle, ToUtf8Z(name), ToUtf8Z(value));
        }

        public int Command(params string[] args)
        {
            if (!IsReady || args == null || args.Length == 0) return -1;
            int ptrSize = IntPtr.Size;
            IntPtr arrPtr = Marshal.AllocHGlobal((args.Length + 1) * ptrSize);
            IntPtr[] strPtrs = new IntPtr[args.Length];
            try
            {
                for (int i = 0; i < args.Length; i++)
                {
                    byte[] utf8 = ToUtf8Z(args[i]);
                    IntPtr p = Marshal.AllocHGlobal(utf8.Length);
                    Marshal.Copy(utf8, 0, p, utf8.Length);
                    strPtrs[i] = p;
                    Marshal.WriteIntPtr(arrPtr, i * ptrSize, p);
                }
                Marshal.WriteIntPtr(arrPtr, args.Length * ptrSize, IntPtr.Zero);
                return mpv_command(handle, arrPtr);
            }
            finally
            {
                for (int i = 0; i < strPtrs.Length; i++)
                {
                    if (strPtrs[i] != IntPtr.Zero) Marshal.FreeHGlobal(strPtrs[i]);
                }
                Marshal.FreeHGlobal(arrPtr);
            }
        }

        public void SetPropertyString(string name, string value)
        {
            if (!IsReady) return;
            mpv_set_property_string(handle, ToUtf8Z(name), ToUtf8Z(value));
        }

        public void SetPropertyDouble(string name, double value)
        {
            if (!IsReady) return;
            mpv_set_property(handle, ToUtf8Z(name), MPV_FORMAT_DOUBLE, ref value);
        }

        public void SetPropertyFlag(string name, bool value)
        {
            if (!IsReady) return;
            int flag = value ? 1 : 0;
            mpv_set_property(handle, ToUtf8Z(name), MPV_FORMAT_FLAG, ref flag);
        }

        public double GetPropertyDouble(string name, double fallback)
        {
            if (!IsReady) return fallback;
            double v;
            int rc = mpv_get_property(handle, ToUtf8Z(name), MPV_FORMAT_DOUBLE, out v);
            return rc >= 0 ? v : fallback;
        }

        public bool GetPropertyFlag(string name, bool fallback)
        {
            if (!IsReady) return fallback;
            int v;
            int rc = mpv_get_property(handle, ToUtf8Z(name), MPV_FORMAT_FLAG, out v);
            return rc >= 0 ? (v != 0) : fallback;
        }

        public string GetPropertyString(string name)
        {
            if (!IsReady) return null;
            IntPtr ptr = mpv_get_property_string(handle, ToUtf8Z(name));
            if (ptr == IntPtr.Zero) return null;
            try
            {
                int len = 0;
                while (Marshal.ReadByte(ptr, len) != 0) len++;
                byte[] buf = new byte[len];
                Marshal.Copy(ptr, buf, 0, len);
                return Encoding.UTF8.GetString(buf);
            }
            finally
            {
                mpv_free(ptr);
            }
        }

        public void LoadFile(string path)
        {
            Command("loadfile", path, "replace");
            SetPropertyFlag("pause", false);
        }

        public void Stop()
        {
            Command("stop");
        }

        public void TogglePause()
        {
            bool paused = GetPropertyFlag("pause", false);
            SetPropertyFlag("pause", !paused);
            ShowOsd(!paused ? "일시정지" : "재생");
        }

        public void SeekRelative(double seconds)
        {
            Command("seek", seconds.ToString(CultureInfo.InvariantCulture), "relative");
        }

        public void SeekAbsolute(double seconds)
        {
            if (seconds < 0) seconds = 0;
            Command("seek", seconds.ToString(CultureInfo.InvariantCulture), "absolute");
        }

        public void SetVolume(double vol)
        {
            vol = Math.Max(0, Math.Min(300, vol));
            SetPropertyDouble("volume", vol);
            ShowOsd(string.Format("볼륨 {0}%", (int)Math.Round(vol)));
        }

        public void SetSpeed(double speed)
        {
            speed = Math.Max(0.25, Math.Min(4.0, Math.Round(speed, 2)));
            SetPropertyDouble("speed", speed);
            ShowOsd(string.Format("재생 속도 {0:0.00}x", speed));
        }

        public void AddSubtitle(string subtitlePath)
        {
            if (!string.IsNullOrEmpty(subtitlePath) && File.Exists(subtitlePath))
            {
                Command("sub-add", subtitlePath, "select");
                ShowOsd("자막 불러옴: " + Path.GetFileName(subtitlePath));
            }
        }

        public void AdjustSubDelay(double deltaSeconds)
        {
            double cur = GetPropertyDouble("sub-delay", 0.0);
            double next = Math.Round(cur + deltaSeconds, 2);
            SetPropertyDouble("sub-delay", next);
            ShowOsd(string.Format("자막 싱크 {0:+0.0;-0.0;0.0}초", next));
        }

        public void AdjustSubScale(double delta)
        {
            double cur = GetPropertyDouble("sub-scale", 1.0);
            double next = Math.Max(0.5, Math.Min(2.5, Math.Round(cur + delta, 2)));
            SetPropertyDouble("sub-scale", next);
            ShowOsd(string.Format("자막 크기 {0}%", (int)Math.Round(next * 100)));
        }

        public void ToggleSubVisibility()
        {
            bool vis = GetPropertyFlag("sub-visibility", true);
            SetPropertyFlag("sub-visibility", !vis);
            ShowOsd(!vis ? "자막 표시" : "자막 숨김");
        }

        public int Rotate90()
        {
            double cur = GetPropertyDouble("video-rotate", 0);
            int next = (((int)Math.Round(cur)) + 90) % 360;
            SetPropertyString("video-rotate", next.ToString(CultureInfo.InvariantCulture));
            ShowOsd(string.Format("화면 회전 {0}°", next));
            return next;
        }

        public void SetVideoFilters(int brightness, int contrast, int saturation)
        {
            SetPropertyDouble("brightness", brightness);
            SetPropertyDouble("contrast", contrast);
            SetPropertyDouble("saturation", saturation);
        }

        public void TakeScreenshot(string outFile)
        {
            string dir = Path.GetDirectoryName(outFile);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            Command("screenshot-to-file", outFile, "subtitles");
            ShowOsd("화면 캡처 저장됨: " + Path.GetFileName(outFile));
        }

        public void ShowOsd(string message)
        {
            if (!IsReady || string.IsNullOrEmpty(message)) return;
            Command("show-text", message, "1600");
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            if (handle != IntPtr.Zero)
            {
                try { mpv_terminate_destroy(handle); } catch { }
                handle = IntPtr.Zero;
            }
        }
    }
}
