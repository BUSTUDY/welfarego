using System;
using System.Drawing;
using System.Runtime.InteropServices;

internal sealed partial class ScreenCapture
{
    internal static IFrameSource OpenWindow(CaptureWindow window, int width, int height)
    {
        return new WindowCapture(window, width, height);
    }

    private sealed class WindowCapture : IFrameSource
    {
        private const int Bgra8 = 87;
        private const int BufferCount = 3;
        // WinRT ABI interface IDs, including the desktop HWND interop factory.
        private static readonly Guid ItemInterop = new Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356");
        private static readonly Guid CaptureItem = new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");
        private static readonly Guid FramePoolFactory = new Guid("589B103F-6BBC-5DF5-A991-02E28B3B66D5");
        private static readonly Guid DxgiDevice = new Guid("54EC77FA-1377-44E6-8C32-88FD5F44C84C");
        private static readonly Guid Direct3DDevice = new Guid("A37624AB-8D5F-4650-9D3E-9EAE3D9BC670");
        private static readonly Guid DxgiAccess = new Guid("A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1");
        private static readonly Guid Texture2D = new Guid("6F15AAF2-D208-4E89-9AB4-489535D34F9C");
        private static readonly Guid Multithread = new Guid("9B7E4E00-342C-4106-A19F-4F2704F689F0");
        private static readonly Guid Closable = new Guid("30D5A829-7FA4-4026-83BB-D75BAE4EA99E");

        private readonly CaptureWindow window;
        private readonly int width, height;
        private bool winrt, paused, cpuResize;
        private IntPtr device, context, runtimeDevice, item, framePool, session, staging;
        private TextureSize poolSize;
        private Rectangle picture;
        private GpuScale scaler;
        private CopyPart copyPart;
        private CopyResource copyResource;
        private MapResource map;
        private UnmapResource unmap;
        private GetObjectPointer nextFrame;

        public string Backend { get { return paused ? "창 숨김 · 마지막 화면 유지" : "창 캡처"; } }

        public WindowCapture(CaptureWindow window, int width, int height)
        {
            this.window = window;
            this.width = width;
            this.height = height;
            try
            {
                if (!window.Exists) throw new CaptureTargetEndedException("선택한 창이 닫혔습니다.");
                Check(RoInitialize(1), "RoInitialize");
                winrt = true;
                OpenDevice();
                OpenSession();
            }
            catch
            {
                Dispose();
                throw;
            }
        }

        private void OpenDevice()
        {
            IntPtr dxgi = IntPtr.Zero, multithread = IntPtr.Zero, inspectable = IntPtr.Zero;
            try
            {
                int level;
                Check(D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7,
                    out device, out level, out context), "Create D3D11 window capture device");
                Guid threadingId = Multithread;
                if (Marshal.QueryInterface(context, ref threadingId, out multithread) >= 0)
                    Method<EnableMultithread>(multithread, 5)(multithread, 1);
                Guid deviceId = DxgiDevice;
                Check(Marshal.QueryInterface(device, ref deviceId, out dxgi), "Query IDXGIDevice");
                Check(CreateDirect3D11DeviceFromDXGIDevice(dxgi, out inspectable), "Create WinRT D3D device");
                Guid runtimeId = Direct3DDevice;
                Check(Marshal.QueryInterface(inspectable, ref runtimeId, out runtimeDevice), "Query WinRT D3D device");
                copyPart = Method<CopyPart>(context, 46);
                copyResource = Method<CopyResource>(context, 47);
                map = Method<MapResource>(context, 14);
                unmap = Method<UnmapResource>(context, 15);
            }
            finally
            {
                Release(ref inspectable);
                Release(ref multithread);
                Release(ref dxgi);
            }
        }

        private void OpenSession()
        {
            IntPtr interop = IntPtr.Zero;
            IntPtr poolFactory = IntPtr.Zero;
            try
            {
                interop = ActivationFactory("Windows.Graphics.Capture.GraphicsCaptureItem", ItemInterop);
                Guid itemId = CaptureItem;
                Check(Method<CreateForWindow>(interop, 3)(interop, window.Handle, ref itemId, out item), "Create window capture item");
                Check(Method<GetSize>(item, 7)(item, out poolSize), "Get capture item size");
                if (poolSize.Width <= 0 || poolSize.Height <= 0)
                    throw new InvalidOperationException("녹화할 창을 먼저 화면에 띄워 주세요.");
                poolFactory = ActivationFactory("Windows.Graphics.Capture.Direct3D11CaptureFramePool", FramePoolFactory);
                Check(Method<CreateFramePool>(poolFactory, 6)(poolFactory, runtimeDevice, Bgra8, BufferCount, poolSize, out framePool),
                    "Create window frame pool");
                nextFrame = Method<GetObjectPointer>(framePool, 7);
                Check(Method<CreateSession>(framePool, 10)(framePool, item, out session), "Create window capture session");
                Check(Method<Invoke>(session, 6)(session), "Start window capture");
            }
            finally
            {
                Release(ref poolFactory);
                Release(ref interop);
            }
        }

