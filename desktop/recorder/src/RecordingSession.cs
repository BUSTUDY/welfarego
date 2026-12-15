using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;

internal sealed class RecordingQuality
{
    public static readonly RecordingQuality[] Presets = {
        new RecordingQuality("중간화질", 720, 30, 12000000),
        new RecordingQuality("고화질", 1080, 60, 18000000),
        new RecordingQuality("매우 고화질", 1440, 60, 24000000),
        new RecordingQuality("초고화질", 2160, 60, 27500000)
    };
    public static readonly int[] ResolutionChoices = { 480, 540, 720, 900, 1080, 1200, 1440, 1600, 1800, 2160 };
    public const int MinimumFps = 30, MaximumFps = 120;

    public readonly string Name;
    public readonly int Height, Fps;
    private readonly int bitrateAt1080p60;
    public string Detail { get { return "기본 " + (Height == 2160 ? "4K" : Height + "p") + " · " + Fps + " fps"; } }

    private RecordingQuality(string name, int height, int fps, int bitrateAt1080p60)
    {
        Name = name;
        Height = height;
        Fps = fps;
        this.bitrateAt1080p60 = bitrateAt1080p60;
    }

    public static string ResolutionLabel(int height)
    {
        return height == 2160 ? "2160p (4K)" : height == 1440 ? "1440p (QHD)" : height + "p";
    }

    public IEnumerable<VideoFormat> Formats(Size source, int resolutionHeight = 0, int fps = 0)
    {
        int preferredHeight = resolutionHeight == 0 ? Height : resolutionHeight;
        int preferredFps = fps == 0 ? Fps : fps;
        var seen = new HashSet<string>();
        foreach (int maxHeight in new[] { preferredHeight, 1440, 1080, 720, 480 })
        {
            if (maxHeight > preferredHeight) continue;
            foreach (int candidateFps in new[] { preferredFps, 90, 60, MinimumFps })
            {
                if (candidateFps > preferredFps) continue;
                VideoFormat format = ForSize(source, maxHeight, candidateFps);
                if (seen.Add(format.Description)) yield return format;
            }
        }
    }

    private VideoFormat ForSize(Size source, int maxHeight, int fps)
    {
        int maxWidth = maxHeight * 16 / 9;
        int width = source.Width;
        int height = source.Height;
        if (height > width)
        {
            int swap = maxWidth;
            maxWidth = maxHeight;
            maxHeight = swap;
        }
        double scale = Math.Min(1, Math.Min((double)maxWidth / width, (double)maxHeight / height));
        // Align to even chroma blocks without upscaling smaller displays.
        width = Math.Max(2, (int)(width * scale) & ~1);
        height = Math.Max(2, (int)(height * scale) & ~1);
        double resolutionScale = Math.Sqrt((double)width * height / (1920 * 1080));
        double frameRateScale = Math.Pow(fps / 60.0, 0.42);
        int bitrate = (int)Math.Round(bitrateAt1080p60 * resolutionScale * frameRateScale);
        return new VideoFormat(width, height, fps, Math.Max(700000, bitrate));
    }
}

internal sealed class VideoFormat
{
    public readonly int Width, Height, Fps, Bitrate;
    public string Description { get { return Width + " × " + Height + " · " + Fps + " fps"; } }

    public VideoFormat(int width, int height, int fps, int bitrate)
    {
        Width = width;
        Height = height;
        Fps = fps;
        Bitrate = bitrate;
    }
}

internal sealed class RecordingSession : IDisposable
{
    private const int AudioRate = 48000;
    private const int AudioBlock = 960;
    private const long UnitsPerSecond = 10000000;
    private const long MinimumDiskSpace = 180L * 1024 * 1024;
    private readonly ManualResetEvent stop = new ManualResetEvent(false);
    private readonly CaptureTarget target;
    private readonly RecordingQuality quality;
    private readonly int resolutionHeight, fps;
    private readonly string directory;
    private readonly bool systemAudio, microphone, preferHardware;
    private readonly Thread worker;
    private long startTick, endTick;
    private volatile bool done;
    private volatile string status, notice, output, remainingFile, audioWarning, videoDescription;
    private volatile Exception failure;

    public bool Done { get { return done; } }
    public bool Stopping { get { return Interlocked.Read(ref endTick) != 0; } }
    public bool Started { get { return Interlocked.Read(ref startTick) != 0; } }
    public string Status { get { return status; } }
    public string Notice { get { return notice; } }
    public string AudioWarning { get { return audioWarning; } }
    public string VideoDescription { get { return videoDescription; } }
    public string OutputPath { get { return output; } }
    public string RemainingFile { get { return remainingFile; } }
    public Exception Failure { get { return failure; } }
    public TimeSpan Elapsed
    {
        get
        {
            long start = Interlocked.Read(ref startTick);
            long end = Interlocked.Read(ref endTick);
            if (start == 0) return TimeSpan.Zero;
            return TimeSpan.FromTicks(MediaTime(Math.Max(0, (end == 0 ? Stopwatch.GetTimestamp() : end) - start)));
        }
    }

