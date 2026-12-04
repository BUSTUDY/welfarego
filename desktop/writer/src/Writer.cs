using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class WriterWindow : Form
{
    private const string EditorHost = "writer.welfarego.local";
    private const string EditorUrl = "https://" + EditorHost + "/static/rhwp/index.html";
    private const string FormatNotice = "본 제품은 한컴의 HWP 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.";
    private static readonly string AppDirectory = AppDomain.CurrentDomain.BaseDirectory;
    private readonly bool selfTest;
    private readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };

    private WriterWindow(bool selfTest)
    {
        this.selfTest = selfTest;
        Text = "Welfarego Writer — HWP·HWPX 문서 편집기";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1260, 820);
        MinimumSize = new Size(750, 540);
        Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);

        var menu = new MenuStrip();
        var help = new ToolStripMenuItem("도움말");
        help.DropDownItems.Add("제품 정보", null, (s, e) =>
            MessageBox.Show(this,
                "Welfarego Writer 1.0.0 · rHWP Studio 0.9.1\n\n" + FormatNotice +
                "\n\n웰페어고가 배포하는 독립 문서 편집기입니다. 파일은 이 PC에서 처리합니다.",
                "Welfarego Writer 제품 정보", MessageBoxButtons.OK, MessageBoxIcon.Information));
        help.DropDownItems.Add("오픈소스 라이선스와 사용 안내", null, (s, e) =>
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(
                "notepad.exe", "\"" + Path.Combine(AppDirectory, "README.md") + "\"")));
        menu.Items.Add(help);

        Controls.Add(view);
        Controls.Add(menu);
        MainMenuStrip = menu;
        Shown += async (sender, args) => await LoadEditorAsync();
    }

    private static bool IsLocalEditor(string address)
    {
        Uri uri;
        return Uri.TryCreate(address, UriKind.Absolute, out uri)
            && uri.Scheme == "https" && uri.Host == EditorHost && uri.IsDefaultPort;
    }

    private async Task LoadEditorAsync()
    {
        try
        {
            string profile = selfTest
                ? Path.Combine(Path.GetTempPath(), "WelfaregoWriterTest-" + Guid.NewGuid().ToString("N"))
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Welfarego", "Writer", "WebView2");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            await view.EnsureCoreWebView2Async(environment);

            var browser = view.CoreWebView2;
            browser.Settings.AreHostObjectsAllowed = false;
            browser.Settings.AreDevToolsEnabled = false;
            browser.Settings.IsWebMessageEnabled = false;
            browser.Settings.IsStatusBarEnabled = false;
            browser.Settings.AreDefaultContextMenusEnabled = false;
            browser.SetVirtualHostNameToFolderMapping(
                EditorHost, Path.Combine(AppDirectory, "editor"), CoreWebView2HostResourceAccessKind.Deny);
            browser.NavigationStarting += (sender, args) => args.Cancel = !IsLocalEditor(args.Uri);
            browser.NewWindowRequested += (sender, args) => args.Handled = true;
            browser.AddWebResourceRequestedFilter("http*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            browser.WebResourceRequested += (sender, args) =>
            {
                if (!IsLocalEditor(args.Request.Uri))
                    args.Response = environment.CreateWebResourceResponse(null, 403, "Blocked", "");
            };
            if (selfTest)
            {
                var loaded = new TaskCompletionSource<bool>();
                browser.NavigationCompleted += (sender, args) => loaded.TrySetResult(args.IsSuccess);
                browser.Navigate(EditorUrl);
                if (await Task.WhenAny(loaded.Task, Task.Delay(30000)) != loaded.Task || !await loaded.Task)
                    throw new InvalidOperationException("Could not navigate to the offline editor.");
                await CheckEditorAsync(browser);
            }
            else
            {
                browser.Navigate(EditorUrl);
            }
        }
        catch (Exception exception)
        {
            if (!selfTest)
                MessageBox.Show(this, "문서 편집기를 열지 못했습니다. Microsoft Edge WebView2 Runtime이 설치되어 있는지 확인해 주세요.\n\n" +
                    exception.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Console.Error.WriteLine(exception);
            Environment.ExitCode = 1;
            Close();
        }
    }

    private async Task CheckEditorAsync(CoreWebView2 browser)
    {
        const string script = "Boolean(document.querySelector('#editor-area canvas') && " +
            "performance.getEntriesByType('resource').some(item => item.name.includes('rhwp_bg-') && item.name.endsWith('.wasm')))";
        for (int attempt = 0; attempt < 100; attempt++)
        {
            await Task.Delay(400);
            if (await browser.ExecuteScriptAsync(script) == "true")
            {
                File.WriteAllText(Path.Combine(Path.GetTempPath(), "welfarego-writer-self-test.txt"), "Editor canvas and rHWP WASM loaded.");
                Close();
                return;
            }
        }

        throw new InvalidOperationException("The offline editor did not finish loading.");
    }

    [STAThread]
    private static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new WriterWindow(Array.IndexOf(args, "--self-test") >= 0));
        return Environment.ExitCode;
    }
}
