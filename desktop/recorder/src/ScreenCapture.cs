using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

internal sealed partial class ScreenCapture : IFrameSource
{
    private readonly string deviceName;
    private readonly Rectangle region;
    private readonly bool includeCursor;
    private readonly int bytesPerFrame;
    private DesktopDuplication duplication;
    private GdiCapture gdi;
    private long retryAt, firstFrameFallbackAt;
    private bool disposed;

    internal ScreenCapture(Screen screen, int targetWidth, int targetHeight, bool includeCursor = true, Rectangle region = default(Rectangle))
    {
        if (screen == null)
            throw new ArgumentNullException("screen");
        if (targetWidth <= 0 || targetHeight <= 0)
            throw new ArgumentOutOfRangeException("targetWidth", "Frame dimensions must be positive.");

        deviceName = screen.DeviceName;
        this.region = region;
        this.includeCursor = includeCursor;
        Width = targetWidth;
        Height = targetHeight;
        bytesPerFrame = checked(Width * Height * 4);
        TryOpenDuplication();
    }

    internal int Width { get; private set; }
    internal int Height { get; private set; }
    public string Backend { get { return duplication != null && gdi == null ? "DXGI" : "GDI"; } }

    // A false return leaves destination untouched. The caller can reuse its last frame.
    public bool TryCapture(byte[] destination)
    {
        if (disposed)
            throw new ObjectDisposedException("ScreenCapture");
        if (destination == null || destination.Length < bytesPerFrame)
            throw new ArgumentException("Frame buffer is too small.", "destination");

        if (duplication == null && Stopwatch.GetTimestamp() >= retryAt)
            TryOpenDuplication();

        if (duplication != null)
        {
            try
            {
                if (duplication.TryCapture(destination))
                {
                    if (gdi != null) gdi.Dispose();
                    gdi = null;
                    return true;
                }
                if (duplication.HasDesktopImage || Stopwatch.GetTimestamp() < firstFrameFallbackAt) return false;
            }
            catch (COMException)
            {
                duplication.Dispose();
                duplication = null;
                retryAt = Stopwatch.GetTimestamp() + Stopwatch.Frequency / 2;
            }
            catch (InvalidOperationException)
            {
                duplication.Dispose();
                duplication = null;
                retryAt = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 2;
            }
        }

        if (gdi == null)
            gdi = new GdiCapture(deviceName, Width, Height, includeCursor, region);
        return gdi.TryCapture(destination);
    }

    private void TryOpenDuplication()
    {
        try
        {
            duplication = new DesktopDuplication(deviceName, Width, Height, includeCursor, region);
            firstFrameFallbackAt = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 150 / 1000;
            if (gdi != null)
            {
                gdi.Dispose();
                gdi = null;
            }
        }
        catch (COMException)
        {
            retryAt = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 2;
        }
        catch (InvalidOperationException)
        {
            retryAt = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 2;
        }
        catch (DllNotFoundException)
        {
            retryAt = long.MaxValue;
        }
        catch (EntryPointNotFoundException)
        {
            retryAt = long.MaxValue;
        }
    }

    public void Dispose()
    {
        if (disposed)
            return;
        disposed = true;
        if (duplication != null)
            duplication.Dispose();
        if (gdi != null)
            gdi.Dispose();
    }

    private sealed class DesktopDuplication : IDisposable
    {
        private const int DxgiNotFound = unchecked((int)0x887A0002);
        private const int DxgiWaitTimeout = unchecked((int)0x887A0027);
        private const int FormatBgra8 = 87;
        private const int UsageStaging = 3;
        private const int CpuAccessRead = 0x20000;
        private static readonly Guid FactoryId = new Guid("770AAE78-F26F-4DBA-A829-253C83D1B387");
        private static readonly Guid Output1Id = new Guid("00CDDEA8-939B-4B83-A340-A685226666CC");
        private static readonly Guid Texture2DId = new Guid("6F15AAF2-D208-4E89-9AB4-489535D34F9C");

        private readonly int width;
        private readonly int height;
        private readonly bool includeCursor;
        private readonly Rectangle region;
        private int desktopWidth;
        private int desktopHeight;
        private int rotation;
        private IntPtr device;
        private IntPtr context;
        private IntPtr duplicate;
        private IntPtr staging;
        private GpuScale scale;
        private TextureBox sourceBox;
        private int[] horizontalSamples;
        private int[] verticalSamples;
        private bool ownsFrame;
        private bool hasDesktopImage;
        private AcquireNextFrame acquire;
        private GetPointerShape getPointerShape;
        private ReleaseFrame releaseFrame;
        private CopyResource copyResource;
        private CopyPart copyPart;
        private MapResource map;
        private UnmapResource unmap;
        private byte[] pointer = new byte[0];
        private PointerShape pointerShape;
        private PointerPosition pointerPosition;

        internal bool HasDesktopImage { get { return hasDesktopImage; } }

