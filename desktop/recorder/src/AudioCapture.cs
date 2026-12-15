using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

internal sealed class AudioCapture : IDisposable
{
    public const int SampleRate = 48000;
    public const int BytesPerFrame = 4;

    private readonly AudioRing systemAudio;
    private readonly AudioRing microphoneAudio;
    private readonly bool includeSystem;
    private readonly bool includeMicrophone;
    private readonly ManualResetEvent stop = new ManualResetEvent(false);
    private readonly ManualResetEvent ready = new ManualResetEvent(false);
    private Thread worker;
    private volatile string systemWarning;
    private volatile string microphoneWarning;
    private short[] systemSamples = new short[0];
    private short[] microphoneSamples = new short[0];
    private long nextFrame = long.MinValue;
    private bool disposed;

    public AudioCapture(bool includeSystem, bool includeMicrophone)
    {
        this.includeSystem = includeSystem;
        this.includeMicrophone = includeMicrophone;
        if (includeSystem) systemAudio = new AudioRing();
        if (includeMicrophone) microphoneAudio = new AudioRing();
    }

    public string Warning
    {
        get
        {
            string speakers = systemWarning;
            string microphone = microphoneWarning;
            if (speakers == null) return microphone;
            if (microphone == null) return speakers;
            return speakers + " " + microphone;
        }
    }

    public void Start()
    {
        if (disposed) throw new ObjectDisposedException("AudioCapture");
        if (worker != null || (!includeSystem && !includeMicrophone)) return;

        worker = new Thread(Capture) { Name = "WASAPI capture", IsBackground = true, Priority = ThreadPriority.AboveNormal };
        worker.SetApartmentState(ApartmentState.MTA);
        worker.Start();
        ready.WaitOne(2000);
    }

    // An encoder that buffers video before requesting audio can match its first frame exactly.
    public void AlignTo(long firstVideoStopwatchTimestamp)
    {
        nextFrame = StopwatchFrame(firstVideoStopwatchTimestamp);
    }

    public void Fill(byte[] buffer, int frameCount)
    {
        if (buffer == null) throw new ArgumentNullException("buffer");
        if (frameCount < 0 || frameCount > buffer.Length / BytesPerFrame)
            throw new ArgumentOutOfRangeException("frameCount");
        if (frameCount == 0) return;

        if (!includeSystem && !includeMicrophone)
        {
            Array.Clear(buffer, 0, frameCount * BytesPerFrame);
            return;
        }

        // When pulling audio directly, keep enough lead for WASAPI's packet boundaries.
        if (nextFrame == long.MinValue)
            nextFrame = StopwatchFrame(Stopwatch.GetTimestamp()) - frameCount - SampleRate / 40;

        int sampleCount = frameCount * 2;
        if (systemSamples.Length < sampleCount) systemSamples = new short[sampleCount];
        if (microphoneSamples.Length < sampleCount) microphoneSamples = new short[sampleCount];
        if (includeSystem) systemAudio.Read(nextFrame, systemSamples, frameCount);
        if (includeMicrophone) microphoneAudio.Read(nextFrame, microphoneSamples, frameCount);

        for (int index = 0; index < sampleCount; index++)
        {
            int sample = systemSamples[index] + microphoneSamples[index];
            if (sample < Int16.MinValue) sample = Int16.MinValue;
            if (sample > Int16.MaxValue) sample = Int16.MaxValue;
            buffer[index * 2] = unchecked((byte)sample);
            buffer[index * 2 + 1] = unchecked((byte)(sample >> 8));
        }

        nextFrame += frameCount;
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        stop.Set();
        if (worker != null) worker.Join();
        stop.Dispose();
        ready.Dispose();
    }

