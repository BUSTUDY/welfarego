// SPDX-License-Identifier: MPL-2.0
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;
using WinForms = System.Windows.Forms;

namespace Welfarego.Zip
{
    internal sealed class MainWindow : Window
    {
        private readonly string tempRoot = Path.Combine(Path.GetTempPath(), "WelfaregoZipPreview_" + Process.GetCurrentProcess().Id);
        private string currentArchive;
        private string currentPassword;
        private string currentCodePage = "auto";
        private List<ArchiveEntry> allEntries = new List<ArchiveEntry>();

        private readonly TextBlock txtArchiveTitle;
        private readonly TextBlock txtArchiveMeta;
        private readonly Border riskBanner;
        private readonly TextBlock txtRiskBanner;
        private readonly TextBox txtSearch;
        private readonly ComboBox cmbCodePage;
        private readonly ListView listView;
        private readonly Border emptyOverlay;
        private readonly Border previewPane;
        private readonly TextBlock txtPreviewTitle;
        private readonly Image imgPreview;
        private readonly TextBox txtPreview;
        private readonly TextBlock txtStatus;
        private readonly ColumnDefinition previewCol;

        private static readonly HashSet<string> ImageExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".png", ".jpg", ".jpeg", ".bmp", ".gif", ".ico", ".tif", ".tiff"
        };