        internal DesktopDuplication(string deviceName, int width, int height, bool includeCursor, Rectangle region)
        {
            this.width = width;
            this.height = height;
            this.includeCursor = includeCursor;
            this.region = region;
            try
            {
                OpenOutput(deviceName);
                // Slots are the interface offsets including the IUnknown methods.
                acquire = Method<AcquireNextFrame>(duplicate, 8);
                getPointerShape = Method<GetPointerShape>(duplicate, 11);
                releaseFrame = Method<ReleaseFrame>(duplicate, 14);
                copyResource = Method<CopyResource>(context, 47);
                copyPart = Method<CopyPart>(context, 46);
                map = Method<MapResource>(context, 14);
                unmap = Method<UnmapResource>(context, 15);
            }
            catch
            {
                Dispose();
                throw;
            }
        }

        private void OpenOutput(string deviceName)
        {
            Guid factoryId = FactoryId;
            IntPtr factory = IntPtr.Zero;
            try
            {
                Check(CreateDXGIFactory1(ref factoryId, out factory), "CreateDXGIFactory1");
                EnumByIndex adapters = Method<EnumByIndex>(factory, 12);
                for (int adapterIndex = 0; ; adapterIndex++)
                {
                    IntPtr adapter = IntPtr.Zero;
                    try
                    {
                        int hr = adapters(factory, adapterIndex, out adapter);
                        if (hr == DxgiNotFound)
                            break;
                        Check(hr, "EnumAdapters1");
                        if (OpenAdapterOutput(adapter, deviceName))
                            return;
                    }
                    finally
                    {
                        Release(ref adapter);
                    }
                }
                throw new InvalidOperationException("The selected display is unavailable.");
            }
            finally
            {
                Release(ref factory);
            }
        }

        private bool OpenAdapterOutput(IntPtr adapter, string deviceName)
        {
            EnumByIndex outputs = Method<EnumByIndex>(adapter, 7);
            for (int outputIndex = 0; ; outputIndex++)
            {
                IntPtr output = IntPtr.Zero;
                IntPtr output1 = IntPtr.Zero;
                try
                {
                    int hr = outputs(adapter, outputIndex, out output);
                    if (hr == DxgiNotFound)
                        return false;
                    Check(hr, "EnumOutputs");
                    OutputDescription desc;
                    Check(Method<GetOutputDescription>(output, 7)(output, out desc), "GetOutputDesc");
                    if (desc.Attached == 0 || !string.Equals(desc.Name, deviceName, StringComparison.OrdinalIgnoreCase))
                        continue;

                    desktopWidth = desc.Bounds.Right - desc.Bounds.Left;
                    desktopHeight = desc.Bounds.Bottom - desc.Bounds.Top;
                    if (desktopWidth <= 0 || desktopHeight <= 0)
                        return false;
                    if (!region.IsEmpty && !new Rectangle(0, 0, desktopWidth, desktopHeight).Contains(region))
                        throw new CaptureTargetEndedException("모니터 해상도가 바뀌었습니다. 녹화 영역을 다시 지정하세요.");
                    rotation = desc.Rotation;
                    int featureLevel;
                    Check(D3D11CreateDevice(adapter, 0, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7,
                        out device, out featureLevel, out context), "D3D11CreateDevice");
                    Guid outputId = Output1Id;
                    Check(Marshal.QueryInterface(output, ref outputId, out output1), "Query IDXGIOutput1");
                    Check(Method<DuplicateOutput>(output1, 22)(output1, device, out duplicate), "DuplicateOutput");
                    return true;
                }
                finally
                {
                    Release(ref output1);
                    Release(ref output);
                }
            }
        }

        internal bool TryCapture(byte[] destination)
        {
            // Leave ownership in place between capture calls so DXGI can track changed
            // regions while the recorder waits for its next scheduled frame.
            if (ownsFrame)
            {
                ownsFrame = false;
                Check(releaseFrame(duplicate), "ReleaseFrame");
            }

            FrameInformation frame;
            IntPtr resource;
            int hr = acquire(duplicate, 5, out frame, out resource);
            if (hr == DxgiWaitTimeout)
                return false;
            Check(hr, "AcquireNextFrame");
            ownsFrame = true;

            try
            {
                if (includeCursor)
                    UpdatePointer(frame);
                bool desktopChanged = frame.LastPresent != 0;
                // An initial mouse-only update can arrive before the first desktop image.
                if (!desktopChanged && (!hasDesktopImage || !includeCursor || frame.LastPointerUpdate == 0))
                    return false;
                if (desktopChanged)
                    QueueDesktopImage(resource);

                MappedResource pixels;
                Check(map(context, staging, 0, 1, 0, out pixels), "Map desktop texture");
                try
                {
                    if (horizontalSamples != null)
                        CopyScaled(pixels, destination);
                    else
                        CopyRows(pixels, destination);
                }
                finally
                {
                    unmap(context, staging, 0);
                }
                if (includeCursor && pointerPosition.Visible != 0 && pointerShape.Type != 0)
                    DrawPointer(destination);
                return true;
            }
            finally
            {
                Release(ref resource);
            }
        }

