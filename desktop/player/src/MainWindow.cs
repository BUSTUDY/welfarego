// SPDX-License-Identifier: GPL-2.0-or-later
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Forms.Integration;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Microsoft.Win32;
using WinForms = System.Windows.Forms;

namespace Welfarego.Player
{
    internal sealed class MainWindow : Window
    {
        private static readonly HashSet<string> MediaExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".mp4", ".mkv", ".avi", ".wmv", ".mov", ".ts", ".m2ts", ".flv", ".webm",
            ".m4v", ".mpg", ".mpeg", ".3gp", ".ogv", ".mp3", ".flac", ".m4a", ".wav",
            ".ogg", ".aac", ".opus", ".wma"
        };

        private static readonly HashSet<string> SubExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".smi", ".srt", ".ass", ".ssa", ".vtt"
        };

        private readonly string tempSubDir = Path.Combine(Path.GetTempPath(), "WelfaregoPlayer_" + Process.GetCurrentProcess().Id);
        private readonly MpvController mpv = new MpvController();
        private readonly DispatcherTimer uiTimer = new DispatcherTimer();
        private readonly List<string> playlist = new List<string>();
        private int currentIndex = -1;
        private bool isDraggingSeek;
        private bool isFullscreen;
        private WindowState prevWindowState;
        private WindowStyle prevWindowStyle;
        private ResizeMode prevResizeMode;
        private int repeatMode; // 0: off, 1: all, 2: one
        private double abPointA = -1;
        private double abPointB = -1;
        private double pendingResumeSec;
        private string currentMediaPath;
        private bool handledEndOfFile;

        private readonly WindowsFormsHost videoHost;
        private readonly WinForms.Panel videoPanel;
        private readonly Border topBar;
        private readonly Border bottomBar;
        private readonly Border playlistPanel;
        private readonly ColumnDefinition playlistCol;
        private readonly Border emptyOverlay;
        private readonly TextBlock txtNowPlaying;
        private readonly TextBlock txtTime;
        private readonly Slider seekSlider;
        private readonly Button btnPlayPause;
        private readonly ComboBox cmbSpeed;
        private readonly Slider volSlider;
        private readonly TextBlock txtVol;
        private readonly Button btnAbLoop;
        private readonly Button btnRepeat;
        private readonly Button btnTopmost;
        private readonly ListBox listPlaylist;

        public MainWindow(string[] initialFiles)
        {
            Title = "Welfarego PLAYER";
            Width = 1120;
            Height = 700;
            MinWidth = 760;
            MinHeight = 480;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            Background = new SolidColorBrush(Color.FromRgb(11, 17, 32));
            Foreground = Brushes.White;
            AllowDrop = true;

            TryLoadIcon();

            var root = new Grid();
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Top bar
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Video + Playlist
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Bottom controls

            // 1. Top Bar
            topBar = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                BorderBrush = new SolidColorBrush(Color.FromRgb(30, 41, 59)),
                BorderThickness = new Thickness(0, 0, 0, 1),
                Padding = new Thickness(12, 7, 12, 7)
            };
            var topGrid = new Grid();
            topGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            topGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            txtNowPlaying = new TextBlock
            {
                Text = "Welfarego PLAYER · 광고 없는 초경량 무료 동영상 플레이어",
                FontSize = 13.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(Color.FromRgb(226, 232, 240)),
                VerticalAlignment = VerticalAlignment.Center,
                TextTrimming = TextTrimming.CharacterEllipsis
            };

            var topBtns = new StackPanel { Orientation = Orientation.Horizontal };
            topBtns.Children.Add(MakeDarkButton("열기", true, delegate { PickMediaFiles(); }));
            topBtns.Children.Add(MakeDarkButton("자막 열기", false, delegate { PickSubtitleFile(); }));
            topBtns.Children.Add(MakeDarkButton("화면 보정", false, delegate { ShowVideoFilterDialog(); }));
            btnTopmost = MakeDarkButton("항상 위", false, delegate { ToggleAlwaysOnTop(); });
            topBtns.Children.Add(btnTopmost);
            topBtns.Children.Add(MakeDarkButton("재생목록", false, delegate { TogglePlaylist(); }));
            topBtns.Children.Add(MakeDarkButton("단축키·정보", false, delegate { ShowAboutAndShortcuts(); }));

            Grid.SetColumn(txtNowPlaying, 0);
            Grid.SetColumn(topBtns, 1);
            topGrid.Children.Add(txtNowPlaying);
            topGrid.Children.Add(topBtns);
            topBar.Child = topGrid;
            Grid.SetRow(topBar, 0);
            root.Children.Add(topBar);

            // 2. Center Stage (libmpv Video Panel + Collapsible Playlist)
            var centerGrid = new Grid();
            centerGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            playlistCol = new ColumnDefinition { Width = new GridLength(0) };
            centerGrid.ColumnDefinitions.Add(playlistCol);

            var stageHost = new Grid { Background = Brushes.Black };
            videoPanel = new WinForms.Panel
            {
                BackColor = System.Drawing.Color.Black,
                Dock = WinForms.DockStyle.Fill,
                AllowDrop = true
            };
            videoPanel.MouseClick += delegate(object s, WinForms.MouseEventArgs e)
            {
                if (e.Button == WinForms.MouseButtons.Left && currentIndex >= 0)
                {
                    mpv.TogglePause();
                }
            };
            videoPanel.MouseDoubleClick += delegate { Dispatcher.BeginInvoke(new Action(ToggleFullscreen)); };
            videoPanel.MouseWheel += delegate(object s, WinForms.MouseEventArgs e)
            {
                Dispatcher.BeginInvoke(new Action(delegate()
                {
                    AdjustVolume(e.Delta > 0 ? 5 : -5);
                }));
            };
            videoPanel.DragEnter += delegate(object s, WinForms.DragEventArgs e)
            {
                e.Effect = e.Data.GetDataPresent(WinForms.DataFormats.FileDrop)
                    ? WinForms.DragDropEffects.Copy
                    : WinForms.DragDropEffects.None;
            };
            videoPanel.DragDrop += delegate(object s, WinForms.DragEventArgs e)
            {
                var dropped = e.Data.GetData(WinForms.DataFormats.FileDrop) as string[];
                if (dropped != null && dropped.Length > 0)
                {
                    Dispatcher.BeginInvoke(new Action(delegate() { HandleDroppedFiles(dropped); }));
                }
            };
            videoPanel.KeyDown += delegate(object s, WinForms.KeyEventArgs e)
            {
                HandleWinFormsKey(e);
            };

            videoHost = new WindowsFormsHost { Child = videoPanel, Visibility = Visibility.Collapsed };
            stageHost.Children.Add(videoHost);

            emptyOverlay = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(11, 17, 32)),
                Padding = new Thickness(28)
            };
            var emptyStack = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
            emptyStack.Children.Add(new TextBlock
            {
                Text = "Welfarego PLAYER",
                FontSize = 30,
                FontWeight = FontWeights.Bold,
                Foreground = new SolidColorBrush(Color.FromRgb(129, 140, 248)),
                HorizontalAlignment = HorizontalAlignment.Center
            });
            emptyStack.Children.Add(new TextBlock
            {
                Text = "동영상·음악·자막(SMI·SRT·ASS) 파일을 끌어다 놓거나 아래 버튼으로 열어 바로 재생하세요.",
                FontSize = 14,
                Foreground = new SolidColorBrush(Color.FromRgb(148, 163, 184)),
                Margin = new Thickness(0, 8, 0, 22),
                HorizontalAlignment = HorizontalAlignment.Center
            });
            var emptyBtnRow = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center };
            var bigOpen = MakeDarkButton("영상 · 음악 열기 (Ctrl+O)", true, delegate { PickMediaFiles(); });
            bigOpen.Height = 40;
            bigOpen.Padding = new Thickness(18, 8, 18, 8);
            var bigFolder = MakeDarkButton("폴더째 재생목록 열기", false, delegate { PickMediaFolder(); });
            bigFolder.Height = 40;
            bigFolder.Padding = new Thickness(18, 8, 18, 8);
            emptyBtnRow.Children.Add(bigOpen);
            emptyBtnRow.Children.Add(bigFolder);
            emptyStack.Children.Add(emptyBtnRow);
            emptyStack.Children.Add(new TextBlock
            {
                Text = "MP4 · MKV · AVI · WMV · MOV · HEVC · AV1 · FLAC · MP3 · 볼륨 300% 증폭 · 광고 0%",
                FontSize = 12,
                Foreground = new SolidColorBrush(Color.FromRgb(100, 116, 139)),
                Margin = new Thickness(0, 18, 0, 0),
                HorizontalAlignment = HorizontalAlignment.Center
            });
            emptyOverlay.Child = emptyStack;
            stageHost.Children.Add(emptyOverlay);

            Grid.SetColumn(stageHost, 0);
            centerGrid.Children.Add(stageHost);

            // Right Playlist Panel
            playlistPanel = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(17, 24, 39)),
                BorderBrush = new SolidColorBrush(Color.FromRgb(30, 41, 59)),
                BorderThickness = new Thickness(1, 0, 0, 0),
                Padding = new Thickness(10),
                Visibility = Visibility.Collapsed
            };
            var plGrid = new Grid();
            plGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            plGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            plGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

            var plHead = new TextBlock
            {
                Text = "재생목록",
                FontSize = 13,
                FontWeight = FontWeights.Bold,
                Foreground = Brushes.White,
                Margin = new Thickness(2, 0, 0, 8)
            };
            Grid.SetRow(plHead, 0);
            plGrid.Children.Add(plHead);

            listPlaylist = new ListBox
            {
                Background = new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                Foreground = new SolidColorBrush(Color.FromRgb(226, 232, 240)),
                BorderBrush = new SolidColorBrush(Color.FromRgb(51, 65, 85)),
                FontSize = 12
            };
            listPlaylist.MouseDoubleClick += delegate
            {
                if (listPlaylist.SelectedIndex >= 0) PlayIndex(listPlaylist.SelectedIndex);
            };
            Grid.SetRow(listPlaylist, 1);
            plGrid.Children.Add(listPlaylist);

            var plBtns = new WrapPanel { Margin = new Thickness(0, 8, 0, 0) };
            plBtns.Children.Add(MakeDarkButton("추가", false, delegate { PickMediaFiles(); }));
            plBtns.Children.Add(MakeDarkButton("폴더", false, delegate { PickMediaFolder(); }));
            plBtns.Children.Add(MakeDarkButton("비우기", false, delegate { ClearPlaylist(); }));
            btnRepeat = MakeDarkButton("반복: 끔", false, delegate { CycleRepeatMode(); });
            plBtns.Children.Add(btnRepeat);
            Grid.SetRow(plBtns, 2);
            plGrid.Children.Add(plBtns);

            playlistPanel.Child = plGrid;
            Grid.SetColumn(playlistPanel, 1);
            centerGrid.Children.Add(playlistPanel);

            Grid.SetRow(centerGrid, 1);
            root.Children.Add(centerGrid);

            // 3. Bottom Control Deck
            bottomBar = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                BorderBrush = new SolidColorBrush(Color.FromRgb(30, 41, 59)),
                BorderThickness = new Thickness(0, 1, 0, 0),
                Padding = new Thickness(12, 8, 12, 10)
            };
            var botStack = new StackPanel();

            // Seek row
            var seekGrid = new Grid { Margin = new Thickness(0, 0, 0, 6) };
            seekGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            seekGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            seekSlider = new Slider
            {
                Minimum = 0,
                Maximum = 100,
                Value = 0,
                IsMoveToPointEnabled = true,
                VerticalAlignment = VerticalAlignment.Center
            };
            seekSlider.PreviewMouseDown += delegate { isDraggingSeek = true; };
            seekSlider.PreviewMouseUp += delegate
            {
                isDraggingSeek = false;
                mpv.SeekAbsolute(seekSlider.Value);
            };
            txtTime = new TextBlock
            {
                Text = "00:00 / 00:00",
                FontSize = 12,
                FontFamily = new FontFamily("Consolas"),
                Foreground = new SolidColorBrush(Color.FromRgb(203, 213, 225)),
                Margin = new Thickness(12, 0, 0, 0),
                VerticalAlignment = VerticalAlignment.Center
            };
            Grid.SetColumn(seekSlider, 0);
            Grid.SetColumn(txtTime, 1);
            seekGrid.Children.Add(seekSlider);
            seekGrid.Children.Add(txtTime);
            botStack.Children.Add(seekGrid);

            // Buttons row
            var ctrlGrid = new Grid();
            ctrlGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            ctrlGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var leftCtrls = new WrapPanel { VerticalAlignment = VerticalAlignment.Center };
            leftCtrls.Children.Add(MakeDarkButton("◀ 이전", false, delegate { PlayPrev(); }));
            leftCtrls.Children.Add(MakeDarkButton("-5초", false, delegate { mpv.SeekRelative(-5); }));
            btnPlayPause = MakeDarkButton("▶ 재생", true, delegate
            {
                if (currentIndex < 0) PickMediaFiles();
                else mpv.TogglePause();
            });
            leftCtrls.Children.Add(btnPlayPause);
            leftCtrls.Children.Add(MakeDarkButton("+5초", false, delegate { mpv.SeekRelative(5); }));
            leftCtrls.Children.Add(MakeDarkButton("다음 ▶", false, delegate { PlayNext(); }));
            leftCtrls.Children.Add(MakeDarkButton("■ 정지", false, delegate { StopPlayback(); }));

            cmbSpeed = new ComboBox { Width = 74, Height = 28, Margin = new Thickness(8, 0, 6, 0), FontSize = 12, SelectedIndex = 2 };
            double[] speeds = { 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 3.0, 4.0 };
            for (int i = 0; i < speeds.Length; i++) cmbSpeed.Items.Add(speeds[i].ToString("0.00", CultureInfo.InvariantCulture) + "x");
            cmbSpeed.SelectionChanged += delegate
            {
                if (cmbSpeed.SelectedIndex >= 0 && mpv.IsReady)
                {
                    mpv.SetSpeed(speeds[cmbSpeed.SelectedIndex]);
                }
            };
            leftCtrls.Children.Add(cmbSpeed);

            btnAbLoop = MakeDarkButton("A-B 반복", false, delegate { CycleAbLoop(); });
            leftCtrls.Children.Add(btnAbLoop);
            leftCtrls.Children.Add(MakeDarkButton("90° 회전", false, delegate { mpv.Rotate90(); }));
            leftCtrls.Children.Add(MakeDarkButton("캡처", false, delegate { CaptureScreenshot(); }));
            leftCtrls.Children.Add(MakeDarkButton("자막 -0.1s", false, delegate { mpv.AdjustSubDelay(-0.1); }));
            leftCtrls.Children.Add(MakeDarkButton("자막 +0.1s", false, delegate { mpv.AdjustSubDelay(0.1); }));

            var rightCtrls = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            rightCtrls.Children.Add(MakeDarkButton("음소거", false, delegate { ToggleMute(); }));
            volSlider = new Slider
            {
                Minimum = 0,
                Maximum = 300,
                Value = 100,
                Width = 108,
                IsMoveToPointEnabled = true,
                VerticalAlignment = VerticalAlignment.Center,
                ToolTip = "볼륨 (최대 300% 증폭)"
            };
            volSlider.ValueChanged += delegate
            {
                if (txtVol != null) txtVol.Text = string.Format("{0}%", (int)Math.Round(volSlider.Value));
                if (mpv.IsReady) mpv.SetPropertyDouble("volume", volSlider.Value);
            };
            txtVol = new TextBlock
            {
                Text = "100%",
                Width = 42,
                FontSize = 12,
                Foreground = new SolidColorBrush(Color.FromRgb(165, 180, 252)),
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(6, 0, 8, 0)
            };
            rightCtrls.Children.Add(volSlider);
            rightCtrls.Children.Add(txtVol);
            rightCtrls.Children.Add(MakeDarkButton("전체화면", true, delegate { ToggleFullscreen(); }));

            Grid.SetColumn(leftCtrls, 0);
            Grid.SetColumn(rightCtrls, 1);
            ctrlGrid.Children.Add(leftCtrls);
            ctrlGrid.Children.Add(rightCtrls);
            botStack.Children.Add(ctrlGrid);

            bottomBar.Child = botStack;
            Grid.SetRow(bottomBar, 2);
            root.Children.Add(bottomBar);

            Content = root;

            PreviewKeyDown += OnWpfKeyDown;
            DragOver += delegate(object s, DragEventArgs e)
            {
                e.Effects = e.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None;
                e.Handled = true;
            };
            Drop += delegate(object s, DragEventArgs e)
            {
                var dropped = e.Data.GetData(DataFormats.FileDrop) as string[];
                if (dropped != null && dropped.Length > 0) HandleDroppedFiles(dropped);
            };

            Loaded += delegate
            {
                InitEngine(initialFiles);
            };
            Closing += delegate
            {
                SaveCurrentPosition();
                uiTimer.Stop();
                mpv.Dispose();
                CleanupTemp();
            };
        }

        private void TryLoadIcon()
        {
            try
            {
                string ico = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "welfarego-player.ico");
                if (File.Exists(ico)) Icon = BitmapFrame.Create(new Uri(ico, UriKind.Absolute));
            }
            catch { }
        }

        private static Button MakeDarkButton(string text, bool accent, RoutedEventHandler onClick)
        {
            var btn = new Button
            {
                Content = text,
                Height = 28,
                Padding = new Thickness(10, 3, 10, 3),
                Margin = new Thickness(0, 0, 5, 0),
                FontSize = 12,
                FontWeight = accent ? FontWeights.Bold : FontWeights.SemiBold,
                Background = accent
                    ? new SolidColorBrush(Color.FromRgb(79, 70, 229))
                    : new SolidColorBrush(Color.FromRgb(30, 41, 59)),
                Foreground = Brushes.White,
                BorderBrush = accent
                    ? new SolidColorBrush(Color.FromRgb(99, 102, 241))
                    : new SolidColorBrush(Color.FromRgb(51, 65, 85)),
                BorderThickness = new Thickness(1),
                Cursor = Cursors.Hand
            };
            btn.Click += onClick;
            return btn;
        }

        private void InitEngine(string[] initialFiles)
        {
            try
            {
                videoHost.Visibility = Visibility.Visible;
                mpv.Initialize(videoPanel.Handle, false);
                mpv.SetPropertyDouble("volume", 100);
                videoHost.Visibility = Visibility.Collapsed;

                uiTimer.Interval = TimeSpan.FromMilliseconds(250);
                uiTimer.Tick += OnUiTick;
                uiTimer.Start();

                if (initialFiles != null && initialFiles.Length > 0)
                {
                    HandleDroppedFiles(initialFiles);
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show(this,
                    "미디어 재생 엔진(libmpv-2.dll) 초기화 오류:\n" + ex.Message,
                    "Welfarego PLAYER", MessageBoxButton.OK, MessageBoxImage.Error);
            }
        }

        private void OnUiTick(object sender, EventArgs e)
        {
            if (!mpv.IsReady || currentIndex < 0) return;

            double pos = mpv.GetPropertyDouble("time-pos", 0);
            double dur = mpv.GetPropertyDouble("duration", 0);
            bool paused = mpv.GetPropertyFlag("pause", false);
            bool eof = mpv.GetPropertyFlag("eof-reached", false);

            if (pendingResumeSec > 5 && dur > 20)
            {
                double target = pendingResumeSec;
                pendingResumeSec = 0;
                if (target < dur * 0.96)
                {
                    mpv.SeekAbsolute(target);
                    mpv.ShowOsd("이전 위치에서 이어보기: " + FormatTime(target));
                }
            }

            if (dur > 0 && !isDraggingSeek)
            {
                seekSlider.Maximum = dur;
                seekSlider.Value = Math.Max(0, Math.Min(dur, pos));
            }
            txtTime.Text = FormatTime(pos) + " / " + FormatTime(dur);
            btnPlayPause.Content = paused ? "▶ 재생" : "❚❚ 일시정지";

            if (eof && !handledEndOfFile)
            {
                handledEndOfFile = true;
                ResumeStore.SavePosition(currentMediaPath, dur, dur);
                if (repeatMode == 2)
                {
                    PlayIndex(currentIndex);
                }
                else if (currentIndex + 1 < playlist.Count)
                {
                    PlayIndex(currentIndex + 1);
                }
                else if (repeatMode == 1 && playlist.Count > 0)
                {
                    PlayIndex(0);
                }
            }
            else if (!eof)
            {
                handledEndOfFile = false;
            }
        }

        private static string FormatTime(double sec)
        {
            if (double.IsNaN(sec) || sec < 0) sec = 0;
            TimeSpan ts = TimeSpan.FromSeconds(sec);
            if (ts.TotalHours >= 1)
            {
                return string.Format(CultureInfo.InvariantCulture, "{0}:{1:00}:{2:00}", (int)ts.TotalHours, ts.Minutes, ts.Seconds);
            }
            return string.Format(CultureInfo.InvariantCulture, "{0:00}:{1:00}", ts.Minutes, ts.Seconds);
        }

        private void HandleDroppedFiles(string[] paths)
        {
            var mediaToAdd = new List<string>();
            string subFile = null;

            for (int i = 0; i < paths.Length; i++)
            {
                string p = paths[i];
                if (Directory.Exists(p))
                {
                    string[] files = Directory.GetFiles(p);
                    Array.Sort(files, StringComparer.OrdinalIgnoreCase);
                    for (int j = 0; j < files.Length; j++)
                    {
                        if (MediaExtensions.Contains(Path.GetExtension(files[j]) ?? ""))
                        {
                            mediaToAdd.Add(files[j]);
                        }
                    }
                }
                else if (File.Exists(p))
                {
                    string ext = Path.GetExtension(p) ?? "";
                    if (SubExtensions.Contains(ext)) subFile = p;
                    else mediaToAdd.Add(p);
                }
            }

            if (mediaToAdd.Count > 0)
            {
                int firstNewIdx = playlist.Count;
                for (int i = 0; i < mediaToAdd.Count; i++)
                {
                    playlist.Add(mediaToAdd[i]);
                    listPlaylist.Items.Add(Path.GetFileName(mediaToAdd[i]));
                }
                PlayIndex(firstNewIdx);
            }

            if (subFile != null && currentIndex >= 0)
            {
                LoadSubtitleFile(subFile);
            }
        }

        private void PlayIndex(int idx)
        {
            if (idx < 0 || idx >= playlist.Count || !mpv.IsReady) return;
            SaveCurrentPosition();
            ClearAbLoop(false);

            currentIndex = idx;
            currentMediaPath = playlist[idx];
            listPlaylist.SelectedIndex = idx;
            handledEndOfFile = false;

            emptyOverlay.Visibility = Visibility.Collapsed;
            videoHost.Visibility = Visibility.Visible;

            pendingResumeSec = ResumeStore.GetPosition(currentMediaPath);
            mpv.LoadFile(currentMediaPath);

            string matchedSub = SubtitleHelper.FindMatchingSubtitle(currentMediaPath);
            if (!string.IsNullOrEmpty(matchedSub))
            {
                string prepared = SubtitleHelper.PrepareSubtitleForMpv(matchedSub, tempSubDir);
                if (!string.IsNullOrEmpty(prepared)) mpv.AddSubtitle(prepared);
            }

            string name = Path.GetFileName(currentMediaPath);
            Title = name + " — Welfarego PLAYER";
            txtNowPlaying.Text = name;
        }

        private void LoadSubtitleFile(string path)
        {
            string prepared = SubtitleHelper.PrepareSubtitleForMpv(path, tempSubDir);
            if (!string.IsNullOrEmpty(prepared))
            {
                mpv.AddSubtitle(prepared);
            }
        }

        private void SaveCurrentPosition()
        {
            if (!mpv.IsReady || string.IsNullOrEmpty(currentMediaPath)) return;
            double pos = mpv.GetPropertyDouble("time-pos", 0);
            double dur = mpv.GetPropertyDouble("duration", 0);
            ResumeStore.SavePosition(currentMediaPath, pos, dur);
        }

        private void StopPlayback()
        {
            SaveCurrentPosition();
            mpv.Stop();
            currentIndex = -1;
            currentMediaPath = null;
            videoHost.Visibility = Visibility.Collapsed;
            emptyOverlay.Visibility = Visibility.Visible;
            txtNowPlaying.Text = "Welfarego PLAYER · 광고 없는 초경량 무료 동영상 플레이어";
            Title = "Welfarego PLAYER";
            txtTime.Text = "00:00 / 00:00";
            seekSlider.Value = 0;
            btnPlayPause.Content = "▶ 재생";
        }

        private void PlayPrev()
        {
            if (playlist.Count == 0) return;
            int idx = currentIndex > 0 ? currentIndex - 1 : playlist.Count - 1;
            PlayIndex(idx);
        }

        private void PlayNext()
        {
            if (playlist.Count == 0) return;
            int idx = (currentIndex + 1) % playlist.Count;
            PlayIndex(idx);
        }

        private void ClearPlaylist()
        {
            StopPlayback();
            playlist.Clear();
            listPlaylist.Items.Clear();
        }

        private void CycleRepeatMode()
        {
            repeatMode = (repeatMode + 1) % 3;
            string[] labels = { "반복: 끔", "반복: 전체", "반복: 1곡" };
            btnRepeat.Content = labels[repeatMode];
            mpv.ShowOsd(labels[repeatMode]);
        }

        private void CycleAbLoop()
        {
            if (currentIndex < 0) return;
            if (abPointA < 0)
            {
                abPointA = mpv.GetPropertyDouble("time-pos", 0);
                mpv.SetPropertyDouble("ab-loop-a", abPointA);
                btnAbLoop.Content = "A 설정됨 (B 클릭)";
                mpv.ShowOsd("구간 반복 A 지정: " + FormatTime(abPointA));
            }
            else if (abPointB < 0)
            {
                abPointB = mpv.GetPropertyDouble("time-pos", 0);
                if (abPointB <= abPointA + 0.3) abPointB = abPointA + 2.0;
                mpv.SetPropertyDouble("ab-loop-b", abPointB);
                btnAbLoop.Content = "A-B 해제";
                mpv.ShowOsd(string.Format("구간 반복 활성: {0} ~ {1}", FormatTime(abPointA), FormatTime(abPointB)));
            }
            else
            {
                ClearAbLoop(true);
            }
        }

        private void ClearAbLoop(bool showOsd)
        {
            abPointA = -1;
            abPointB = -1;
            if (mpv.IsReady)
            {
                mpv.SetPropertyString("ab-loop-a", "no");
                mpv.SetPropertyString("ab-loop-b", "no");
                if (showOsd) mpv.ShowOsd("A-B 구간 반복 해제");
            }
            if (btnAbLoop != null) btnAbLoop.Content = "A-B 반복";
        }

        private void AdjustVolume(double delta)
        {
            double next = Math.Max(0, Math.Min(300, volSlider.Value + delta));
            volSlider.Value = next;
            mpv.SetVolume(next);
        }

        private void ToggleMute()
        {
            bool muted = mpv.GetPropertyFlag("mute", false);
            mpv.SetPropertyFlag("mute", !muted);
            mpv.ShowOsd(!muted ? "음소거" : "음소거 해제");
        }

        private void ToggleAlwaysOnTop()
        {
            Topmost = !Topmost;
            btnTopmost.Content = Topmost ? "항상 위 (ON)" : "항상 위";
            mpv.ShowOsd(Topmost ? "항상 위 고정 켜짐" : "항상 위 고정 꺼짐");
        }

        private void TogglePlaylist()
        {
            if (playlistPanel.Visibility == Visibility.Visible)
            {
                playlistPanel.Visibility = Visibility.Collapsed;
                playlistCol.Width = new GridLength(0);
            }
            else
            {
                playlistPanel.Visibility = Visibility.Visible;
                playlistCol.Width = new GridLength(250);
            }
        }

        private void ToggleFullscreen()
        {
            if (!isFullscreen)
            {
                prevWindowState = WindowState;
                prevWindowStyle = WindowStyle;
                prevResizeMode = ResizeMode;
                WindowStyle = WindowStyle.None;
                ResizeMode = ResizeMode.NoResize;
                WindowState = WindowState.Maximized;
                topBar.Visibility = Visibility.Collapsed;
                isFullscreen = true;
            }
            else
            {
                WindowStyle = prevWindowStyle;
                ResizeMode = prevResizeMode;
                WindowState = prevWindowState;
                topBar.Visibility = Visibility.Visible;
                isFullscreen = false;
            }
        }

        private void CaptureScreenshot()
        {
            if (currentIndex < 0) return;
            string picDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyPictures), "WelfaregoPlayer");
            string fname = string.Format("capture_{0}.png", DateTime.Now.ToString("yyyyMMdd_HHmmss"));
            mpv.TakeScreenshot(Path.Combine(picDir, fname));
        }

        private void PickMediaFiles()
        {
            var ofd = new OpenFileDialog
            {
                Title = "동영상 · 음악 열기 — Welfarego PLAYER",
                Multiselect = true,
                Filter = "모든 미디어 파일|*.mp4;*.mkv;*.avi;*.wmv;*.mov;*.ts;*.flv;*.webm;*.m4v;*.mpg;*.mpeg;*.mp3;*.flac;*.m4a;*.wav;*.ogg;*.aac;*.opus|동영상 파일|*.mp4;*.mkv;*.avi;*.wmv;*.mov;*.ts;*.flv;*.webm;*.m4v|오디오 파일|*.mp3;*.flac;*.m4a;*.wav;*.ogg;*.aac;*.opus|모든 파일 (*.*)|*.*"
            };
            if (ofd.ShowDialog(this) == true)
            {
                HandleDroppedFiles(ofd.FileNames);
            }
        }

        private void PickMediaFolder()
        {
            using (var fbd = new WinForms.FolderBrowserDialog { Description = "재생목록에 추가할 동영상·음악 폴더를 선택하세요." })
            {
                if (fbd.ShowDialog() == WinForms.DialogResult.OK && !string.IsNullOrEmpty(fbd.SelectedPath))
                {
                    HandleDroppedFiles(new[] { fbd.SelectedPath });
                }
            }
        }

        private void PickSubtitleFile()
        {
            var ofd = new OpenFileDialog
            {
                Title = "자막 파일 불러오기 — Welfarego PLAYER",
                Filter = "자막 파일 (*.smi;*.srt;*.ass;*.ssa;*.vtt)|*.smi;*.srt;*.ass;*.ssa;*.vtt|모든 파일 (*.*)|*.*"
            };
            if (ofd.ShowDialog(this) == true)
            {
                LoadSubtitleFile(ofd.FileName);
            }
        }

        private void ShowVideoFilterDialog()
        {
            var dlg = new Window
            {
                Title = "화면 밝기 · 대비 · 채도 보정",
                Width = 380,
                Height = 270,
                WindowStartupLocation = WindowStartupLocation.CenterOwner,
                ResizeMode = ResizeMode.NoResize,
                Background = new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                Foreground = Brushes.White,
                Owner = this
            };

            var stack = new StackPanel { Margin = new Thickness(18) };
            var sBri = new Slider { Minimum = -50, Maximum = 50, Value = mpv.GetPropertyDouble("brightness", 0) };
            var sCon = new Slider { Minimum = -50, Maximum = 50, Value = mpv.GetPropertyDouble("contrast", 0) };
            var sSat = new Slider { Minimum = -50, Maximum = 50, Value = mpv.GetPropertyDouble("saturation", 0) };

            RoutedPropertyChangedEventHandler<double> apply = delegate
            {
                mpv.SetVideoFilters((int)sBri.Value, (int)sCon.Value, (int)sSat.Value);
            };
            sBri.ValueChanged += apply;
            sCon.ValueChanged += apply;
            sSat.ValueChanged += apply;

            stack.Children.Add(new TextBlock { Text = "밝기", Margin = new Thickness(0, 0, 0, 4) });
            stack.Children.Add(sBri);
            stack.Children.Add(new TextBlock { Text = "대비", Margin = new Thickness(0, 10, 0, 4) });
            stack.Children.Add(sCon);
            stack.Children.Add(new TextBlock { Text = "채도", Margin = new Thickness(0, 10, 0, 4) });
            stack.Children.Add(sSat);

            var row = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, 16, 0, 0) };
            row.Children.Add(MakeDarkButton("초기화", false, delegate { sBri.Value = 0; sCon.Value = 0; sSat.Value = 0; }));
            row.Children.Add(MakeDarkButton("닫기", true, delegate { dlg.Close(); }));
            stack.Children.Add(row);

            dlg.Content = stack;
            dlg.ShowDialog();
        }

        private void ShowAboutAndShortcuts()
        {
            var dlg = new Window
            {
                Title = "Welfarego PLAYER 단축키 및 오픈소스 정보",
                Width = 500,
                Height = 460,
                WindowStartupLocation = WindowStartupLocation.CenterOwner,
                ResizeMode = ResizeMode.NoResize,
                Background = new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                Foreground = Brushes.White,
                Owner = this
            };
            var stack = new StackPanel { Margin = new Thickness(20) };
            stack.Children.Add(new TextBlock
            {
                Text = "Welfarego PLAYER 1.0.0 (Windows 64-bit)",
                FontSize = 18,
                FontWeight = FontWeights.Bold,
                Foreground = new SolidColorBrush(Color.FromRgb(129, 140, 248))
            });
            stack.Children.Add(new TextBlock
            {
                Text = "광고 0% · 초경량 GPU 가속 · 개인·기업·기관 상업적 무료 오픈소스 플레이어 (6개월 정기 갱신)",
                FontSize = 12,
                Foreground = new SolidColorBrush(Color.FromRgb(148, 163, 184)),
                Margin = new Thickness(0, 4, 0, 12)
            });
            stack.Children.Add(new TextBlock
            {
                Text =
                    "[주요 단축키 — 곰플레이어 · 팟플레이어 호환]\n" +
                    "• Space : 재생 / 일시정지          • F / 더블클릭 : 전체화면\n" +
                    "• ← / → : 5초 이동 (Shift: 30초)  • ↑ / ↓ : 볼륨 조절 (최대 300%)\n" +
                    "• C / X / Z : 배속 빠름/느림/1.0x • M : 음소거\n" +
                    "• [ / ] / \\ : A-B 구간 반복       • < / > : 자막 싱크 ±0.1초\n" +
                    "• Alt+H : 자막 켜기/끄기           • Alt+R : 화면 90° 회전\n" +
                    "• Ctrl+E : 고화질 PNG 캡처        • Alt+T : 항상 위 고정\n\n" +
                    "[오픈소스 라이선스 · 6개월 정기 갱신 안내]\n" +
                    "• 재생 엔진: libmpv / FFmpeg / libass / dav1d (GPL-2.0+ · LGPL-2.1+)\n" +
                    "• 정기 갱신: 요금은 무료이며, 보안·오류 수정 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전 재설치가 필요합니다.\n" +
                    "• 소스코드: https://github.com/BUSTUDY/welfarego\n" +
                    "• 공식 페이지·정품 확인서: https://welfarego.co.kr/player",
                FontSize = 12.2,
                LineHeight = 20,
                TextWrapping = TextWrapping.Wrap,
                Foreground = new SolidColorBrush(Color.FromRgb(226, 232, 240))
            });
            var row = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, 16, 0, 0) };
            row.Children.Add(MakeDarkButton("라이선스 폴더", false, delegate
            {
                string legal = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "welfarego-legal");
                if (Directory.Exists(legal)) Process.Start("explorer.exe", legal);
            }));
            row.Children.Add(MakeDarkButton("공식 페이지", false, delegate
            {
                Process.Start(new ProcessStartInfo("https://welfarego.co.kr/player") { UseShellExecute = true });
            }));
            row.Children.Add(MakeDarkButton("닫기", true, delegate { dlg.Close(); }));
            stack.Children.Add(row);

            dlg.Content = stack;
            dlg.ShowDialog();
        }

        private void OnWpfKeyDown(object sender, KeyEventArgs e)
        {
            bool ctrl = (Keyboard.Modifiers & ModifierKeys.Control) == ModifierKeys.Control;
            bool alt = (Keyboard.Modifiers & ModifierKeys.Alt) == ModifierKeys.Alt;
            bool shift = (Keyboard.Modifiers & ModifierKeys.Shift) == ModifierKeys.Shift;
            Key k = (e.Key == Key.System) ? e.SystemKey : e.Key;

            if (HandleCommonShortcut(k, ctrl, alt, shift))
            {
                e.Handled = true;
            }
        }

        private void HandleWinFormsKey(WinForms.KeyEventArgs e)
        {
            Key wpfKey = KeyInterop.KeyFromVirtualKey((int)e.KeyCode);
            if (HandleCommonShortcut(wpfKey, e.Control, e.Alt, e.Shift))
            {
                e.Handled = true;
            }
        }

        private bool HandleCommonShortcut(Key k, bool ctrl, bool alt, bool shift)
        {
            if (ctrl && k == Key.O) { PickMediaFiles(); return true; }
            if (ctrl && k == Key.E) { CaptureScreenshot(); return true; }
            if (alt && k == Key.R) { mpv.Rotate90(); return true; }
            if (alt && k == Key.T) { ToggleAlwaysOnTop(); return true; }
            if (alt && k == Key.H) { mpv.ToggleSubVisibility(); return true; }
            if (k == Key.Space) { if (currentIndex >= 0) mpv.TogglePause(); return true; }
            if (k == Key.Left) { mpv.SeekRelative(shift ? -30 : -5); return true; }
            if (k == Key.Right) { mpv.SeekRelative(shift ? 30 : 5); return true; }
            if (k == Key.Up) { AdjustVolume(5); return true; }
            if (k == Key.Down) { AdjustVolume(-5); return true; }
            if (k == Key.M) { ToggleMute(); return true; }
            if (k == Key.F || k == Key.Enter) { ToggleFullscreen(); return true; }
            if (k == Key.Escape && isFullscreen) { ToggleFullscreen(); return true; }
            if (k == Key.C) { mpv.SetSpeed(mpv.GetPropertyDouble("speed", 1.0) + 0.1); return true; }
            if (k == Key.X) { mpv.SetSpeed(mpv.GetPropertyDouble("speed", 1.0) - 0.1); return true; }
            if (k == Key.Z) { mpv.SetSpeed(1.0); return true; }
            if (k == Key.OemOpenBrackets) { abPointA = mpv.GetPropertyDouble("time-pos", 0); mpv.SetPropertyDouble("ab-loop-a", abPointA); mpv.ShowOsd("A 지정: " + FormatTime(abPointA)); return true; }
            if (k == Key.OemCloseBrackets) { abPointB = mpv.GetPropertyDouble("time-pos", 0); mpv.SetPropertyDouble("ab-loop-b", abPointB); mpv.ShowOsd("B 지정: " + FormatTime(abPointB)); return true; }
            if (k == Key.OemPipe) { ClearAbLoop(true); return true; }
            if (k == Key.OemComma) { mpv.AdjustSubDelay(-0.1); return true; }
            if (k == Key.OemPeriod) { mpv.AdjustSubDelay(0.1); return true; }
            if (k == Key.F6) { TogglePlaylist(); return true; }
            return false;
        }

        private void CleanupTemp()
        {
            try { if (Directory.Exists(tempSubDir)) Directory.Delete(tempSubDir, true); } catch { }
        }
    }
}
