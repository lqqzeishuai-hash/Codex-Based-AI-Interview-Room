using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

public static class InterviewSpeechHost {
    static readonly object Gate = new object();
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static SpeechSynthesizer speaker;
    static BatchTranscription transcription;
    static string currentSpeechId;
    static readonly Dictionary<Prompt, string> prompts = new Dictionary<Prompt, string>();
    static void Emit(object value) { lock (Gate) { Console.Out.WriteLine(Json.Serialize(value)); Console.Out.Flush(); } }
    static string Text(Dictionary<string, object> command, string key, string fallback = "") { return command.ContainsKey(key) ? Convert.ToString(command[key]) : fallback; }

    sealed class BatchTranscription {
        readonly string id;
        readonly CancellationTokenSource cancellation = new CancellationTokenSource();
        public BatchTranscription(string id, byte[] bytes) {
            this.id = id;
            ThreadPool.QueueUserWorkItem(delegate {
                try {
                    using (var wave = new MemoryStream(bytes, false)) {
                        string text = Transcribe(wave, cancellation.Token);
                        if (!cancellation.IsCancellationRequested) Emit(new { type = "transcribed", id = id, text = text });
                    }
                } catch (Exception error) {
                    if (!cancellation.IsCancellationRequested) Emit(new { type = "speech-error", action = "transcribe", id = id, message = error.Message });
                }
            });
        }
        public void Cancel(string requestedId) {
            if (requestedId == "" || requestedId == id) cancellation.Cancel();
        }
    }

    static string Transcribe(Stream wave, CancellationToken cancellation) {
        cancellation.ThrowIfCancellationRequested();
        RecognizerInfo selected = null;
        foreach (RecognizerInfo info in SpeechRecognitionEngine.InstalledRecognizers()) {
            if (selected == null || info.Culture.Name == "zh-CN") selected = info;
            if (info.Culture.Name == "zh-CN") break;
        }
        if (selected == null) throw new Exception("Windows 未安装语音识别语言。请在系统语言设置中安装中文语音功能。");
        var text = new StringBuilder();
        var done = new TaskCompletionSource<Exception>();
        using (var recognizer = new SpeechRecognitionEngine(selected)) {
            recognizer.LoadGrammar(new DictationGrammar());
            recognizer.SetInputToWaveStream(wave);
            recognizer.InitialSilenceTimeout = TimeSpan.Zero;
            recognizer.BabbleTimeout = TimeSpan.Zero;
            recognizer.SpeechRecognized += delegate(object sender, SpeechRecognizedEventArgs e) {
                string phrase = e.Result.Text.Trim();
                if (phrase.Length == 0) return;
                if (text.Length > 0) {
                    char last = text[text.Length - 1];
                    bool chinese = selected.Culture.TwoLetterISOLanguageName == "zh";
                    if (!chinese || "，。！？、；：,.!?;:".IndexOf(last) < 0) text.Append(chinese ? "，" : " ");
                }
                text.Append(phrase);
            };
            recognizer.RecognizeCompleted += delegate(object sender, RecognizeCompletedEventArgs e) { done.TrySetResult(e.Error); };
            cancellation.ThrowIfCancellationRequested();
            recognizer.RecognizeAsync(RecognizeMode.Multiple);
            try {
                if (!done.Task.Wait(6 * 60 * 1000, cancellation)) throw new TimeoutException("语音转写超时，请录制较短的一段后重试。");
            } finally {
                if (!done.Task.IsCompleted) recognizer.RecognizeAsyncCancel();
            }
            if (done.Task.Result != null) throw done.Task.Result;
        }
        return text.ToString();
    }

    static void SelfTest(string filename, string id) {
        using (var testSpeaker = new SpeechSynthesizer()) {
            testSpeaker.SelectVoiceByHints(VoiceGender.Female, VoiceAge.Adult, 0, new CultureInfo("zh-CN"));
            testSpeaker.SetOutputToWaveFile(filename);
            var prompt = new PromptBuilder(new CultureInfo("zh-CN"));
            prompt.AppendText("请介绍一下你负责的项目。");
            prompt.AppendBreak(TimeSpan.FromSeconds(2));
            prompt.AppendText("然后说明数据库的设计。");
            testSpeaker.Speak(prompt);
        }
        string text;
        using (var wave = File.OpenRead(filename)) text = Transcribe(wave, CancellationToken.None);
        Emit(new { type = "selftest", id = id, recognizedText = text, wavBytes = new FileInfo(filename).Length });
    }

    public static void Run() {
        Console.InputEncoding = new UTF8Encoding(false); Console.OutputEncoding = new UTF8Encoding(false);
        speaker = new SpeechSynthesizer();
        speaker.SpeakCompleted += delegate(object sender, SpeakCompletedEventArgs e) {
            string id = null; lock (Gate) { if (prompts.ContainsKey(e.Prompt)) { id = prompts[e.Prompt]; prompts.Remove(e.Prompt); } }
            if (id != null && id == currentSpeechId && !e.Cancelled) Emit(new { type = "spoken", id = id, error = e.Error == null ? null : e.Error.Message });
        };
        var voices = new List<object>(); foreach (InstalledVoice voice in speaker.GetInstalledVoices()) if (voice.Enabled) voices.Add(new { name = voice.VoiceInfo.Name, culture = voice.VoiceInfo.Culture.Name });
        var recognizers = new List<object>(); foreach (RecognizerInfo info in SpeechRecognitionEngine.InstalledRecognizers()) recognizers.Add(new { name = info.Name, culture = info.Culture.Name });
        Emit(new { type = "capabilities", voices = voices, recognizers = recognizers, local = true });
        // Five minutes of mono 16 kHz PCM, base64 encoded, plus the command envelope.
        var inputJson = new JavaScriptSerializer { MaxJsonLength = 13000000 };
        string line;
        while ((line = Console.ReadLine()) != null) {
            string action = "", id = "";
            try {
                var command = inputJson.Deserialize<Dictionary<string, object>>(line);
                action = Text(command, "action"); id = Text(command, "id");
                if (action == "transcribe") {
                    if (transcription != null) transcription.Cancel("");
                    byte[] bytes = Convert.FromBase64String(Text(command, "wav"));
                    transcription = new BatchTranscription(id, bytes);
                } else if (action == "cancel-transcription") {
                    if (transcription != null) transcription.Cancel(id);
                } else if (action == "speak") {
                    if (transcription != null) transcription.Cancel("");
                    speaker.SpeakAsyncCancelAll(); currentSpeechId = id;
                    string voice = Text(command, "voice"); if (voice.Length > 0) speaker.SelectVoice(voice);
                    int rate = command.ContainsKey("rate") ? Convert.ToInt32(command["rate"]) : 0; speaker.Rate = Math.Max(-5, Math.Min(5, rate));
                    speaker.SetOutputToDefaultAudioDevice();
                    lock (Gate) { prompts[speaker.SpeakAsync(Text(command, "text"))] = id; }
                    Emit(new { type = "speaking", active = true, id = id });
                } else if (action == "stop-speaking") {
                    currentSpeechId = null; speaker.SpeakAsyncCancelAll(); Emit(new { type = "speaking", active = false });
                } else if (action == "selftest") SelfTest(Text(command, "path"), id);
                else if (action == "shutdown") break;
            } catch (Exception error) { Emit(new { type = "speech-error", action = action, id = id, message = error.Message }); }
        }
        if (transcription != null) transcription.Cancel("");
        speaker.Dispose();
    }
}
