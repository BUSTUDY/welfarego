// SPDX-License-Identifier: MPL-2.0
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Microsoft.Win32;
using WinForms = System.Windows.Forms;

namespace Welfarego.Zip
{
    internal sealed class CreateArchiveOptions
    {
        public List<string> Inputs { get; set; }
        public string OutputPath { get; set; }
        public string Format { get; set; }
        public int Level { get; set; }
        public string Password { get; set; }
        public bool EncryptHeaders { get; set; }
        public string SplitVolume { get; set; }
    }

    internal static class Dialogs
    {
        public static string PromptPassword(Window owner, string promptText)
        {
            var dlg = new Window
            {
                Title = "비밀번호 입력 — Welfarego ZIP",
                Width = 410,
                Height = 220,
                WindowStartupLocation = owner != null ? WindowStartupLocation.CenterOwner : WindowStartupLocation.CenterScreen,
                ResizeMode = ResizeMode.NoResize,
                Background = Brushes.White,
                Owner = owner
            };

            var root = new StackPanel { Margin = new Thickness(20) };
            root.Children.Add(new TextBlock
            {
                Text = string.IsNullOrEmpty(promptText) ? "압축 파일 비밀번호를 입력하세요." : promptText,
                FontSize = 13.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 0, 0, 12)
            });

            var pwBox = new PasswordBox { Height = 34, FontSize = 13.5, Padding = new Thickness(8, 5, 8, 5) };
            var txtBox = new TextBox { Height = 34, FontSize = 13.5, Padding = new Thickness(8, 5, 8, 5), Visibility = Visibility.Collapsed };
            root.Children.Add(pwBox);
            root.Children.Add(txtBox);

            var chkShow = new CheckBox { Content = "비밀번호 표시", Margin = new Thickness(0, 8, 0, 14), FontSize = 12 };
            chkShow.Checked += delegate
            {
                txtBox.Text = pwBox.Password;
                pwBox.Visibility = Visibility.Collapsed;
                txtBox.Visibility = Visibility.Visible;
            };
            chkShow.Unchecked += delegate
            {
                pwBox.Password = txtBox.Text;
                txtBox.Visibility = Visibility.Collapsed;
                pwBox.Visibility = Visibility.Visible;
            };
            root.Children.Add(chkShow);

            var btnRow = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
            var btnCancel = new Button { Content = "취소", Width = 80, Height = 32, Margin = new Thickness(0, 0, 8, 0), IsCancel = true };
            var btnOk = new Button
            {
                Content = "확인",
                Width = 90,
                Height = 32,
                IsDefault = true,
                Background = new SolidColorBrush(Color.FromRgb(15, 118, 110)),
                Foreground = Brushes.White,
                BorderThickness = new Thickness(0)
            };
            btnOk.Click += delegate { dlg.DialogResult = true; dlg.Close(); };
            btnRow.Children.Add(btnCancel);
            btnRow.Children.Add(btnOk);
            root.Children.Add(btnRow);

            dlg.Content = root;
            dlg.Loaded += delegate { pwBox.Focus(); };
            if (dlg.ShowDialog() == true)
            {
                return chkShow.IsChecked == true ? txtBox.Text : pwBox.Password;
            }
            return null;
        }

        public static CreateArchiveOptions ShowCreateDialog(Window owner, IEnumerable<string> initialInputs)
        {
            var inputs = new List<string>();
            if (initialInputs != null)
            {
                foreach (string p in initialInputs)
                {
                    if (!string.IsNullOrEmpty(p) && (File.Exists(p) || Directory.Exists(p)))
                    {
                        inputs.Add(p);
                    }
                }
            }

            string defaultOut = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                "새_압축파일.zip");
            if (inputs.Count > 0)
            {
                string first = inputs[0].TrimEnd('\\', '/');
                string parent = Path.GetDirectoryName(first);
                string stem = Directory.Exists(first) ? Path.GetFileName(first) : Path.GetFileNameWithoutExtension(first);
                if (!string.IsNullOrEmpty(parent) && !string.IsNullOrEmpty(stem))
                {
                    defaultOut = Path.Combine(parent, stem + ".zip");
                }
            }

