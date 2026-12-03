// SPDX-License-Identifier: MPL-2.0
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using Microsoft.Win32;

namespace Welfarego.Office.Launcher
{
    internal enum ExpiryStatus
    {
        Active,
        Warning,
        Expired
    }

    internal sealed class ExpiryInfo
    {
        public DateTime InstallDate { get; set; }
        public DateTime ExpiryDate { get; set; }
        public int DaysRemaining { get; set; }
        public ExpiryStatus Status { get; set; }
    }

    internal static class ExpiryGuard
    {
        private const string RegSubKey = @"Software\Welfarego\OFFICE";
        private const string RegValueName = "InstallDate";
        private const string HomepageUrl = "https://welfarego.co.kr/office";
        private const int MaxMonths = 6;
        private const int WarningDays = 5;

        public static ExpiryInfo Evaluate(DateTime installDate, DateTime today)
        {
            DateTime inst = installDate.Date;
            DateTime cur = today.Date;
            DateTime exp = inst.AddMonths(MaxMonths);
            int days = (exp - cur).Days;

            ExpiryStatus st;
            if (days <= 0) st = ExpiryStatus.Expired;
            else if (days <= WarningDays) st = ExpiryStatus.Warning;
            else st = ExpiryStatus.Active;

            return new ExpiryInfo
            {
                InstallDate = inst,
                ExpiryDate = exp,
                DaysRemaining = days,
                Status = st
            };
        }

        public static DateTime GetOrInitializeInstallDate()
        {
            DateTime parsed;
            try
            {
                using (RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
                using (RegistryKey key = hklm.OpenSubKey(RegSubKey, false))
                {
                    if (key != null)
                    {
                        object val = key.GetValue(RegValueName);
                        if (val != null && TryParseIsoDate(val.ToString(), out parsed))
                        {
                            return parsed;
                        }
                    }
                }
            }
            catch { }

            string fallbackPath = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Welfarego", "OFFICE", "install_date.txt");
            try
            {
                if (File.Exists(fallbackPath))
                {
                    string raw = File.ReadAllText(fallbackPath, Encoding.UTF8).Trim();
                    if (TryParseIsoDate(raw, out parsed)) return parsed;
                }
                string dir = Path.GetDirectoryName(fallbackPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                DateTime today = DateTime.Today;
                File.WriteAllText(fallbackPath, today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), new UTF8Encoding(false));
                return today;
            }
            catch
            {
                return DateTime.Today;
            }
        }

        private static bool TryParseIsoDate(string raw, out DateTime result)
        {
            result = DateTime.MinValue;
            if (string.IsNullOrWhiteSpace(raw)) return false;
            return DateTime.TryParseExact(
                raw.Trim(),
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out result);
        }

        public static bool CheckOrPrompt()
        {
            DateTime installDate = GetOrInitializeInstallDate();
            ExpiryInfo info = Evaluate(installDate, DateTime.Today);
            if (info.Status == ExpiryStatus.Active) return true;

            bool expired = (info.Status == ExpiryStatus.Expired);
            ShowNoticeDialog(info, expired);
            if (!expired)
            {
                try { Environment.SetEnvironmentVariable("WELFAREGO_OFFICE_EXPIRY_WARNED", "1"); } catch { }
            }
            return !expired;
        }

        private static void ShowNoticeDialog(ExpiryInfo info, bool expired)
        {
            var accent = expired
                ? Color.FromRgb(185, 28, 28)
                : Color.FromRgb(33, 81, 200);

            var dlg = new Window
            {
                Title = expired
                    ? "사용 기간 만료 — Welfarego OFFICE"
                    : "업데이트 안내 — Welfarego OFFICE",
                Width = 490,
                Height = 310,
                WindowStartupLocation = WindowStartupLocation.CenterScreen,
                ResizeMode = ResizeMode.NoResize,
                Topmost = true,
                Background = Brushes.White
            };

            var root = new StackPanel { Margin = new Thickness(24) };
            root.Children.Add(new TextBlock
            {
                Text = expired
                    ? "Welfarego OFFICE 6개월 사용 기간이 종료되었습니다"
                    : string.Format("Welfarego OFFICE 사용 기간이 {0}일 뒤 종료됩니다", info.DaysRemaining),
                FontSize = 16.5,
                FontWeight = FontWeights.Bold,
                Foreground = new SolidColorBrush(accent),
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 0, 0, 12)
            });

            string bodyText = expired
                ? string.Format(
                    "설치일({0:yyyy-MM-dd})로부터 최대 6개월 사용 기간({1:yyyy-MM-dd})이 만료되어 프로그램이 종료됩니다.\n\n" +
                    "요금은 무료이며, 보안·오류 수정 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전 재설치가 필요합니다.\n" +
                    "아래 버튼을 눌러 홈페이지({2})에서 새 버전을 받아 설치해 주세요.",
                    info.InstallDate, info.ExpiryDate, HomepageUrl)
                : string.Format(
                    "현재 설치된 버전은 설치일({0:yyyy-MM-dd})로부터 6개월간 사용할 수 있으며, {1}일 뒤({2:yyyy-MM-dd}) 사용이 종료됩니다.\n\n" +
                    "요금은 무료이며, 보안·오류 수정 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전 재설치가 필요합니다.\n" +
                    "미리 홈페이지({3})에서 새 버전을 다운로드해 설치해 주세요.",
                    info.InstallDate, info.DaysRemaining, info.ExpiryDate, HomepageUrl);

            root.Children.Add(new TextBlock
            {
                Text = bodyText,
                FontSize = 12.8,
                LineHeight = 21,
                Foreground = new SolidColorBrush(Color.FromRgb(30, 41, 59)),
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 0, 0, 20)
            });

