using System;
using System.IO;
using System.Runtime.InteropServices;

// The operating system provides the H.264 and AAC encoders and the MP4 muxer.
// The capture worker owns this instance and supplies both streams on its thread.
internal sealed class MediaEncoder : IDisposable
{
    private const int AudioRate = 48000;
    private const int AudioBlockBytes = 4;
    private const long TicksPerSecond = 10000000L;
    private readonly int videoBytes;
    private readonly bool includeAudio;
    private bool foundationStarted;
    private bool finalized;
    private long lastVideoTime = -1;
    private long lastAudioTime = -1;
    private ISinkWriter writer;
    private int videoStream;
    private int audioStream;

    internal bool HardwareTransformsEnabled { get; private set; }
    internal bool HardwareEncoderActive { get; private set; }

    internal MediaEncoder(string path, int width, int height, int fps, int videoBitrate,
        bool includeAudio, bool preferHardware)
    {
        if (width < 2 || height < 2 || (width & 1) != 0 || (height & 1) != 0)
            throw new ArgumentException("영상의 가로와 세로 크기는 2 이상의 짝수여야 합니다.");
        if (fps < 1 || videoBitrate < 1)
            throw new ArgumentException("프레임 속도와 비트레이트는 0보다 커야 합니다.");
        path = Path.GetFullPath(path);
        videoBytes = checked(width * height * 4);
        this.includeAudio = includeAudio;

        try
        {
            Check(MFStartup(0x00020070, 0), "Windows Media Foundation 시작");
            foundationStarted = true;
            try
            {
                OpenWriter(path, width, height, fps, videoBitrate, preferHardware);
            }
            catch (COMException)
            {
                if (!preferHardware)
                    throw;
                CloseWriter();
                OpenWriter(path, width, height, fps, videoBitrate, false);
            }
        }
        catch (DllNotFoundException ex)
        {
            Dispose();
            throw new InvalidOperationException("Windows 미디어 구성 요소가 필요합니다. Windows N 에디션에서는 미디어 기능 팩을 설치해 주세요.", ex);
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    internal void WriteVideo(byte[] bgra, long timestamp100ns, long duration100ns)
    {
        if (bgra == null || bgra.Length != videoBytes)
            throw new ArgumentException("영상 버퍼 크기가 설정한 해상도와 다릅니다.", "bgra");
        if (timestamp100ns <= lastVideoTime)
            throw new ArgumentOutOfRangeException("timestamp100ns", "영상 시간은 순서대로 증가해야 합니다.");
        if (duration100ns <= 0)
            throw new ArgumentOutOfRangeException("duration100ns", "영상 프레임 길이는 0보다 커야 합니다.");
        WriteSample(videoStream, bgra, timestamp100ns, duration100ns, "영상 인코딩");
        lastVideoTime = timestamp100ns;
    }

    internal void WriteAudio(byte[] pcm, long timestamp100ns)
    {
        if (!includeAudio)
            throw new InvalidOperationException("이 녹화에는 오디오 트랙이 없습니다.");
        if (pcm == null || pcm.Length == 0 || pcm.Length % AudioBlockBytes != 0)
            throw new ArgumentException("오디오 버퍼는 48kHz 16비트 스테레오 PCM이어야 합니다.", "pcm");
        if (timestamp100ns <= lastAudioTime)
            throw new ArgumentOutOfRangeException("timestamp100ns", "오디오 시간은 순서대로 증가해야 합니다.");
        long duration = (pcm.Length / AudioBlockBytes) * TicksPerSecond / AudioRate;
        WriteSample(audioStream, pcm, timestamp100ns, duration, "오디오 인코딩");
        lastAudioTime = timestamp100ns;
    }

    internal void Finish()
    {
        if (finalized)
            return;
        if (writer == null)
            throw new ObjectDisposedException("MediaEncoder");
        Check(writer.FinalizeWriting(), "MP4 파일 마무리");
        finalized = true;
        CloseWriter();
    }

    public void Dispose()
    {
        CloseWriter();
        if (foundationStarted)
        {
            MFShutdown();
            foundationStarted = false;
        }
    }

    private void CloseWriter()
    {
        Release(writer);
        writer = null;
    }

    private void OpenWriter(string path, int width, int height, int fps, int videoBitrate, bool hardware)
    {
        IAttributes settings = null;
        try
        {
            Check(MFCreateAttributes(out settings, 2), "인코더 설정 만들기");
            SetUInt32(settings, EnableHardware, hardware ? 1 : 0);
            SetUInt32(settings, LowLatency, 1);
            Check(MFCreateSinkWriterFromURL(path, IntPtr.Zero, settings, out writer), "MP4 파일 열기");
            AddVideoStream(width, height, fps, videoBitrate);
            if (includeAudio)
                AddAudioStream();
            Check(writer.BeginWriting(), "MP4 녹화 시작");
            HardwareTransformsEnabled = hardware;
            HardwareEncoderActive = HasHardwareEncoder();
        }
        finally
        {
            Release(settings);
        }
    }

    private bool HasHardwareEncoder()
    {
        var extended = writer as ISinkWriterEx;
        if (extended == null) return false;

        for (int index = 0; ; index++)
        {
            Guid category;
            ITransform transform;
            if (extended.GetTransformForStream(videoStream, index, out category, out transform) < 0)
                return false;
            try
            {
                if (category != VideoEncoderCategory) continue;
                IAttributes attributes;
                if (transform.GetAttributes(out attributes) < 0) return false;
                try
                {
                    Guid key = HardwareTransformUrl;
                    int length;
                    return attributes.GetStringLength(ref key, out length) >= 0 && length > 0;
                }
                finally
                {
                    Release(attributes);
                }
            }
            finally
            {
                Release(transform);
            }
        }
    }

    private void AddVideoStream(int width, int height, int fps, int bitrate)
    {
        IMediaType output = null;
        IMediaType input = null;
        try
        {
            Check(MFCreateMediaType(out output), "영상 출력 형식 만들기");
            IAttributes outputAttributes = (IAttributes)output;
            SetVideoType(outputAttributes, H264, width, height, fps);
            SetUInt32(outputAttributes, VideoBitrate, bitrate);
            SetUInt32(outputAttributes, H264Profile, 100); // H.264 High profile.
            Check(writer.AddStream(output, out videoStream), "H.264 영상 트랙 추가");

            Check(MFCreateMediaType(out input), "영상 입력 형식 만들기");
            IAttributes inputAttributes = (IAttributes)input;
            SetVideoType(inputAttributes, Rgb32, width, height, fps);
            SetUInt32(inputAttributes, DefaultStride, width * 4);
            SetUInt32(inputAttributes, AllSamplesIndependent, 1);
            SetUInt32(inputAttributes, FixedSizeSamples, 1);
            SetUInt32(inputAttributes, SampleSize, videoBytes);
            Check(writer.SetInputMediaType(videoStream, input, IntPtr.Zero), "영상 입력 형식 설정");
        }
        finally
        {
            Release(input);
            Release(output);
        }
    }

    private void AddAudioStream()
    {
        IMediaType output = null;
        IMediaType input = null;
        try
        {
            Check(MFCreateMediaType(out output), "오디오 출력 형식 만들기");
            IAttributes outputAttributes = (IAttributes)output;
            SetAudioType(outputAttributes, Aac, 24000); // 192 kbps AAC-LC.
            SetUInt32(outputAttributes, AacProfile, 0x29);
            Check(writer.AddStream(output, out audioStream), "AAC 오디오 트랙 추가");

            Check(MFCreateMediaType(out input), "오디오 입력 형식 만들기");
            IAttributes inputAttributes = (IAttributes)input;
            SetAudioType(inputAttributes, Pcm, AudioRate * AudioBlockBytes);
            SetUInt32(inputAttributes, AudioBlockAlignment, AudioBlockBytes);
            SetUInt32(inputAttributes, AllSamplesIndependent, 1);
            Check(writer.SetInputMediaType(audioStream, input, IntPtr.Zero), "오디오 입력 형식 설정");
        }
        finally
        {
            Release(input);
            Release(output);
        }
    }

    private void WriteSample(int stream, byte[] data, long timestamp, long duration, string operation)
    {
        if (writer == null)
            throw new ObjectDisposedException("MediaEncoder");
        IMediaBuffer buffer = null;
        IMediaSample sample = null;
        try
        {
            Check(MFCreateMemoryBuffer(data.Length, out buffer), operation + " 버퍼 만들기");
            IntPtr memory;
            int maximumLength;
            int currentLength;
            Check(buffer.Lock(out memory, out maximumLength, out currentLength), operation + " 버퍼 잠금");
            try
            {
                Marshal.Copy(data, 0, memory, data.Length);
            }
            finally
            {
                buffer.Unlock();
            }
            Check(buffer.SetCurrentLength(data.Length), operation + " 버퍼 길이 설정");
            Check(MFCreateSample(out sample), operation + " 샘플 만들기");
            Check(sample.AddBuffer(buffer), operation + " 버퍼 추가");
            Check(sample.SetSampleTime(timestamp), operation + " 시작 시간 설정");
            Check(sample.SetSampleDuration(duration), operation + " 길이 설정");
            Check(writer.WriteSample(stream, sample), operation);
        }
        finally
        {
            Release(sample);
            Release(buffer);
        }
    }

    private static void SetVideoType(IAttributes type, Guid subtype, int width, int height, int fps)
    {
        SetGuid(type, MajorType, VideoType);
        SetGuid(type, Subtype, subtype);
        SetUInt32(type, InterlaceMode, 2); // Progressive scan.
        SetPair(type, FrameSize, width, height);
        SetPair(type, FrameRate, fps, 1);
        SetPair(type, PixelAspectRatio, 1, 1);
    }

    private static void SetAudioType(IAttributes type, Guid subtype, int averageBytes)
    {
        SetGuid(type, MajorType, AudioType);
        SetGuid(type, Subtype, subtype);
        SetUInt32(type, AudioChannels, 2);
        SetUInt32(type, AudioSamplesPerSecond, AudioRate);
        SetUInt32(type, AudioBitsPerSample, 16);
        SetUInt32(type, AudioAverageBytes, averageBytes);
    }

    private static void SetGuid(IAttributes attributes, Guid key, Guid value)
    {
        Check(attributes.SetGuid(ref key, ref value), "미디어 형식 설정");
    }

    private static void SetUInt32(IAttributes attributes, Guid key, int value)
    {
        Check(attributes.SetUInt32(ref key, value), "미디어 값 설정");
    }

    private static void SetPair(IAttributes attributes, Guid key, int first, int second)
    {
        long value = ((long)first << 32) | (uint)second;
        Check(attributes.SetUInt64(ref key, value), "미디어 크기 또는 비율 설정");
    }

    private static void Check(int result, string operation)
    {
        if (result < 0)
            throw new COMException(operation + " 중 문제가 발생했습니다. (0x" + result.ToString("X8") + ")", result);
    }

    private static void Release(object value)
    {
        if (value != null)
            Marshal.ReleaseComObject(value);
    }

    private static readonly Guid EnableHardware = new Guid("A634A91C-822B-41B9-A494-4DE4643612B0");
    private static readonly Guid LowLatency = new Guid("9C27891A-ED7A-40E1-88E8-B22727A024EE");
    private static readonly Guid VideoEncoderCategory = new Guid("F79EAC7D-E545-4387-BDEE-D647D7BDE42A");
    private static readonly Guid HardwareTransformUrl = new Guid("2FB866AC-B078-4942-AB6C-003D05CDA674");
    private static readonly Guid MajorType = new Guid("48EBA18E-F8C9-4687-BF11-0A74C9F96A8F");
    private static readonly Guid Subtype = new Guid("F7E34C9A-42E8-4714-B74B-CB29D72C35E5");
    private static readonly Guid VideoType = new Guid("73646976-0000-0010-8000-00AA00389B71");
    private static readonly Guid AudioType = new Guid("73647561-0000-0010-8000-00AA00389B71");
    private static readonly Guid H264 = new Guid("34363248-0000-0010-8000-00AA00389B71");
    private static readonly Guid Rgb32 = new Guid("00000016-0000-0010-8000-00AA00389B71");
    private static readonly Guid Aac = new Guid("00001610-0000-0010-8000-00AA00389B71");
    private static readonly Guid Pcm = new Guid("00000001-0000-0010-8000-00AA00389B71");
    private static readonly Guid FrameSize = new Guid("1652C33D-D6B2-4012-B834-72030849A37D");
    private static readonly Guid FrameRate = new Guid("C459A2E8-3D2C-4E44-B132-FEE5156C7BB0");
    private static readonly Guid PixelAspectRatio = new Guid("C6376A1E-8D0A-4027-BE45-6D9A0AD39BB6");
    private static readonly Guid InterlaceMode = new Guid("E2724BB8-E676-4806-B4B2-A8D6EFB44CCD");
    private static readonly Guid VideoBitrate = new Guid("20332624-FB0D-4D9E-BD0D-CBF6786C102E");
    private static readonly Guid H264Profile = new Guid("AD76A80B-2D5C-4E0B-B375-64E520137036");
    private static readonly Guid DefaultStride = new Guid("644B4E48-1E02-4516-B0EB-C01CA9D49AC6");
    private static readonly Guid AllSamplesIndependent = new Guid("C9173739-5E56-461C-B713-46FB995CB95F");
    private static readonly Guid FixedSizeSamples = new Guid("B8EBEFAF-B718-4E04-B0A9-116775E3321B");
    private static readonly Guid SampleSize = new Guid("DAD3AB78-1990-408B-BCE2-EBA673DACC10");
    private static readonly Guid AudioChannels = new Guid("37E48BF5-645E-4C5B-89DE-ADA9E29B696A");
    private static readonly Guid AudioSamplesPerSecond = new Guid("5FAEEAE7-0290-4C31-9E8A-C534F68D9DBA");
    private static readonly Guid AudioBitsPerSample = new Guid("F2DEB57F-40FA-4764-AA33-ED4F2D1FF669");
    private static readonly Guid AudioAverageBytes = new Guid("1AAB75C8-CFEF-451C-AB95-AC034B8E1731");
    private static readonly Guid AudioBlockAlignment = new Guid("322DE230-9EEB-43BD-AB7A-FF412251541D");
    private static readonly Guid AacProfile = new Guid("7632F0E6-9538-4D61-ACDA-EA29C8C14456");

    [DllImport("mfplat.dll", ExactSpelling = true)]
    private static extern int MFStartup(int version, int flags);

    [DllImport("mfplat.dll", ExactSpelling = true)]
    private static extern int MFShutdown();

    [DllImport("mfplat.dll", ExactSpelling = true)]
    private static extern int MFCreateAttributes(out IAttributes attributes, int initialSize);

    [DllImport("mfplat.dll", ExactSpelling = true)]
    private static extern int MFCreateMediaType(out IMediaType mediaType);

    [DllImport("mfplat.dll", ExactSpelling = true)]
    private static extern int MFCreateMemoryBuffer(int maximumLength, out IMediaBuffer buffer);

    [DllImport("mfplat.dll", ExactSpelling = true)]
    private static extern int MFCreateSample(out IMediaSample sample);

    [DllImport("mfreadwrite.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
    private static extern int MFCreateSinkWriterFromURL(string path, IntPtr byteStream,
        IAttributes attributes, out ISinkWriter sinkWriter);

    // Unused entries preserve the native COM method order.
    [ComImport, Guid("2CD2D921-C447-44A7-A13C-4ADABFC247E3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAttributes
    {
        void GetItem();
        void GetItemType();
        void CompareItem();
        void Compare();
        void GetUInt32();
        void GetUInt64();
        void GetDouble();
        void GetGuid();
        [PreserveSig] int GetStringLength(ref Guid key, out int length);
        void GetString();
        void GetAllocatedString();
        void GetBlobSize();
        void GetBlob();
        void GetAllocatedBlob();
        void GetUnknown();
        void SetItem();
        void DeleteItem();
        void DeleteAllItems();
        [PreserveSig] int SetUInt32(ref Guid key, int value);
        [PreserveSig] int SetUInt64(ref Guid key, long value);
        void SetDouble();
        [PreserveSig] int SetGuid(ref Guid key, ref Guid value);
    }

    [ComImport, Guid("44AE0FA8-EA31-4109-8D2E-4CAE4997C555"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMediaType { }

    [ComImport, Guid("045FA593-8799-42B8-BC8D-8968C6453507"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMediaBuffer
    {
        [PreserveSig] int Lock(out IntPtr memory, out int maximumLength, out int currentLength);
        [PreserveSig] int Unlock();
        void GetCurrentLength();
        [PreserveSig] int SetCurrentLength(int currentLength);
    }

    [ComImport, Guid("C40A00F2-B93A-4D80-AE8C-5A1C634F58E4"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMediaSample
    {
        // IMFAttributes slots precede the IMFSample methods.
        void GetItem();
        void GetItemType();
        void CompareItem();
        void Compare();
        void GetUInt32();
        void GetUInt64();
        void GetDouble();
        void GetGuid();
        void GetStringLength();
        void GetString();
        void GetAllocatedString();
        void GetBlobSize();
        void GetBlob();
        void GetAllocatedBlob();
        void GetUnknown();
        void SetItem();
        void DeleteItem();
        void DeleteAllItems();
        void SetUInt32();
        void SetUInt64();
        void SetDouble();
        void SetGuid();
        void SetString();
        void SetBlob();
        void SetUnknown();
        void LockStore();
        void UnlockStore();
        void GetCount();
        void GetItemByIndex();
        void CopyAllItems();
        void GetSampleFlags();
        void SetSampleFlags();
        void GetSampleTime();
        [PreserveSig] int SetSampleTime(long timestamp);
        void GetSampleDuration();
        [PreserveSig] int SetSampleDuration(long duration);
        void GetBufferCount();
        void GetBufferByIndex();
        void ConvertToContiguousBuffer();
        [PreserveSig] int AddBuffer(IMediaBuffer buffer);
    }

    [ComImport, Guid("3137F1CD-FE5E-4805-A5D8-FB477448CB3D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISinkWriter
    {
        [PreserveSig] int AddStream(IMediaType target, out int index);
        [PreserveSig] int SetInputMediaType(int stream, IMediaType input, IntPtr parameters);
        [PreserveSig] int BeginWriting();
        [PreserveSig] int WriteSample(int stream, IMediaSample sample);
        void SendStreamTick();
        void PlaceMarker();
        void NotifyEndOfSegment();
        void Flush();
        [PreserveSig] int FinalizeWriting();
    }

    [ComImport, Guid("588D72AB-5BC1-496A-8714-B70617141B25"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISinkWriterEx
    {
        void AddStream();
        void SetInputMediaType();
        void BeginWriting();
        void WriteSample();
        void SendStreamTick();
        void PlaceMarker();
        void NotifyEndOfSegment();
        void Flush();
        void FinalizeWriting();
        void GetServiceForStream();
        void GetStatistics();
        [PreserveSig] int GetTransformForStream(int stream, int index, out Guid category, out ITransform transform);
    }

    [ComImport, Guid("BF94C121-5B05-4E6F-8000-BA598961414D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ITransform
    {
        void GetStreamLimits();
        void GetStreamCount();
        void GetStreamIds();
        void GetInputStreamInfo();
        void GetOutputStreamInfo();
        [PreserveSig] int GetAttributes(out IAttributes attributes);
    }
}