            var dlg = new Window
            {
                Title = "새 압축 파일 만들기 — Welfarego ZIP",
                Width = 560,
                Height = 560,
                WindowStartupLocation = owner != null ? WindowStartupLocation.CenterOwner : WindowStartupLocation.CenterScreen,
                ResizeMode = ResizeMode.NoResize,
                Background = Brushes.White,
                Owner = owner
            };

            var root = new StackPanel { Margin = new Thickness(20) };

            root.Children.Add(new TextBlock
            {
                Text = "압축할 파일 및 폴더",
                FontWeight = FontWeights.Bold,
                FontSize = 13,
                Foreground = new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                Margin = new Thickness(0, 0, 0, 6)
            });

            var listBox = new ListBox { Height = 128, BorderBrush = new SolidColorBrush(Color.FromRgb(203, 213, 225)) };
            foreach (string item in inputs) listBox.Items.Add(item);
            root.Children.Add(listBox);

            var listBtns = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 6, 0, 14) };
            var btnAddFiles = new Button { Content = "파일 추가", Padding = new Thickness(10, 4, 10, 4), Margin = new Thickness(0, 0, 6, 0) };
            var btnAddFolder = new Button { Content = "폴더 추가", Padding = new Thickness(10, 4, 10, 4), Margin = new Thickness(0, 0, 6, 0) };
            var btnRemove = new Button { Content = "선택 제거", Padding = new Thickness(10, 4, 10, 4) };
            listBtns.Children.Add(btnAddFiles);
            listBtns.Children.Add(btnAddFolder);
            listBtns.Children.Add(btnRemove);
            root.Children.Add(listBtns);

            root.Children.Add(new TextBlock { Text = "저장 위치 및 파일명", FontWeight = FontWeights.Bold, FontSize = 12.5, Margin = new Thickness(0, 0, 0, 4) });
            var outGrid = new Grid { Margin = new Thickness(0, 0, 0, 12) };
            outGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            outGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var txtOut = new TextBox { Text = defaultOut, Height = 32, Padding = new Thickness(8, 5, 8, 5) };
            var btnBrowse = new Button { Content = "찾아보기...", Width = 92, Height = 32, Margin = new Thickness(8, 0, 0, 0) };
            Grid.SetColumn(btnBrowse, 1);
            outGrid.Children.Add(txtOut);
            outGrid.Children.Add(btnBrowse);
            root.Children.Add(outGrid);

            var optGrid = new Grid { Margin = new Thickness(0, 0, 0, 12) };
            optGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            optGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(14) });
            optGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            optGrid.RowDefinitions.Add(new RowDefinition());
            optGrid.RowDefinitions.Add(new RowDefinition());
            optGrid.RowDefinitions.Add(new RowDefinition());
            optGrid.RowDefinitions.Add(new RowDefinition());

            var lblFmt = new TextBlock { Text = "압축 형식", FontWeight = FontWeights.SemiBold, FontSize = 12, Margin = new Thickness(0, 0, 0, 4) };
            var cmbFmt = new ComboBox { Height = 30, SelectedIndex = 0 };
            cmbFmt.Items.Add("ZIP (호환성 최강 · 권장)");
            cmbFmt.Items.Add("7Z (초고압축)");
            cmbFmt.Items.Add("TAR (무압축 묶음)");

            var lblLvl = new TextBlock { Text = "압축 수준", FontWeight = FontWeights.SemiBold, FontSize = 12, Margin = new Thickness(0, 0, 0, 4) };
            var cmbLvl = new ComboBox { Height = 30, SelectedIndex = 2 };
            cmbLvl.Items.Add("무압축 (가장 빠름)");
            cmbLvl.Items.Add("빠른 압축");
            cmbLvl.Items.Add("표준 압축 (권장)");
            cmbLvl.Items.Add("최대 압축 (용량 최소)");

            var lblSplit = new TextBlock { Text = "분할 압축 (이메일 첨부용)", FontWeight = FontWeights.SemiBold, FontSize = 12, Margin = new Thickness(0, 10, 0, 4) };
            var cmbSplit = new ComboBox { Height = 30, SelectedIndex = 0 };
            cmbSplit.Items.Add("분할 안 함");
            cmbSplit.Items.Add("10 MB (일반 메일)");
            cmbSplit.Items.Add("20 MB (네이버·구글 메일)");
            cmbSplit.Items.Add("100 MB (대용량 분할)");
            cmbSplit.Items.Add("700 MB");

            var lblPw = new TextBlock { Text = "AES-256 암호 설정 (선택)", FontWeight = FontWeights.SemiBold, FontSize = 12, Margin = new Thickness(0, 10, 0, 4) };
            var pwBox = new PasswordBox { Height = 30, Padding = new Thickness(6, 4, 6, 4) };

            Grid.SetRow(lblFmt, 0); Grid.SetColumn(lblFmt, 0);
            Grid.SetRow(cmbFmt, 1); Grid.SetColumn(cmbFmt, 0);
            Grid.SetRow(lblLvl, 0); Grid.SetColumn(lblLvl, 2);
            Grid.SetRow(cmbLvl, 1); Grid.SetColumn(cmbLvl, 2);
            Grid.SetRow(lblSplit, 2); Grid.SetColumn(lblSplit, 0);
            Grid.SetRow(cmbSplit, 3); Grid.SetColumn(cmbSplit, 0);
            Grid.SetRow(lblPw, 2); Grid.SetColumn(lblPw, 2);
            Grid.SetRow(pwBox, 3); Grid.SetColumn(pwBox, 2);

            optGrid.Children.Add(lblFmt);
            optGrid.Children.Add(cmbFmt);
            optGrid.Children.Add(lblLvl);
            optGrid.Children.Add(cmbLvl);
            optGrid.Children.Add(lblSplit);
            optGrid.Children.Add(cmbSplit);
            optGrid.Children.Add(lblPw);
            optGrid.Children.Add(pwBox);
            root.Children.Add(optGrid);

            var chkHeader = new CheckBox
            {
                Content = "7Z 형식 사용 시 파일 목록(파일명)까지 암호화 (-mhe=on)",
                FontSize = 12,
                IsChecked = true,
                Margin = new Thickness(0, 2, 0, 16)
            };
            root.Children.Add(chkHeader);

            cmbFmt.SelectionChanged += delegate
            {
                string ext = cmbFmt.SelectedIndex == 1 ? ".7z" : (cmbFmt.SelectedIndex == 2 ? ".tar" : ".zip");
                string cur = txtOut.Text.Trim();
                if (!string.IsNullOrEmpty(cur))
                {
                    txtOut.Text = Path.ChangeExtension(cur, ext);
                }
            };

            btnAddFiles.Click += delegate
            {
                var ofd = new OpenFileDialog { Multiselect = true, Title = "압축할 파일 선택" };
                if (ofd.ShowDialog(dlg) == true)
                {
                    foreach (string fn in ofd.FileNames)
                    {
                        if (!listBox.Items.Contains(fn)) listBox.Items.Add(fn);
                    }
                    if (listBox.Items.Count > 0 && txtOut.Text.EndsWith("새_압축파일.zip"))
                    {
                        string f0 = (string)listBox.Items[0];
                        txtOut.Text = Path.Combine(Path.GetDirectoryName(f0), Path.GetFileNameWithoutExtension(f0) + ".zip");
                    }
                }
            };

            btnAddFolder.Click += delegate
            {
                using (var fbd = new WinForms.FolderBrowserDialog { Description = "압축할 폴더를 선택하세요." })
                {
                    if (fbd.ShowDialog() == WinForms.DialogResult.OK && !string.IsNullOrEmpty(fbd.SelectedPath))
                    {
                        if (!listBox.Items.Contains(fbd.SelectedPath)) listBox.Items.Add(fbd.SelectedPath);
                    }
                }
            };

            btnRemove.Click += delegate
            {
                if (listBox.SelectedItem != null) listBox.Items.Remove(listBox.SelectedItem);
            };

            btnBrowse.Click += delegate
            {
                var sfd = new SaveFileDialog
                {
                    Title = "압축 파일 저장 위치",
                    FileName = Path.GetFileName(txtOut.Text),
                    Filter = "ZIP 압축 (*.zip)|*.zip|7Z 초고압축 (*.7z)|*.7z|TAR 묶음 (*.tar)|*.tar"
                };
                if (sfd.ShowDialog(dlg) == true) txtOut.Text = sfd.FileName;
            };

            var footer = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
            var btnCancel = new Button { Content = "취소", Width = 86, Height = 34, Margin = new Thickness(0, 0, 8, 0), IsCancel = true };
            var btnStart = new Button
            {
                Content = "압축 시작",
                Width = 114,
                Height = 34,
                IsDefault = true,
                FontWeight = FontWeights.Bold,
                Background = new SolidColorBrush(Color.FromRgb(15, 118, 110)),
                Foreground = Brushes.White,
                BorderThickness = new Thickness(0)
            };
            btnStart.Click += delegate
            {
                if (listBox.Items.Count == 0)
                {
                    MessageBox.Show(dlg, "압축할 파일이나 폴더를 1개 이상 추가해 주세요.", "Welfarego ZIP", MessageBoxButton.OK, MessageBoxImage.Warning);
                    return;
                }
                if (string.IsNullOrWhiteSpace(txtOut.Text))
                {
                    MessageBox.Show(dlg, "저장할 압축 파일 경로를 입력해 주세요.", "Welfarego ZIP", MessageBoxButton.OK, MessageBoxImage.Warning);
                    return;
                }
                dlg.DialogResult = true;
                dlg.Close();
            };
            footer.Children.Add(btnCancel);
            footer.Children.Add(btnStart);
            root.Children.Add(footer);

            dlg.Content = root;
            if (dlg.ShowDialog() != true) return null;

            string fmtVal = cmbFmt.SelectedIndex == 1 ? "7z" : (cmbFmt.SelectedIndex == 2 ? "tar" : "zip");
            int[] levels = { 0, 3, 5, 9 };
            string[] splits = { "", "10m", "20m", "100m", "700m" };
            var selected = new List<string>();
            foreach (object it in listBox.Items) selected.Add(it.ToString());

            return new CreateArchiveOptions
            {
                Inputs = selected,
                OutputPath = txtOut.Text.Trim(),
                Format = fmtVal,
                Level = levels[Math.Max(0, cmbLvl.SelectedIndex)],
                Password = pwBox.Password,
                EncryptHeaders = chkHeader.IsChecked == true,
                SplitVolume = splits[Math.Max(0, cmbSplit.SelectedIndex)]
            };
        }

        public static OperationResult RunWithProgress(
            Window owner,
            string title,
            string subtitle,
            Func<Action<int, string>, CancellationToken, OperationResult> work)
        {
            var cts = new CancellationTokenSource();
            OperationResult finalResult = null;

            var dlg = new Window
            {
                Title = title + " — Welfarego ZIP",
                Width = 460,
                Height = 195,
                WindowStartupLocation = owner != null ? WindowStartupLocation.CenterOwner : WindowStartupLocation.CenterScreen,
                ResizeMode = ResizeMode.NoResize,
                Background = Brushes.White,
                Owner = owner
            };

            var root = new StackPanel { Margin = new Thickness(20) };
            var lblHead = new TextBlock
            {
                Text = subtitle,
                FontWeight = FontWeights.Bold,
                FontSize = 13.5,
                Foreground = new SolidColorBrush(Color.FromRgb(15, 23, 42)),
                TextTrimming = TextTrimming.CharacterEllipsis
            };
            var lblDetail = new TextBlock
            {
                Text = "준비 중...",
                FontSize = 12,
                Foreground = new SolidColorBrush(Color.FromRgb(71, 85, 105)),
                Margin = new Thickness(0, 6, 0, 10),
                TextTrimming = TextTrimming.CharacterEllipsis
            };
            var bar = new ProgressBar
            {
                Height = 14,
                Minimum = 0,
                Maximum = 100,
                IsIndeterminate = true,
                Foreground = new SolidColorBrush(Color.FromRgb(15, 118, 110))
            };
            var btnCancel = new Button
            {
                Content = "취소",
                Width = 86,
                Height = 30,
                HorizontalAlignment = HorizontalAlignment.Right,
                Margin = new Thickness(0, 14, 0, 0)
            };
            btnCancel.Click += delegate
            {
                btnCancel.IsEnabled = false;
                lblDetail.Text = "작업을 취소하는 중...";
                cts.Cancel();
            };

            root.Children.Add(lblHead);
            root.Children.Add(lblDetail);
            root.Children.Add(bar);
            root.Children.Add(btnCancel);
            dlg.Content = root;

            dlg.Loaded += delegate
            {
                var worker = new Thread(delegate()
                {
                    try
                    {
                        finalResult = work(delegate(int pct, string msg)
                        {
                            dlg.Dispatcher.BeginInvoke(new Action(delegate()
                            {
                                bar.IsIndeterminate = false;
                                bar.Value = pct;
                                lblDetail.Text = string.Format("{0}% · {1}", pct, msg);
                            }));
                        }, cts.Token);
                    }
                    catch (Exception ex)
                    {
                        finalResult = new OperationResult { Success = false, Message = ex.Message };
                    }
                    finally
                    {
                        dlg.Dispatcher.BeginInvoke(new Action(delegate()
                        {
                            dlg.Close();
                        }));
                    }
                });
                worker.IsBackground = true;
                worker.Start();
            };

            dlg.ShowDialog();
            cts.Dispose();
            return finalResult ?? new OperationResult { Success = false, Message = "작업이 중단되었습니다." };
        }

        public static void ShowAbout(Window owner)
        {
            var dlg = new Window
            {
                Title = "Welfarego ZIP 정보 · 오픈소스 라이선스",
                Width = 480,
                Height = 360,
                WindowStartupLocation = owner != null ? WindowStartupLocation.CenterOwner : WindowStartupLocation.CenterScreen,
                ResizeMode = ResizeMode.NoResize,
                Background = Brushes.White,
                Owner = owner
            };
            var root = new StackPanel { Margin = new Thickness(22) };
            root.Children.Add(new TextBlock
            {
                Text = "Welfarego ZIP 1.0.0 (Windows 64-bit)",
                FontSize = 18,
                FontWeight = FontWeights.Bold,
                Foreground = new SolidColorBrush(Color.FromRgb(15, 118, 110))
            });
            root.Children.Add(new TextBlock
            {
                Text = "개인·기업·기관 상업적 무료 초경량 압축 프로그램",
                FontSize = 12.5,
                Foreground = new SolidColorBrush(Color.FromRgb(71, 85, 105)),
                Margin = new Thickness(0, 4, 0, 14)
            });
            root.Children.Add(new TextBlock
            {
                Text =
                    "• 압축 엔진: 7-Zip 26.06 x64 공식 바이너리 (GNU LGPL-2.1+ · BSD-3-Clause · unRAR 해제 전용)\n" +
                    "• UI · 탐색기 연동 · 설치기: Welfarego ZIP (MPL-2.0)\n" +
                    "• 상업적 이용: MPL-2.0 · LGPL-2.1+ 오픈소스 라이선스 조건에 따라 개인·기업·기관 무료 이용 가능\n" +
                    "• 정기 갱신: 공식 설치본은 설치 후 6개월 경과 시 실행이 종료되며 무료 재설치로 계속 사용할 수 있습니다.\n" +
                    "• 개인정보 보호: 100% 오프라인 동작 · 텔레메트리 미수집\n" +
                    "• 소스코드 공개: https://github.com/BUSTUDY/welfarego\n" +
                    "• 오픈소스 라이선스 안내: https://welfarego.co.kr/zip",
                FontSize = 12.5,
                LineHeight = 22,
                TextWrapping = TextWrapping.Wrap,
                Foreground = new SolidColorBrush(Color.FromRgb(30, 41, 59))
            });

            var row = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, 20, 0, 0) };
            var btnLegal = new Button { Content = "라이선스 폴더 열기", Padding = new Thickness(12, 6, 12, 6), Margin = new Thickness(0, 0, 8, 0) };
            btnLegal.Click += delegate
            {
                string legal = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "welfarego-legal");
                if (Directory.Exists(legal)) Process.Start("explorer.exe", legal);
            };
            var btnWeb = new Button { Content = "공식 페이지", Padding = new Thickness(12, 6, 12, 6), Margin = new Thickness(0, 0, 8, 0) };
            btnWeb.Click += delegate { Process.Start(new ProcessStartInfo("https://welfarego.co.kr/zip") { UseShellExecute = true }); };
            var btnClose = new Button
            {
                Content = "닫기",
                Width = 80,
                Height = 32,
                IsDefault = true,
                Background = new SolidColorBrush(Color.FromRgb(15, 118, 110)),
                Foreground = Brushes.White,
                BorderThickness = new Thickness(0)
            };
            btnClose.Click += delegate { dlg.Close(); };
            row.Children.Add(btnLegal);
            row.Children.Add(btnWeb);
            row.Children.Add(btnClose);
            root.Children.Add(row);

            dlg.Content = root;
            dlg.ShowDialog();
        }
    }
}