            var btnRow = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
            var btnWeb = new Button
            {
                Content = "홈페이지에서 새 버전 받기",
                Height = 36,
                Padding = new Thickness(16, 6, 16, 6),
                Margin = new Thickness(0, 0, 8, 0),
                FontWeight = FontWeights.Bold,
                Background = new SolidColorBrush(accent),
                Foreground = Brushes.White,
                BorderThickness = new Thickness(0),
                Cursor = Cursors.Hand
            };
            btnWeb.Click += delegate
            {
                try { Process.Start(new ProcessStartInfo(HomepageUrl) { UseShellExecute = true }); } catch { }
                dlg.Close();
            };

            var btnClose = new Button
            {
                Content = expired ? "닫기" : "계속 사용하기",
                Height = 36,
                Padding = new Thickness(16, 6, 16, 6),
                IsDefault = !expired,
                IsCancel = true,
                Cursor = Cursors.Hand
            };
            btnClose.Click += delegate { dlg.Close(); };

            btnRow.Children.Add(btnWeb);
            btnRow.Children.Add(btnClose);
            root.Children.Add(btnRow);

            dlg.Content = root;
            dlg.ShowDialog();
        }

        public static void RunSelfTest()
        {
            DateTime inst = new DateTime(2026, 1, 1);
            if (Evaluate(inst, new DateTime(2026, 1, 15)).Status != ExpiryStatus.Active)
                throw new Exception("Expected Active");
            ExpiryInfo w5 = Evaluate(inst, new DateTime(2026, 6, 26));
            if (w5.Status != ExpiryStatus.Warning || w5.DaysRemaining != 5)
                throw new Exception("Expected Warning(5d)");
            if (Evaluate(inst, new DateTime(2026, 7, 1)).Status != ExpiryStatus.Expired)
                throw new Exception("Expected Expired at 6 months");
            if (Evaluate(GetOrInitializeInstallDate(), DateTime.Today).Status != ExpiryStatus.Active)
                throw new Exception("Freshly installed OFFICE should be Active");
        }
    }
}