    public RecordingSession(CaptureTarget target, RecordingQuality quality, string directory,
        bool systemAudio, bool microphone, bool preferHardware, int resolutionHeight = 0, int fps = 0)
    {
        this.target = target;
        this.quality = quality;
        this.resolutionHeight = resolutionHeight;
        this.fps = fps;
        this.directory = directory;
        this.systemAudio = systemAudio;
        this.microphone = microphone;
        this.preferHardware = preferHardware;
        worker = new Thread(Run);
        worker.IsBackground = true;
        worker.Name = "Recording writer";
        worker.SetApartmentState(ApartmentState.MTA);
        worker.Start();
    }

    public void RequestStop()
    {
        Interlocked.CompareExchange(ref endTick, Stopwatch.GetTimestamp(), 0);
        stop.Set();
    }

    private void Run()
    {
        string temporary = null;
        bool startedWriting = false;
        try
        {
            Directory.CreateDirectory(directory);
            CheckDiskSpace();
            string name = "녹화_" + DateTime.Now.ToString("yyyy-MM-dd_HH-mm-ss") + "_" + Guid.NewGuid().ToString("N").Substring(0, 6);
            string final = Path.Combine(directory, name + ".mp4");
            temporary = Path.Combine(directory, name + ".partial.mp4");
            VideoFormat format;
            using (MediaEncoder encoder = OpenEncoder(temporary, out format))
            using (var audio = systemAudio || microphone ? new AudioCapture(systemAudio, microphone) : null)
            using (var capture = new FramePump(target, format, stop))
            {
                capture.Prepare();
                if (stop.WaitOne(0)) return;
                if (audio != null)
                {
                    audio.Start();
                    audioWarning = audio.Warning;
                }
                if (stop.WaitOne(0)) return;
                Interlocked.Exchange(ref startTick, Stopwatch.GetTimestamp());
                if (audio != null) audio.AlignTo(Interlocked.Read(ref startTick));
                capture.Begin(Interlocked.Read(ref startTick));
                startedWriting = true;
                try
                {
                    WriteRecording(encoder, capture, format, audio);
                }
                catch (Exception error)
                {
                    failure = error;
                    RequestStop();
                }
                encoder.Finish();
            }
            File.Move(temporary, final);
            output = final;
        }
        catch (OperationCanceledException)
        {
        }
        catch (Exception error)
        {
            failure = error;
            RequestStop();
        }
        finally
        {
            if (temporary != null && File.Exists(temporary))
            {
                if (startedWriting) remainingFile = temporary;
                else TryDelete(temporary);
            }
            done = true;
        }
    }

    private MediaEncoder OpenEncoder(string temporary, out VideoFormat selected)
    {
        Exception lastError = null;
        bool first = true;
        foreach (VideoFormat format in quality.Formats(target.Size, resolutionHeight, fps))
        {
            if (stop.WaitOne(0)) throw new OperationCanceledException();
            status = format.Description + " · 인코더 준비 중";
            try
            {
                var encoder = new MediaEncoder(temporary, format.Width, format.Height, format.Fps,
                    format.Bitrate, systemAudio || microphone, preferHardware);
                selected = format;
                videoDescription = format.Description;
                if (!first) notice = "이 PC에서 지원하는 설정으로 조정했습니다. " + format.Description;
                return encoder;
            }
            catch (System.Runtime.InteropServices.COMException error)
            {
                lastError = error;
                TryDelete(temporary);
                first = false;
            }
        }
        throw new InvalidOperationException("Windows 동영상 인코더를 시작할 수 없습니다.", lastError);
    }