        private void QueueDesktopImage(IntPtr resource)
        {
            Guid textureId = Texture2DId;
            IntPtr texture;
            Check(Marshal.QueryInterface(resource, ref textureId, out texture), "Query ID3D11Texture2D");
            try
            {
                if (staging == IntPtr.Zero)
                    SetupReadback(texture);
                if (!region.IsEmpty)
                {
                    copyPart(context, scale == null ? staging : scale.Source, 0, 0, 0, 0, texture, 0, ref sourceBox);
                    if (scale != null)
                    {
                        scale.Render();
                        copyResource(context, staging, scale.Result);
                    }
                }
                else if (scale == null)
                    copyResource(context, staging, texture);
                else
                {
                    scale.Resize(texture, copyResource);
                    copyResource(context, staging, scale.Result);
                }
                hasDesktopImage = true;
            }
            finally
            {
                Release(ref texture);
            }
        }

        private void SetupReadback(IntPtr texture)
        {
            TextureDescription desc;
            Method<GetTextureDescription>(texture, 10)(texture, out desc);
            if (desc.Format != FormatBgra8 || desc.Samples != 1)
                throw new InvalidOperationException("The display capture returned an unsupported pixel format.");
            if (!region.IsEmpty)
            {
                Rectangle crop = RotatedCrop(region, desktopWidth, desktopHeight, rotation);
                if (!new Rectangle(0, 0, desc.Width, desc.Height).Contains(crop))
                    throw new InvalidOperationException("The selected region does not fit the capture surface.");
                sourceBox = new TextureBox(crop);
                desc.Width = crop.Width;
                desc.Height = crop.Height;
            }
            if (desc.Width != width || desc.Height != height || rotation > 1)
            {
                scale = GpuScale.TryCreate(device, context, desc, width, height, rotation);
                if (scale == null)
                    ConfigureCpuScaling(desc.Width, desc.Height);
            }
            if (horizontalSamples == null)
            {
                desc.Width = width;
                desc.Height = height;
            }
            desc.Usage = UsageStaging;
            desc.Bind = 0;
            desc.CpuAccess = CpuAccessRead;
            desc.Misc = 0;
            Check(Method<CreateTexture>(device, 5)(device, ref desc, IntPtr.Zero, out staging), "Create readback texture");
        }

        private static Rectangle RotatedCrop(Rectangle crop, int width, int height, int rotation)
        {
            switch (rotation)
            {
                case 2: return new Rectangle(height - crop.Bottom, crop.Left, crop.Height, crop.Width);
                case 3: return new Rectangle(width - crop.Right, height - crop.Bottom, crop.Width, crop.Height);
                case 4: return new Rectangle(crop.Top, width - crop.Right, crop.Height, crop.Width);
                default: return crop;
            }
        }

        private void CopyRows(MappedResource pixels, byte[] destination)
        {
            int rowBytes = width * 4;
            if (pixels.Pitch == rowBytes)
            {
                Marshal.Copy(pixels.Data, destination, 0, rowBytes * height);
                return;
            }
            for (int y = 0; y < height; y++)
                Marshal.Copy(IntPtr.Add(pixels.Data, pixels.Pitch * y), destination, rowBytes * y, rowBytes);
        }

        private void ConfigureCpuScaling(int sourceWidth, int sourceHeight)
        {
            bool crossAxes = rotation == 2 || rotation == 4;
            horizontalSamples = SamplePositions(width, crossAxes ? sourceHeight : sourceWidth, rotation == 3 || rotation == 4);
            verticalSamples = SamplePositions(height, crossAxes ? sourceWidth : sourceHeight, rotation == 2 || rotation == 3);
        }

        private static int[] SamplePositions(int targetSize, int sourceSize, bool reverse)
        {
            int[] positions = new int[targetSize];
            for (int index = 0; index < targetSize; index++)
            {
                int centered = (int)((index + 0.5) * sourceSize / targetSize);
                positions[index] = reverse ? sourceSize - 1 - centered : centered;
            }
            return positions;
        }

        private unsafe void CopyScaled(MappedResource pixels, byte[] destination)
        {
            // Reuse the position maps so the CPU fallback needs no per-pixel division.
            bool crossAxes = rotation == 2 || rotation == 4;
            int stride = pixels.Pitch / 4;
            fixed (byte* destinationStart = destination)
            {
                int* target = (int*)destinationStart;
                int* source = (int*)pixels.Data;
                for (int y = 0; y < height; y++)
                {
                    if (crossAxes)
                    {
                        int* column = source + verticalSamples[y];
                        for (int x = 0; x < width; x++)
                            *target++ = column[horizontalSamples[x] * stride];
                    }
                    else
                    {
                        int* row = source + verticalSamples[y] * stride;
                        for (int x = 0; x < width; x++)
                            *target++ = row[horizontalSamples[x]];
                    }
                }
            }
        }