        public bool TryCapture(byte[] destination)
        {
            if (!window.Exists) throw new CaptureTargetEndedException("선택한 창이 닫혀 녹화를 마쳤습니다.");
            paused = !window.IsShowing;
            if (paused) return false;

            IntPtr frame = IntPtr.Zero;
            try
            {
                // Poll the free-threaded pool on the capture thread, keeping only its newest ready frame.
                for (int i = 0; i < BufferCount; i++)
                {
                    IntPtr next;
                    int result = nextFrame(framePool, out next);
                    if (result < 0 && !window.Exists)
                        throw new CaptureTargetEndedException("선택한 창이 닫혀 녹화를 마쳤습니다.");
                    Check(result, "Get next window frame");
                    if (next == IntPtr.Zero) break;
                    CloseRuntimeObject(ref frame);
                    frame = next;
                }
                if (frame == IntPtr.Zero) return false;

                TextureSize content;
                Check(Method<GetSize>(frame, 8)(frame, out content), "Get window frame size");
                if (content.Width <= 0 || content.Height <= 0) return false;
                if (poolSize.Width != content.Width || poolSize.Height != content.Height)
                {
                    CloseRuntimeObject(ref frame);
                    ResetReadback();
                    Check(Method<RecreateFramePool>(framePool, 6)(framePool, runtimeDevice, Bgra8, BufferCount, content),
                        "Resize window frame pool");
                    poolSize = content;
                    return false;
                }

                ReadFrame(frame, content, destination);
                return true;
            }
            finally { CloseRuntimeObject(ref frame); }
        }

        private void ReadFrame(IntPtr frame, TextureSize content, byte[] destination)
        {
            IntPtr surface = IntPtr.Zero, access = IntPtr.Zero, texture = IntPtr.Zero;
            try
            {
                Check(Method<GetObjectPointer>(frame, 6)(frame, out surface), "Get window surface");
                Guid accessId = DxgiAccess;
                Check(Marshal.QueryInterface(surface, ref accessId, out access), "Query Direct3D surface access");
                Guid textureId = Texture2D;
                Check(Method<GetNativeInterface>(access, 3)(access, ref textureId, out texture), "Get window texture");
                if (staging == IntPtr.Zero) ConfigureReadback(texture, content);

                var source = new TextureBox(new Rectangle(0, 0, content.Width, content.Height));
                copyPart(context, scaler == null ? staging : scaler.Source, 0, 0, 0, 0, texture, 0, ref source);
                if (scaler != null)
                {
                    scaler.Render();
                    copyResource(context, staging, scaler.Result);
                }
                MappedResource pixels;
                Check(map(context, staging, 0, 1, 0, out pixels), "Read window pixels");
                try { CopyPicture(pixels, content, destination); }
                finally { unmap(context, staging, 0); }
            }
            finally
            {
                Release(ref texture);
                Release(ref access);
                Release(ref surface);
            }
        }

        private void ConfigureReadback(IntPtr texture, TextureSize content)
        {
            TextureDescription desc;
            Method<GetTextureDescription>(texture, 10)(texture, out desc);
            if (desc.Format != Bgra8 || desc.Samples != 1 || desc.Width < content.Width || desc.Height < content.Height)
                throw new InvalidOperationException("Windows 창 캡처에서 지원하지 않는 화면 형식입니다.");

            double factor = Math.Min((double)width / content.Width, (double)height / content.Height);
            int pictureWidth = Math.Max(1, Math.Min(width, (int)Math.Round(content.Width * factor)));
            int pictureHeight = Math.Max(1, Math.Min(height, (int)Math.Round(content.Height * factor)));
            picture = new Rectangle((width - pictureWidth) / 2, (height - pictureHeight) / 2, pictureWidth, pictureHeight);
            desc.Width = content.Width;
            desc.Height = content.Height;
            if (pictureWidth != content.Width || pictureHeight != content.Height)
            {
                scaler = GpuScale.TryCreate(device, context, desc, pictureWidth, pictureHeight, 1);
                cpuResize = scaler == null;
            }
            if (!cpuResize)
            {
                desc.Width = pictureWidth;
                desc.Height = pictureHeight;
            }
            desc.Usage = 3;
            desc.CpuAccess = 0x20000;
            desc.Bind = desc.Misc = 0;
            Check(Method<CreateTexture>(device, 5)(device, ref desc, IntPtr.Zero, out staging), "Create window readback texture");
        }