    private void WriteRecording(MediaEncoder encoder, FramePump capture, VideoFormat format, AudioCapture audio)
    {
        Frame held = capture.Take();
        long videoTime = 0;
        long audioFrames = 0;
        long lastCheck = 0;
        long nextDiskCheck = UnitsPerSecond * 5;
        int freshFrames = 0;
        byte[] pcm = audio == null ? null : new byte[AudioBlock * 4];

        while (!Stopping)
        {
            if (capture.Failure != null) throw new InvalidOperationException("화면 캡처가 중단되었습니다.", capture.Failure);
            if (capture.EndNotice != null)
            {
                notice = capture.EndNotice;
                RequestStop();
                break;
            }
            Frame incoming = capture.Take();
            long now = CurrentMediaTime();
            long nextTime = incoming == null ? now : incoming.Time;
            if (incoming != null || now - videoTime >= UnitsPerSecond / 4)
            {
                if (nextTime > videoTime)
                {
                    encoder.WriteVideo(held.Pixels, videoTime, nextTime - videoTime);
                    videoTime = nextTime;
                }
                if (incoming != null)
                {
                    capture.Return(held);
                    held = incoming;
                    freshFrames++;
                }
            }
            FeedAudio(encoder, audio, pcm, ref audioFrames, Math.Min(videoTime, now - 350000), false);
            if (now - lastCheck >= UnitsPerSecond || lastCheck == 0)
            {
                string activity = lastCheck == 0 ? "" : " · 새 프레임 " +
                    Math.Round(freshFrames * (double)UnitsPerSecond / (now - lastCheck)) + "/초";
                status = format.Description + " · " + capture.Backend + (encoder.HardwareEncoderActive ? " / GPU" : "") + activity;
                if (audio != null) audioWarning = audio.Warning;
                freshFrames = 0;
                lastCheck = now;
            }
            if (now >= nextDiskCheck)
            {
                try { CheckDiskSpace(); }
                catch (IOException error) { notice = error.Message; RequestStop(); }
                nextDiskCheck = now + UnitsPerSecond * 5;
            }
            capture.WaitForFrame();
        }

        long end = Math.Max(Elapsed.Ticks, videoTime + UnitsPerSecond / format.Fps);
        encoder.WriteVideo(held.Pixels, videoTime, end - videoTime);
        if (audio != null) Thread.Sleep(40);
        FeedAudio(encoder, audio, pcm, ref audioFrames, end, true);
        if (audio != null) audioWarning = audio.Warning;
    }

    private static void FeedAudio(MediaEncoder encoder, AudioCapture audio, byte[] pcm,
        ref long audioFrames, long endTime, bool finished)
    {
        if (audio == null) return;
        long target = endTime * AudioRate / UnitsPerSecond;
        while (target - audioFrames >= AudioBlock)
        {
            audio.Fill(pcm, AudioBlock);
            encoder.WriteAudio(pcm, audioFrames * UnitsPerSecond / AudioRate);
            audioFrames += AudioBlock;
        }
        if (finished && target > audioFrames)
        {
            int remaining = (int)(target - audioFrames);
            var tail = new byte[remaining * 4];
            audio.Fill(tail, remaining);
            encoder.WriteAudio(tail, audioFrames * UnitsPerSecond / AudioRate);
        }
    }

    private long CurrentMediaTime()
    {
        long stopped = Interlocked.Read(ref endTick);
        return MediaTime(Math.Max(0, (stopped == 0 ? Stopwatch.GetTimestamp() : stopped) - Interlocked.Read(ref startTick)));
    }

    private static long MediaTime(long ticks)
    {
        return (long)(ticks * ((double)UnitsPerSecond / Stopwatch.Frequency));
    }

    private void CheckDiskSpace()
    {
        string root = Path.GetPathRoot(directory);
        if (root.Length != 3 || root[1] != ':') return;
        var drive = new DriveInfo(root);
        if (drive.IsReady && drive.AvailableFreeSpace < MinimumDiskSpace)
            throw new IOException("저장 공간이 부족합니다. 저장 드라이브에 최소 180MB가 필요합니다.");
    }