    private void Capture()
    {
        Endpoint speakers = null;
        Endpoint microphone = null;
        long retrySystemAt = 0;
        long retryMicrophoneAt = 0;

        try
        {
            while (!stop.WaitOne(0))
            {
                long now = Stopwatch.GetTimestamp();
                if (includeSystem && speakers == null && now >= retrySystemAt)
                {
                    string warning;
                    speakers = OpenEndpoint(true, systemAudio, out warning);
                    systemWarning = warning;
                    retrySystemAt = now + Stopwatch.Frequency * 2;
                }
                if (includeMicrophone && microphone == null && now >= retryMicrophoneAt)
                {
                    string warning;
                    microphone = OpenEndpoint(false, microphoneAudio, out warning);
                    microphoneWarning = warning;
                    retryMicrophoneAt = now + Stopwatch.Frequency * 2;
                }
                ready.Set();

                WaitHandle[] handles;
                if (speakers != null && microphone != null)
                    handles = new WaitHandle[] { stop, speakers.PacketReady, microphone.PacketReady };
                else if (speakers != null || microphone != null)
                    handles = new WaitHandle[] { stop, (speakers ?? microphone).PacketReady };
                else
                    handles = new WaitHandle[] { stop };

                long retryAfter = (speakers == null && includeSystem) ? retrySystemAt : long.MaxValue;
                if (microphone == null && includeMicrophone) retryAfter = Math.Min(retryAfter, retryMicrophoneAt);
                do
                {
                    int result = WaitHandle.WaitAny(handles, handles.Length == 1 ? 250 : 20);
                    if (result == 0) return;
                    string speakerError = Drain(ref speakers, true);
                    string microphoneError = Drain(ref microphone, false);
                    if (speakerError != null) systemWarning = speakerError;
                    if (microphoneError != null) microphoneWarning = microphoneError;
                    if (speakerError != null || microphoneError != null)
                    {
                        break;
                    }
                }
                while (Stopwatch.GetTimestamp() < retryAfter);
            }
        }
        finally
        {
            if (speakers != null) speakers.Dispose();
            if (microphone != null) microphone.Dispose();
            ready.Set();
        }
    }

    private static Endpoint OpenEndpoint(bool loopback, AudioRing ring, out string warning)
    {
        try
        {
            Endpoint endpoint = new Endpoint(loopback, ring);
            warning = null;
            return endpoint;
        }
        catch (Exception exception)
        {
            warning = AudioWarning(loopback, exception);
            return null;
        }
    }

    private static string Drain(ref Endpoint endpoint, bool loopback)
    {
        if (endpoint == null) return null;
        try
        {
            endpoint.Drain();
            return null;
        }
        catch (Exception exception)
        {
            endpoint.Dispose();
            endpoint = null;
            return AudioWarning(loopback, exception);
        }
    }

    private static string AudioWarning(bool loopback, Exception exception)
    {
        string source = loopback ? "시스템 소리" : "마이크";
        int result = Marshal.GetHRForException(exception);
        if (!loopback && result == unchecked((int)0x80070005))
            return "마이크 접근이 차단되었습니다. Windows 설정의 마이크 개인정보 항목에서 데스크톱 앱의 접근을 허용해 주세요.";
        if (result == unchecked((int)0x80070490))
            return source + " 기본 장치를 찾을 수 없습니다.";
        return source + " 장치에 연결할 수 없습니다 (0x" + result.ToString("X8") + ").";
    }

    private static long StopwatchFrame(long ticks)
    {
        return (long)Math.Round(ticks * ((double)SampleRate / Stopwatch.Frequency));
    }

    private sealed class AudioRing
    {
        private const int Capacity = SampleRate * 3;
        private readonly object sync = new object();
        private readonly short[] samples = new short[Capacity * 2];
        private readonly long[] positions = new long[Capacity];

        public AudioRing()
        {
            for (int index = 0; index < Capacity; index++) positions[index] = long.MinValue;
        }

        public void Write(long firstFrame, short[] input, int frameCount)
        {
            lock (sync)
            {
                int slot = Slot(firstFrame);
                for (int index = 0; index < frameCount; index++)
                {
                    positions[slot] = firstFrame + index;
                    samples[slot * 2] = input[index * 2];
                    samples[slot * 2 + 1] = input[index * 2 + 1];
                    if (++slot == Capacity) slot = 0;
                }
            }
        }

