using System;
using System.Drawing;
using System.Windows.Forms;

internal sealed class WindowPicker : Form
{
    private static readonly Font PickerFont = new Font("맑은 고딕", 14F, FontStyle.Regular, GraphicsUnit.Pixel);
    private readonly ListBox windows;
    private readonly Button select;

    public CaptureWindow Selection { get { return windows.SelectedItem as CaptureWindow; } }

    public WindowPicker(CaptureWindow previous)
    {
        Text = "녹화할 창 선택";
        StartPosition = FormStartPosition.CenterParent;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = MinimizeBox = ShowInTaskbar = false;
        BackColor = Color.FromArgb(16, 22, 31);
        ForeColor = Color.FromArgb(237, 242, 250);
        Font = PickerFont;
        AutoScaleMode = AutoScaleMode.None;
        ClientSize = new Size(530, 340);
        var instruction = new Label { Text = "녹화할 앱이나 게임의 창을 고르세요.", Bounds = new Rectangle(18, 13, 494, 28) };
        windows = new ListBox { AccessibleName = "열려 있는 창", IntegralHeight = false,
            SelectionMode = SelectionMode.One, HorizontalScrollbar = true, Bounds = new Rectangle(18, 49, 494, 222),
            BackColor = Color.FromArgb(35, 46, 61), ForeColor = ForeColor };
        Controls.AddRange(new Control[] { instruction, windows });
        AddPickerButton("새로 고침", 18, delegate { RefreshList(Selection); });
        CancelButton = AddPickerButton("취소", 300, delegate { DialogResult = DialogResult.Cancel; });
        select = AddPickerButton("창 선택", 408, Confirm);
        select.BackColor = Color.FromArgb(97, 231, 174);
        select.ForeColor = Color.FromArgb(14, 35, 29);
        AcceptButton = select;
        windows.SelectedIndexChanged += delegate { select.Enabled = windows.SelectedItem != null; };
        windows.DoubleClick += delegate { Confirm(); };
        RefreshList(previous);
    }

    private Button AddPickerButton(string text, int x, Action action)
    {
        var button = new Button { Text = text, Bounds = new Rectangle(x, 286, 104, 36), FlatStyle = FlatStyle.Flat,
            BackColor = Color.FromArgb(35, 46, 61), ForeColor = ForeColor, UseVisualStyleBackColor = false };
        button.FlatAppearance.BorderColor = Color.FromArgb(58, 73, 94);
        button.Click += delegate { action(); };
        Controls.Add(button);
        return button;
    }

    private void RefreshList(CaptureWindow previous)
    {
        var choices = CaptureWindow.List();
        windows.BeginUpdate();
        windows.Items.Clear();
        int selectedIndex = -1;
        foreach (CaptureWindow choice in choices)
        {
            if (previous != null && choice.Handle == previous.Handle) selectedIndex = windows.Items.Count;
            windows.Items.Add(choice);
        }
        if (windows.Items.Count > 0) windows.SelectedIndex = Math.Max(0, selectedIndex);
        windows.EndUpdate();
        select.Enabled = windows.SelectedItem != null;
    }

    private void Confirm()
    {
        CaptureWindow choice = Selection;
        if (choice != null && choice.Exists) DialogResult = DialogResult.OK;
        else RefreshList(null);
    }
}

internal sealed class RegionPicker : Form
{
    private readonly Font hintFont = new Font("맑은 고딕", 17F, FontStyle.Bold, GraphicsUnit.Pixel);
    private Screen dragScreen;
    private Point anchor;
    private Rectangle selection;
    private bool dragging;
    private string hint = "같은 모니터 안에서 드래그해 영역을 선택하세요.  Esc 취소";

    public string Device { get; private set; }
    public Rectangle RegionBounds { get; private set; }

    public RegionPicker()
    {
        Text = "녹화 영역 지정";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        Bounds = SystemInformation.VirtualScreen;
        Cursor = Cursors.Cross;
        ShowInTaskbar = false;
        KeyPreview = true;
        TopMost = true;
        DoubleBuffered = true;
        BackColor = Color.Black;
        Opacity = 0.52;
    }

    protected override void OnMouseDown(MouseEventArgs args)
    {
        base.OnMouseDown(args);
        if (args.Button == MouseButtons.Right) { DialogResult = DialogResult.Cancel; return; }
        if (args.Button != MouseButtons.Left) return;
        anchor = PointToScreen(args.Location);
        dragScreen = Screen.FromPoint(anchor);
        dragging = true;
        Capture = true;
        UpdateSelection(anchor);
    }

    protected override void OnMouseMove(MouseEventArgs args)
    {
        base.OnMouseMove(args);
        if (dragging) UpdateSelection(PointToScreen(args.Location));
    }

    protected override void OnMouseUp(MouseEventArgs args)
    {
        base.OnMouseUp(args);
        if (!dragging || args.Button != MouseButtons.Left) return;
        UpdateSelection(PointToScreen(args.Location));
        dragging = false;
        Capture = false;
        if (selection.Width < 32 || selection.Height < 32)
        {
            hint = "가로·세로 32픽셀 이상으로 다시 드래그하세요.  Esc 취소";
            selection = Rectangle.Empty;
            Invalidate();
            return;
        }
        Device = dragScreen.DeviceName;
        RegionBounds = new Rectangle(selection.X - dragScreen.Bounds.X, selection.Y - dragScreen.Bounds.Y,
            selection.Width, selection.Height);
        DialogResult = DialogResult.OK;
    }

    protected override void OnKeyDown(KeyEventArgs args)
    {
        if (args.KeyCode == Keys.Escape) DialogResult = DialogResult.Cancel;
        base.OnKeyDown(args);
    }

    private void UpdateSelection(Point pointer)
    {
        Rectangle bounds = dragScreen.Bounds;
        int x = Math.Max(bounds.Left, Math.Min(bounds.Right, pointer.X));
        int y = Math.Max(bounds.Top, Math.Min(bounds.Bottom, pointer.Y));
        selection = Rectangle.FromLTRB(Math.Min(x, anchor.X), Math.Min(y, anchor.Y), Math.Max(x, anchor.X), Math.Max(y, anchor.Y));
        Invalidate();
    }

    protected override void OnPaint(PaintEventArgs args)
    {
        base.OnPaint(args);
        Rectangle hintBounds = (dragScreen ?? Screen.FromPoint(Cursor.Position)).Bounds;
        Point hintPoint = PointToClient(new Point(hintBounds.Left + 22, hintBounds.Top + 22));
        Rectangle banner = new Rectangle(hintPoint, new Size(Math.Min(630, hintBounds.Width - 44), 46));
        using (var bannerBrush = new SolidBrush(Color.FromArgb(33, 75, 65))) args.Graphics.FillRectangle(bannerBrush, banner);
        TextRenderer.DrawText(args.Graphics, hint, hintFont, Rectangle.Inflate(banner, -12, 0), Color.White,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
        if (selection.IsEmpty) return;
        Rectangle frame = new Rectangle(PointToClient(selection.Location), selection.Size);
        using (var wash = new SolidBrush(Color.FromArgb(65, 186, 145))) args.Graphics.FillRectangle(wash, frame);
        using (var border = new Pen(Color.FromArgb(119, 255, 206), 3)) args.Graphics.DrawRectangle(border, frame);
        TextRenderer.DrawText(args.Graphics, selection.Width + " × " + selection.Height, hintFont,
            new Point(frame.Left + 10, frame.Top + 10), Color.White);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) hintFont.Dispose();
        base.Dispose(disposing);
    }
}
