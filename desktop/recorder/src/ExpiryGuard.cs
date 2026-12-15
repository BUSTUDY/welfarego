using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

// 6-month renewal guard: the official installer stamps the install date; after six months the
// app stops starting and points the user to the homepage to install the latest free version.
internal enum ExpiryStatus
{
    Active,
    Warning,
    Expired
}

internal sealed class ExpiryInfo
{
    public DateTime InstallDate;
    public DateTime ExpiryDate;
    public int DaysRemaining;
    public ExpiryStatus Status;
}

internal static class ExpiryGuard
{
    private const string RegSubKey = @"Software\Welfarego\RECORDER";
    private const string RegValueName = "InstallDate";
    internal const string HomepageUrl = "https://welfarego.co.kr/recorder";
    private const int MaxMonths = 6;
    private const int WarningDays = 5;

    public static ExpiryInfo Evaluate(DateTime installDate, DateTime today)
    {
        DateTime install = installDate.Date;
        DateTime expiry = install.AddMonths(MaxMonths);
        int days = (expiry - today.Date).Days;
        ExpiryStatus status = days <= 0 ? ExpiryStatus.Expired : days <= WarningDays ? ExpiryStatus.Warning : ExpiryStatus.Active;
        return new ExpiryInfo { InstallDate = install, ExpiryDate = expiry, DaysRemaining = days, Status = status };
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
                    object value = key.GetValue(RegValueName);
                    if (value != null && TryParseIsoDate(value.ToString(), out parsed)) return parsed;
                }
            }
        }
        catch (Exception) { }

        // Fallback for portable/unofficial copies: the first launch date is the install date.
        string fallback = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Welfarego", "RECORDER", "install_date.txt");
        try
        {
            if (File.Exists(fallback) && TryParseIsoDate(File.ReadAllText(fallback, Encoding.UTF8), out parsed)) return parsed;
            Directory.CreateDirectory(Path.GetDirectoryName(fallback));
            DateTime today = DateTime.Today;
            File.WriteAllText(fallback, today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), new UTF8Encoding(false));
            return today;
        }
        catch (Exception)
        {
            return DateTime.Today;
        }
    }

    private static bool TryParseIsoDate(string raw, out DateTime result)
    {
        result = DateTime.MinValue;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        return DateTime.TryParseExact(raw.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out result);
    }

    public static ExpiryInfo Current()
    {
        return Evaluate(GetOrInitializeInstallDate(), DateTime.Today);
    }

    /// <summary>Called at startup. Returns false when the app must not run (expired).</summary>
    public static bool CheckOrPrompt()
    {
        ExpiryInfo info = Current();
        if (info.Status == ExpiryStatus.Active) return true;
        ShowNotice(info);
        return info.Status != ExpiryStatus.Expired;
    }

    /// <summary>Called before a new recording starts so a tray-resident session cannot outlive the period.</summary>
    public static bool AllowNewRecording()
    {
        ExpiryInfo info = Current();
        if (info.Status != ExpiryStatus.Expired) return true;
        ShowNotice(info);
        return false;
    }

    private static void ShowNotice(ExpiryInfo info)
    {
        bool expired = info.Status == ExpiryStatus.Expired;
        Color accent = expired ? Color.FromArgb(255, 120, 127) : Color.FromArgb(255, 207, 129);
        Font body = new Font("맑은 고딕", 14F, FontStyle.Regular, GraphicsUnit.Pixel);
        Font bold = new Font("맑은 고딕", 15F, FontStyle.Bold, GraphicsUnit.Pixel);
        using (var dialog = new Form())
        {
            dialog.Text = "화면녹화기";
            dialog.StartPosition = FormStartPosition.CenterScreen;
            dialog.FormBorderStyle = FormBorderStyle.FixedDialog;
            dialog.MaximizeBox = false;
            dialog.MinimizeBox = false;
            dialog.ShowInTaskbar = true;
            dialog.AutoScaleMode = AutoScaleMode.None;
            dialog.BackColor = Color.FromArgb(16, 22, 31);
            dialog.ForeColor = Color.FromArgb(237, 242, 250);
            dialog.Font = body;
            dialog.ClientSize = new Size(500, 276);

            var title = new Label
            {
                Text = expired ? "6개월 사용 기간이 끝났습니다" : "곧 사용 기간이 끝납니다 (" + info.DaysRemaining + "일 남음)",
                Font = bold,
                ForeColor = accent,
                Bounds = new Rectangle(24, 22, 452, 26)
            };
            string message = expired
                ? string.Format(CultureInfo.InvariantCulture,
                    "설치일({0:yyyy-MM-dd})로부터 6개월 사용 기간({1:yyyy-MM-dd})이 지나 프로그램이 종료됩니다.\n\n" +
                    "요금은 무료이며, 안정성과 보안 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전을 다시 받아 설치해야 합니다.\n" +
                    "아래 버튼으로 홈페이지({2})에서 새 버전을 받아 설치해 주세요.",
                    info.InstallDate, info.ExpiryDate, HomepageUrl)
                : string.Format(CultureInfo.InvariantCulture,
                    "설치일({0:yyyy-MM-dd})로부터 6개월간 사용할 수 있으며, {1:yyyy-MM-dd}에 사용이 종료됩니다.\n\n" +
                    "요금은 무료이며, 미리 홈페이지({2})에서 최신 무료 버전을 받아 덮어 설치하면 계속 사용할 수 있습니다.",
                    info.InstallDate, info.ExpiryDate, HomepageUrl);
            var text = new Label { Text = message, Bounds = new Rectangle(24, 60, 452, 142), ForeColor = Color.FromArgb(226, 232, 240) };

            var download = new Button
            {
                Text = "홈페이지에서 새 버전 받기",
                Bounds = new Rectangle(24, 216, 214, 38),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(97, 231, 174),
                ForeColor = Color.FromArgb(14, 35, 29),
                Font = bold,
                Cursor = Cursors.Hand
            };
            download.FlatAppearance.BorderSize = 0;
            download.Click += delegate
            {
                try { Process.Start(new ProcessStartInfo(HomepageUrl) { UseShellExecute = true }); } catch (Exception) { }
                dialog.Close();
            };

            var close = new Button
            {
                Text = expired ? "닫기" : "계속 사용하기",
                Bounds = new Rectangle(250, 216, 226, 38),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(35, 46, 61),
                ForeColor = Color.FromArgb(237, 242, 250),
                Cursor = Cursors.Hand
            };
            close.FlatAppearance.BorderColor = Color.FromArgb(58, 73, 94);
            close.Click += delegate { dialog.Close(); };

            dialog.Controls.Add(title);
            dialog.Controls.Add(text);
            dialog.Controls.Add(download);
            dialog.Controls.Add(close);
            dialog.AcceptButton = expired ? download : close;
            dialog.CancelButton = close;
            dialog.ShowDialog();
        }
        body.Dispose();
        bold.Dispose();
    }

    public static void RunSelfTest()
    {
        DateTime install = new DateTime(2026, 1, 1);
        if (Evaluate(install, new DateTime(2026, 1, 15)).Status != ExpiryStatus.Active)
            throw new Exception("Expected Active at +14 days");
        ExpiryInfo five = Evaluate(install, new DateTime(2026, 6, 26));
        if (five.Status != ExpiryStatus.Warning || five.DaysRemaining != 5)
            throw new Exception("Expected Warning (5 days) five days before expiry");
        ExpiryInfo one = Evaluate(install, new DateTime(2026, 6, 30));
        if (one.Status != ExpiryStatus.Warning || one.DaysRemaining != 1)
            throw new Exception("Expected Warning (1 day) the day before expiry");
        ExpiryInfo six = Evaluate(install, new DateTime(2026, 7, 1));
        if (six.Status != ExpiryStatus.Expired || six.DaysRemaining != 0)
            throw new Exception("Expected Expired at six months");
        if (Evaluate(install, new DateTime(2027, 3, 1)).Status != ExpiryStatus.Expired)
            throw new Exception("Expected Expired long after six months");
        if (Evaluate(new DateTime(2026, 8, 31), new DateTime(2026, 9, 1)).ExpiryDate != new DateTime(2027, 2, 28))
            throw new Exception("Expected month-end install dates to clamp to the last day of the month");
        if (Current().Status != ExpiryStatus.Active)
            throw new Exception("A freshly installed app must be Active");
    }
}