        private unsafe void CopyPicture(MappedResource pixels, TextureSize content, byte[] destination)
        {
            if (picture.Width != width || picture.Height != height) Array.Clear(destination, 0, destination.Length);
            if (!cpuResize)
            {
                if (picture.Width == width && picture.Height == height && pixels.Pitch == width * 4)
                {
                    Marshal.Copy(pixels.Data, destination, 0, width * height * 4);
                    return;
                }
                for (int y = 0; y < picture.Height; y++)
                    Marshal.Copy(IntPtr.Add(pixels.Data, y * pixels.Pitch), destination,
                        ((y + picture.Y) * width + picture.X) * 4, picture.Width * 4);
                return;
            }
            fixed (byte* output = destination)
            {
                for (int y = 0; y < picture.Height; y++)
                {
                    int* source = (int*)((byte*)pixels.Data + (y * content.Height / picture.Height) * pixels.Pitch);
                    int* target = (int*)output + (y + picture.Y) * width + picture.X;
                    for (int x = 0; x < picture.Width; x++)
                        target[x] = source[x * content.Width / picture.Width];
                }
            }
        }

        private void ResetReadback()
        {
            if (scaler != null) scaler.Dispose();
            scaler = null;
            cpuResize = false;
            Release(ref staging);
        }

        public void Dispose()
        {
            CloseRuntimeObject(ref session);
            CloseRuntimeObject(ref framePool);
            Release(ref item);
            Release(ref runtimeDevice);
            ResetReadback();
            Release(ref context);
            Release(ref device);
            if (winrt) RoUninitialize();
            winrt = false;
        }

        private static IntPtr ActivationFactory(string name, Guid id)
        {
            IntPtr className;
            Check(WindowsCreateString(name, name.Length, out className), "Create WinRT class name");
            try
            {
                IntPtr factory;
                Check(RoGetActivationFactory(className, ref id, out factory), "Open " + name);
                return factory;
            }
            finally { WindowsDeleteString(className); }
        }

        private static void CloseRuntimeObject(ref IntPtr instance)
        {
            if (instance == IntPtr.Zero) return;
            IntPtr close = IntPtr.Zero;
            try
            {
                Guid id = Closable;
                if (Marshal.QueryInterface(instance, ref id, out close) >= 0) Method<Invoke>(close, 6)(close);
            }
            finally
            {
                Release(ref close);
                Release(ref instance);
            }
        }

        [StructLayout(LayoutKind.Sequential)] private struct TextureSize { public int Width, Height; }
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int CreateForWindow(IntPtr self, IntPtr window, ref Guid id, out IntPtr result);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int CreateFramePool(IntPtr self, IntPtr device, int format, int buffers, TextureSize size, out IntPtr result);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int RecreateFramePool(IntPtr self, IntPtr device, int format, int buffers, TextureSize size);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int CreateSession(IntPtr self, IntPtr item, out IntPtr session);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int GetObjectPointer(IntPtr self, out IntPtr result);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int GetNativeInterface(IntPtr self, ref Guid id, out IntPtr result);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int GetSize(IntPtr self, out TextureSize size);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int Invoke(IntPtr self);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int EnableMultithread(IntPtr self, int enabled);

        [DllImport("combase.dll")] private static extern int RoInitialize(int kind);
        [DllImport("combase.dll")] private static extern void RoUninitialize();
        [DllImport("combase.dll", CharSet = CharSet.Unicode)] private static extern int WindowsCreateString(string name, int length, out IntPtr value);
        [DllImport("combase.dll")] private static extern int WindowsDeleteString(IntPtr value);
        [DllImport("combase.dll")] private static extern int RoGetActivationFactory(IntPtr name, ref Guid id, out IntPtr factory);
        [DllImport("d3d11.dll")] private static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi, out IntPtr device);
    }
}