    private static void TryDelete(string path)
    {
        try { File.Delete(path); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    public void Dispose()
    {
        RequestStop();
        worker.Join();
        stop.Dispose();
    }

    private sealed class Frame
    {
        public readonly byte[] Pixels;
        public long Time;
        public Frame(int bytes) { Pixels = new byte[bytes]; }
    }

    private sealed class FramePump : IDisposable
    {
        private readonly object gate = new object();
        private readonly Stack<Frame> buffers = new Stack<Frame>(4);
        private readonly ManualResetEvent ready = new ManualResetEvent(false);
        private readonly ManualResetEvent go = new ManualResetEvent(false);
        private readonly AutoResetEvent available = new AutoResetEvent(false);
        private readonly ManualResetEvent stopped;
        private readonly WaitHandle[] startupSignals;
        private readonly Thread thread;
        private readonly CaptureTarget target;
        private readonly VideoFormat format;
        private Frame latest;
        private long epoch;
        private volatile Exception failure;
        private volatile string backend, endNotice;

        public string Backend { get { return backend; } }
        public Exception Failure { get { return failure; } }
        public string EndNotice { get { return endNotice; } }

        public FramePump(CaptureTarget target, VideoFormat format, ManualResetEvent stopped)
        {
            this.target = target;
            this.format = format;
            this.stopped = stopped;
            startupSignals = new WaitHandle[] { stopped, go };
            for (int i = 0; i < 4; i++) buffers.Push(new Frame(checked(format.Width * format.Height * 4)));
            thread = new Thread(Produce);
            thread.IsBackground = true;
            thread.Name = "Screen capture";
            thread.SetApartmentState(ApartmentState.MTA);
            thread.Start();
        }

        public void Prepare()
        {
            if (WaitHandle.WaitAny(new WaitHandle[] { stopped, ready }) == 0) throw new OperationCanceledException();
            if (failure != null) throw new InvalidOperationException("선택한 녹화 대상의 화면을 가져올 수 없습니다.", failure);
            if (endNotice != null) throw new InvalidOperationException(endNotice);
        }

        public void Begin(long start)
        {
            epoch = start;
            go.Set();
        }

        public Frame Take()
        {
            lock (gate)
            {
                Frame frame = latest;
                latest = null;
                return frame;
            }
        }

        public void Return(Frame frame)
        {
            lock (gate) buffers.Push(frame);
        }

        public void WaitForFrame() { available.WaitOne(17); }

        private void Produce()
        {
            try
            {
                using (IFrameSource source = target.Open(format))
                using (var clock = new FrameClock(stopped, format.Fps >= 60))
                {
                    backend = source.Backend;
                    Frame frame;
                    lock (gate) frame = buffers.Pop();
                    var first = Stopwatch.StartNew();
                    while (!source.TryCapture(frame.Pixels))
                    {
                        if (stopped.WaitOne(5)) return;
                        if (first.ElapsedMilliseconds > 3000) throw new TimeoutException("첫 화면이 도착하지 않았습니다.");
                    }
                    latest = frame;
                    ready.Set();
                    if (WaitHandle.WaitAny(startupSignals) == 0) return;

                    long interval = Stopwatch.Frequency / format.Fps;
                    long scheduled = epoch + interval;
                    while (!stopped.WaitOne(0))
                    {
                        long now = Stopwatch.GetTimestamp();
                        if (now < scheduled)
                        {
                            if (clock.Wait(scheduled - now)) return;
                            if (Stopwatch.GetTimestamp() < scheduled) continue;
                        }
                        long stamp = Stopwatch.GetTimestamp();
                        lock (gate) frame = buffers.Pop();
                        if (source.TryCapture(frame.Pixels))
                        {
                            frame.Time = MediaTime(stamp - epoch);
                            lock (gate)
                            {
                                if (latest != null) buffers.Push(latest);
                                latest = frame;
                            }
                            available.Set();
                        }
                        else Return(frame);
                        backend = source.Backend;
                        scheduled += interval;
                        long after = Stopwatch.GetTimestamp();
                        if (scheduled + interval < after) scheduled = after;
                    }
                }
            }
            catch (CaptureTargetEndedException ended) { endNotice = ended.Message; }
            catch (Exception error) { failure = error; }
            finally { ready.Set(); available.Set(); }
        }

        public void Dispose()
        {
            stopped.Set();
            go.Set();
            thread.Join();
            available.Dispose();
            ready.Dispose();
            go.Dispose();
        }
    }

    private sealed class FrameClock : IDisposable
    {
        private readonly WaitHandle stop;
        private readonly TimerHandle timer;
        private readonly WaitHandle[] signals;

        public FrameClock(WaitHandle stop, bool highRate)
        {
            this.stop = stop;
            if (!highRate) return;
            // High-resolution, auto-reset timer with SYNCHRONIZE and TIMER_MODIFY_STATE access.
            SafeWaitHandle handle = CreateWaitableTimerEx(IntPtr.Zero, null, 2, 0x100002);
            if (handle.IsInvalid)
            {
                handle.Dispose();
                return;
            }
            timer = new TimerHandle(handle);
            signals = new WaitHandle[] { stop, timer };
        }

        public bool Wait(long ticks)
        {
            if (timer != null)
            {
                long due = -Math.Max(1, MediaTime(ticks));
                if (SetWaitableTimer(timer.SafeWaitHandle, ref due, 0, IntPtr.Zero, IntPtr.Zero, false))
                    return WaitHandle.WaitAny(signals) == 0;
            }
            return stop.WaitOne(Math.Max(1, (int)(ticks * 1000 / Stopwatch.Frequency)));
        }

        public void Dispose() { if (timer != null) timer.Dispose(); }

        private sealed class TimerHandle : WaitHandle
        {
            public TimerHandle(SafeWaitHandle handle) { SafeWaitHandle = handle; }
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern SafeWaitHandle CreateWaitableTimerEx(IntPtr attributes, string name, int flags, int access);

        [DllImport("kernel32.dll")]
        private static extern bool SetWaitableTimer(SafeWaitHandle timer, ref long due, int period, IntPtr callback, IntPtr arg, bool resume);
    }
}
