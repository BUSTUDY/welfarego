// SPDX-License-Identifier: MPL-2.0
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace Welfarego.Office.Launcher
{
    internal sealed class Launcher
    {
        private const string WindowTitle = "Welfarego OFFICE";
        private const string ResourceName = "Welfarego.Office.Launcher.Launcher.xaml";
        private readonly Window window;
        private readonly StackPanel recentList;
        private readonly ScrollViewer scroll;
        private readonly string office = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "soffice.exe");
        private string[] displayedPaths;

        [DllImport("user32.dll")]
        private static extern bool ShowWindowAsync(IntPtr handle, int command);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr handle);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr handle);

        [STAThread]
        private static int Main(string[] args)
        {
            if (args != null && args.Length > 0 && args[0].Equals("--self-test-expiry", StringComparison.OrdinalIgnoreCase))
            {
                try
                {
                    ExpiryGuard.RunSelfTest();
                    return 0;
                }
                catch
                {
                    return 2;
                }
            }

            if (!ExpiryGuard.CheckOrPrompt())
            {
                return 0;
            }

            bool first;
            using (var instance = new Mutex(true, @"Local\Welfarego.Office.Launcher", out first))
            {
                if (!first)
                {
                    ShowExistingWindow();
                    return 0;
                }

                try
                {
                    var app = new Application();
                    using (var markup = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourceName))
                    {
                        var launcher = new Launcher((Window)XamlReader.Load(markup));
                        app.Run(launcher.window);
                    }
                }
                catch (XamlParseException error)
                {
                    MessageBox.Show("시작 화면을 열 수 없습니다.\n" + error.Message, WindowTitle,
                        MessageBoxButton.OK, MessageBoxImage.Error);
                }
                finally
                {
                    instance.ReleaseMutex();
                }
            }
            return 0;
        }

        private Launcher(Window window)
        {
            this.window = window;
            recentList = (StackPanel)window.FindName("RecentList");
            scroll = (ScrollViewer)window.FindName("MainScroll");
            window.Icon = ImagingIcon();
            window.Loaded += delegate { RefreshRecent(); };
            window.Activated += delegate { RefreshRecent(); };

            Bind("WriterButton", delegate { Launch("--writer"); });
            Bind("CalcButton", delegate { Launch("--calc"); });
            Bind("ImpressButton", delegate { Launch("--impress"); });
            Bind("DrawButton", delegate { Launch("--draw"); });
            Bind("MathButton", delegate { Launch("--math"); });
            Bind("BaseButton", delegate { Launch("--base"); });
            Bind("OpenFileButton", ChooseFiles);
            Bind("HomeButton", scroll.ScrollToTop);
            Bind("RecentButton", ShowRecent);
            Bind("RefreshButton", RefreshRecent);
            Bind("PortalButton", OpenFormsPortal);
            Bind("MinimizeButton", delegate { window.WindowState = WindowState.Minimized; });
            Bind("MaximizeButton", ToggleMaximize);
            Bind("CloseButton", window.Close);
            window.StateChanged += delegate { UpdateMaximizeButton(); };

            window.CommandBindings.Add(new CommandBinding(ApplicationCommands.Open,
                delegate { ChooseFiles(); }, delegate(object sender, CanExecuteRoutedEventArgs args) { args.CanExecute = true; }));
            window.InputBindings.Add(new KeyBinding(ApplicationCommands.Open, Key.O, ModifierKeys.Control));
            window.PreviewKeyDown += delegate(object sender, KeyEventArgs args)
            {
                if (args.Key == Key.F5)
                {
                    RefreshRecent();
                    args.Handled = true;
                }
            };
            window.DragOver += delegate(object sender, DragEventArgs args)
            {
                args.Effects = args.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None;
                args.Handled = true;
            };
            window.Drop += delegate(object sender, DragEventArgs args)
            {
                var files = args.Data.GetData(DataFormats.FileDrop) as string[];
                if (files != null)
                    OpenFiles(files);
            };
        }

        private static void ShowExistingWindow()
        {
            foreach (var process in Process.GetProcessesByName("WelfaregoOfficeLauncher"))
            {
                using (process)
                {
                    var handle = process.MainWindowHandle;
                    if (handle == IntPtr.Zero)
                        continue;
                    if (IsIconic(handle))
                        ShowWindowAsync(handle, 9); // SW_RESTORE
                    SetForegroundWindow(handle);
                    break;
                }
            }
        }

        private static ImageSource ImagingIcon()
        {
            using (var process = Process.GetCurrentProcess())
            using (var icon = System.Drawing.Icon.ExtractAssociatedIcon(process.MainModule.FileName))
                return System.Windows.Interop.Imaging.CreateBitmapSourceFromHIcon(icon.Handle, Int32Rect.Empty,
                    BitmapSizeOptions.FromWidthAndHeight(32, 32));
        }

        private void Bind(string name, Action action)
        {
            ((Button)window.FindName(name)).Click += delegate { action(); };
        }

        private void ToggleMaximize()
        {
            window.WindowState = window.WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
        }

        private void UpdateMaximizeButton()
        {
            var button = (Button)window.FindName("MaximizeButton");
            var icon = (System.Windows.Shapes.Path)window.FindName("MaximizeIcon");
            bool maximized = window.WindowState == WindowState.Maximized;
            icon.Data = Geometry.Parse(maximized ? "M 3,3 L 3,1 L 12,1 L 12,10 L 10,10 M 1,3 L 10,3 L 10,12 L 1,12 Z"
                : "M 1,1 L 11,1 L 11,11 L 1,11 Z");
            string name = maximized ? "이전 크기로 복원" : "최대화";
            AutomationProperties.SetName(button, name);
            button.ToolTip = name;
        }

        private void ChooseFiles()
        {
            var dialog = new OpenFileDialog
            {
                Title = "열 문서 선택",
                Multiselect = true,
                CheckFileExists = true,
                Filter = "오피스 파일|*.doc;*.docx;*.odt;*.rtf;*.xls;*.xlsx;*.ods;*.csv;*.ppt;*.pptx;*.odp;*.pdf;*.odg;*.odf;*.odb|모든 파일|*.*",
            };
            if (dialog.ShowDialog(window) == true)
                OpenFiles(dialog.FileNames);
        }

        private void OpenFiles(string[] files)
        {
            var arguments = new List<string>();
            foreach (string file in files)
            {
                if (File.Exists(file))
                    arguments.Add("\"" + Path.GetFullPath(file) + "\"");
            }
            if (arguments.Count != 0)
                Launch(string.Join(" ", arguments));
            else
                Notify("파일을 찾을 수 없습니다. 파일이 있던 위치를 확인하세요.");
        }

        private void Launch(string arguments)
        {
            if (!File.Exists(office))
            {
                Notify("Welfarego OFFICE 편집기를 찾을 수 없습니다. 설치 상태를 확인하세요.");
                return;
            }
            try
            {
                using (Process.Start(new ProcessStartInfo(office, "--nologo " + arguments)
                {
                    UseShellExecute = false,
                    WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory,
                }))
                {
                    window.WindowState = WindowState.Minimized;
                }
            }
            catch (System.ComponentModel.Win32Exception)
            {
                Notify("편집기를 열 수 없습니다. 설치 상태를 확인하세요.");
            }
        }

        private void OpenFormsPortal()
        {
            try
            {
                using (Process.Start(new ProcessStartInfo("https://welfarego.co.kr/forms") { UseShellExecute = true })) { }
            }
            catch (System.ComponentModel.Win32Exception)
            {
                Notify("기본 브라우저를 열 수 없습니다.");
            }
        }

        private void Notify(string message)
        {
            MessageBox.Show(window, message, WindowTitle, MessageBoxButton.OK, MessageBoxImage.Information);
        }

        private void ShowRecent()
        {
            ((FrameworkElement)window.FindName("RecentHeader")).BringIntoView();
            var first = recentList.Children.Count == 0 ? null : recentList.Children[0] as Button;
            if (first != null)
                first.Focus();
        }

        private void RefreshRecent()
        {
            var history = RecentDocuments.Load();
            var paths = history.Select(file => file.Path).ToArray();
            if (displayedPaths != null && displayedPaths.SequenceEqual(paths, StringComparer.OrdinalIgnoreCase))
                return;

            displayedPaths = paths;
            recentList.Children.Clear();
            foreach (RecentDocument file in history)
                recentList.Children.Add(RecentRow(file));
            if (recentList.Children.Count == 0)
            {
                recentList.Children.Add(new TextBlock
                {
                    Text = "최근에 연 문서가 없습니다.",
                    Foreground = (Brush)window.FindResource("Muted"),
                    Margin = new Thickness(13, 16, 13, 16),
                    FontSize = 13,
                });
            }
        }

        private Button RecentRow(RecentDocument file)
        {
            string glyph = "DocIcon";
            string color = "#2456D2";
            string tile = "#EAF0FF";
            if (file.Kind == "spreadsheet")
            {
                glyph = "SheetIcon";
                color = "#087454";
                tile = "#E4F5EF";
            }
            else if (file.Kind == "presentation")
            {
                glyph = "SlidesIcon";
                color = "#C04427";
                tile = "#FCEDE8";
            }
            else if (file.Kind == "drawing")
            {
                glyph = "DrawIcon";
                color = "#7052A3";
                tile = "#F2EDFA";
            }
            var row = new Grid();
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition());
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.Children.Add(new Border
            {
                Width = 34,
                Height = 34,
                CornerRadius = new CornerRadius(10),
                Background = (Brush)new BrushConverter().ConvertFromString(tile),
                Margin = new Thickness(0, 0, 12, 0),
                Child = new System.Windows.Shapes.Path
                {
                    Style = (Style)window.FindResource("StrokeIcon"),
                    Data = (Geometry)window.FindResource(glyph),
                    Stroke = (Brush)new BrushConverter().ConvertFromString(color),
                },
            });
            var name = new TextBlock
            {
                Text = file.Name,
                TextTrimming = TextTrimming.CharacterEllipsis,
                VerticalAlignment = VerticalAlignment.Center,
                FontWeight = FontWeights.SemiBold,
            };
            Grid.SetColumn(name, 1);
            row.Children.Add(name);
            var extension = new TextBlock
            {
                Text = Path.GetExtension(file.Path).TrimStart('.').ToUpperInvariant(),
                VerticalAlignment = VerticalAlignment.Center,
                Foreground = (Brush)window.FindResource("Muted"),
                Margin = new Thickness(10, 0, 0, 0),
                FontSize = 11,
            };
            Grid.SetColumn(extension, 2);
            row.Children.Add(extension);

            var button = new Button
            {
                Style = (Style)window.FindResource("RecentRow"),
                ToolTip = file.Name,
                Content = row,
            };
            AutomationProperties.SetName(button, file.Name + " 열기");
            button.Click += delegate { OpenFiles(new[] { file.Path }); };
            return button;
        }
    }
}