        private unsafe void UpdatePointer(FrameInformation frame)
        {
            if (frame.LastPointerUpdate != 0)
                pointerPosition = frame.Pointer;
            if (frame.PointerBytes <= 0 || frame.PointerBytes > 16 * 1024 * 1024)
                return;
            if (pointer.Length < frame.PointerBytes)
                pointer = new byte[frame.PointerBytes];

            int actualBytes;
            PointerShape nextShape;
            fixed (byte* pointerData = pointer)
            {
                if (getPointerShape(duplicate, pointer.Length, (IntPtr)pointerData, out actualBytes, out nextShape) >= 0
                    && nextShape.Width > 0 && nextShape.Height > 0 && nextShape.Pitch > 0
                    && (long)nextShape.Pitch * nextShape.Height <= actualBytes
                    && (nextShape.Type == 1
                        ? (long)nextShape.Pitch * 8 >= nextShape.Width && nextShape.Height % 2 == 0
                        : (long)nextShape.Pitch >= (long)nextShape.Width * 4))
                {
                    pointerShape = nextShape;
                    return;
                }
            }
            pointerShape.Type = 0;
        }

        private void DrawPointer(byte[] destination)
        {
            int shapeHeight = pointerShape.Type == 1 ? pointerShape.Height / 2 : pointerShape.Height;
            int sourceWidth = region.IsEmpty ? desktopWidth : region.Width;
            int sourceHeight = region.IsEmpty ? desktopHeight : region.Height;
            int left = (int)Math.Floor((pointerPosition.Point.X - region.X) * (double)width / sourceWidth);
            int top = (int)Math.Floor((pointerPosition.Point.Y - region.Y) * (double)height / sourceHeight);
            int drawWidth = Math.Max(1, (int)Math.Round(pointerShape.Width * (double)width / sourceWidth));
            int drawHeight = Math.Max(1, (int)Math.Round(shapeHeight * (double)height / sourceHeight));
            int right = Math.Min(width, left + drawWidth);
            int bottom = Math.Min(height, top + drawHeight);
            for (int y = Math.Max(0, top); y < bottom; y++)
            {
                int shapeY = (y - top) * shapeHeight / drawHeight;
                for (int x = Math.Max(0, left); x < right; x++)
                {
                    int shapeX = (x - left) * pointerShape.Width / drawWidth;
                    int pixel = (y * width + x) * 4;
                    if (pointerShape.Type == 1)
                    {
                        int index = shapeY * pointerShape.Pitch + shapeX / 8;
                        int bit = 0x80 >> (shapeX % 8);
                        int andMask = (pointer[index] & bit) != 0 ? 255 : 0;
                        int xorMask = (pointer[index + shapeHeight * pointerShape.Pitch] & bit) != 0 ? 255 : 0;
                        for (int channel = 0; channel < 3; channel++)
                            destination[pixel + channel] = (byte)((destination[pixel + channel] & andMask) ^ xorMask);
                    }
                    else if (pointerShape.Type == 2 || pointerShape.Type == 4)
                    {
                        int index = shapeY * pointerShape.Pitch + shapeX * 4;
                        int alpha = pointer[index + 3];
                        for (int channel = 0; channel < 3; channel++)
                        {
                            int src = pointer[index + channel];
                            int dst = destination[pixel + channel];
                            destination[pixel + channel] = (byte)(pointerShape.Type == 4
                                ? (alpha == 0 ? src : src ^ dst)
                                : (src * alpha + dst * (255 - alpha) + 127) / 255);
                        }
                    }
                }
            }
        }

        public void Dispose()
        {
            if (ownsFrame)
            {
                ownsFrame = false;
                releaseFrame(duplicate);
            }
            if (scale != null)
                scale.Dispose();
            Release(ref staging);
            Release(ref duplicate);
            Release(ref context);
            Release(ref device);
        }
    }

    private sealed class GpuScale : IDisposable
    {
        private const string Shader = @"
struct Vertex { float4 Position : SV_POSITION; float2 UV : TEXCOORD0; };
Vertex VS(uint id : SV_VertexID)
{
    Vertex result;
    result.UV = float2((id << 1) & 2, id & 2);
    result.Position = float4(result.UV * float2(2.0, -2.0) + float2(-1.0, 1.0), 0.0, 1.0);
    return result;
}
Texture2D Desktop : register(t0);
SamplerState LinearClamp : register(s0);
float4 PS(Vertex vertex) : SV_TARGET
{
    return float4(Desktop.Sample(LinearClamp, SOURCE_UV).rgb, 1.0);
}";
        private readonly IntPtr context;
        private IntPtr source;
        private IntPtr sourceView;
        private IntPtr result;
        private IntPtr renderView;
        private IntPtr sampler;
        private IntPtr vertexShader;
        private IntPtr pixelShader;
        private DrawVertices draw;

