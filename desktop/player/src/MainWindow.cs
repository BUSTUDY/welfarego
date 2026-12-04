// SPDX-License-Identifier: MIT
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Microsoft.Win32;

namespace Welfarego.Player
{
    internal sealed class MainWindow : Window
    {
        private static readonly HashSet<string> MediaExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".mp4", ".mov", ".m4v", ".wmv", ".asf", ".avi", ".mkv", ".webm",
            ".mpg", ".mpeg", ".3gp", ".ts", ".m2ts",
            ".mp3", ".m4a", ".wav", ".wma", ".aac", ".flac", ".ogg"
        };

        private static readonly HashSet<string> SubExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".smi", ".srt", ".vtt", ".ass", ".ssa"
        };

        private readonly DispatcherTimer uiTimer = new DispatcherTimer();
        private readonly DispatcherTimer osdTimer = new DispatcherTimer();
        private readonly List<string> playlist = new List<string>();
        private List<SubtitleCue> subtitleCues = new List<SubtitleCue>();

        private int currentIndex = -1;
        private string currentMediaPath;
        private string currentSubPath;
        private bool isPlaying;
        private bool isDraggingSeek;
        private bool isFullscreen;
        private bool isMuted;
        private double lastNonZeroVolume = 0.85;
        private double currentSpeed = 1.0;
        private int rotationDeg;
        private bool mirrorHorizontal;
        private int stretchMode; // 0: Uniform, 1: UniformToFill, 2: Fill
        private int repeatMode; // 0: off, 1: all, 2: one
        private double abPointA = -1;
        private double abPointB = -1;
        private double pendingResumeSec;
        private double mediaDurationSec;
        private bool subVisible = true;
        private double subOffsetSec;
        private double subFontSize = 24.0;

        private WindowState prevWindowState;
        private WindowStyle prevWindowStyle;
        private ResizeMode prevResizeMode;
        private DateTime lastClickTime = DateTime.MinValue;

        private readonly MediaElement mediaElement;
        private readonly RotateTransform rotateTransform;
        private readonly ScaleTransform flipTransform;
        private readonly Grid stageHost;
        private readonly Border topBar;
        private readonly Border bottomBar;
        private readonly Border playlistPanel;
        private readonly ColumnDefinition playlistCol;
        private readonly Border emptyOverlay;
        private readonly Border audioOverlay;
        private readonly TextBlock txtAudioTitle;
        private readonly TextBlock txtAudioSub;
        private readonly Border subtitleBorder;
        private readonly TextBlock txtSubtitle;
        private readonly Border osdBorder;
        private readonly TextBlock txtOsd;
        private readonly TextBlock txtNowPlaying;
        private readonly TextBlock txtTime;
        private readonly Slider seekSlider;
        private readonly Button btnPlayPause;
        private readonly ComboBox cmbSpeed;
        private readonly Slider volSlider;
        private readonly TextBlock txtVol;
        private readonly Button btnMute;
        private readonly Button btnAbLoop;
        private readonly Button btnRepeat;
        private readonly Button btnTopmost;
        private readonly Button btnStretch;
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
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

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
                Text = "Welfarego PLAYER 2.0 · 초경량 네이티브 동영상 플레이어",
                FontSize = 13.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(Color.FromRgb(226, 232, 240)),
                VerticalAlignment = VerticalAlignment.Center,
                TextTrimming = TextTrimming.CharacterEllipsis
            };

            var topBtns = new StackPanel { Orientation = Orientation.Horizontal };
            topBtns.Children.Add(MakeDarkButton("열기", true, delegate { PickMediaFiles(); }));
            topBtns.Children.Add(MakeDarkButton("자막 열기", false, delegate { PickSubtitleFile(); }));
            btnStretch = MakeDarkButton("화면: 맞춤", false, delegate { CycleStretchMode(); });
            topBtns.Children.Add(btnStretch);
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

            // 2. Center Stage (Native WPF MediaElement + Crisp Subtitle Overlay + Collapsible Playlist)
            var centerGrid = new Grid();
            centerGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            playlistCol = new ColumnDefinition { Width = new GridLength(0) };
            centerGrid.ColumnDefinitions.Add(playlistCol);

            stageHost = new Grid
            {
                Background = Brushes.Black,
                ClipToBounds = true
            };
            stageHost.MouseLeftButtonDown += OnStageMouseDown;
            stageHost.MouseWheel += delegate(object s, MouseWheelEventArgs e)
            {
                AdjustVolume(e.Delta > 0 ? 0.05 : -0.05);
            };

            rotateTransform = new RotateTransform(0);
            flipTransform = new ScaleTransform(1, 1);
            var tg = new TransformGroup();
            tg.Children.Add(flipTransform);
            tg.Children.Add(rotateTransform);

            mediaElement = new MediaElement
            {
                LoadedBehavior = MediaState.Manual,
                UnloadedBehavior = MediaState.Manual,
                ScrubbingEnabled = true,
                Stretch = Stretch.Uniform,
                Volume = lastNonZeroVolume,
                LayoutTransform = tg,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            };
            mediaElement.MediaOpened += OnMediaOpened;
            mediaElement.MediaEnded += OnMediaEnded;
            mediaElement.MediaFailed += OnMediaFailed;
            stageHost.Children.Add(mediaElement);

            // Audio-Only Visual Card
            audioOverlay = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(11, 17, 32)),
                Visibility = Visibility.Collapsed,
                IsHitTestVisible = false
            };
            var audioStack = new StackPanel
            {
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            };
            var audioBadge = new Border
            {
                Width = 84,
                Height = 84,
                CornerRadius = new CornerRadius(42),
                Background = new SolidColorBrush(Color.FromRgb(49, 46, 129)),
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 16),
                Child = new TextBlock
                {
                    Text = "♪",
                    FontSize = 40,
                    FontWeight = FontWeights.Bold,
                    Foreground = new SolidColorBrush(Color.FromRgb(199, 210, 254)),
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center
                }
            };
            audioStack.Children.Add(audioBadge);
            txtAudioTitle = new TextBlock
            {
                Text = "오디오 재생 중",
                FontSize = 20,
                FontWeight = FontWeights.Bold,
                Foreground = Brushes.White,
                HorizontalAlignment = HorizontalAlignment.Center,
                TextTrimming = TextTrimming.CharacterEllipsis,
                MaxWidth = 680
            };
            txtAudioSub = new TextBlock
            {
                Text = "Windows Media Foundation 오디오 재생",
                FontSize = 13,
                Foreground = new SolidColorBrush(Color.FromRgb(148, 163, 184)),
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 6, 0, 0)
            };
            audioStack.Children.Add(txtAudioTitle);
            audioStack.Children.Add(txtAudioSub);
            audioOverlay.Child = audioStack;
            stageHost.Children.Add(audioOverlay);

            // Crisp Korean Subtitle Overlay
            txtSubtitle = new TextBlock
            {
                Text = "",
                FontFamily = new FontFamily("Malgun Gothic, Segoe UI"),
                FontSize = subFontSize,
                FontWeight = FontWeights.Bold,
                Foreground = Brushes.White,
                TextAlignment = TextAlignment.Center,
                TextWrapping = TextWrapping.Wrap,
                Effect = new DropShadowEffect
                {
                    Color = Colors.Black,
                    BlurRadius = 4,
                    ShadowDepth = 2,
                    Opacity = 0.95
                }
            };
            subtitleBorder = new Border
            {
                Background = new SolidColorBrush(Color.FromArgb(196, 9, 13, 24)),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(18, 9, 18, 9),
                Margin = new Thickness(32, 0, 32, 26),
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Bottom,
                MaxWidth = 960,
                Visibility = Visibility.Collapsed,
                IsHitTestVisible = false,
                Child = txtSubtitle
            };
            stageHost.Children.Add(subtitleBorder);

            // Top-Left OSD Toast Badge
            txtOsd = new TextBlock
            {
                Text = "",
                FontSize = 14,
                FontWeight = FontWeights.Bold,
                Foreground = new SolidColorBrush(Color.FromRgb(224, 231, 255))
            };
            osdBorder = new Border
            {
                Background = new SolidColorBrush(Color.FromArgb(210, 15, 23, 42)),
                BorderBrush = new SolidColorBrush(Color.FromRgb(79, 70, 229)),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(14, 7, 14, 7),
                Margin = new Thickness(18, 16, 0, 0),
                HorizontalAlignment = HorizontalAlignment.Left,
                VerticalAlignment = VerticalAlignment.Top,
                Visibility = Visibility.Collapsed,
                IsHitTestVisible = false,
                Child = txtOsd
            };
            stageHost.Children.Add(osdBorder);

            // Empty Welcome Overlay
            emptyOverlay = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(11, 17, 32))
            };
            var welcome = new StackPanel
            {
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            };
            welcome.Children.Add(new TextBlock
            {
                Text = "Welfarego PLAYER 2.0",
                FontSize = 28,
                FontWeight = FontWeights.Bold,
                Foreground = Brushes.White,
                HorizontalAlignment = HorizontalAlignment.Center
            });
            welcome.Children.Add(new TextBlock
            {
                Text = "동영상·음악 또는 자막 파일(SMI·SRT·VTT·ASS)을 이 창에 끌어다 놓으세요",
                FontSize = 14,
                Foreground = new SolidColorBrush(Color.FromRgb(148, 163, 184)),
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 10, 0, 6)
            });
            welcome.Children.Add(new TextBlock
            {
                Text = "순수 MIT 오픈소스 · 외부 코덱 0개 · Windows 내장 엔진(Media Foundation) · MP4 · MOV · WMV · AVI · MP3 · M4A · WAV",
                FontSize = 12,
                Foreground = new SolidColorBrush(Color.FromRgb(129, 140, 248)),
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 20)
            });
            var openCta = MakeDarkButton("동영상 · 음악 파일 열기 (Ctrl+O)", true, delegate { PickMediaFiles(); });
            openCta.Padding = new Thickness(24, 11, 24, 11);
            openCta.FontSize = 14;
            openCta.HorizontalAlignment = HorizontalAlignment.Center;
            welcome.Children.Add(openCta);
            emptyOverlay.Child = welcome;
            stageHost.Children.Add(emptyOverlay);

            Grid.SetColumn(stageHost, 0);
            centerGrid.Children.Add(stageHost);

            // Collapsible Playlist Sidebar
            playlistPanel = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(17, 24, 39)),
                BorderBrush = new SolidColorBrush(Color.FromRgb(30, 41, 59)),
                BorderThickness = new Thickness(1, 0, 0, 0)
            };
            var plGrid = new Grid();
            plGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            plGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

            var plHeader = new DockPanel { Margin = new Thickness(10, 8, 10, 8) };
            var btnPlAdd = MakeDarkButton("+ 추가", true, delegate { PickMediaFiles(true); });
            btnPlAdd.Padding = new Thickness(8, 3, 8, 3);
            DockPanel.SetDock(btnPlAdd, Dock.Right);
            plHeader.Children.Add(btnPlAdd);
            var btnPlClear = MakeDarkButton("비우기", false, delegate { ClearPlaylist(); });
            btnPlClear.Padding = new Thickness(8, 3, 8, 3);
            DockPanel.SetDock(btnPlClear, Dock.Right);
            plHeader.Children.Add(btnPlClear);
            plHeader.Children.Add(new TextBlock
            {
                Text = "재생목록",
                FontWeight = FontWeights.Bold,
                FontSize = 13,
                Foreground = Brushes.White,
                VerticalAlignment = VerticalAlignment.Center
            });
            Grid.SetRow(plHeader, 0);
            plGrid.Children.Add(plHeader);

            listPlaylist = new ListBox
            {
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = new SolidColorBrush(Color.FromRgb(226, 232, 240)),
                FontSize = 12.5,
                Margin = new Thickness(6, 0, 6, 6)
            };
            listPlaylist.MouseDoubleClick += delegate
            {
                if (listPlaylist.SelectedIndex >= 0 && listPlaylist.SelectedIndex < playlist.Count)
                {
                    PlayIndex(listPlaylist.SelectedIndex);
                }
            };
            Grid.SetRow(listPlaylist, 1);
            plGrid.Children.Add(listPlaylist);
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
                Padding = new Thickness(14, 8, 14, 10)
            };
            var bottomStack = new StackPanel();

            var seekRow = new Grid { Margin = new Thickness(0, 0, 0, 8) };
            seekRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            seekRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            seekSlider = new Slider
            {
                Minimum = 0,
                Maximum = 100,
                Value = 0,
                IsMoveToPointEnabled = true,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 0, 12, 0)
            };
            seekSlider.PreviewMouseLeftButtonDown += delegate { isDraggingSeek = true; };
            seekSlider.PreviewMouseLeftButtonUp += delegate
            {
                isDraggingSeek = false;
                SeekAbsolute(seekSlider.Value);
            };
            seekSlider.KeyUp += delegate
            {
                if (seekSlider.IsFocused) SeekAbsolute(seekSlider.Value);
            };

            txtTime = new TextBlock
            {
                Text = "00:00 / 00:00",
                FontFamily = new FontFamily("Consolas, Malgun Gothic"),
                FontSize = 12.5,
                Foreground = new SolidColorBrush(Color.FromRgb(203, 213, 225)),
                VerticalAlignment = VerticalAlignment.Center
            };
            Grid.SetColumn(seekSlider, 0);
            Grid.SetColumn(txtTime, 1);
            seekRow.Children.Add(seekSlider);
            seekRow.Children.Add(txtTime);
            bottomStack.Children.Add(seekRow);

            var ctrlGrid = new Grid();
            ctrlGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            ctrlGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            ctrlGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var leftCtrls = new StackPanel { Orientation = Orientation.Horizontal };
            leftCtrls.Children.Add(MakeDarkButton("◀ 이전", false, delegate { PlayPrev(); }));
            btnPlayPause = MakeDarkButton("▶ 재생", true, delegate { TogglePause(); });
            btnPlayPause.MinWidth = 76;
            leftCtrls.Children.Add(btnPlayPause);
            leftCtrls.Children.Add(MakeDarkButton("다음 ▶", false, delegate { PlayNext(true); }));

            cmbSpeed = new ComboBox
            {
                Width = 68,
                Height = 29,
                Margin = new Thickness(8, 0, 4, 0),
                VerticalContentAlignment = VerticalAlignment.Center,
                ToolTip = "재생 배속 (X 느리게 · C 빠르게 · Z 기본)"
            };
            double[] speeds = { 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 3.0, 4.0 };
            for (int i = 0; i < speeds.Length; i++)
            {
                cmbSpeed.Items.Add(speeds[i].ToString("0.##", CultureInfo.InvariantCulture) + "x");
            }
            cmbSpeed.SelectedIndex = 3;
            cmbSpeed.SelectionChanged += delegate
            {
                if (cmbSpeed.SelectedItem != null)
                {
                    string raw = cmbSpeed.SelectedItem.ToString().TrimEnd('x');
                    double sp;
                    if (double.TryParse(raw, NumberStyles.Float, CultureInfo.InvariantCulture, out sp))
                    {
                        SetSpeed(sp);
                    }
                }
            };
            leftCtrls.Children.Add(cmbSpeed);

            btnAbLoop = MakeDarkButton("A-B 반복", false, delegate { CycleAbLoop(); });
            btnAbLoop.ToolTip = "구간 반복 설정 ([ 시작 · ] 끝 · \\ 해제)";
            leftCtrls.Children.Add(btnAbLoop);

            btnRepeat = MakeDarkButton("반복: 끔", false, delegate { CycleRepeatMode(); });
            leftCtrls.Children.Add(btnRepeat);

            var midCtrls = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center };
            midCtrls.Children.Add(MakeDarkButton("90° 회전", false, delegate { RotateVideo90(); }));
            midCtrls.Children.Add(MakeDarkButton("좌우 반전", false, delegate { ToggleMirror(); }));
            midCtrls.Children.Add(MakeDarkButton("캡처 PNG", false, delegate { TakeScreenshot(); }));
            midCtrls.Children.Add(MakeDarkButton("자막 -0.1s", false, delegate { AdjustSubDelay(-0.1); }));
            midCtrls.Children.Add(MakeDarkButton("자막 +0.1s", false, delegate { AdjustSubDelay(0.1); }));
            midCtrls.Children.Add(MakeDarkButton("가-", false, delegate { AdjustSubFontSize(-2); }));
            midCtrls.Children.Add(MakeDarkButton("가+", false, delegate { AdjustSubFontSize(2); }));

            var rightCtrls = new StackPanel { Orientation = Orientation.Horizontal };
            btnMute = MakeDarkButton("음량", false, delegate { ToggleMute(); });
            rightCtrls.Children.Add(btnMute);
            volSlider = new Slider
            {
                Minimum = 0,
                Maximum = 100,
                Value = 85,
                Width = 96,
                IsMoveToPointEnabled = true,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(4, 0, 6, 0),
                ToolTip = "볼륨 (0% ~ 100%)"
            };
            volSlider.ValueChanged += delegate
            {
                double v = volSlider.Value / 100.0;
                mediaElement.Volume = v;
                if (v > 0.001)
                {
                    lastNonZeroVolume = v;
                    isMuted = false;
                    mediaElement.IsMuted = false;
                }
                UpdateVolumeLabel();
            };
            rightCtrls.Children.Add(volSlider);
            txtVol = new TextBlock
            {
                Text = "85%",
                Width = 40,
                FontSize = 12,
                FontWeight = FontWeights.Bold,
                Foreground = new SolidColorBrush(Color.FromRgb(56, 189, 248)),
                VerticalAlignment = VerticalAlignment.Center
            };
            rightCtrls.Children.Add(txtVol);
            rightCtrls.Children.Add(MakeDarkButton("전체화면", true, delegate { ToggleFullscreen(); }));

            Grid.SetColumn(leftCtrls, 0);
            Grid.SetColumn(midCtrls, 1);
            Grid.SetColumn(rightCtrls, 2);
            ctrlGrid.Children.Add(leftCtrls);
            ctrlGrid.Children.Add(midCtrls);
            ctrlGrid.Children.Add(rightCtrls);
            bottomStack.Children.Add(ctrlGrid);
            bottomBar.Child = bottomStack;
            Grid.SetRow(bottomBar, 2);
            root.Children.Add(bottomBar);

            Content = root;

            AllowDrop = true;
            DragOver += delegate(object s, DragEventArgs e)
            {
                e.Effects = e.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None;
                e.Handled = true;
            };
            Drop += delegate(object s, DragEventArgs e)
            {
                string[] files = e.Data.GetData(DataFormats.FileDrop) as string[];
                if (files != null && files.Length > 0) HandleDroppedPaths(files);
            };
            PreviewKeyDown += OnKeyDownHandler;
            Closing += delegate { CleanupOnClose(); };

            uiTimer.Interval = TimeSpan.FromMilliseconds(120);
            uiTimer.Tick += OnUiTick;
            uiTimer.Start();

            osdTimer.Interval = TimeSpan.FromMilliseconds(1600);
            osdTimer.Tick += delegate
            {
                osdTimer.Stop();
                osdBorder.Visibility = Visibility.Collapsed;
            };

            if (initialFiles != null && initialFiles.Length > 0)
            {
                Loaded += delegate { HandleDroppedPaths(initialFiles); };
            }
        }

        private void TryLoadIcon()
        {
            try
            {
                string ico = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "welfarego-player.ico");
                if (File.Exists(ico)) Icon = new BitmapImage(new Uri(ico));
            }
            catch { }
        }

        private static Button MakeDarkButton(string text, bool accent, RoutedEventHandler onClick)
        {
            var b = new Button
            {
                Content = text,
                Padding = new Thickness(10, 5, 10, 5),
                Margin = new Thickness(0, 0, 5, 0),
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                Foreground = Brushes.White,
                Background = accent
                    ? new SolidColorBrush(Color.FromRgb(79, 70, 229))
                    : new SolidColorBrush(Color.FromRgb(30, 41, 59)),
                BorderBrush = accent
                    ? new SolidColorBrush(Color.FromRgb(99, 102, 241))
                    : new SolidColorBrush(Color.FromRgb(51, 65, 85)),
                BorderThickness = new Thickness(1),
                Cursor = Cursors.Hand
            };
            b.Click += onClick;
            return b;
        }

        private void ShowOsd(string message)
        {
            if (string.IsNullOrEmpty(message)) return;
            txtOsd.Text = message;
            osdBorder.Visibility = Visibility.Visible;
            osdTimer.Stop();
            osdTimer.Start();
        }

        private void OnStageMouseDown(object sender, MouseButtonEventArgs e)
        {
            if (e.ClickCount >= 2 || (DateTime.Now - lastClickTime).TotalMilliseconds < 300)
            {
                lastClickTime = DateTime.MinValue;
                ToggleFullscreen();
                return;
            }
            lastClickTime = DateTime.Now;
            if (currentIndex >= 0)
            {
                TogglePause();
            }
        }

        private void OnMediaOpened(object sender, RoutedEventArgs e)
        {
            if (mediaElement.NaturalDuration.HasTimeSpan)
            {
                mediaDurationSec = mediaElement.NaturalDuration.TimeSpan.TotalSeconds;
                seekSlider.Maximum = Math.Max(1.0, mediaDurationSec);
            }
            else
            {
                mediaDurationSec = 0;
                seekSlider.Maximum = 100;
            }

            bool isAudioOnly = mediaElement.NaturalVideoWidth <= 0 || mediaElement.NaturalVideoHeight <= 0;
            audioOverlay.Visibility = isAudioOnly ? Visibility.Visible : Visibility.Collapsed;
            if (isAudioOnly && !string.IsNullOrEmpty(currentMediaPath))
            {
                txtAudioTitle.Text = Path.GetFileNameWithoutExtension(currentMediaPath);
                txtAudioSub.Text = Path.GetExtension(currentMediaPath).ToUpperInvariant().TrimStart('.') + " 오디오 · " + FormatTime(mediaDurationSec);
            }

            try { mediaElement.SpeedRatio = currentSpeed; } catch { }
            if (pendingResumeSec > 5.0 && (mediaDurationSec <= 0 || pendingResumeSec < mediaDurationSec - 5.0))
            {
                mediaElement.Position = TimeSpan.FromSeconds(pendingResumeSec);
                ShowOsd("이어보기: " + FormatTime(pendingResumeSec));
            }
            pendingResumeSec = 0;
            UpdateSubtitleDisplay();
        }

        private void OnMediaEnded(object sender, RoutedEventArgs e)
        {
            if (!string.IsNullOrEmpty(currentMediaPath) && mediaDurationSec > 0)
            {
                ResumeStore.SavePosition(currentMediaPath, 0, mediaDurationSec);
            }
            if (repeatMode == 2)
            {
                mediaElement.Position = TimeSpan.Zero;
                mediaElement.Play();
                isPlaying = true;
                UpdatePlayPauseButton();
            }
            else if (currentIndex + 1 < playlist.Count)
            {
                PlayIndex(currentIndex + 1);
            }
            else if (repeatMode == 1 && playlist.Count > 0)
            {
                PlayIndex(0);
            }
            else
            {
                isPlaying = false;
                UpdatePlayPauseButton();
            }
        }

        private void OnMediaFailed(object sender, ExceptionRoutedEventArgs e)
        {
            isPlaying = false;
            UpdatePlayPauseButton();
            string fileName = string.IsNullOrEmpty(currentMediaPath) ? "선택한 파일" : Path.GetFileName(currentMediaPath);
            string detail = (e != null && e.ErrorException != null) ? e.ErrorException.Message : "지원되지 않는 형식 또는 코덱";
            MessageBox.Show(
                this,
                "파일을 재생할 수 없습니다: " + fileName + "\n\n" +
                "사유: " + detail + "\n\n" +
                "Welfarego PLAYER 2.0은 외부 특허 코덱을 배포하지 않고 Windows 기본 내장 엔진(Media Foundation)을 사용합니다.\n" +
                "• 기본 지원: MP4(H.264/AAC), MOV, WMV, AVI, MP3, M4A, WAV, WMA\n" +
                "• HEVC(H.265) · AV1 · WebM(VP9) 등 추가 포맷은 Microsoft Store의 공식 Windows 비디오 확장 설치 시 함께 재생할 수 있습니다.",
                "Welfarego PLAYER 재생 안내",
                MessageBoxButton.OK,
                MessageBoxImage.Information);
        }

        private void OnUiTick(object sender, EventArgs e)
        {
            if (currentIndex < 0) return;
            double pos = mediaElement.Position.TotalSeconds;
            if (mediaDurationSec <= 0 && mediaElement.NaturalDuration.HasTimeSpan)
            {
                mediaDurationSec = mediaElement.NaturalDuration.TimeSpan.TotalSeconds;
                seekSlider.Maximum = Math.Max(1.0, mediaDurationSec);
            }

            if (!isDraggingSeek && mediaDurationSec > 0)
            {
                seekSlider.Value = Math.Min(mediaDurationSec, Math.Max(0, pos));
            }
            txtTime.Text = FormatTime(pos) + " / " + FormatTime(mediaDurationSec);

            if (abPointA >= 0 && abPointB > abPointA && pos >= abPointB)
            {
                mediaElement.Position = TimeSpan.FromSeconds(abPointA);
            }

            UpdateSubtitleDisplay();
        }

        private void UpdateSubtitleDisplay()
        {
            if (!subVisible || subtitleCues == null || subtitleCues.Count == 0 || currentIndex < 0)
            {
                subtitleBorder.Visibility = Visibility.Collapsed;
                return;
            }
            double pos = mediaElement.Position.TotalSeconds;
            string line = SubtitleHelper.FindActiveCueText(subtitleCues, pos, subOffsetSec);
            if (string.IsNullOrEmpty(line))
            {
                subtitleBorder.Visibility = Visibility.Collapsed;
            }
            else
            {
                txtSubtitle.Text = line;
                subtitleBorder.Visibility = Visibility.Visible;
            }
        }

        private void HandleDroppedPaths(string[] paths)
        {
            var newMedia = new List<string>();
            string droppedSub = null;
            for (int i = 0; i < paths.Length; i++)
            {
                string p = paths[i];
                if (string.IsNullOrEmpty(p)) continue;
                if (Directory.Exists(p))
                {
                    try
                    {
                        string[] subFiles = Directory.GetFiles(p);
                        Array.Sort(subFiles, StringComparer.OrdinalIgnoreCase);
                        for (int j = 0; j < subFiles.Length; j++)
                        {
                            if (MediaExtensions.Contains(Path.GetExtension(subFiles[j])))
                            {
                                newMedia.Add(subFiles[j]);
                            }
                        }
                    }
                    catch { }
                }
                else if (File.Exists(p))
                {
                    string ext = Path.GetExtension(p);
                    if (SubExtensions.Contains(ext))
                    {
                        droppedSub = p;
                    }
                    else
                    {
                        newMedia.Add(p);
                    }
                }
            }

            if (newMedia.Count > 0)
            {
                int startIdx = playlist.Count;
                for (int i = 0; i < newMedia.Count; i++) playlist.Add(newMedia[i]);
                RefreshPlaylistBox();
                PlayIndex(startIdx);
            }
            if (!string.IsNullOrEmpty(droppedSub))
            {
                LoadSubtitleFile(droppedSub);
            }
        }

        private void PickMediaFiles(bool appendOnly = false)
        {
            var ofd = new OpenFileDialog
            {
                Title = "동영상 · 음악 파일 열기",
                Multiselect = true,
                Filter = "미디어 파일|*.mp4;*.mov;*.m4v;*.wmv;*.asf;*.avi;*.mkv;*.webm;*.mpg;*.mpeg;*.3gp;*.mp3;*.m4a;*.wav;*.wma;*.aac;*.flac|모든 파일|*.*"
            };
            if (ofd.ShowDialog(this) != true || ofd.FileNames.Length == 0) return;

            if (!appendOnly)
            {
                SaveCurrentResume();
                playlist.Clear();
            }
            int firstNew = playlist.Count;
            for (int i = 0; i < ofd.FileNames.Length; i++) playlist.Add(ofd.FileNames[i]);
            RefreshPlaylistBox();
            if (!appendOnly || currentIndex < 0)
            {
                PlayIndex(firstNew);
            }
        }

        private void PickSubtitleFile()
        {
            var ofd = new OpenFileDialog
            {
                Title = "자막 파일 열기 (SMI · SRT · VTT · ASS)",
                Filter = "자막 파일|*.smi;*.srt;*.vtt;*.ass;*.ssa|모든 파일|*.*"
            };
            if (ofd.ShowDialog(this) == true)
            {
                LoadSubtitleFile(ofd.FileName);
            }
        }

        private void LoadSubtitleFile(string subPath)
        {
            try
            {
                List<SubtitleCue> parsed = SubtitleHelper.LoadSubtitleCues(subPath);
                subtitleCues = parsed;
                currentSubPath = subPath;
                subVisible = true;
                subOffsetSec = 0;
                UpdateSubtitleDisplay();
                ShowOsd(string.Format("자막 불러옴: {0} ({1}개)", Path.GetFileName(subPath), parsed.Count));
            }
            catch (Exception ex)
            {
                ShowOsd("자막 로드 실패: " + ex.Message);
            }
        }

        private void PlayIndex(int idx)
        {
            if (idx < 0 || idx >= playlist.Count) return;
            SaveCurrentResume();

            currentIndex = idx;
            currentMediaPath = playlist[idx];
            abPointA = -1;
            abPointB = -1;
            btnAbLoop.Content = "A-B 반복";
            mediaDurationSec = 0;
            subtitleCues = new List<SubtitleCue>();
            currentSubPath = null;
            subOffsetSec = 0;
            subtitleBorder.Visibility = Visibility.Collapsed;
            emptyOverlay.Visibility = Visibility.Collapsed;
            audioOverlay.Visibility = Visibility.Collapsed;

            string name = Path.GetFileName(currentMediaPath);
            txtNowPlaying.Text = name;
            Title = name + " — Welfarego PLAYER";
            listPlaylist.SelectedIndex = idx;

            pendingResumeSec = ResumeStore.GetPosition(currentMediaPath);
            try
            {
                mediaElement.Stop();
                mediaElement.Source = new Uri(currentMediaPath);
                mediaElement.Volume = isMuted ? 0 : (volSlider.Value / 100.0);
                mediaElement.Play();
                mediaElement.SpeedRatio = currentSpeed;
                isPlaying = true;
                UpdatePlayPauseButton();
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "파일을 열 수 없습니다:\n" + ex.Message, "Welfarego PLAYER", MessageBoxButton.OK, MessageBoxImage.Error);
                return;
            }

            string autoSub = SubtitleHelper.FindMatchingSubtitle(currentMediaPath);
            if (!string.IsNullOrEmpty(autoSub))
            {
                LoadSubtitleFile(autoSub);
            }
        }

        private void TogglePause()
        {
            if (currentIndex < 0)
            {
                PickMediaFiles();
                return;
            }
            if (isPlaying)
            {
                mediaElement.Pause();
                isPlaying = false;
                ShowOsd("일시정지");
            }
            else
            {
                mediaElement.Play();
                try { mediaElement.SpeedRatio = currentSpeed; } catch { }
                isPlaying = true;
                ShowOsd("재생");
            }
            UpdatePlayPauseButton();
        }

        private void UpdatePlayPauseButton()
        {
            btnPlayPause.Content = isPlaying ? "II 일시정지" : "▶ 재생";
        }

        private void SeekAbsolute(double seconds)
        {
            if (currentIndex < 0) return;
            double clamped = Math.Max(0, seconds);
            if (mediaDurationSec > 0) clamped = Math.Min(mediaDurationSec, clamped);
            mediaElement.Position = TimeSpan.FromSeconds(clamped);
            UpdateSubtitleDisplay();
        }

        private void SeekRelative(double deltaSeconds)
        {
            if (currentIndex < 0) return;
            double target = mediaElement.Position.TotalSeconds + deltaSeconds;
            SeekAbsolute(target);
            ShowOsd((deltaSeconds >= 0 ? "+" : "") + deltaSeconds.ToString("0", CultureInfo.InvariantCulture) + "초 (" + FormatTime(Math.Max(0, target)) + ")");
        }

        private void SetSpeed(double speed)
        {
            currentSpeed = Math.Max(0.25, Math.Min(4.0, Math.Round(speed, 2)));
            try { mediaElement.SpeedRatio = currentSpeed; } catch { }
            ShowOsd("재생 배속: " + currentSpeed.ToString("0.##", CultureInfo.InvariantCulture) + "x");
        }

        private void AdjustSpeed(double delta)
        {
            SetSpeed(currentSpeed + delta);
        }

        private void RotateVideo90()
        {
            rotationDeg = (rotationDeg + 90) % 360;
            rotateTransform.Angle = rotationDeg;
            ShowOsd("화면 회전: " + rotationDeg + "°");
        }

        private void ToggleMirror()
        {
            mirrorHorizontal = !mirrorHorizontal;
            flipTransform.ScaleX = mirrorHorizontal ? -1 : 1;
            ShowOsd(mirrorHorizontal ? "좌우 반전: 켜짐" : "좌우 반전: 끔");
        }

        private void CycleStretchMode()
        {
            stretchMode = (stretchMode + 1) % 3;
            if (stretchMode == 0)
            {
                mediaElement.Stretch = Stretch.Uniform;
                btnStretch.Content = "화면: 맞춤";
                ShowOsd("화면 비율: 원본 맞춤");
            }
            else if (stretchMode == 1)
            {
                mediaElement.Stretch = Stretch.UniformToFill;
                btnStretch.Content = "화면: 꽉 채움";
                ShowOsd("화면 비율: 창 꽉 채움");
            }
            else
            {
                mediaElement.Stretch = Stretch.Fill;
                btnStretch.Content = "화면: 늘림";
                ShowOsd("화면 비율: 화면에 늘림");
            }
        }

        private void AdjustSubDelay(double delta)
        {
            subOffsetSec = Math.Round(subOffsetSec + delta, 2);
            UpdateSubtitleDisplay();
            ShowOsd(string.Format(CultureInfo.InvariantCulture, "자막 싱크: {0:+0.0;-0.0;0.0}초", subOffsetSec));
        }

        private void AdjustSubFontSize(double delta)
        {
            subFontSize = Math.Max(14.0, Math.Min(48.0, subFontSize + delta));
            txtSubtitle.FontSize = subFontSize;
            ShowOsd("자막 크기: " + ((int)subFontSize) + "pt");
        }

        private void ToggleSubtitleVisibility()
        {
            subVisible = !subVisible;
            UpdateSubtitleDisplay();
            ShowOsd(subVisible ? "자막 표시: 켜짐" : "자막 표시: 숨김");
        }

        private void PlayPrev()
        {
            if (playlist.Count == 0) return;
            if (currentIndex > 0) PlayIndex(currentIndex - 1);
            else if (repeatMode == 1) PlayIndex(playlist.Count - 1);
        }

        private void PlayNext(bool manual)
        {
            if (playlist.Count == 0) return;
            if (currentIndex + 1 < playlist.Count) PlayIndex(currentIndex + 1);
            else if (repeatMode == 1 || manual) PlayIndex(0);
        }

        private void ClearPlaylist()
        {
            SaveCurrentResume();
            playlist.Clear();
            currentIndex = -1;
            currentMediaPath = null;
            subtitleCues = new List<SubtitleCue>();
            mediaElement.Stop();
            mediaElement.Source = null;
            isPlaying = false;
            UpdatePlayPauseButton();
            RefreshPlaylistBox();
            subtitleBorder.Visibility = Visibility.Collapsed;
            audioOverlay.Visibility = Visibility.Collapsed;
            emptyOverlay.Visibility = Visibility.Visible;
            txtNowPlaying.Text = "Welfarego PLAYER 2.0 · 초경량 네이티브 동영상 플레이어";
            Title = "Welfarego PLAYER";
            txtTime.Text = "00:00 / 00:00";
            seekSlider.Value = 0;
        }

        private void RefreshPlaylistBox()
        {
            listPlaylist.Items.Clear();
            for (int i = 0; i < playlist.Count; i++)
            {
                listPlaylist.Items.Add((i + 1) + ". " + Path.GetFileName(playlist[i]));
            }
            if (currentIndex >= 0 && currentIndex < listPlaylist.Items.Count)
            {
                listPlaylist.SelectedIndex = currentIndex;
            }
        }

        private void TogglePlaylist()
        {
            playlistCol.Width = playlistCol.Width.Value > 10 ? new GridLength(0) : new GridLength(250);
        }

        private void ToggleAlwaysOnTop()
        {
            Topmost = !Topmost;
            btnTopmost.Background = Topmost
                ? new SolidColorBrush(Color.FromRgb(79, 70, 229))
                : new SolidColorBrush(Color.FromRgb(30, 41, 59));
            ShowOsd(Topmost ? "항상 위 고정: 켜짐" : "항상 위 고정: 끔");
        }

        private void AdjustVolume(double delta)
        {
            double next = Math.Max(0, Math.Min(100, volSlider.Value + delta * 100.0));
            volSlider.Value = next;
            ShowOsd("볼륨: " + ((int)Math.Round(next)) + "%");
        }

        private void ToggleMute()
        {
            isMuted = !isMuted;
            mediaElement.IsMuted = isMuted;
            UpdateVolumeLabel();
            ShowOsd(isMuted ? "음소거" : "음소거 해제 (" + ((int)Math.Round(volSlider.Value)) + "%)");
        }

        private void UpdateVolumeLabel()
        {
            if (isMuted || volSlider.Value <= 0.5)
            {
                txtVol.Text = "음소거";
                btnMute.Content = "음소거";
            }
            else
            {
                txtVol.Text = ((int)Math.Round(volSlider.Value)) + "%";
                btnMute.Content = "음량";
            }
        }

        private void CycleAbLoop()
        {
            if (currentIndex < 0) return;
            double pos = mediaElement.Position.TotalSeconds;
            if (abPointA < 0)
            {
                abPointA = pos;
                btnAbLoop.Content = "A " + FormatTime(abPointA);
                ShowOsd("구간 반복 시작(A): " + FormatTime(abPointA));
            }
            else if (abPointB < 0)
            {
                if (pos > abPointA + 0.3)
                {
                    abPointB = pos;
                    btnAbLoop.Content = "A-B 켜짐";
                    ShowOsd("구간 반복 설정: " + FormatTime(abPointA) + " ~ " + FormatTime(abPointB));
                }
            }
            else
            {
                abPointA = -1;
                abPointB = -1;
                btnAbLoop.Content = "A-B 반복";
                ShowOsd("구간 반복 해제");
            }
        }

        private void CycleRepeatMode()
        {
            repeatMode = (repeatMode + 1) % 3;
            if (repeatMode == 0) btnRepeat.Content = "반복: 끔";
            else if (repeatMode == 1) btnRepeat.Content = "반복: 전체";
            else btnRepeat.Content = "반복: 1곡";
            ShowOsd(btnRepeat.Content.ToString());
        }

        private void TakeScreenshot()
        {
            if (currentIndex < 0) return;
            try
            {
                int w = (int)Math.Max(1, Math.Round(stageHost.ActualWidth));
                int h = (int)Math.Max(1, Math.Round(stageHost.ActualHeight));
                var rtb = new RenderTargetBitmap(w, h, 96, 96, PixelFormats.Pbgra32);
                rtb.Render(stageHost);

                string pics = Environment.GetFolderPath(Environment.SpecialFolder.MyPictures);
                if (string.IsNullOrEmpty(pics) || !Directory.Exists(pics))
                {
                    pics = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                }
                string folder = Path.Combine(pics, "WelfaregoPlayer");
                Directory.CreateDirectory(folder);
                string outFile = Path.Combine(folder, "capture_" + DateTime.Now.ToString("yyyyMMdd_HHmmss", CultureInfo.InvariantCulture) + ".png");

                var encoder = new PngBitmapEncoder();
                encoder.Frames.Add(BitmapFrame.Create(rtb));
                using (var fs = new FileStream(outFile, FileMode.Create, FileAccess.Write))
                {
                    encoder.Save(fs);
                }
                ShowOsd("PNG 캡처 저장됨: " + Path.GetFileName(outFile));
            }
            catch (Exception ex)
            {
                ShowOsd("캡처 실패: " + ex.Message);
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
                playlistCol.Width = new GridLength(0);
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

        private void OnKeyDownHandler(object sender, KeyEventArgs e)
        {
            bool ctrl = (Keyboard.Modifiers & ModifierKeys.Control) == ModifierKeys.Control;
            bool shift = (Keyboard.Modifiers & ModifierKeys.Shift) == ModifierKeys.Shift;
            bool alt = (Keyboard.Modifiers & ModifierKeys.Alt) == ModifierKeys.Alt;

            Key key = (e.Key == Key.System) ? e.SystemKey : e.Key;

            if (key == Key.Space) { TogglePause(); e.Handled = true; }
            else if (key == Key.Right) { SeekRelative(ctrl ? 60 : (shift ? 30 : 5)); e.Handled = true; }
            else if (key == Key.Left) { SeekRelative(ctrl ? -60 : (shift ? -30 : -5)); e.Handled = true; }
            else if (key == Key.Up) { AdjustVolume(0.05); e.Handled = true; }
            else if (key == Key.Down) { AdjustVolume(-0.05); e.Handled = true; }
            else if (key == Key.M) { ToggleMute(); e.Handled = true; }
            else if (key == Key.Home) { SeekAbsolute(0); ShowOsd("처음으로 이동"); e.Handled = true; }
            else if (key == Key.Enter || key == Key.F) { ToggleFullscreen(); e.Handled = true; }
            else if (key == Key.Escape && isFullscreen) { ToggleFullscreen(); e.Handled = true; }
            else if (key == Key.C && !ctrl) { AdjustSpeed(0.1); e.Handled = true; }
            else if (key == Key.X && !ctrl) { AdjustSpeed(-0.1); e.Handled = true; }
            else if (key == Key.Z && !ctrl) { SetSpeed(1.0); e.Handled = true; }
            else if (key == Key.R && !ctrl) { RotateVideo90(); e.Handled = true; }
            else if (key == Key.L && !ctrl) { TogglePlaylist(); e.Handled = true; }
            else if (key == Key.T && ctrl) { ToggleAlwaysOnTop(); e.Handled = true; }
            else if (key == Key.O && ctrl) { PickMediaFiles(); e.Handled = true; }
            else if (key == Key.E && ctrl) { TakeScreenshot(); e.Handled = true; }
            else if (key == Key.OemOpenBrackets) { abPointA = mediaElement.Position.TotalSeconds; btnAbLoop.Content = "A " + FormatTime(abPointA); ShowOsd("구간 A: " + FormatTime(abPointA)); e.Handled = true; }
            else if (key == Key.OemCloseBrackets && abPointA >= 0) { double cur = mediaElement.Position.TotalSeconds; if (cur > abPointA + 0.3) { abPointB = cur; btnAbLoop.Content = "A-B 켜짐"; ShowOsd("구간 반복 켜짐"); } e.Handled = true; }
            else if (key == Key.OemPipe) { abPointA = -1; abPointB = -1; btnAbLoop.Content = "A-B 반복"; ShowOsd("구간 반복 해제"); e.Handled = true; }
            else if (key == Key.OemComma) { AdjustSubDelay(-0.1); e.Handled = true; }
            else if (key == Key.OemPeriod) { AdjustSubDelay(0.1); e.Handled = true; }
            else if (key == Key.H && alt) { ToggleSubtitleVisibility(); e.Handled = true; }
            else if (key == Key.PageUp && alt) { AdjustSubFontSize(2); e.Handled = true; }
            else if (key == Key.PageDown && alt) { AdjustSubFontSize(-2); e.Handled = true; }
            else if (key == Key.PageUp && !alt) { PlayPrev(); e.Handled = true; }
            else if (key == Key.PageDown && !alt) { PlayNext(true); e.Handled = true; }
        }

        private void ShowAboutAndShortcuts()
        {
            var dlg = new Window
            {
                Title = "Welfarego PLAYER 2.0.0 — 단축키 및 오픈소스 안내",
                Width = 570,
                Height = 520,
                Owner = this,
                WindowStartupLocation = WindowStartupLocation.CenterOwner,
                ResizeMode = ResizeMode.NoResize,
                Background = new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                Foreground = Brushes.White
            };
            var root = new StackPanel { Margin = new Thickness(20) };
            root.Children.Add(new TextBlock
            {
                Text = "Welfarego PLAYER 2.0.0 (Windows 64-bit)",
                FontSize = 18,
                FontWeight = FontWeights.Bold,
                Foreground = Brushes.White
            });
            root.Children.Add(new TextBlock
            {
                Text = "순수 MIT 오픈소스 · 외부 코덱 0개 · Windows 내장 미디어 엔진(Media Foundation)",
                FontSize = 12,
                Foreground = new SolidColorBrush(Color.FromRgb(165, 180, 252)),
                Margin = new Thickness(0, 4, 0, 12)
            });
            root.Children.Add(new TextBlock
            {
                Text =
                    "■ 주요 단축키 (G사·P사 플레이어 호환)\n" +
                    "  Space: 재생/일시정지  |  ← / →: ±5초 (Shift ±30초, Ctrl ±60초)\n" +
                    "  ↑ / ↓: 볼륨 조절  |  M: 음소거  |  Enter / F / 더블클릭: 전체화면\n" +
                    "  C / X / Z: 배속 빠르게 / 느리게 / 1.0배속  |  [ / ] / \\: A-B 구간 반복\n" +
                    "  R: 90° 화면 회전  |  Ctrl+E: PNG 캡처  |  Ctrl+T: 항상 위 고정\n" +
                    "  < / >: 자막 싱크 ±0.1초  |  Alt+H: 자막 숨김/표시  |  Alt+PgUp/Dn: 자막 크기\n" +
                    "  L: 재생목록 열기/닫기  |  PgUp / PgDn: 이전 / 다음 파일\n\n" +
                    "■ 오픈소스 라이선스 및 상업적 이용 안내\n" +
                    "  • 라이선스: MIT License (개인·영리 기업·소상공인·기관 상업적 무료)\n" +
                    "  • 재생 엔진: Windows OS 기본 내장 Media Foundation (외부 코덱 DLL 미포함)\n" +
                    "  • 정기 갱신: 공식 설치본은 설치 후 6개월 경과 시 실행이 종료되며 무료 재설치로 계속 이용할 수 있습니다.\n" +
                    "  • 전체 소스코드: https://github.com/BUSTUDY/welfarego\n" +
                    "  • 공식 페이지·라이선스 안내서: https://welfarego.co.kr/player",
                FontSize = 12.2,
                LineHeight = 20,
                TextWrapping = TextWrapping.Wrap,
                Foreground = new SolidColorBrush(Color.FromRgb(226, 232, 240))
            });

            var row = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, 18, 0, 0) };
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
            root.Children.Add(row);

            dlg.Content = root;
            dlg.ShowDialog();
        }

        private void SaveCurrentResume()
        {
            if (!string.IsNullOrEmpty(currentMediaPath) && mediaDurationSec > 20)
            {
                ResumeStore.SavePosition(currentMediaPath, mediaElement.Position.TotalSeconds, mediaDurationSec);
            }
        }

        private void CleanupOnClose()
        {
            uiTimer.Stop();
            osdTimer.Stop();
            SaveCurrentResume();
            try
            {
                mediaElement.Stop();
                mediaElement.Close();
            }
            catch { }
        }

        private static string FormatTime(double sec)
        {
            if (double.IsNaN(sec) || double.IsInfinity(sec) || sec < 0) sec = 0;
            int total = (int)sec;
            int h = total / 3600;
            int m = (total % 3600) / 60;
            int s = total % 60;
            if (h > 0) return string.Format(CultureInfo.InvariantCulture, "{0:00}:{1:00}:{2:00}", h, m, s);
            return string.Format(CultureInfo.InvariantCulture, "{0:00}:{1:00}", m, s);
        }
    }
}