        public void Read(long firstFrame, short[] output, int frameCount)
        {
            lock (sync)
            {
                int slot = Slot(firstFrame);
                for (int index = 0; index < frameCount; index++)
                {
                    bool available = positions[slot] == firstFrame + index;
                    output[index * 2] = available ? samples[slot * 2] : (short)0;
                    output[index * 2 + 1] = available ? samples[slot * 2 + 1] : (short)0;
                    if (++slot == Capacity) slot = 0;
                }
            }
        }

        private static int Slot(long frame)
        {
            int slot = (int)(frame % Capacity);
            return slot < 0 ? slot + Capacity : slot;
        }
    }

    private sealed class Endpoint : IDisposable
    {
        private const uint Loopback = 0x00020000;
        private const uint EventCallback = 0x00040000;
        private const uint AutoConvertPcm = 0x80000000;
        private const uint SrcDefaultQuality = 0x08000000;
        private const uint Silent = 2;
        private const uint BadTimestamp = 4;
        private const uint Discontinuity = 1;
        private static readonly Guid EnumeratorClass = new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E");
        private readonly AudioRing ring;
        private IAudioClient client;
        private IAudioCaptureClient capture;
        private PacketConverter converter;
        private long expectedFrame = long.MinValue;

        public readonly AutoResetEvent PacketReady = new AutoResetEvent(false);

        public Endpoint(bool loopback, AudioRing ring)
        {
            this.ring = ring;
            IMMDeviceEnumerator enumerator = null;
            IMMDevice device = null;
            IntPtr mixFormat = IntPtr.Zero;
            try
            {
                enumerator = (IMMDeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(EnumeratorClass));
                int flow = loopback ? 0 : 1;
                int role = loopback ? 1 : 0;
                int result = enumerator.GetDefaultAudioEndpoint(flow, role, out device);
                if (result < 0) result = enumerator.GetDefaultAudioEndpoint(flow, 1 - role, out device);
                if (result < 0) Check(enumerator.GetDefaultAudioEndpoint(flow, 2, out device));

                uint flags = EventCallback | (loopback ? Loopback : 0);
                client = Activate(device);
                WaveFormat requested = new WaveFormat { Tag = 1, Channels = 2, Rate = SampleRate,
                    BytesPerSecond = SampleRate * BytesPerFrame, BlockAlign = BytesPerFrame, Bits = 16 };
                IntPtr pcm = Marshal.AllocCoTaskMem(Marshal.SizeOf(typeof(WaveFormat)));
                try
                {
                    Marshal.StructureToPtr(requested, pcm, false);
                    result = client.Initialize(0, flags | AutoConvertPcm | SrcDefaultQuality, 0, 0, pcm, IntPtr.Zero);
                }
                finally
                {
                    Marshal.FreeCoTaskMem(pcm);
                }

                if (result < 0)
                {
                    Release(client);
                    client = null;
                    client = Activate(device);
                    Check(client.GetMixFormat(out mixFormat));
                    converter = new PacketConverter(mixFormat);
                    Check(client.Initialize(0, flags, 0, 0, mixFormat, IntPtr.Zero));
                }

                Check(client.SetEventHandle(PacketReady.SafeWaitHandle.DangerousGetHandle()));
                Guid captureId = typeof(IAudioCaptureClient).GUID;
                object service;
                Check(client.GetService(ref captureId, out service));
                capture = (IAudioCaptureClient)service;
                Check(client.Start());
            }
            catch
            {
                Dispose();
                throw;
            }
            finally
            {
                if (mixFormat != IntPtr.Zero) Marshal.FreeCoTaskMem(mixFormat);
                Release(device);
                Release(enumerator);
            }
        }

        private short[] pcmSamples = new short[0];