        private GpuScale(IntPtr context)
        {
            this.context = context;
        }

        internal IntPtr Result { get { return result; } }
        internal IntPtr Source { get { return source; } }

        internal static GpuScale TryCreate(IntPtr device, IntPtr context, TextureDescription sourceDesc,
            int width, int height, int rotation)
        {
            GpuScale scale = new GpuScale(context);
            try
            {
                scale.Initialize(device, sourceDesc, width, height, rotation);
                return scale;
            }
            catch (COMException) { scale.Dispose(); }
            catch (DllNotFoundException) { scale.Dispose(); }
            catch (EntryPointNotFoundException) { scale.Dispose(); }
            return null;
        }

        private void Initialize(IntPtr device, TextureDescription sourceDesc, int width, int height, int rotation)
        {
            CreateTexture createTexture = Method<CreateTexture>(device, 5);
            sourceDesc.Usage = 0;
            sourceDesc.Bind = 8; // D3D11_BIND_SHADER_RESOURCE
            sourceDesc.CpuAccess = 0;
            sourceDesc.Misc = 0;
            Check(createTexture(device, ref sourceDesc, IntPtr.Zero, out source), "Create scaling source");
            Check(Method<CreateView>(device, 7)(device, source, IntPtr.Zero, out sourceView), "Create shader resource view");

            sourceDesc.Width = width;
            sourceDesc.Height = height;
            sourceDesc.Bind = 0x20; // D3D11_BIND_RENDER_TARGET
            Check(createTexture(device, ref sourceDesc, IntPtr.Zero, out result), "Create scaling target");
            Check(Method<CreateView>(device, 9)(device, result, IntPtr.Zero, out renderView), "Create render target view");

            SamplerDescription samplerDesc = new SamplerDescription();
            samplerDesc.Filter = 0x15; // D3D11_FILTER_MIN_MAG_MIP_LINEAR
            samplerDesc.AddressU = samplerDesc.AddressV = samplerDesc.AddressW = 3; // CLAMP
            samplerDesc.MaxAnisotropy = 1;
            samplerDesc.Comparison = 1; // NEVER
            samplerDesc.MaxLod = float.MaxValue;
            Check(Method<CreateSampler>(device, 23)(device, ref samplerDesc, out sampler), "Create linear sampler");

            string uv;
            switch (rotation)
            {
                case 2: uv = "float2(1.0 - vertex.UV.y, vertex.UV.x)"; break;
                case 3: uv = "1.0 - vertex.UV"; break;
                case 4: uv = "float2(vertex.UV.y, 1.0 - vertex.UV.x)"; break;
                default: uv = "vertex.UV"; break;
            }
            string shader = Shader.Replace("SOURCE_UV", uv);
            vertexShader = CompileShader(device, shader, "VS", "vs_4_0", 12);
            pixelShader = CompileShader(device, shader, "PS", "ps_4_0", 15);

            Viewport viewport = new Viewport();
            viewport.Width = width;
            viewport.Height = height;
            viewport.MaxDepth = 1;
            Method<SetViewport>(context, 44)(context, 1, ref viewport);
            Method<SetTopology>(context, 24)(context, 4); // TRIANGLELIST
            Method<SetShader>(context, 11)(context, vertexShader, IntPtr.Zero, 0);
            Method<SetShader>(context, 9)(context, pixelShader, IntPtr.Zero, 0);
            Method<SetShaderInput>(context, 10)(context, 0, 1, ref sampler);
            Method<SetShaderInput>(context, 8)(context, 0, 1, ref sourceView);
            Method<SetRenderTarget>(context, 33)(context, 1, ref renderView, IntPtr.Zero);
            draw = Method<DrawVertices>(context, 13);
        }

        private static IntPtr CompileShader(IntPtr device, string source, string entry, string target, int slot)
        {
            byte[] sourceBytes = Encoding.ASCII.GetBytes(source);
            IntPtr code = IntPtr.Zero;
            IntPtr errors = IntPtr.Zero;
            try
            {
                Check(D3DCompile(sourceBytes, new UIntPtr((uint)sourceBytes.Length), IntPtr.Zero,
                    IntPtr.Zero, IntPtr.Zero, entry, target, 0, 0, out code, out errors), "Compile " + entry + " shader");
                IntPtr buffer = Method<GetBlobPointer>(code, 3)(code);
                UIntPtr size = Method<GetBlobSize>(code, 4)(code);
                IntPtr shader;
                Check(Method<CreateShader>(device, slot)(device, buffer, size, IntPtr.Zero, out shader), "Create " + entry + " shader");
                return shader;
            }
            finally
            {
                Release(ref errors);
                Release(ref code);
            }
        }