        private static readonly HashSet<string> TextExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".txt", ".md", ".csv", ".json", ".xml", ".html", ".htm", ".css", ".js",
            ".py", ".cs", ".ini", ".cfg", ".log", ".yaml", ".yml", ".sql", ".bat", ".ps1", ".smi", ".srt", ".vtt"
        };

        public MainWindow(string initialArchive)
        {
            Title = "Welfarego ZIP";
            Width = 1080;
            Height = 700;
            MinWidth = 780;
            MinHeight = 520;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            Background = new SolidColorBrush(Color.FromRgb(248, 250, 252));
            AllowDrop = true;

            TryLoadWindowIcon();

            var root = new Grid();
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Toolbar
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Archive meta + search
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Security warning banner
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Main content
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Status bar

            // 1. Top Fluent Action Toolbar
            var toolbarBorder = new Border
            {
                Background = Brushes.White,
                BorderBrush = new SolidColorBrush(Color.FromRgb(226, 232, 240)),
                BorderThickness = new Thickness(0, 0, 0, 1),
                Padding = new Thickness(12, 8, 12, 8)
            };
            var toolbar = new WrapPanel { VerticalAlignment = VerticalAlignment.Center };

            toolbar.Children.Add(MakeToolButton("열기", true, delegate { OpenArchivePicker(); }));
            toolbar.Children.Add(MakeToolButton("새 압축", false, delegate { CreateNewArchive(null); }));
            toolbar.Children.Add(MakeSeparator());
            toolbar.Children.Add(MakeToolButton("알아서 풀기", true, delegate { ExtractCurrent("smart"); }));
            toolbar.Children.Add(MakeToolButton("여기에 풀기", false, delegate { ExtractCurrent("here"); }));
            toolbar.Children.Add(MakeToolButton("지정 폴더에 풀기", false, delegate { ExtractCurrent("choose"); }));
            toolbar.Children.Add(MakeToolButton("선택 풀기", false, delegate { ExtractCurrent("selected"); }));
            toolbar.Children.Add(MakeSeparator());
            toolbar.Children.Add(MakeToolButton("무결성 검사", false, delegate { TestCurrentArchive(); }));

            var cpWrap = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(8, 0, 4, 0) };
            cpWrap.Children.Add(new TextBlock
            {
                Text = "한글 인코딩:",
                FontSize = 12,
                Foreground = new SolidColorBrush(Color.FromRgb(71, 85, 105)),
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 0, 5, 0)
            });
            cmbCodePage = new ComboBox { Width = 128, Height = 30, SelectedIndex = 0, FontSize = 12 };
            cmbCodePage.Items.Add("자동 복구 (권장)");
            cmbCodePage.Items.Add("한국어 (CP949)");
            cmbCodePage.Items.Add("UTF-8");
            cmbCodePage.SelectionChanged += delegate
            {
                string next = cmbCodePage.SelectedIndex == 1 ? "cp949" : (cmbCodePage.SelectedIndex == 2 ? "utf8" : "auto");
                if (next != currentCodePage)
                {
                    currentCodePage = next;
                    if (!string.IsNullOrEmpty(currentArchive)) LoadArchive(currentArchive, currentPassword);
                }
            };
            cpWrap.Children.Add(cmbCodePage);
            toolbar.Children.Add(cpWrap);

            toolbar.Children.Add(MakeToolButton("미리보기 토글", false, delegate { TogglePreviewPane(); }));
            toolbar.Children.Add(MakeToolButton("정보", false, delegate { Dialogs.ShowAbout(this); }));

            toolbarBorder.Child = toolbar;
            Grid.SetRow(toolbarBorder, 0);
            root.Children.Add(toolbarBorder);

            // 2. Archive Meta & Search Bar
            var metaBorder = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(241, 245, 249)),
                BorderBrush = new SolidColorBrush(Color.FromRgb(226, 232, 240)),
                BorderThickness = new Thickness(0, 0, 0, 1),
                Padding = new Thickness(14, 8, 14, 8)
            };
            var metaGrid = new Grid();
            metaGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            metaGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var metaStack = new StackPanel();
            txtArchiveTitle = new TextBlock
            {
                Text = "열린 압축 파일 없음",
                FontSize = 14,
                FontWeight = FontWeights.Bold,
                Foreground = new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                TextTrimming = TextTrimming.CharacterEllipsis
            };
            txtArchiveMeta = new TextBlock
            {
                Text = "ZIP · 7Z · RAR · TAR · GZ · XZ · ISO 지원 · 광고 없는 무료 압축 프로그램",
                FontSize = 11.5,
                Foreground = new SolidColorBrush(Color.FromRgb(71, 85, 105)),
                Margin = new Thickness(0, 2, 0, 0)
            };
            metaStack.Children.Add(txtArchiveTitle);
            metaStack.Children.Add(txtArchiveMeta);

            var searchWrap = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            searchWrap.Children.Add(new TextBlock
            {
                Text = "파일 검색:",
                FontSize = 12,
                Foreground = new SolidColorBrush(Color.FromRgb(71, 85, 105)),
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 0, 6, 0)
            });
            txtSearch = new TextBox
            {
                Width = 210,
                Height = 28,
                Padding = new Thickness(8, 3, 8, 3),
                FontSize = 12.5,
                BorderBrush = new SolidColorBrush(Color.FromRgb(203, 213, 225))
            };
            txtSearch.TextChanged += delegate { ApplyFilter(); };
            searchWrap.Children.Add(txtSearch);

            Grid.SetColumn(metaStack, 0);
            Grid.SetColumn(searchWrap, 1);
            metaGrid.Children.Add(metaStack);
            metaGrid.Children.Add(searchWrap);
            metaBorder.Child = metaGrid;
            Grid.SetRow(metaBorder, 1);
            root.Children.Add(metaBorder);

            // 3. Security Risk Banner
            riskBanner = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(254, 242, 242)),
                BorderBrush = new SolidColorBrush(Color.FromRgb(252, 165, 165)),
                BorderThickness = new Thickness(0, 0, 0, 1),
                Padding = new Thickness(14, 8, 14, 8),
                Visibility = Visibility.Collapsed
            };
            txtRiskBanner = new TextBlock
            {
                FontSize = 12.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(Color.FromRgb(185, 28, 28)),
                TextWrapping = TextWrapping.Wrap
            };
            riskBanner.Child = txtRiskBanner;
            Grid.SetRow(riskBanner, 2);
            root.Children.Add(riskBanner);

            // 4. Main Content Grid (ListView + Preview Pane)
            var bodyGrid = new Grid();
            bodyGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            previewCol = new ColumnDefinition { Width = new GridLength(320) };
            bodyGrid.ColumnDefinitions.Add(previewCol);

            var leftHost = new Grid();
            listView = new ListView
            {
                BorderThickness = new Thickness(0),
                Background = Brushes.White,
                SelectionMode = SelectionMode.Extended,
                FontSize = 12.5
            };
            var gv = new GridView();
            gv.Columns.Add(new GridViewColumn { Header = "경로 / 파일명", Width = 320, DisplayMemberBinding = new Binding("DisplayPath") });
            gv.Columns.Add(new GridViewColumn { Header = "크기", Width = 90, DisplayMemberBinding = new Binding("SizeDisplay") });
            gv.Columns.Add(new GridViewColumn { Header = "압축 크기", Width = 90, DisplayMemberBinding = new Binding("PackedDisplay") });
            gv.Columns.Add(new GridViewColumn { Header = "유형", Width = 86, DisplayMemberBinding = new Binding("TypeDisplay") });
            gv.Columns.Add(new GridViewColumn { Header = "수정 날짜", Width = 128, DisplayMemberBinding = new Binding("Modified") });
            gv.Columns.Add(new GridViewColumn { Header = "보안 · 비고", Width = 170, DisplayMemberBinding = new Binding("NoteDisplay") });
            listView.View = gv;
            listView.SelectionChanged += delegate { PreviewSelectedEntry(); };
            listView.MouseDoubleClick += delegate { OpenSelectedEntry(); };

            var ctx = new ContextMenu();
            var miOpen = new MenuItem { Header = "바로 열기 (임시 풀기)" };
            miOpen.Click += delegate { OpenSelectedEntry(); };
            var miExtractSel = new MenuItem { Header = "선택한 파일만 풀기..." };
            miExtractSel.Click += delegate { ExtractCurrent("selected"); };
            var miCopyPath = new MenuItem { Header = "파일 경로 복사" };
            miCopyPath.Click += delegate
            {
                var entry = listView.SelectedItem as ArchiveEntry;
                if (entry != null) Clipboard.SetText(entry.DisplayPath);
            };
            ctx.Items.Add(miOpen);
            ctx.Items.Add(miExtractSel);
            ctx.Items.Add(new Separator());
            ctx.Items.Add(miCopyPath);
            listView.ContextMenu = ctx;

            emptyOverlay = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(248, 250, 252)),
                Padding = new Thickness(30)
            };
            var emptyStack = new StackPanel
            {
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            };
            emptyStack.Children.Add(new TextBlock
            {
                Text = "Welfarego ZIP",
                FontSize = 26,
                FontWeight = FontWeights.Bold,
                Foreground = new SolidColorBrush(Color.FromRgb(15, 118, 110)),
                HorizontalAlignment = HorizontalAlignment.Center
            });
            emptyStack.Children.Add(new TextBlock
            {
                Text = "압축 파일을 이 창에 끌어다 놓거나, 파일·폴더를 끌어와 바로 압축하세요.",
                FontSize = 13.5,
                Foreground = new SolidColorBrush(Color.FromRgb(71, 85, 105)),
                Margin = new Thickness(0, 8, 0, 20),
                HorizontalAlignment = HorizontalAlignment.Center
            });
            var emptyBtns = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center };
            var btnBigOpen = MakeToolButton("압축 파일 열기 (Ctrl+O)", true, delegate { OpenArchivePicker(); });
            btnBigOpen.Height = 40;
            btnBigOpen.Padding = new Thickness(18, 8, 18, 8);
            var btnBigNew = MakeToolButton("새 압축 파일 만들기 (Ctrl+N)", false, delegate { CreateNewArchive(null); });
            btnBigNew.Height = 40;
            btnBigNew.Padding = new Thickness(18, 8, 18, 8);
            emptyBtns.Children.Add(btnBigOpen);
            emptyBtns.Children.Add(btnBigNew);
            emptyStack.Children.Add(emptyBtns);
            emptyOverlay.Child = emptyStack;

            leftHost.Children.Add(listView);
            leftHost.Children.Add(emptyOverlay);
            Grid.SetColumn(leftHost, 0);
            bodyGrid.Children.Add(leftHost);

            // Right Preview Pane
            previewPane = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(248, 250, 252)),
                BorderBrush = new SolidColorBrush(Color.FromRgb(226, 232, 240)),
                BorderThickness = new Thickness(1, 0, 0, 0),
                Padding = new Thickness(12)
            };
            var pvGrid = new Grid();
            pvGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            pvGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

            txtPreviewTitle = new TextBlock
            {
                Text = "즉시 미리보기 (압축 풀기 없음)",
                FontSize = 12.5,
                FontWeight = FontWeights.Bold,
                Foreground = new SolidColorBrush(Color.FromRgb(30, 41, 59)),
                Margin = new Thickness(0, 0, 0, 8),
                TextTrimming = TextTrimming.CharacterEllipsis
            };
            Grid.SetRow(txtPreviewTitle, 0);
            pvGrid.Children.Add(txtPreviewTitle);

            var pvContent = new Grid();
            imgPreview = new Image { Stretch = Stretch.Uniform, Visibility = Visibility.Collapsed };
            txtPreview = new TextBox
            {
                IsReadOnly = true,
                TextWrapping = TextWrapping.Wrap,
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                FontFamily = new FontFamily("Consolas, Malgun Gothic"),
                FontSize = 12,
                Background = Brushes.White,
                BorderBrush = new SolidColorBrush(Color.FromRgb(203, 213, 225)),
                Padding = new Thickness(8),
                Text = "목록에서 사진(PNG·JPG·BMP·GIF)이나 텍스트·CSV·JSON 파일을 클릭하면 압축을 풀지 않고 바로 미리볼 수 있습니다."
            };
            pvContent.Children.Add(txtPreview);
            pvContent.Children.Add(imgPreview);
            Grid.SetRow(pvContent, 1);
            pvGrid.Children.Add(pvContent);

            previewPane.Child = pvGrid;
            Grid.SetColumn(previewPane, 1);
            bodyGrid.Children.Add(previewPane);

            Grid.SetRow(bodyGrid, 3);
            root.Children.Add(bodyGrid);

            // 5. Status Bar
            var statusBorder = new Border
            {
                Background = Brushes.White,
                BorderBrush = new SolidColorBrush(Color.FromRgb(226, 232, 240)),
                BorderThickness = new Thickness(0, 1, 0, 0),
                Padding = new Thickness(14, 6, 14, 6)
            };
            txtStatus = new TextBlock
            {
                Text = "준비 완료 · 7-Zip 26.06 x64 엔진 · 광고 없음 · 개인·기업·기관 상업적 무료 (6개월 정기 갱신)",
                FontSize = 11.5,
                Foreground = new SolidColorBrush(Color.FromRgb(71, 85, 105))
            };
            statusBorder.Child = txtStatus;
            Grid.SetRow(statusBorder, 4);
            root.Children.Add(statusBorder);

            Content = root;

            PreviewKeyDown += OnWindowKeyDown;
            DragOver += OnWindowDragOver;
            Drop += OnWindowDrop;
            Closed += delegate { CleanupTemp(); };

            if (!string.IsNullOrEmpty(initialArchive) && File.Exists(initialArchive))
            {
                Loaded += delegate { LoadArchive(initialArchive, null); };
            }
        }

        private void TryLoadWindowIcon()
        {
            try
            {
                string ico = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "welfarego-zip.ico");
                if (File.Exists(ico))
                {
                    Icon = BitmapFrame.Create(new Uri(ico, UriKind.Absolute));
                }
            }
            catch { }
        }

        private static Button MakeToolButton(string text, bool primary, RoutedEventHandler onClick)
        {
            var btn = new Button
            {
                Content = text,
                Height = 32,
                Padding = new Thickness(12, 4, 12, 4),
                Margin = new Thickness(0, 0, 6, 0),
                FontSize = 12.5,
                FontWeight = primary ? FontWeights.Bold : FontWeights.SemiBold,
                Background = primary
                    ? new SolidColorBrush(Color.FromRgb(15, 118, 110))
                    : new SolidColorBrush(Color.FromRgb(241, 245, 249)),
                Foreground = primary ? Brushes.White : new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                BorderBrush = primary
                    ? new SolidColorBrush(Color.FromRgb(15, 118, 110))
                    : new SolidColorBrush(Color.FromRgb(203, 213, 225)),
                BorderThickness = new Thickness(1),
                Cursor = Cursors.Hand
            };
            btn.Click += onClick;
            return btn;
        }

        private static Border MakeSeparator()
        {
            return new Border
            {
                Width = 1,
                Height = 22,
                Background = new SolidColorBrush(Color.FromRgb(203, 213, 225)),
                Margin = new Thickness(4, 0, 10, 0)
            };
        }

        private void OnWindowKeyDown(object sender, KeyEventArgs e)
        {
            if ((Keyboard.Modifiers & ModifierKeys.Control) == ModifierKeys.Control)
            {
                if (e.Key == Key.O) { OpenArchivePicker(); e.Handled = true; }
                else if (e.Key == Key.N) { CreateNewArchive(null); e.Handled = true; }
                else if (e.Key == Key.E) { ExtractCurrent("smart"); e.Handled = true; }
                else if (e.Key == Key.T) { TestCurrentArchive(); e.Handled = true; }
                else if (e.Key == Key.F) { txtSearch.Focus(); e.Handled = true; }
            }
        }

        private void OnWindowDragOver(object sender, DragEventArgs e)
        {
            e.Effects = e.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None;
            e.Handled = true;
        }

        private void OnWindowDrop(object sender, DragEventArgs e)
        {
            if (!e.Data.GetDataPresent(DataFormats.FileDrop)) return;
            var dropped = e.Data.GetData(DataFormats.FileDrop) as string[];
            if (dropped == null || dropped.Length == 0) return;

            if (dropped.Length == 1 && File.Exists(dropped[0]) && ArchiveEngine.IsArchiveFile(dropped[0]))
            {
                LoadArchive(dropped[0], null);
            }
            else
            {
                CreateNewArchive(dropped);
            }
        }

        private void TogglePreviewPane()
        {
            if (previewPane.Visibility == Visibility.Visible)
            {
                previewPane.Visibility = Visibility.Collapsed;
                previewCol.Width = new GridLength(0);
            }
            else
            {
                previewPane.Visibility = Visibility.Visible;
                previewCol.Width = new GridLength(320);
            }
        }

        private void OpenArchivePicker()
        {
            var ofd = new OpenFileDialog
            {
                Title = "압축 파일 열기 — Welfarego ZIP",
                Filter = "모든 압축 파일|*.zip;*.7z;*.rar;*.tar;*.gz;*.tgz;*.bz2;*.xz;*.iso;*.cab;*.zst;*.wim|ZIP 파일 (*.zip)|*.zip|7Z 파일 (*.7z)|*.7z|RAR 파일 (*.rar)|*.rar|모든 파일 (*.*)|*.*"
            };
            if (ofd.ShowDialog(this) == true)
            {
                LoadArchive(ofd.FileName, null);
            }
        }

        public void LoadArchive(string path, string password)
        {
            ArchiveListResult res = ArchiveEngine.ListArchive(path, currentCodePage, password);
            if (res.RequiresPassword)
            {
                string pw = Dialogs.PromptPassword(this, "암호로 보호된 압축 파일입니다. 비밀번호를 입력하세요.");
                if (pw == null) return;
                res = ArchiveEngine.ListArchive(path, currentCodePage, pw);
                password = pw;
            }

            if (!string.IsNullOrEmpty(res.ErrorMessage))
            {
                MessageBox.Show(this, res.ErrorMessage, "Welfarego ZIP", MessageBoxButton.OK, MessageBoxImage.Error);
                return;
            }

            currentArchive = path;
            currentPassword = password;
            allEntries = res.Entries;
            emptyOverlay.Visibility = Visibility.Collapsed;

            Title = Path.GetFileName(path) + " — Welfarego ZIP";
            txtArchiveTitle.Text = Path.GetFileName(path) + "   (" + path + ")";
            string cpNote = res.AutoFixedKorean ? " · 한글 파일명(CP949) 자동 복구됨" : "";
            long archBytes = new FileInfo(path).Length;
            txtArchiveMeta.Text = string.Format(
                "항목 {0}개 · 원본 {1} · 압축 파일 {2}{3}",
                allEntries.Count,
                ArchiveEngine.FormatBytes(res.TotalSize),
                ArchiveEngine.FormatBytes(archBytes),
                cpNote);

            if (res.DangerousCount > 0)
            {
                riskBanner.Visibility = Visibility.Visible;
                txtRiskBanner.Text = string.Format(
                    "보안 주의: 이 압축 파일 안에 실행 가능한 파일 또는 위장 확장자 파일이 {0}개 포함되어 있습니다. 신뢰할 수 있는 출처인지 꼭 확인하세요.",
                    res.DangerousCount);
            }
            else
            {
                riskBanner.Visibility = Visibility.Collapsed;
            }

            ApplyFilter();
            txtStatus.Text = string.Format("불러오기 완료 · {0}개 항목{1}", allEntries.Count, cpNote);
        }

        private void ApplyFilter()
        {
            string q = (txtSearch.Text ?? "").Trim();
            if (q.Length == 0)
            {
                listView.ItemsSource = allEntries;
                return;
            }
            var filtered = new List<ArchiveEntry>();
            for (int i = 0; i < allEntries.Count; i++)
            {
                if (allEntries[i].DisplayPath.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    filtered.Add(allEntries[i]);
                }
            }
            listView.ItemsSource = filtered;
        }

        private void ExtractCurrent(string mode)
        {
            if (string.IsNullOrEmpty(currentArchive))
            {
                OpenArchivePicker();
                return;
            }

            List<string> selectedPaths = null;
            if (mode == "selected")
            {
                selectedPaths = new List<string>();
                foreach (object item in listView.SelectedItems)
                {
                    var entry = item as ArchiveEntry;
                    if (entry != null) selectedPaths.Add(entry.RawPath);
                }
                if (selectedPaths.Count == 0)
                {
                    MessageBox.Show(this, "먼저 풀고 싶은 파일을 목록에서 선택해 주세요.", "Welfarego ZIP", MessageBoxButton.OK, MessageBoxImage.Information);
                    return;
                }
            }

            string targetDir;
            string parentDir = Path.GetDirectoryName(currentArchive) ?? Environment.CurrentDirectory;
            if (mode == "smart")
            {
                targetDir = ArchiveEngine.ComputeSmartExtractTarget(currentArchive, allEntries);
            }
            else if (mode == "here")
            {
                targetDir = parentDir;
            }
            else
            {
                using (var fbd = new WinForms.FolderBrowserDialog
                {
                    Description = "압축을 풀 대상 폴더를 선택하세요.",
                    SelectedPath = parentDir
                })
                {
                    if (fbd.ShowDialog() != WinForms.DialogResult.OK || string.IsNullOrEmpty(fbd.SelectedPath)) return;
                    targetDir = fbd.SelectedPath;
                }
            }

            string pw = currentPassword;
            while (true)
            {
                OperationResult res = Dialogs.RunWithProgress(
                    this,
                    "압축 푸는 중",
                    Path.GetFileName(currentArchive) + " → " + targetDir,
                    delegate(Action<int, string> onProgress, System.Threading.CancellationToken token)
                    {
                        return ArchiveEngine.ExtractArchive(currentArchive, targetDir, selectedPaths, currentCodePage, pw, onProgress, token);
                    });

                if (res.WrongPassword)
                {
                    pw = Dialogs.PromptPassword(this, "암호가 필요한 파일이 있습니다. 비밀번호를 입력하세요.");
                    if (pw == null) return;
                    currentPassword = pw;
                    continue;
                }
                if (res.Cancelled)
                {
                    txtStatus.Text = "압축 해제가 취소되었습니다.";
                    return;
                }
                if (!res.Success)
                {
                    MessageBox.Show(this, res.Message, "Welfarego ZIP", MessageBoxButton.OK, MessageBoxImage.Error);
                    return;
                }

                txtStatus.Text = res.Message;
                if (MessageBox.Show(this, res.Message + "\n\n추출된 폴더를 열까요?", "압축 해제 완료", MessageBoxButton.YesNo, MessageBoxImage.Information) == MessageBoxResult.Yes)
                {
                    Process.Start("explorer.exe", targetDir);
                }
                return;
            }
        }

        private void CreateNewArchive(IEnumerable<string> initialInputs)
        {
            CreateArchiveOptions opt = Dialogs.ShowCreateDialog(this, initialInputs);
            if (opt == null) return;

            OperationResult res = Dialogs.RunWithProgress(
                this,
                "압축 파일 만드는 중",
                Path.GetFileName(opt.OutputPath),
                delegate(Action<int, string> onProgress, System.Threading.CancellationToken token)
                {
                    return ArchiveEngine.CompressFiles(
                        opt.Inputs, opt.OutputPath, opt.Format, opt.Level,
                        opt.Password, opt.EncryptHeaders, opt.SplitVolume, onProgress, token);
                });

            if (res.Cancelled)
            {
                txtStatus.Text = "압축 작업이 취소되었습니다.";
                return;
            }
            if (!res.Success)
            {
                MessageBox.Show(this, res.Message, "Welfarego ZIP", MessageBoxButton.OK, MessageBoxImage.Error);
                return;
            }

            txtStatus.Text = res.Message;
            if (File.Exists(opt.OutputPath))
            {
                LoadArchive(opt.OutputPath, string.IsNullOrEmpty(opt.Password) ? null : opt.Password);
            }
            MessageBox.Show(this, res.Message, "압축 완료", MessageBoxButton.OK, MessageBoxImage.Information);
        }

        private void TestCurrentArchive()
        {
            if (string.IsNullOrEmpty(currentArchive)) return;
            OperationResult res = Dialogs.RunWithProgress(
                this,
                "무결성 검사 중",
                Path.GetFileName(currentArchive),
                delegate(Action<int, string> onProgress, System.Threading.CancellationToken token)
                {
                    return ArchiveEngine.TestArchive(currentArchive, currentPassword, onProgress, token);
                });
            MessageBox.Show(this, res.Message, "압축 파일 검사", MessageBoxButton.OK,
                res.Success ? MessageBoxImage.Information : MessageBoxImage.Warning);
        }

        private void PreviewSelectedEntry()
        {
            if (previewPane.Visibility != Visibility.Visible) return;
            var entry = listView.SelectedItem as ArchiveEntry;
            if (entry == null || entry.IsFolder || string.IsNullOrEmpty(currentArchive))
            {
                return;
            }

            txtPreviewTitle.Text = "미리보기 · " + entry.FileName;
            imgPreview.Visibility = Visibility.Collapsed;
            txtPreview.Visibility = Visibility.Visible;

            if (entry.IsDangerous)
            {
                txtPreview.Text = "[보안 경고] 실행 가능 파일(" + entry.RiskReason + ")은 안전을 위해 자동 미리보기를 차단했습니다.";
                return;
            }
            if (entry.Size > 15 * 1024 * 1024)
            {
                txtPreview.Text = "파일 크기(" + entry.SizeDisplay + ")가 15MB를 초과하여 즉시 미리보기를 생략했습니다.";
                return;
            }

            bool isImg = ImageExts.Contains(entry.Extension ?? "");
            bool isTxt = TextExts.Contains(entry.Extension ?? "");
            if (!isImg && !isTxt)
            {
                txtPreview.Text = string.Format(
                    "파일명: {0}\n크기: {1}\n수정일: {2}\n\n이 형식은 더블클릭하면 연결된 프로그램으로 바로 열 수 있습니다.",
                    entry.DisplayPath, entry.SizeDisplay, entry.Modified);
                return;
            }

            string extracted = ArchiveEngine.ExtractSingleForPreview(
                currentArchive, entry.RawPath, tempRoot, currentCodePage, currentPassword);
            if (string.IsNullOrEmpty(extracted) || !File.Exists(extracted))
            {
                txtPreview.Text = "미리보기 파일을 불러오지 못했습니다. (암호가 필요한 경우 먼저 비밀번호를 입력해 주세요.)";
                return;
            }

            if (isImg)
            {
                try
                {
                    var bmp = new BitmapImage();
                    bmp.BeginInit();
                    bmp.CacheOption = BitmapCacheOption.OnLoad;
                    bmp.UriSource = new Uri(extracted, UriKind.Absolute);
                    bmp.EndInit();
                    bmp.Freeze();
                    imgPreview.Source = bmp;
                    txtPreview.Visibility = Visibility.Collapsed;
                    imgPreview.Visibility = Visibility.Visible;
                }
                catch
                {
                    txtPreview.Text = "이미지를 미리볼 수 없는 형식입니다.";
                }
            }
            else
            {
                try
                {
                    byte[] raw = File.ReadAllBytes(extracted);
                    int len = Math.Min(raw.Length, 256 * 1024);
                    string text = DecodeBestKoreanText(raw, len);
                    if (raw.Length > len) text += "\n\n... (앞 256KB만 표시됨)";
                    txtPreview.Text = text;
                }
                catch
                {
                    txtPreview.Text = "텍스트를 읽을 수 없습니다.";
                }
            }
        }

        private static string DecodeBestKoreanText(byte[] bytes, int count)
        {
            if (count >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF)
            {
                return Encoding.UTF8.GetString(bytes, 3, count - 3);
            }
            try
            {
                var strictUtf8 = new UTF8Encoding(false, true);
                return strictUtf8.GetString(bytes, 0, count);
            }
            catch
            {
                return Encoding.GetEncoding(949).GetString(bytes, 0, count);
            }
        }

        private void OpenSelectedEntry()
        {
            var entry = listView.SelectedItem as ArchiveEntry;
            if (entry == null || entry.IsFolder || string.IsNullOrEmpty(currentArchive)) return;
            if (entry.IsDangerous)
            {
                if (MessageBox.Show(this,
                    "주의: '" + entry.FileName + "'은(는) " + entry.RiskReason + "입니다.\n출처가 확실한 경우에만 실행하세요. 계속 열까요?",
                    "보안 경고 — Welfarego ZIP", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes)
                {
                    return;
                }
            }

            string extracted = ArchiveEngine.ExtractSingleForPreview(
                currentArchive, entry.RawPath, tempRoot, currentCodePage, currentPassword);
            if (!string.IsNullOrEmpty(extracted) && File.Exists(extracted))
            {
                Process.Start(new ProcessStartInfo(extracted) { UseShellExecute = true });
            }
        }

        private void CleanupTemp()
        {
            try
            {
                if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
            }
            catch { }
        }
    }
}
