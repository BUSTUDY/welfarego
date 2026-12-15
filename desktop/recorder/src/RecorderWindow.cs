using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal sealed class RecorderWindow : Form
{
    internal const string WindowTitle = "화면녹화기";
    internal const int ShowMessage = 0x8049;
    private const int HotkeyMessage = 0x0312;
    private const string WindowMode = "window", RegionMode = "region";
    private const int LayoutWidth = 748, LayoutHeight = 722;
    private const uint Control = 2, Shift = 4, Alt = 1, NoRepeat = 0x4000;
    private static readonly Color Background = Color.FromArgb(16, 22, 31);
    private static readonly Color Card = Color.FromArgb(26, 34, 47);
    private static readonly Color Field = Color.FromArgb(35, 46, 61);
    private static readonly Color Outline = Color.FromArgb(58, 73, 94);
    private static readonly Color TextTone = Color.FromArgb(237, 242, 250);
    private static readonly Color Muted = Color.FromArgb(177, 190, 208);
    private static readonly Color Accent = Color.FromArgb(97, 231, 174);
    private static readonly Color Danger = Color.FromArgb(255, 120, 127);
    private static readonly Color Attention = Color.FromArgb(255, 207, 129);
    private static readonly Color Ink = Color.FromArgb(14, 35, 29);
    private static readonly Font UiFont = new Font("맑은 고딕", 14F, FontStyle.Regular, GraphicsUnit.Pixel);
    private static readonly Font SectionFont = new Font("맑은 고딕", 14F, FontStyle.Bold, GraphicsUnit.Pixel);
    private static readonly Font SmallFont = new Font("맑은 고딕", 12F, FontStyle.Regular, GraphicsUnit.Pixel);
    private static readonly Font TitleFont = new Font("맑은 고딕", 33F, FontStyle.Bold, GraphicsUnit.Pixel);
    private static readonly Font TimerFont = new Font("Consolas", 28F, FontStyle.Bold, GraphicsUnit.Pixel);
    private static readonly Font RecordFont = new Font("맑은 고딕", 16F, FontStyle.Bold, GraphicsUnit.Pixel);
    private static readonly Shortcut[] Shortcuts = {
        new Shortcut("ctrl-shift-f9", "Ctrl + Shift + F9", Control | Shift, Keys.F9),
        new Shortcut("ctrl-shift-f10", "Ctrl + Shift + F10", Control | Shift, Keys.F10),
        new Shortcut("ctrl-alt-r", "Ctrl + Alt + R", Control | Alt, Keys.R),
        new Shortcut("f8", "F8", 0, Keys.F8),
        new Shortcut("f9", "F9", 0, Keys.F9),
        new Shortcut("alt-shift-f9", "Alt + Shift + F9", Alt | Shift, Keys.F9),
        new Shortcut("off", "사용 안 함", 0, Keys.None)
    };

    private readonly string settingsPath;
    private readonly RecorderSettings settings;
    private readonly NotifyIcon tray;
    private readonly Icon idleIcon, liveIcon;
    private readonly Timer timer;
    private readonly ToolTip tooltips = new ToolTip();
    private readonly Dictionary<Font, Font> scaledFonts = new Dictionary<Font, Font>();
    private readonly ToolStripMenuItem trayRecord, trayPlay;
    private ComboBox monitor, shortcut, outputResolution;
    private NumericUpDown outputFps;
    private TextBox folder;
    private Button record, play, openFolder, changeFolder, chooseTarget, resetFps;
    private Label state, elapsed, detail, result, keyHint, targetInfo;
    private CheckBox systemSound, microphone, hideOnRecord, hardware;
    private readonly Button[] quality = new Button[RecordingQuality.Presets.Length];
    private RecordingSession recording;
    private CaptureWindow selectedWindow;
    private string regionDevice;
    private Rectangle selectedRegion;
    private Shortcut activeShortcut;
    private int hotkeyId;
    private bool restoringShortcut, rebuildingMonitors, settingsReady, closePending, pickingTarget, updatingVideoChoices;

    public RecorderWindow(string settingsPath)
    {
        this.settingsPath = settingsPath;
        settings = RecorderSettings.Load(settingsPath);
        idleIcon = MakeIcon(Accent);
        liveIcon = MakeIcon(Danger);
        Icon = idleIcon;
        Text = WindowTitle;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        BackColor = Background;
        ForeColor = TextTone;
        Font = UiFont;
        ClientSize = new Size(LayoutWidth, LayoutHeight);
        AutoScaleMode = AutoScaleMode.None;
        SuspendLayout();
        BuildInterface();
        FitToDisplay();
        ResumeLayout(false);

        trayRecord = new ToolStripMenuItem("녹화 시작", null, delegate { ToggleRecording(); });
        trayPlay = new ToolStripMenuItem("최근 영상 재생", null, delegate { PlayLast(); });
        var menu = new ContextMenuStrip();
        menu.Items.Add(new ToolStripMenuItem("화면녹화기 열기", null, delegate { RestoreWindow(); }));
        menu.Items.Add(trayRecord);
        menu.Items.Add(trayPlay);
        menu.Items.Add(new ToolStripMenuItem("저장 폴더 열기", null, delegate { OpenFolder(); }));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem("화면녹화기 종료", null, delegate { Close(); }));
        tray = new NotifyIcon { Icon = idleIcon, Text = WindowTitle, ContextMenuStrip = menu, Visible = true };
        tray.DoubleClick += delegate { RestoreWindow(); };
        tray.BalloonTipClicked += delegate { RestoreWindow(); };

        timer = new Timer { Interval = 220 };
        timer.Tick += delegate { RefreshRecording(); };
        timer.Start();
        RefreshMonitors();
        UpdateQuality();
        UpdateVideoChoices();
        RefreshControls();
        Shown += delegate { InitializeShortcut(); };
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += DisplayChanged;
    }

    private void BuildInterface()
    {
        var logo = new Panel { Location = new Point(25, 26), Size = new Size(50, 50), BackColor = Background };
        logo.Paint += delegate(object sender, PaintEventArgs e) { DrawLogo(e.Graphics, logo.ClientRectangle, Accent); };
        Controls.Add(logo);
        AddLabel(this, WindowTitle, 88, 19, 300, 45, TitleFont, TextTone);
        AddLabel(this, "모니터, 창, 지정 영역을 MP4로 저장", 91, 68, 400, 22, SmallFont, Muted);

        elapsed = AddLabel(this, "00:00:00", 526, 28, 197, 36, TimerFont, TextTone);
        elapsed.TextAlign = ContentAlignment.MiddleRight;
        state = AddLabel(this, "●  대기 중", 526, 67, 197, 23, SectionFont, Accent);
        state.TextAlign = ContentAlignment.MiddleRight;

        var capture = AddCard(24, 108, 700, 427);
        AddLabel(capture, "녹화 대상", 22, 15, 375, 25, SectionFont, TextTone);
        AddLabel(capture, "전역 단축키", 440, 15, 240, 25, SectionFont, TextTone);
        monitor = AddCombo(capture, 22, 48, 390, 34, "녹화 대상");
        monitor.SelectedIndexChanged += delegate {
            var choice = monitor.SelectedItem as MonitorChoice;
            if (settingsReady && !rebuildingMonitors && choice != null) { settings.Monitor = choice.Id; SaveSettings(); }
            if (!rebuildingMonitors) UpdateTargetInfo();
        };
        shortcut = AddCombo(capture, 440, 48, 238, 34, "전역 단축키");
        shortcut.Items.AddRange(Shortcuts);
        shortcut.SelectedIndexChanged += delegate { ChangeShortcut(); };
        keyHint = AddLabel(capture, "같은 키로 시작 · 종료", 440, 90, 238, 22, SmallFont, Muted);
        targetInfo = AddLabel(capture, "", 22, 89, 263, 26, SmallFont, Muted);
        targetInfo.AutoEllipsis = true;
        chooseTarget = AddButton(capture, "대상 선택", 297, 87, 115, 31, ChooseTarget);

        AddLabel(capture, "화질", 22, 128, 380, 25, SectionFont, TextTone);
        for (int i = 0; i < quality.Length; i++)
        {
            int choice = i;
            RecordingQuality preset = RecordingQuality.Presets[i];
            quality[i] = AddButton(capture, preset.Name + "\r\n" + preset.Detail, 22 + i * 165, 160, 161, 63,
                delegate { settings.Quality = choice; UpdateQuality(); UpdateVideoChoices(); SaveSettings(); });
        }

        AddLabel(capture, "최대 해상도", 22, 236, 310, 24, SectionFont, TextTone);
        outputResolution = AddCombo(capture, 22, 263, 310, 34, "최대 해상도");
        outputResolution.SelectedIndexChanged += delegate {
            var choice = outputResolution.SelectedItem as ResolutionChoice;
            if (updatingVideoChoices || choice == null) return;
            settings.ResolutionHeight = choice.Height;
            SaveSettings();
        };
        AddLabel(capture, "프레임 속도 (FPS)", 361, 236, 300, 24, SectionFont, TextTone);
        outputFps = new NumericUpDown { AccessibleName = "프레임 속도 (FPS)", Bounds = new Rectangle(361, 266, 122, 30),
            Minimum = RecordingQuality.MinimumFps, Maximum = RecordingQuality.MaximumFps, Increment = 1,
            TextAlign = HorizontalAlignment.Center, BackColor = Field, ForeColor = TextTone, Font = UiFont };
        capture.Controls.Add(outputFps);
        resetFps = AddButton(capture, "프리셋값으로", 498, 263, 130, 32,
            delegate { settings.FrameRate = 0; UpdateVideoChoices(); SaveSettings(); });
        outputFps.ValueChanged += delegate {
            if (updatingVideoChoices) return;
            settings.FrameRate = (int)outputFps.Value;
            resetFps.Enabled = true;
            SaveSettings();
        };
        tooltips.SetToolTip(outputResolution, "화면 비율을 유지하며 선택한 해상도 이내로 녹화합니다.");
        tooltips.SetToolTip(outputFps, "30부터 120까지 원하는 FPS를 입력하세요.");

        AddLabel(capture, "소리", 22, 312, 380, 24, SectionFont, TextTone);
        systemSound = AddCheck(capture, "PC 소리 (앱 · 게임)", 22, 341, 232, settings.SystemSound);
        microphone = AddCheck(capture, "마이크", 253, 341, 150, settings.Microphone);
        AddRule(capture, 22, 378, 656);
        hideOnRecord = AddCheck(capture, "녹화 시작 시 창 숨기기", 22, 391, 230, settings.HideOnRecord);
        hardware = AddCheck(capture, "GPU 인코딩 우선", 253, 391, 172, settings.Hardware);
        tooltips.SetToolTip(systemSound, "Windows의 기본 재생 장치로 재생되는 소리를 녹음합니다.");
        tooltips.SetToolTip(microphone, "Windows 기본 마이크를 PC 소리와 함께 녹음할 수 있습니다.");
        tooltips.SetToolTip(hideOnRecord, "녹화 중에는 창을 숨기고, 저장이 끝나면 다시 표시합니다.");
        tooltips.SetToolTip(hardware, "Windows가 지원하는 GPU 인코더를 우선 허용합니다.");
        systemSound.CheckedChanged += delegate { settings.SystemSound = systemSound.Checked; SaveSettings(); };
        microphone.CheckedChanged += delegate { settings.Microphone = microphone.Checked; SaveSettings(); };
        hideOnRecord.CheckedChanged += delegate { settings.HideOnRecord = hideOnRecord.Checked; SaveSettings(); };
        hardware.CheckedChanged += delegate { settings.Hardware = hardware.Checked; SaveSettings(); };

        var storage = AddCard(24, 545, 700, 92);
        AddLabel(storage, "저장 폴더", 22, 10, 320, 24, SectionFont, TextTone);
        folder = new TextBox { Location = new Point(22, 40), Size = new Size(398, 32), Text = settings.Folder,
            ReadOnly = true, AccessibleName = "저장 폴더 경로", BackColor = Field, ForeColor = TextTone,
            Font = UiFont, BorderStyle = BorderStyle.FixedSingle, AutoSize = false };
        storage.Controls.Add(folder);
        changeFolder = AddButton(storage, "폴더 변경", 432, 38, 116, 35, ChangeFolder);
        openFolder = AddButton(storage, "폴더 열기", 560, 38, 118, 35, OpenFolder);

        record = AddButton(this, "●  녹화 시작", 24, 649, 263, 46, ToggleRecording);
        record.Font = RecordFont;
        play = AddButton(this, "최근 영상 재생", 300, 649, 152, 46, PlayLast);
        detail = AddLabel(capture, "", 429, 379, 249, 41, SmallFont, Muted);
        detail.TextAlign = ContentAlignment.MiddleRight;
        detail.AutoEllipsis = true;
        result = AddLabel(this, "", 24, 698, 700, 22, SmallFont, Muted);
        result.AutoEllipsis = true;
        AcceptButton = record;
    }

    private void FitToDisplay()
    {
        float ratio = 1F;
        try { ratio = GetDpiForSystem() / 96F; }
        catch (EntryPointNotFoundException) { }
        Rectangle available = Screen.PrimaryScreen.WorkingArea;
        ratio = Math.Max(0.75F, Math.Min(ratio, Math.Min((available.Width - 42F) / LayoutWidth, (available.Height - 52F) / LayoutHeight)));
        if (Math.Abs(ratio - 1F) < 0.01F) return;
        foreach (Control child in Controls) ScaleControl(child, ratio);
        Font = ScaleFont(Font, ratio);
        ClientSize = new Size((int)Math.Round(LayoutWidth * ratio), (int)Math.Round(LayoutHeight * ratio));
    }

    private void ScaleControl(Control control, float ratio)
    {
        Rectangle bounds = control.Bounds;
        foreach (Control child in control.Controls) ScaleControl(child, ratio);
        control.Font = ScaleFont(control.Font, ratio);
        var combo = control as ComboBox;
        if (combo != null) combo.ItemHeight = (int)Math.Round(28 * ratio);
        control.Bounds = new Rectangle((int)Math.Round(bounds.X * ratio), (int)Math.Round(bounds.Y * ratio),
            (int)Math.Round(bounds.Width * ratio), Math.Max(1, (int)Math.Round(bounds.Height * ratio)));
    }

    private Font ScaleFont(Font font, float ratio)
    {
        Font scaled;
        if (!scaledFonts.TryGetValue(font, out scaled))
        {
            scaled = new Font(font.FontFamily, font.Size * ratio, font.Style, GraphicsUnit.Pixel);
            scaledFonts.Add(font, scaled);
        }
        return scaled;
    }

    private void InitializeShortcut()
    {
        Shortcut preferred = Array.Find(Shortcuts, entry => entry.Id == settings.Shortcut) ?? Shortcuts[0];
        if (!RegisterShortcut(preferred))
        {
            foreach (Shortcut candidate in Shortcuts)
            {
                if (candidate != preferred && RegisterShortcut(candidate)) break;
            }
            SetResult("기존 단축키가 사용 중입니다. 현재 적용된 단축키를 확인하세요.", Attention);
        }
        shortcut.SelectedItem = activeShortcut;
        settingsReady = true;
        UpdateShortcutHint();
    }

    private bool RegisterShortcut(Shortcut candidate)
    {
        if (candidate == activeShortcut) return true;
        int replacement = hotkeyId == 100 ? 101 : 100;
        if (candidate.Key != Keys.None && !RegisterHotKey(Handle, replacement, candidate.Modifiers | NoRepeat, (uint)candidate.Key)) return false;
        if (hotkeyId != 0) UnregisterHotKey(Handle, hotkeyId);
        hotkeyId = candidate.Key == Keys.None ? 0 : replacement;
        activeShortcut = candidate;
        return true;
    }

    private void ChangeShortcut()
    {
        if (!settingsReady || restoringShortcut || shortcut.SelectedItem == null) return;
        var choice = (Shortcut)shortcut.SelectedItem;
        if (!RegisterShortcut(choice))
        {
            restoringShortcut = true;
            shortcut.SelectedItem = activeShortcut;
            restoringShortcut = false;
            SetResult(choice + " 키가 사용 중입니다. 다른 단축키를 선택하세요.", Attention);
            return;
        }
        settings.Shortcut = choice.Id;
        UpdateShortcutHint();
        SetResult("단축키 설정을 적용했습니다.", Muted);
        SaveSettings();
    }

    private void UpdateShortcutHint()
    {
        keyHint.Text = hotkeyId == 0 ? "창 또는 트레이에서 녹화" : "같은 키로 시작 · 종료";
        tooltips.SetToolTip(record, hotkeyId == 0 ? "" : activeShortcut + " · 시작 및 종료");
    }

    private void DisplayChanged(object sender, EventArgs args)
    {
        if (IsDisposed || !IsHandleCreated) return;
        try { BeginInvoke(new Action(RefreshMonitors)); }
        catch (InvalidOperationException) { }
    }

    private void RefreshMonitors()
    {
        if (recording != null) return;
        rebuildingMonitors = true;
        monitor.BeginUpdate();
        monitor.Items.Clear();
        monitor.Items.Add(new MonitorChoice("auto", "활성 창 모니터 (자동)", null));
        int selected = 0;
        foreach (Screen screen in Screen.AllScreens)
        {
            string name = "모니터 " + monitor.Items.Count + (screen.Primary ? " (주 화면)" : "") +
                "   " + screen.Bounds.Width + " × " + screen.Bounds.Height;
            if (settings.Monitor == screen.DeviceName) selected = monitor.Items.Count;
            monitor.Items.Add(new MonitorChoice(screen.DeviceName, name, screen));
        }
        if (settings.Monitor == WindowMode) selected = monitor.Items.Count;
        monitor.Items.Add(new MonitorChoice(WindowMode, "특정 창", null));
        if (settings.Monitor == RegionMode) selected = monitor.Items.Count;
        monitor.Items.Add(new MonitorChoice(RegionMode, "화면 영역", null));
        monitor.SelectedIndex = selected;
        monitor.EndUpdate();
        rebuildingMonitors = false;
        UpdateTargetInfo();
    }

    private void UpdateTargetInfo()
    {
        var choice = monitor.SelectedItem as MonitorChoice;
        string mode = choice == null ? "auto" : choice.Id;
        chooseTarget.Visible = mode == WindowMode || mode == RegionMode;
        if (mode == WindowMode)
        {
            chooseTarget.Text = "창 선택";
            targetInfo.Text = selectedWindow != null && selectedWindow.Exists ? selectedWindow.Title : "녹화할 창을 선택하세요.";
        }
        else if (mode == RegionMode)
        {
            chooseTarget.Text = "영역 지정";
            targetInfo.Text = selectedRegion.IsEmpty ? "녹화할 영역을 지정하세요." :
                selectedRegion.Width + " × " + selectedRegion.Height + " 픽셀 선택됨";
        }
        else targetInfo.Text = "";
        tooltips.SetToolTip(targetInfo, targetInfo.Text);
    }

    private void ChooseTarget()
    {
        var choice = monitor.SelectedItem as MonitorChoice;
        if (recording != null || pickingTarget || choice == null) return;
        pickingTarget = true;
        try
        {
            if (choice.Id == WindowMode)
            {
                using (var picker = new WindowPicker(selectedWindow))
                    if (picker.ShowDialog(this) == DialogResult.OK) selectedWindow = picker.Selection;
            }
            else if (choice.Id == RegionMode)
            {
                Hide();
                try
                {
                    using (var picker = new RegionPicker())
                    {
                        if (picker.ShowDialog() == DialogResult.OK)
                        {
                            regionDevice = picker.Device;
                            selectedRegion = picker.RegionBounds;
                        }
                    }
                }
                finally { RestoreWindow(); }
            }
        }
        finally
        {
            pickingTarget = false;
            UpdateTargetInfo();
        }
    }

    private CaptureTarget GetCaptureTarget()
    {
        var choice = monitor.SelectedItem as MonitorChoice;
        if (choice != null && choice.Id == WindowMode) return CaptureTarget.ForWindow(selectedWindow);
        if (choice != null && choice.Id == RegionMode)
        {
            Screen screen = Array.Find(Screen.AllScreens, display => display.DeviceName == regionDevice);
            if (screen == null || selectedRegion.IsEmpty)
                throw new InvalidOperationException("영역 지정 버튼을 눌러 녹화할 범위를 선택하세요.");
            return CaptureTarget.ForRegion(screen, selectedRegion);
        }
        if (choice != null && choice.Screen != null) return CaptureTarget.ForMonitor(choice.Screen);
        IntPtr foreground = GetForegroundWindow();
        return CaptureTarget.ForMonitor(foreground == IntPtr.Zero ? Screen.FromPoint(Cursor.Position) : Screen.FromHandle(foreground));
    }

    private void UpdateQuality()
    {
        for (int i = 0; i < quality.Length; i++)
        {
            Button button = quality[i];
            bool selected = i == settings.Quality;
            button.ForeColor = selected ? Accent : TextTone;
            button.FlatAppearance.BorderColor = selected ? Accent : Outline;
            button.FlatAppearance.BorderSize = selected ? 2 : 1;
            button.AccessibleDescription = selected ? "선택됨" : "";
        }
    }

    private void UpdateVideoChoices()
    {
        RecordingQuality preset = RecordingQuality.Presets[settings.Quality];
        updatingVideoChoices = true;
        outputResolution.BeginUpdate();
        try
        {
            outputResolution.Items.Clear();
            outputResolution.Items.Add(new ResolutionChoice(0, "프리셋 기본 (" + RecordingQuality.ResolutionLabel(preset.Height) + ")"));
            int selected = 0;
            foreach (int height in RecordingQuality.ResolutionChoices)
            {
                if (height == settings.ResolutionHeight) selected = outputResolution.Items.Count;
                outputResolution.Items.Add(new ResolutionChoice(height, RecordingQuality.ResolutionLabel(height)));
            }
            outputResolution.SelectedIndex = selected;
            outputFps.Value = settings.FrameRate == 0 ? preset.Fps : settings.FrameRate;
            resetFps.Enabled = settings.FrameRate != 0;
        }
        finally
        {
            outputResolution.EndUpdate();
            updatingVideoChoices = false;
        }
    }

    private void ToggleRecording()
    {
        if (pickingTarget) return;
        if (recording != null)
        {
            recording.RequestStop();
            RefreshControls();
            return;
        }
        if (!ExpiryGuard.AllowNewRecording()) return;

        try
        {
            CaptureTarget target = GetCaptureTarget();
            string directory = Path.GetFullPath(settings.Folder);
            int fps = (int)outputFps.Value;
            recording = new RecordingSession(target, RecordingQuality.Presets[settings.Quality], directory,
                settings.SystemSound, settings.Microphone, settings.Hardware, settings.ResolutionHeight, fps);
            SetResult("", Muted);
            if (settings.HideOnRecord && Visible) Hide();
            RefreshControls();
        }
        catch (Exception error) { ReportIssue("녹화를 시작할 수 없습니다. " + error.Message); }
    }

    private void RefreshRecording()
    {
        RecordingSession current = recording;
        if (current == null) return;
        bool finished = current.Done;
        string warning = current.AudioWarning;
        if (string.IsNullOrWhiteSpace(warning)) warning = current.Notice;
        elapsed.Text = DisplayTime(current.Elapsed);
        if (!finished)
        {
            state.Text = current.Stopping ? "●  저장 중" : current.Started ? "●  녹화 중" : "●  시작 중";
            detail.Text = current.Status ?? "";
            if (!string.IsNullOrWhiteSpace(warning)) SetResult(warning, Attention);
            return;
        }

        recording = null;
        current.Dispose();
        detail.Text = current.OutputPath == null ? "" : current.VideoDescription;
        string saved = null;
        if (current.OutputPath != null)
        {
            settings.LastFile = current.OutputPath;
            saved = "저장 완료  ·  " + Path.GetFileName(current.OutputPath);
        }
        RefreshControls();
        RefreshMonitors();

        if (current.Failure != null)
        {
            warning = Describe(current.Failure);
            if (current.RemainingFile != null) warning += "  임시 파일: " + Path.GetFileName(current.RemainingFile);
        }
        if (!string.IsNullOrWhiteSpace(warning))
            SetResult(saved == null ? warning : saved + "  ·  " + warning, Attention);
        else SetResult(saved ?? "녹화 준비를 취소했습니다.", Muted);

        if (saved != null)
        {
            state.Text = "●  저장 완료";
            SaveSettings(saved);
        }
        else if (current.Failure != null)
        {
            state.Text = "●  녹화 실패";
            state.ForeColor = Danger;
        }
        if (closePending) Close();
        else if (!Visible || WindowState == FormWindowState.Minimized) RestoreWindow();
    }

    private void RefreshControls()
    {
        bool busy = recording != null;
        bool saving = busy && recording.Stopping;
        monitor.Enabled = shortcut.Enabled = changeFolder.Enabled = systemSound.Enabled = microphone.Enabled = hideOnRecord.Enabled = hardware.Enabled = !busy;
        chooseTarget.Enabled = !busy;
        outputResolution.Enabled = outputFps.Enabled = !busy;
        resetFps.Enabled = !busy && settings.FrameRate != 0;
        foreach (Button button in quality) button.Enabled = !busy;
        record.Enabled = !saving;
        record.Text = saving ? "저장 중…" : busy ? "■  녹화 종료" : "●  녹화 시작";
        record.BackColor = busy ? Danger : Accent;
        record.ForeColor = Ink;
        record.FlatAppearance.BorderColor = record.BackColor;
        record.FlatAppearance.MouseOverBackColor = busy ? Color.FromArgb(255, 146, 153) : Color.FromArgb(132, 243, 197);
        state.Text = saving ? "●  저장 중" : busy ? "●  시작 중" : "●  대기 중";
        state.ForeColor = busy ? Danger : Accent;
        tray.Icon = busy ? liveIcon : idleIcon;
        tray.Text = busy ? WindowTitle + " · 녹화 중" : WindowTitle;
        trayRecord.Enabled = !saving;
        trayRecord.Text = saving ? "저장 중…" : busy ? "녹화 종료" : "녹화 시작";
        if (hotkeyId != 0) trayRecord.ShortcutKeyDisplayString = activeShortcut.Text;
        else trayRecord.ShortcutKeyDisplayString = "";
        play.Enabled = trayPlay.Enabled = !busy && File.Exists(settings.LastFile);
        openFolder.Enabled = !busy;
    }

    private void SetResult(string message, Color color)
    {
        result.Text = message;
        result.ForeColor = color;
        tooltips.SetToolTip(result, message);
    }

    private void ReportIssue(string message, string context = null)
    {
        if (string.IsNullOrWhiteSpace(message)) return;
        SetResult(context == null ? message : context + "  ·  " + message, Attention);
        if (!Visible && tray.Visible) tray.ShowBalloonTip(4200, WindowTitle, message, ToolTipIcon.Warning);
    }

    private static string Describe(Exception error)
    {
        if (error is DllNotFoundException || error is EntryPointNotFoundException)
            return "Windows 미디어 구성 요소가 필요합니다. Windows N 에디션은 Media Feature Pack을 설치하세요.";
        return error.InnerException == null ? error.Message : error.Message + " " + error.InnerException.Message;
    }

    private static string DisplayTime(TimeSpan time)
    {
        return ((int)time.TotalHours).ToString("00") + ":" + time.Minutes.ToString("00") + ":" + time.Seconds.ToString("00");
    }

    private void ChangeFolder()
    {
        using (var dialog = new FolderBrowserDialog { Description = "녹화된 MP4를 저장할 폴더를 선택하세요.",
            SelectedPath = Directory.Exists(settings.Folder) ? settings.Folder : Environment.GetFolderPath(Environment.SpecialFolder.MyVideos),
            ShowNewFolderButton = true })
        {
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            settings.Folder = dialog.SelectedPath;
            folder.Text = settings.Folder;
            SaveSettings();
        }
    }

    private void OpenFolder()
    {
        if (recording != null) return;
        try
        {
            Directory.CreateDirectory(settings.Folder);
            Process.Start(new ProcessStartInfo(settings.Folder) { UseShellExecute = true });
        }
        catch (Exception error) { ReportIssue("폴더를 열 수 없습니다. " + error.Message); }
    }

    private void PlayLast()
    {
        if (recording != null || !File.Exists(settings.LastFile)) return;
        try { Process.Start(new ProcessStartInfo(settings.LastFile) { UseShellExecute = true }); }
        catch (Win32Exception error) { ReportIssue("동영상을 열 수 없습니다. " + error.Message); }
    }

    private void SaveSettings(string context = null)
    {
        try { settings.Save(settingsPath); }
        catch (IOException error) { ReportIssue("설정을 저장할 수 없습니다. " + error.Message, context); }
        catch (UnauthorizedAccessException error) { ReportIssue("설정을 저장할 수 없습니다. " + error.Message, context); }
    }

    private void RestoreWindow()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }

    protected override void WndProc(ref Message message)
    {
        if (message.Msg == HotkeyMessage && hotkeyId != 0 && message.WParam.ToInt32() == hotkeyId)
        {
            ToggleRecording();
            return;
        }
        if (message.Msg == ShowMessage)
        {
            if (!pickingTarget) RestoreWindow();
            return;
        }
        base.WndProc(ref message);
    }

    protected override void OnFormClosing(FormClosingEventArgs args)
    {
        if (recording != null)
        {
            closePending = true;
            recording.RequestStop();
            if (args.CloseReason != CloseReason.WindowsShutDown) args.Cancel = true;
            RefreshControls();
        }
        base.OnFormClosing(args);
    }

    protected override void OnFormClosed(FormClosedEventArgs args)
    {
        timer.Stop();
        timer.Dispose();
        if (hotkeyId != 0) UnregisterHotKey(Handle, hotkeyId);
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged -= DisplayChanged;
        tray.Visible = false;
        tray.ContextMenuStrip.Dispose();
        tray.Dispose();
        tooltips.Dispose();
        Icon = null;
        idleIcon.Dispose();
        liveIcon.Dispose();
        base.OnFormClosed(args);
    }

    private Panel AddCard(int x, int y, int width, int height)
    {
        var panel = new Panel { Location = new Point(x, y), Size = new Size(width, height), BackColor = Card };
        Controls.Add(panel);
        return panel;
    }

    private static void AddRule(Control parent, int x, int y, int width)
    {
        parent.Controls.Add(new Panel { Location = new Point(x, y), Size = new Size(width, 1), BackColor = Outline, Enabled = false });
    }

    private static Label AddLabel(Control parent, string content, int x, int y, int width, int height, Font font, Color color)
    {
        var label = new Label { Text = content, Bounds = new Rectangle(x, y, width, height), ForeColor = color,
            Font = font, TextAlign = ContentAlignment.MiddleLeft, UseMnemonic = false };
        parent.Controls.Add(label);
        return label;
    }

    private static Button AddButton(Control parent, string content, int x, int y, int width, int height, Action action)
    {
        var button = new Button { Text = content, Bounds = new Rectangle(x, y, width, height), BackColor = Field,
            ForeColor = TextTone, FlatStyle = FlatStyle.Flat, Font = SectionFont, UseVisualStyleBackColor = false };
        button.FlatAppearance.BorderColor = Outline;
        button.FlatAppearance.MouseOverBackColor = Outline;
        button.Click += delegate { action(); };
        parent.Controls.Add(button);
        return button;
    }

    private static CheckBox AddCheck(Control parent, string content, int x, int y, int width, bool value)
    {
        var check = new CheckBox { Text = content, Bounds = new Rectangle(x, y, width, 26),
            Checked = value, ForeColor = TextTone, UseVisualStyleBackColor = true };
        parent.Controls.Add(check);
        return check;
    }

    private static ComboBox AddCombo(Control parent, int x, int y, int width, int height, string accessibleName)
    {
        var combo = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, FlatStyle = FlatStyle.Flat,
            Bounds = new Rectangle(x, y, width, height), BackColor = Field, ForeColor = TextTone,
            DrawMode = DrawMode.OwnerDrawFixed, ItemHeight = 28, AccessibleName = accessibleName };
        combo.DrawItem += delegate(object sender, DrawItemEventArgs args) {
            bool highlighted = (args.State & DrawItemState.Selected) != 0 && (args.State & DrawItemState.ComboBoxEdit) == 0;
            using (var fill = new SolidBrush(highlighted ? Outline : Field)) args.Graphics.FillRectangle(fill, args.Bounds);
            if (args.Index < 0) return;
            Rectangle bounds = Rectangle.Inflate(args.Bounds, -8, 0);
            TextRenderer.DrawText(args.Graphics, combo.Items[args.Index].ToString(), combo.Font, bounds,
                combo.Enabled ? TextTone : Muted, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
            args.DrawFocusRectangle();
        };
        parent.Controls.Add(combo);
        return combo;
    }

    internal static void DrawLogo(Graphics g, Rectangle area, Color color)
    {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        int size = Math.Min(area.Width, area.Height);
        float unit = size / 50F;
        using (var pen = new Pen(color, Math.Max(1, 2.8F * unit)))
        using (var dot = new SolidBrush(color))
        using (var background = new SolidBrush(Card))
        using (var border = new GraphicsPath())
        {
            float rounding = 12 * unit;
            float leading = 2 * unit;
            float trailing = size - leading - rounding;
            border.AddArc(leading, leading, rounding, rounding, 180, 90);
            border.AddArc(trailing, leading, rounding, rounding, 270, 90);
            border.AddArc(trailing, trailing, rounding, rounding, 0, 90);
            border.AddArc(leading, trailing, rounding, rounding, 90, 90);
            border.CloseFigure();
            g.FillPath(background, border);
            g.DrawPath(pen, border);
            g.FillEllipse(dot, 17 * unit, 17 * unit, 16 * unit, 16 * unit);
        }
    }

    private static Icon MakeIcon(Color color)
    {
        using (var bitmap = new Bitmap(32, 32))
        using (Graphics g = Graphics.FromImage(bitmap))
        {
            DrawLogo(g, new Rectangle(0, 0, 32, 32), color);
            IntPtr handle = bitmap.GetHicon();
            try { return (Icon)Icon.FromHandle(handle).Clone(); }
            finally { DestroyIcon(handle); }
        }
    }

    private sealed class Shortcut
    {
        public readonly string Id, Text;
        public readonly uint Modifiers;
        public readonly Keys Key;
        public Shortcut(string id, string text, uint modifiers, Keys key) { Id = id; Text = text; Modifiers = modifiers; Key = key; }
        public override string ToString() { return Text; }
    }

    private sealed class MonitorChoice
    {
        public readonly string Id, Title;
        public readonly Screen Screen;
        public MonitorChoice(string id, string title, Screen screen) { Id = id; Title = title; Screen = screen; }
        public override string ToString() { return Title; }
    }

    private sealed class ResolutionChoice
    {
        public readonly int Height;
        private readonly string title;
        public ResolutionChoice(int height, string title) { Height = height; this.title = title; }
        public override string ToString() { return title; }
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);

    [DllImport("user32.dll")]
    private static extern bool UnregisterHotKey(IntPtr window, int id);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern bool DestroyIcon(IntPtr icon);

    [DllImport("user32.dll")]
    private static extern uint GetDpiForSystem();
}