        internal void Resize(IntPtr frame, CopyResource copyResource)
        {
            copyResource(context, source, frame);
            Render();
        }

        internal void Render()
        {
            draw(context, 3, 0);
        }

        public void Dispose()
        {
            Release(ref pixelShader);
            Release(ref vertexShader);
            Release(ref sampler);
            Release(ref renderView);
            Release(ref result);
            Release(ref sourceView);
            Release(ref source);
        }
    }

    private sealed class GdiCapture : IDisposable
    {
        private const uint CaptureCopy = 0x40CC0020; // CAPTUREBLT | SRCCOPY
        private const uint SourceCopy = 0x00CC0020;
        private readonly string deviceName;
        private readonly int width;
        private readonly int height;
        private readonly bool includeCursor;
        private readonly Rectangle region;
        private IntPtr dc;
        private IntPtr bitmap;
        private IntPtr original;
        private IntPtr pixels;
        private Rectangle bounds;
        private long lastBoundsRefresh;

        internal GdiCapture(string deviceName, int width, int height, bool includeCursor, Rectangle region)
        {
            this.deviceName = deviceName;
            this.width = width;
            this.height = height;
            this.includeCursor = includeCursor;
            this.region = region;
            try
            {
                dc = CreateCompatibleDC(IntPtr.Zero);
                if (dc == IntPtr.Zero)
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                BitmapHeader header = new BitmapHeader();
                header.Size = Marshal.SizeOf(typeof(BitmapHeader));
                header.Width = width;
                header.Height = -height;
                header.Planes = 1;
                header.Bits = 32;
                bitmap = CreateDIBSection(dc, ref header, 0, out pixels, IntPtr.Zero, 0);
                if (bitmap == IntPtr.Zero)
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                original = SelectObject(dc, bitmap);
                if (original == IntPtr.Zero || original == new IntPtr(-1))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                SetStretchBltMode(dc, 4); // HALFTONE
                SetBrushOrgEx(dc, 0, 0, IntPtr.Zero);
                RefreshBounds();
            }
            catch
            {
                Dispose();
                throw;
            }
        }