        public void Drain()
        {
            uint pending;
            Check(capture.GetNextPacketSize(out pending));
            while (pending > 0)
            {
                IntPtr data;
                uint packetFrames, flags;
                ulong devicePosition, qpcPosition;
                Check(capture.GetBuffer(out data, out packetFrames, out flags, out devicePosition, out qpcPosition));
                if (packetFrames == 0) break;

                try
                {
                    int frames = checked((int)packetFrames);
                    if ((flags & Silent) != 0) data = IntPtr.Zero;
                    if (converter == null)
                    {
                        if (pcmSamples.Length < frames * 2) pcmSamples = new short[frames * 2];
                        if (data == IntPtr.Zero) Array.Clear(pcmSamples, 0, frames * 2);
                        else Marshal.Copy(data, pcmSamples, 0, frames * 2);
                    }
                    else
                    {
                        frames = converter.Convert(data, frames, (flags & Discontinuity) != 0, out pcmSamples);
                    }

                    long position;
                    if ((flags & BadTimestamp) == 0 && qpcPosition > 0)
                        position = (long)Math.Round(qpcPosition * (SampleRate / 10000000.0));
                    else if (expectedFrame != long.MinValue)
                        position = expectedFrame;
                    else
                        position = StopwatchFrame(Stopwatch.GetTimestamp()) - frames;

                    if (expectedFrame != long.MinValue && Math.Abs(expectedFrame - position) <= SampleRate / 250)
                        position = expectedFrame;

                    ring.Write(position, pcmSamples, frames);
                    expectedFrame = position + frames;
                }
                finally
                {
                    Check(capture.ReleaseBuffer(packetFrames));
                }

                Check(capture.GetNextPacketSize(out pending));
            }
        }

        public void Dispose()
        {
            if (client != null) client.Stop();
            Release(capture);
            Release(client);
            PacketReady.Dispose();
        }

        private static IAudioClient Activate(IMMDevice device)
        {
            Guid iid = typeof(IAudioClient).GUID;
            object instance;
            Check(device.Activate(ref iid, 23, IntPtr.Zero, out instance));
            return (IAudioClient)instance;
        }
    }

    private sealed class PacketConverter
    {
        private readonly int channels;
        private readonly int inputRate;
        private readonly int bytesPerSample;
        private readonly int blockAlign;
        private readonly bool floating;
        private readonly float[] leftGain;
        private readonly float[] rightGain;
        private byte[] input = new byte[0];
        private float[] left = new float[0];
        private float[] right = new float[0];
        private short[] stereo = new short[0];
        private float lastLeft;
        private float lastRight;
        private long phase;

        public PacketConverter(IntPtr pointer)
        {
            WaveFormat format = (WaveFormat)Marshal.PtrToStructure(pointer, typeof(WaveFormat));
            int tag = format.Tag;
            int channelMask = 0;
            if (tag == 0xFFFE && format.ExtraSize >= 22)
            {
                tag = Marshal.ReadInt32(pointer, 24);
                channelMask = Marshal.ReadInt32(pointer, 20);
            }
            channels = format.Channels;
            inputRate = format.Rate;
            bytesPerSample = format.Bits / 8;
            blockAlign = format.BlockAlign;
            floating = tag == 3;
            if (channels < 1 || channels > 32 || inputRate < 8000 || inputRate > 384000 ||
                format.Bits != bytesPerSample * 8 || blockAlign < channels * bytesPerSample ||
                !(floating ? bytesPerSample == 4 || bytesPerSample == 8 : tag == 1 && bytesPerSample >= 1 && bytesPerSample <= 4))
            {
                throw new NotSupportedException("Unsupported Windows audio endpoint format.");
            }

            leftGain = new float[channels];
            rightGain = new float[channels];
            if (channels == 1)
            {
                leftGain[0] = 1;
                rightGain[0] = 1;
                return;
            }

            int remainingMask = channelMask;
            for (int channel = 0; channel < channels; channel++)
            {
                int speaker = channelMask == 0 && channel < 2 ? 1 << channel : remainingMask & -remainingMask;
                remainingMask &= ~speaker;
                switch (speaker)
                {
                    case 0x1: leftGain[channel] = 1; break;
                    case 0x2: rightGain[channel] = 1; break;
                    case 0x10: case 0x40: case 0x200: case 0x1000: case 0x8000:
                        leftGain[channel] = 0.7071f; break;
                    case 0x20: case 0x80: case 0x400: case 0x4000: case 0x20000:
                        rightGain[channel] = 0.7071f; break;
                    case 0x8: leftGain[channel] = rightGain[channel] = 0.25f; break;
                    default: leftGain[channel] = rightGain[channel] = 0.5f; break;
                }
            }
        }

        public int Convert(IntPtr pointer, int frames, bool discontinuity, out short[] result)
        {
            int bytes = checked(frames * blockAlign);
            if (left.Length < frames)
            {
                left = new float[frames];
                right = new float[frames];
            }

            if (pointer == IntPtr.Zero)
            {
                Array.Clear(left, 0, frames);
                Array.Clear(right, 0, frames);
            }
            else
            {
                if (input.Length < bytes) input = new byte[bytes];
                Marshal.Copy(pointer, input, 0, bytes);
                for (int frame = 0; frame < frames; frame++)
                {
                    float leftValue = 0;
                    float rightValue = 0;
                    for (int channel = 0; channel < channels; channel++)
                    {
                        float value = ReadSample(frame * blockAlign + channel * bytesPerSample);
                        leftValue += value * leftGain[channel];
                        rightValue += value * rightGain[channel];
                    }
                    left[frame] = leftValue;
                    right[frame] = rightValue;
                }
            }

            if (discontinuity) phase = 0;
            int capacity = checked((int)(((long)frames * SampleRate) / inputRate + 3) * 2);
            if (stereo.Length < capacity) stereo = new short[capacity];
            int frameCount = 0;
            while (phase <= (long)(frames - 1) * SampleRate)
            {
                int index = phase < 0 ? -1 : (int)(phase / SampleRate);
                float amount = (phase - (long)index * SampleRate) / (float)SampleRate;
                int following = Math.Min(index + 1, frames - 1);
                float startLeft = index < 0 ? lastLeft : left[index];
                float startRight = index < 0 ? lastRight : right[index];
                stereo[frameCount * 2] = ToPcm(startLeft + (left[following] - startLeft) * amount);
                stereo[frameCount * 2 + 1] = ToPcm(startRight + (right[following] - startRight) * amount);
                frameCount++;
                phase += inputRate;
            }

            phase -= (long)frames * SampleRate;
            lastLeft = left[frames - 1];
            lastRight = right[frames - 1];
            result = stereo;
            return frameCount;
        }

        private float ReadSample(int offset)
        {
            if (floating)
            {
                float sample = bytesPerSample == 4 ? BitConverter.ToSingle(input, offset) : (float)BitConverter.ToDouble(input, offset);
                return Single.IsNaN(sample) ? 0 : Math.Max(-1f, Math.Min(1f, sample));
            }

            switch (bytesPerSample)
            {
                case 1: return (input[offset] - 128) / 128f;
                case 2: return BitConverter.ToInt16(input, offset) / 32768f;
                case 3:
                    int shifted = input[offset] << 8 | input[offset + 1] << 16 | input[offset + 2] << 24;
                    return shifted / 2147483648f;
                default: return BitConverter.ToInt32(input, offset) / 2147483648f;
            }
        }

        private static short ToPcm(float value)
        {
            return (short)Math.Max(Int16.MinValue, Math.Min(Int16.MaxValue, value * 32768));
        }
    }

    private static void Check(int result)
    {
        if (result < 0) Marshal.ThrowExceptionForHR(result);
    }

    private static void Release(object instance)
    {
        if (instance != null) Marshal.ReleaseComObject(instance);
    }

    [StructLayout(LayoutKind.Sequential, Pack = 2)]
    private struct WaveFormat
    {
        public ushort Tag, Channels;
        public int Rate, BytesPerSecond;
        public ushort BlockAlign, Bits, ExtraSize;
    }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int flow, uint stateMask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, uint context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object instance);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioClient
    {
        [PreserveSig] int Initialize(int mode, uint flags, long duration, long periodicity, IntPtr format, IntPtr session);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint frames);
        [PreserveSig] int IsFormatSupported(int mode, IntPtr format, out IntPtr suggested);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr handle);
        [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioCaptureClient
    {
        [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
        [PreserveSig] int ReleaseBuffer(uint frames);
        [PreserveSig] int GetNextPacketSize(out uint frames);
    }
}