        private void RefreshBounds()
        {
            lastBoundsRefresh = Stopwatch.GetTimestamp();
            bounds = Rectangle.Empty;
            EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr monitor, IntPtr hdc, IntPtr rect, IntPtr context)
            {
                MonitorInformation info = new MonitorInformation();
                info.Size = Marshal.SizeOf(typeof(MonitorInformation));
                if (!GetMonitorInfo(monitor, ref info) ||
                    !string.Equals(info.Device, deviceName, StringComparison.OrdinalIgnoreCase))
                    return true;
                bounds = Rectangle.FromLTRB(info.Bounds.Left, info.Bounds.Top, info.Bounds.Right, info.Bounds.Bottom);
                return false;
            }, IntPtr.Zero);
            if (!region.IsEmpty)
            {
                if (!new Rectangle(Point.Empty, bounds.Size).Contains(region))
                    throw new CaptureTargetEndedException("선택한 모니터가 연결되어 있는지 확인하고 녹화 영역을 다시 지정하세요.");
                bounds = new Rectangle(bounds.Left + region.Left, bounds.Top + region.Top, region.Width, region.Height);
            }
        }

        internal bool TryCapture(byte[] destination)
        {
            if (Stopwatch.GetTimestamp() - lastBoundsRefresh >= Stopwatch.Frequency / 2)
                RefreshBounds();
            if (bounds.IsEmpty)
                return false;
            IntPtr desktop = GetDC(IntPtr.Zero);
            if (desktop == IntPtr.Zero)
                return false;
            try
            {
                bool copied;
                if (bounds.Width == width && bounds.Height == height)
                {
                    copied = BitBlt(dc, 0, 0, width, height, desktop, bounds.X, bounds.Y, CaptureCopy);
                    if (!copied)
                        copied = BitBlt(dc, 0, 0, width, height, desktop, bounds.X, bounds.Y, SourceCopy);
                }
                else
                {
                    copied = StretchBlt(dc, 0, 0, width, height, desktop, bounds.X, bounds.Y,
                        bounds.Width, bounds.Height, CaptureCopy);
                    if (!copied)
                        copied = StretchBlt(dc, 0, 0, width, height, desktop, bounds.X, bounds.Y,
                            bounds.Width, bounds.Height, SourceCopy);
                }
                if (!copied)
                    return false;
                if (includeCursor)
                    DrawCursor();
                GdiFlush();
                Marshal.Copy(pixels, destination, 0, width * height * 4);
                return true;
            }
            finally
            {
                ReleaseDC(IntPtr.Zero, desktop);
            }
        }

        private void DrawCursor()
        {
            CursorInformation cursor = new CursorInformation();
            cursor.Size = Marshal.SizeOf(typeof(CursorInformation));
            if (!GetCursorInfo(ref cursor) || (cursor.Flags & 1) == 0 || cursor.Handle == IntPtr.Zero)
                return;
            IconInformation info;
            if (!GetIconInfo(cursor.Handle, out info))
                return;

            try
            {
                int cursorWidth = 32;
                int cursorHeight = 32;
                NativeBitmap data;
                IntPtr source = info.Color != IntPtr.Zero ? info.Color : info.Mask;
                if (source != IntPtr.Zero && GetObject(source, Marshal.SizeOf(typeof(NativeBitmap)), out data) != 0)
                {
                    cursorWidth = data.Width;
                    cursorHeight = info.Color == IntPtr.Zero ? data.Height / 2 : data.Height;
                }
                int left = (int)Math.Floor((cursor.Position.X - bounds.X - info.HotspotX) * (double)width / bounds.Width);
                int top = (int)Math.Floor((cursor.Position.Y - bounds.Y - info.HotspotY) * (double)height / bounds.Height);
                int drawnWidth = Math.Max(1, (int)Math.Round(cursorWidth * (double)width / bounds.Width));
                int drawnHeight = Math.Max(1, (int)Math.Round(cursorHeight * (double)height / bounds.Height));
                if (left < width && top < height && left + drawnWidth > 0 && top + drawnHeight > 0)
                    DrawIconEx(dc, left, top, cursor.Handle, drawnWidth, drawnHeight, 0, IntPtr.Zero, 3);
            }
            finally
            {
                if (info.Color != IntPtr.Zero)
                    DeleteObject(info.Color);
                if (info.Mask != IntPtr.Zero)
                    DeleteObject(info.Mask);
            }
        }

        public void Dispose()
        {
            if (original != IntPtr.Zero && original != new IntPtr(-1))
                SelectObject(dc, original);
            if (bitmap != IntPtr.Zero)
                DeleteObject(bitmap);
            if (dc != IntPtr.Zero)
                DeleteDC(dc);
            original = bitmap = dc = IntPtr.Zero;
        }
    }

    private static T Method<T>(IntPtr instance, int slot) where T : class
    {
        IntPtr table = Marshal.ReadIntPtr(instance);
        IntPtr address = Marshal.ReadIntPtr(table, slot * IntPtr.Size);
        return (T)(object)Marshal.GetDelegateForFunctionPointer(address, typeof(T));
    }

    private static void Check(int hr, string operation)
    {
        if (hr < 0)
            throw new COMException(operation + " failed (0x" + hr.ToString("X8") + ").", hr);
    }

    private static void Release(ref IntPtr instance)
    {
        if (instance == IntPtr.Zero)
            return;
        Marshal.Release(instance);
        instance = IntPtr.Zero;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativePoint { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct OutputDescription
    {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name;
        public NativeRect Bounds;
        public int Attached, Rotation;
        public IntPtr Monitor;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct PointerPosition { public NativePoint Point; public int Visible; }
    [StructLayout(LayoutKind.Sequential)]
    private struct FrameInformation
    {
        public long LastPresent, LastPointerUpdate;
        public int Accumulated, RectsCoalesced, ProtectedContentMasked;
        public PointerPosition Pointer;
        public int MetadataBytes, PointerBytes;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct PointerShape
    {
        public int Type, Width, Height, Pitch;
        public NativePoint HotSpot;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct TextureDescription
    {
        public int Width, Height, MipLevels, ArraySize, Format, Samples, SampleQuality, Usage, Bind, CpuAccess, Misc;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct MappedResource { public IntPtr Data; public int Pitch, DepthPitch; }
    [StructLayout(LayoutKind.Sequential)]
    private struct TextureBox
    {
        public int Left, Top, Front, Right, Bottom, Back;
        public TextureBox(Rectangle rect)
        {
            Left = rect.Left; Top = rect.Top; Front = 0;
            Right = rect.Right; Bottom = rect.Bottom; Back = 1;
        }
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct Viewport { public float Left, Top, Width, Height, MinDepth, MaxDepth; }
    [StructLayout(LayoutKind.Sequential)]
    private struct SamplerDescription
    {
        public int Filter, AddressU, AddressV, AddressW;
        public float LodBias;
        public int MaxAnisotropy, Comparison;
        public float BorderR, BorderG, BorderB, BorderA, MinLod, MaxLod;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct BitmapHeader
    {
        public int Size, Width, Height;
        public short Planes, Bits;
        public int Compression, ImageSize, XResolution, YResolution, UsedColors, ImportantColors;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct MonitorInformation
    {
        public int Size;
        public NativeRect Bounds, WorkArea;
        public int Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Device;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct CursorInformation
    {
        public int Size, Flags;
        public IntPtr Handle;
        public NativePoint Position;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct IconInformation
    {
        public int IsIcon, HotspotX, HotspotY;
        public IntPtr Mask, Color;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct NativeBitmap
    {
        public int Type, Width, Height, WidthBytes;
        public short Planes, Bits;
        public IntPtr Pixels;
    }

    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int EnumByIndex(IntPtr self, int index, out IntPtr instance);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int GetOutputDescription(IntPtr self, out OutputDescription description);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int DuplicateOutput(IntPtr self, IntPtr device, out IntPtr duplicate);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int AcquireNextFrame(IntPtr self, int timeout, out FrameInformation frame, out IntPtr resource);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int GetPointerShape(IntPtr self, int capacity, IntPtr bytes, out int actual, out PointerShape shape);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int ReleaseFrame(IntPtr self);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void GetTextureDescription(IntPtr self, out TextureDescription description);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int CreateTexture(IntPtr self, ref TextureDescription description, IntPtr initial, out IntPtr texture);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void CopyResource(IntPtr self, IntPtr destination, IntPtr source);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void CopyPart(IntPtr self, IntPtr target, int targetSlice,
        int x, int y, int z, IntPtr source, int sourceSlice, ref TextureBox box);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int MapResource(IntPtr self, IntPtr resource, int subresource, int mapType, int flags, out MappedResource data);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void UnmapResource(IntPtr self, IntPtr resource, int subresource);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int CreateView(IntPtr self, IntPtr resource, IntPtr description, out IntPtr view);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int CreateSampler(IntPtr self, ref SamplerDescription description, out IntPtr sampler);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int CreateShader(IntPtr self, IntPtr bytes, UIntPtr size, IntPtr linkage, out IntPtr shader);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate IntPtr GetBlobPointer(IntPtr self);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate UIntPtr GetBlobSize(IntPtr self);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void SetViewport(IntPtr self, int count, ref Viewport viewport);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void SetTopology(IntPtr self, int topology);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void SetShader(IntPtr self, IntPtr shader, IntPtr classes, int count);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void SetShaderInput(IntPtr self, int first, int count, ref IntPtr input);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void SetRenderTarget(IntPtr self, int count, ref IntPtr view, IntPtr depth);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void DrawVertices(IntPtr self, int count, int first);
    [UnmanagedFunctionPointer(CallingConvention.Winapi)] private delegate bool MonitorCallback(IntPtr monitor, IntPtr hdc, IntPtr rect, IntPtr context);

    [DllImport("dxgi.dll")] private static extern int CreateDXGIFactory1(ref Guid iid, out IntPtr factory);
    [DllImport("d3d11.dll")] private static extern int D3D11CreateDevice(IntPtr adapter, int driverType, IntPtr software, int flags,
        IntPtr levels, int levelCount, int sdk, out IntPtr device, out int level, out IntPtr context);
    [DllImport("d3dcompiler_47.dll", CharSet = CharSet.Ansi)] private static extern int D3DCompile(byte[] source, UIntPtr size, IntPtr sourceName,
        IntPtr defines, IntPtr includes, string entry, string target, int flags, int effectFlags, out IntPtr code, out IntPtr errors);
    [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr window);
    [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr window, IntPtr dc);
    [DllImport("user32.dll")] private static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorCallback callback, IntPtr context);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInformation info);
    [DllImport("user32.dll")] private static extern bool GetCursorInfo(ref CursorInformation info);
    [DllImport("user32.dll")] private static extern bool GetIconInfo(IntPtr icon, out IconInformation info);
    [DllImport("user32.dll")] private static extern bool DrawIconEx(IntPtr dc, int x, int y, IntPtr icon, int width, int height, int step, IntPtr brush, int flags);
    [DllImport("gdi32.dll", SetLastError = true)] private static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll", SetLastError = true)] private static extern IntPtr CreateDIBSection(IntPtr dc, ref BitmapHeader header, uint usage,
        out IntPtr pixels, IntPtr section, uint offset);
    [DllImport("gdi32.dll", SetLastError = true)] private static extern IntPtr SelectObject(IntPtr dc, IntPtr value);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr value);
    [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] private static extern bool BitBlt(IntPtr destination, int x, int y, int width, int height, IntPtr source, int sx, int sy, uint rop);
    [DllImport("gdi32.dll")] private static extern bool StretchBlt(IntPtr destination, int x, int y, int width, int height,
        IntPtr source, int sx, int sy, int sourceWidth, int sourceHeight, uint rop);
    [DllImport("gdi32.dll")] private static extern int SetStretchBltMode(IntPtr dc, int mode);
    [DllImport("gdi32.dll")] private static extern bool SetBrushOrgEx(IntPtr dc, int x, int y, IntPtr previous);
    [DllImport("gdi32.dll")] private static extern bool GdiFlush();
    [DllImport("gdi32.dll", CharSet = CharSet.Unicode)] private static extern int GetObject(IntPtr item, int capacity, out NativeBitmap bitmap);
}
