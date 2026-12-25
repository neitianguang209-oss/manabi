import AVFoundation
import UIKit
import WebKit

/// 画面を切っても・ほかのアプリに移っても、YouTube を流しつづけるための部品。
///
/// iPhone は、アプリが裏に回った瞬間に動画を1回止める(WebKit の「中断」)。止めたあとに流し直すのは許されているので、
///  1. 枠の中の台本が、止められたその場で流し直す(アプリとの往復を待つと、実機では先に中身を眠らされることがある)
///  2. それが断られたら、アプリの側から ▶ を押す(こちらは「人が押した」扱いになる)
///  3. 次の動画に替わるあいだと、裏で止めているあいだは、無音の音で眠らされないようにする(ロック画面の ▶ が効くように)
///
/// 流しつづけるのは、まなびの画面が「自分の Premium が届いていて、いま流している」と知らせてきたときだけ。
/// YouTube の側が裏での再生を断れば、そのまま止まる(見えているふりはしない)。
/// 本人が止めたもの(画面・ロック画面・イヤホンを外した)は、流し直さない。
@MainActor
final class Keep: NSObject {
    static let world = WKContentWorld.world(name: "manabi")

    private weak var web: WKWebView?
    private var frames: [WKFrameInfo] = [] // YouTube の枠

    // まなびの画面から変えられる作戦(アプリを入れ直さなくても直せるように)
    private(set) var on = false
    private var ways = ["page", "js"] // page=枠の中でその場で流し直す / js=アプリの側から押す(now・fg・skip は控えのやり方)
    private var waits: [Double] = [0, 0.12, 0.35, 0.8, 1.6, 3, 5, 8] // 裏に回ってから、止まっていないか見る間(秒)
    private var steady = 1.5 // これだけ流れつづけたら落ち着いたとみなす。そのあとに止まったのは、本人が止めたもの
    private var linger = 20.0 * 60 // 裏で止めたあと、ロック画面の ▶ を待って起きておく長さ(秒)
    private var silent = 1 // 無音の音: 0=使わない / 1=裏で音が途切れているあいだだけ / 2=裏に回る前からずっと

    // 枠から届く知らせで分かる、いまの様子
    private var playing = false
    private var pausedAt = Date.distantPast

    private var awayAt: Date? // 裏に回った時刻(表にいるときは nil)
    private var turn = 0 // 裏に回る・戻るたびに増える番号。前の回の予約を無効にする
    private var ticking = false // 裏で見回っているところ
    private var beat = 0
    private var settled = false
    private var quiet = false // 裏に回る前から止まっていた(自分で止めた・次の動画を読み込み中)。勝手には流さない
    private var playingSince: Date?
    private var presses = 0
    private var gapAt: Date? // 裏で音が途切れた時刻(流れているときは nil)
    private var gapNo = 0
    private var task = UIBackgroundTaskIdentifier.invalid
    private var hush: AVAudioPlayer?
    private var lit = false // このアプリの側でも音を使う届けを出した
    private var holding = false

    // どうなったかの記録(題や住所は入れない)。次に開いたとき、まなびの画面が受け取る
    private var log: [[Any]] = []
    private var base = Date() // 記録の時刻のもと(最後に裏に回った時刻)
    private var backAt = Date.distantPast
    private var noted = Date.distantPast
    private var saved = Date.distantPast
    private static let store = "keep.log"
    #if SELFTEST
    private static let most = 4000 // くり返しの試験の分を全部残す
    #else
    private static let most = 400
    #endif

    init(web: WKWebView) {
        super.init()
        self.web = web
        log = UserDefaults.standard.array(forKey: Keep.store) as? [[Any]] ?? []
        let n = NotificationCenter.default
        n.addObserver(self, selector: #selector(leaving), name: UIApplication.willResignActiveNotification, object: nil)
        n.addObserver(self, selector: #selector(away), name: UIScene.didEnterBackgroundNotification, object: nil)
        n.addObserver(self, selector: #selector(away), name: UIApplication.didEnterBackgroundNotification, object: nil)
        n.addObserver(self, selector: #selector(back), name: UIApplication.willEnterForegroundNotification, object: nil)
        n.addObserver(self, selector: #selector(active), name: UIApplication.didBecomeActiveNotification, object: nil)
        n.addObserver(self, selector: #selector(locked), name: UIApplication.protectedDataWillBecomeUnavailableNotification, object: nil)
        for name in [AVAudioSession.interruptionNotification, AVAudioSession.routeChangeNotification] {
            n.addObserver(forName: name, object: nil, queue: .main) { [weak self] m in
                let kind = m.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
                let why = m.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
                MainActor.assumeIsolated { self?.sound(kind, why) }
            }
        }
    }

    // MARK: まなびの画面からの頼みごと

    func set(_ b: [String: Any]) {
        let was = on
        on = b["on"] as? Bool ?? false
        if let p = b["plan"] as? [String: Any] {
            if let v = p["ways"] as? [String] { ways = v }
            if let v = p["waits"] as? [Double], v.count <= 30 { waits = v }
            if let v = p["steady"] as? Double { steady = v }
            if let v = p["linger"] as? Double { linger = min(v, 3600) }
            if let v = p["silent"] as? Int { silent = v }
        }
        Stay.on = on && ways.contains("skip")
        tell(frames)
        if on { return start() }
        if was, awayAt != nil { note("off") }
        ticking = false
        gapAt = nil
        gapNo += 1
        calm()
    }

    /// 裏に回っているか(まなびの画面よりも先に、確実に分かる)
    func refuse() -> Bool {
        guard on, awayAt != nil else { return false }
        note("kept")
        return true
    }

    /// 画面を開き直した。前の画面の枠と頼みごとは白紙に戻す
    func reset() {
        frames = []
        playing = false
        set(["on": false])
    }

    /// いま ▶ を押す(次の動画が裏で始まらないときなど)
    func play() { press("ask") }

    /// 端末の都合で中身が止められた(記録だけ残す)
    func died() {
        note("died", [awayAt == nil ? 0 : 1])
        frames = []
        playing = false
    }

    func takeLog() -> [[Any]] {
        let l = log
        log = []
        save(force: true)
        return l
    }

    /// 枠の台本に、その場で流し直してよいかを先に伝えておく(止められてから聞きに来たのでは間に合わない)
    private func tell(_ to: [WKFrameInfo]) {
        let v = on && ways.contains("page") ? 1 : 0
        for f in to {
            web?.evaluateJavaScript("window.__mn?__mn.arm(\(v)):0", in: f, in: Keep.world) { [weak self] r in
                if case .failure(let e) = r { self?.drop(f, e) }
            }
        }
    }

    // MARK: 裏に回る・戻る

    @objc private func leaving() {
        guard on else { return }
        begin() // 裏に回った直後に眠らされないように、先に時間をもらっておく
        if silent >= 2 { hushOn() }
    }

    @objc private func away() {
        guard awayAt == nil else { return }
        turn += 1
        awayAt = Date()
        base = Date()
        settled = false
        playingSince = nil
        presses = 0
        gapAt = nil
        quiet = !playing && Date().timeIntervalSince(pausedAt) > 0.5
        if log.count > Keep.most { log.removeFirst(log.count - Keep.most) }
        note("away", [Int(Date().timeIntervalSince1970), on ? 1 : 0, quiet ? 1 : 0, silent, UIApplication.shared.isProtectedDataAvailable ? 0 : 1])
        guard on else { return }
        begin()
        if ways.contains("fg") { wake() }
        let t = turn
        for w in waits { after(w) { [weak self] in if self?.turn == t { self?.check("t") } } }
        if !playing { gap(near: false) } // 次の動画を読み込んでいる途中で裏に回った
        start()
    }

    @objc private func back() {
        guard awayAt != nil else { return }
        note("back", [playing ? 1 : 0])
        turn += 1
        gapNo += 1
        ticking = false
        awayAt = nil
        gapAt = nil
        backAt = Date()
        save(force: true)
        after(1) { [weak self] in if self?.awayAt == nil { self?.calm(all: true) } }
    }

    @objc private func active() { // 裏には回らず、通知やコントロールセンターを見ただけのとき
        after(1) { [weak self] in
            if self?.awayAt == nil, UIApplication.shared.applicationState == .active { self?.calm(all: true) }
        }
    }

    @objc private func locked() { if awayAt != nil { note("lock") } }

    private func sound(_ kind: UInt?, _ why: UInt?) {
        guard awayAt != nil else { return }
        if let kind {
            note("int", [Int(kind)])
            if kind == AVAudioSession.InterruptionType.ended.rawValue, gapAt != nil { hush?.play() }
        }
        if why == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {
            settled = true // イヤホンが外れて止まったのは、そのままにする
            note("out")
            // 裏に回った直後だと、枠の台本が「端末が裏に回して止めた」と取り違えて流し直すので、止めたままにさせる
            if let a = awayAt, Date().timeIntervalSince(a) < 3 {
                for f in frames { web?.evaluateJavaScript("window.__mn?__mn.halt():0", in: f, in: Keep.world) { _ in } }
            }
        }
    }

    // MARK: 流れているかを見て、止まっていたら押す(2段目)

    private func check(_ why: String) {
        ask { [weak self] s in
            guard let self, let a = self.awayAt, self.on else { return }
            self.look(s)
            // 端末が止めるのは裏に回った直後だけ。それより後に止まったのは、本人が止めたもの
            let early = Date().timeIntervalSince(a) < (self.waits.max() ?? 8) + 2
            if early, s.paused, !s.ended, !self.settled, !self.quiet { self.press(why) }
        }
    }

    private struct State {
        var paused = true, ended = false, raw: [Any] = []
    }

    /// 枠の中の動画の様子
    private func ask(_ done: @escaping (State) -> Void) {
        guard let web else { return }
        for f in frames {
            web.evaluateJavaScript("window.__mn?__mn.st():[]", in: f, in: Keep.world) { [weak self] r in
                switch r {
                case .success(let v):
                    guard let a = v as? [Any], a.count >= 5 else { return }
                    let n = a.map { ($0 as? NSNumber)?.doubleValue ?? 0 }
                    done(State(paused: n[0] != 0, ended: n[4] != 0, raw: a))
                case .failure(let e): self?.drop(f, e)
                }
            }
        }
    }

    private func look(_ s: State) {
        if s.paused { playingSince = nil; return }
        let now = Date()
        quiet = false
        if playingSince == nil { playingSince = now }
        if let p = playingSince, now.timeIntervalSince(p) >= steady { settled = true }
    }

    private func press(_ why: String) {
        guard let web else { return }
        presses += 1
        if presses > 40 { return }
        if ways.contains("now") { return pressNow(why) }
        guard ways.contains("js") else { return }
        for f in frames {
            web.evaluateJavaScript("window.__mn?__mn.play():'gone'", in: f, in: Keep.world) { [weak self] r in
                switch r {
                case .success(let v): self?.note("press", [why, v as? String ?? ""])
                case .failure(let e): self?.drop(f, e)
                }
            }
        }
    }

    /// 控えのやり方: WebKit に「いま鳴っているもの」を流させる(iOS 18 から)
    private func pressNow(_ why: String) {
        let s = NSSelectorFromString("_playPredominantOrNowPlayingMediaSession:")
        guard let web, let m = class_getInstanceMethod(type(of: web), s) else { return note("now", [why, "なし"]) }
        typealias F = @convention(c) (AnyObject, Selector, @escaping @convention(block) (Bool) -> Void) -> Void
        let cb: @convention(block) (Bool) -> Void = { ok in
            DispatchQueue.main.async { [weak self] in self?.note("now", [why, ok ? 1 : 0]) }
        }
        unsafeBitCast(method_getImplementation(m), to: F.self)(web, s, cb)
    }

    /// 控えのやり方: 裏に回った直後に、中断だけを解いてもらう
    private func wake() {
        let s = NSSelectorFromString("_applicationWillEnterForeground")
        guard let v = web?.scrollView.subviews.first(where: { NSStringFromClass(type(of: $0)) == "WKContentView" }), v.responds(to: s) else { return note("wake", ["なし"]) }
        v.perform(s)
        note("wake")
    }

    private func drop(_ f: WKFrameInfo, _ e: Error) {
        note("err", [(e as NSError).code])
        if (e as? WKError)?.code == .javaScriptInvalidFrameTarget { frames.removeAll { $0 === f } }
    }

    // 裏にいるあいだ、様子を見つづける
    private func start() {
        guard on, awayAt != nil, !ticking else { return }
        ticking = true
        beat += 1
        tick(beat)
    }

    private func tick(_ b: Int) {
        guard b == beat, ticking, on, let a = awayAt else { return }
        let dt = Date().timeIntervalSince(a)
        ask { [weak self] s in
            guard let self, self.beat == b, self.awayAt != nil else { return }
            let was = self.playingSince != nil
            self.look(s)
            // はじめの20秒は毎回、あとは変わったときと1分おきに残す
            guard dt < 20 || was == s.paused || Date().timeIntervalSince(self.noted) > 60 else { return }
            self.noted = Date()
            self.note("st", s.raw + [self.audible, self.left, self.hush == nil ? 0 : 1])
        }
        if settled, gapAt == nil, dt > 10 { end() } // 落ち着いたら、もらった時間は返す
        if let g = gapAt, Date().timeIntervalSince(g) > linger { // 長く止めたままなら、あきらめて眠る
            note("rest")
            ticking = false
            gapAt = nil
            gapNo += 1
            calm()
            return
        }
        hold()
        after(dt < 20 ? 1 : 5) { [weak self] in self?.tick(b) }
    }

    // MARK: 眠らされないようにする(3段目)

    /// 裏で音が途切れた(止めた・次の動画を読み込み中)、またはもうすぐ途切れる(near)
    private func gap(near: Bool) {
        guard on, awayAt != nil else { return }
        begin()
        gapNo += 1
        let g = gapNo
        if gapAt == nil { gapAt = Date() }
        after(near ? 0 : 1) { [weak self] in
            guard let self, self.gapNo == g, self.awayAt != nil, near || !self.playing else { return }
            if self.silent > 0 { self.hushOn() }
            self.hold()
        }
    }

    /// また流れ出した
    private func flow() {
        guard awayAt != nil else { return }
        gapNo += 1
        let g = gapNo
        start() // 長く止めたあとに、ロック画面の ▶ で流し始めたとき
        after(3) { [weak self] in
            guard let self, self.gapNo == g else { return }
            self.gapAt = nil
            self.calm()
        }
    }

    private func begin() {
        guard task == .invalid else { return }
        task = UIApplication.shared.beginBackgroundTask(withName: "keep") { [weak self] in
            self?.note("expire")
            self?.end()
        }
    }

    private func end() {
        guard task != .invalid else { return }
        UIApplication.shared.endBackgroundTask(task)
        task = .invalid
    }

    private func calm(all: Bool = false) {
        end()
        if !all, silent >= 2, on, awayAt != nil { return }
        hush?.stop()
        hush = nil
        guard all, lit else { return }
        lit = false
        DispatchQueue.global().async { try? AVAudioSession.sharedInstance().setActive(false) }
    }

    /// 無音の音を流す。ほかの音とまざる扱いなので、動画の音・ロック画面の表示・ほかのアプリの音には影響しない
    private func hushOn() {
        if hush?.isPlaying == true { return }
        let s = AVAudioSession.sharedInstance()
        do {
            try s.setCategory(.playback, options: [.mixWithOthers])
            try s.setActive(true)
            lit = true
            let p = try AVAudioPlayer(data: Keep.silence)
            p.numberOfLoops = -1
            let ok = p.play()
            hush = p
            note("hush", [ok ? 1 : 0])
        } catch { note("hush", [(error as NSError).code]) }
    }

    /// 止めているあいだも、枠の中身を起こしておく。
    /// 返事のまだ来ない頼みごとを1つ預けておくと、そのあいだ WebKit は中身を眠らせない(ロック画面の ▶ がすぐ届く)
    private func hold() {
        guard !holding, hush != nil, !playing, awayAt != nil, let web, let f = frames.last else { return }
        holding = true
        web.callAsyncJavaScript("await new Promise((r) => setTimeout(r, 15000)); return 1", in: f, in: Keep.world) { [weak self] r in
            guard let self else { return }
            self.holding = false
            if case .success = r { self.hold() }
        }
    }

    /// 1秒の無音(WAV)
    private static let silence: Data = {
        let rate: UInt32 = 8000, size = rate * 2
        var d = Data()
        func put<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8)); put(UInt32(36 + size)); d.append(contentsOf: Array("WAVEfmt ".utf8))
        put(UInt32(16)); put(UInt16(1)); put(UInt16(1)); put(rate); put(rate * 2); put(UInt16(2)); put(UInt16(16))
        d.append(contentsOf: Array("data".utf8)); put(size); d.append(Data(count: Int(size)))
        return d
    }()

    // MARK: 記録

    private var audible: Int { web.flatMap { Priv.bool($0, "_isPlayingAudio") } == true ? 1 : 0 }
    private var left: Int { let t = UIApplication.shared.backgroundTimeRemaining; return t > 9999 ? -1 : Int(t) }

    private func note(_ k: String, _ v: [Any] = []) {
        log.append(([Int(Date().timeIntervalSince(base) * 1000), k] as [Any]) + v)
        save()
        #if SELFTEST
        BgTest.write(log)
        #endif
    }

    #if SELFTEST
    func testNote(_ v: [Any]) { note("pg", v) }
    #endif

    // アプリごと終わらされても残るように、ときどき端末に書いておく
    private func save(force: Bool = false) {
        guard force || Date().timeIntervalSince(saved) > 4 else { return }
        saved = Date()
        UserDefaults.standard.set(log, forKey: Keep.store)
    }

    private func after(_ s: Double, _ f: @escaping () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: f) }

    // MARK: 枠の中に置く小さな台本(ほかの画面からは見えない場所で動く)

    #if SELFTEST
    private static let hosts = "h===''||h==='youtube.com'||h.endsWith('.youtube.com')"
    #else
    private static let hosts = "h==='youtube.com'||h.endsWith('.youtube.com')"
    #endif

    /// 「端末が止めた」と「本人が止めた」の見分け方:
    ///  端末が止めるのは、見える・隠れるが切り替わる前後だけ。その前後でも、枠に触った・まなびの画面が「止めて」と頼んだ直後なら本人
    static let script = """
    (() => {
      const h = location.hostname;
      if (window === window.top || !(\(hosts))) return;
      const say = (k, s) => { try { webkit.messageHandlers.mnFrame.postMessage({ k, st: s }); } catch {} };
      const v = () => { const a = [...document.querySelectorAll('video')]; return a.find((x) => !x.paused) || a.find((x) => x.currentSrc) || a[0]; };
      const st = () => { const x = v(); return x ? [x.paused ? 1 : 0, Math.round(x.currentTime * 10) / 10, x.readyState, document.hidden ? 1 : 0, x.ended ? 1 : 0, x.playbackRate] : []; };
      let on = 0; // その場で流し直してよい(アプリが先に伝えてくる)
      let hid = 0, seen = 0, hit = 0, went = 0, early = 0, held = 0, woke = 0, off = 0; // 隠れた・見えた・触った・流れ出した・見えているうちに止まった・こちらで止めた・流し始めた・止まった、の時刻
      let tries = 0, rest = false, near = false; // rest: 裏で本人が止めた
      let stop = null; // 止まった所。長く止めて中身が眠ると、流し直したときに止めていた分だけ先へ飛ぶことがあるので、ここへ戻す

      const back = (x, t) => { // 流れ出したとき(と、その直後)に、止まった所から飛んでいないかを見る
        const s = stop;
        if (!s || !s.went || s.x !== x || x.paused || x.seeking) return;
        const r = x.playbackRate || 1, rested = (s.went - s.t) / 1000;
        const d = x.currentTime - s.at - ((t - s.went) / 1000) * r;
        if (isFinite(x.duration) && rested > (s.os ? 5 : 1) && d > 2 && d < rested * Math.max(1, r) + 3) {
          stop = null;
          x.currentTime = s.at;
          say('jump', [Math.round(d * 10) / 10, Math.round(rested)]);
        } else if (t - s.went > 2500) stop = null;
      };

      const touch = () => { hit = Date.now(); };
      for (const k of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(k, touch, true);
      window.addEventListener('message', (e) => { if (typeof e.data === 'string' && /"(play|pause|stop|cue|load)Video/.test(e.data)) touch(); }, true);
      const mine = (t) => (hit > went && t - hit < 700) || t - held < 1500; // 触った(頼んだ)直後に止まった

      const again = (x, why) => {
        if (!on || !x || !x.paused || x.ended || tries >= 4) return;
        tries += 1;
        go(x);
        say('again', [why, tries]);
      };
      const go = (x) => { // ask → sent のあいだが長ければ、流し直しを頼んだ所で待たされている
        const t = Date.now();
        say('ask');
        x.play().then(() => say('ok', st()), (e) => say('no', [String((e && e.name) || e).slice(0, 40)]));
        say('sent', [Date.now() - t]);
      };
      const hear = (k, f) => document.addEventListener(k, (e) => { if (e.target instanceof HTMLMediaElement) f(e.target, Date.now()); }, true);

      hear('pause', (x, t) => {
        off = t;
        if (x.ended) stop = null;
        else if (!stop || stop.x !== x || stop.went) stop = { x, t, at: x.currentTime, os: document.hidden && t - hid < 1500 && !mine(t) }; // os: 端末が止めた
        if (on && !x.ended) {
          if (mine(t)) { if (document.hidden) rest = true; }
          else if (document.hidden) { if (t - hid < 1500) again(x, 'h'); else rest = true; }
          else if (t - seen < 2000) again(x, 's'); // 戻った直後に、もう1回止められることがある
          else early = t; // まだ見えている。このあとすぐ隠れたら、端末が止めた分
        }
        say('pause', st());
      });
      hear('playing', (x, t) => {
        went = t;
        early = 0;
        near = false;
        if (stop && !stop.went && !x.paused) stop.went = t;
        back(x, t);
        if (document.hidden) setTimeout(() => { if (document.hidden && !x.paused) rest = false; }, 1000);
        say('playing', st());
      });
      hear('ended', () => say('ended', st()));
      hear('seeking', (x, t) => { stop = x.paused && !x.ended ? { x, t, at: x.currentTime } : null; }); // 自分で動かした(止めたまま動かしたら、そこが止まった所)
      hear('emptied', () => { stop = null; }); // 別の動画になった
      hear('ratechange', () => { if (stop && stop.went) stop = null; }); // 流れ出した直後に速さを変えると、進んだ分を量り違える
      hear('timeupdate', (x, t) => { // もうすぐ終わる(次の動画に替わるあいだに眠らされないよう、先に知らせる)
        back(x, t);
        if (!on || !document.hidden) return;
        const left = (x.duration - x.currentTime) / (x.playbackRate || 1);
        if (left < 12 && !near) { near = true; say('near', st()); } else if (left > 20) near = false;
      });

      // 裏で止めたまま戻ってきたら、止めたままにする(WebKit は「裏に回る前は流れていた」と覚えていて、戻ると流し直す)
      const stay = (x) => {
        const s = stop;
        held = Date.now();
        x.pause();
        if (s && s.x === x && !s.went && isFinite(x.duration) && x.currentTime - s.at > 2) x.currentTime = s.at; // 流れ出す前に止めたが、もう飛んでいた
        say('stay', st());
      };
      hear('play', (x, t) => { if (rest && !document.hidden && t - seen < 1500 && t - hit > 1500) stay(x); else { went = t; woke = t; } });
      document.addEventListener('visibilitychange', () => {
        const t = Date.now(), x = v();
        tries = 0;
        if (document.hidden) {
          hid = t;
          if (t - early < 800) { if (stop) stop.os = true; again(x, 'w'); }
          early = 0;
        } else {
          seen = t;
          // 見える直前に流れ出したのと、流れ出した知らせがまだ届いていないの(woke <= off)は WebKit の分。それより前なら、本人がロック画面の ▶ を押した分なので止めない
          if (rest && x && !x.paused && t - hit > 1500) { if (t - woke < 400 || woke <= off) stay(x); else rest = false; }
          setTimeout(() => { if (!document.hidden) rest = false; }, 1500);
        }
        say(document.hidden ? 'hidden' : 'shown', st());
      }, true);

      window.__mn = {
        st,
        arm(o) { on = o; return 1; },
        halt() { const x = v(); rest = true; tries = 9; early = 0; held = Date.now(); if (x && !x.paused) x.pause(); return 1; },
        play() {
          const x = v();
          if (!x) return 'none';
          if (x.ended) return 'ended';
          if (!x.paused) return 'playing';
          go(x);
          return 'pressed';
        },
      };
      say('here');
    })();
    """

    func attach(to c: WKUserContentController) {
        c.addUserScript(WKUserScript(source: Keep.script, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: Keep.world))
        c.add(self, contentWorld: Keep.world, name: "mnFrame")
    }
}

extension Keep: WKScriptMessageHandler {
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard !m.frameInfo.isMainFrame, let b = m.body as? [String: Any], let k = b["k"] as? String else { return }
        switch k {
        case "here":
            frames.append(m.frameInfo)
            if frames.count > 3 { frames.removeFirst() }
            return tell([m.frameInfo])
        case "playing":
            playing = true
            flow()
        case "pause", "ended":
            if playing { pausedAt = Date() }
            playing = false
            gap(near: false)
        case "near": gap(near: true)
        default: break
        }
        guard awayAt != nil || k == "jump" || Date().timeIntervalSince(backAt) < 5 else { return }
        note(k, b["st"] as? [Any] ?? [])
        // 止められた・流し直しを断られた知らせが来たら、見回りを待たずにすぐ見る
        if k == "pause" || k == "no", awayAt != nil, on, !settled { check(k) }
    }
}

/// WebKit の中の、表に出ていない呼び方を使う部品(自分用のアプリでだけ使う。無くなっていたら何もしない)
enum Priv {
    static func bool(_ o: NSObject, _ name: String) -> Bool? {
        let s = NSSelectorFromString(name)
        guard let m = class_getInstanceMethod(type(of: o), s) else { return nil }
        typealias F = @convention(c) (AnyObject, Selector) -> Bool
        return unsafeBitCast(method_getImplementation(m), to: F.self)(o, s)
    }
}

/// 控えのやり方: 「裏に回った」の知らせを、そもそもウェブの側に伝えない(ふだんは使わない)
@MainActor
enum Stay {
    static var on = false { didSet { if on { _ = ready } } }

    private static let ready: Bool = {
        let s = NSSelectorFromString("_applicationDidEnterBackground")
        guard let c = NSClassFromString("WKApplicationStateTrackingView"), let m = class_getInstanceMethod(c, s) else { return false }
        typealias F = @convention(c) (AnyObject, Selector) -> Void
        let orig = unsafeBitCast(method_getImplementation(m), to: F.self)
        let block: @convention(block) (AnyObject) -> Void = { me in
            if !MainActor.assumeIsolated({ Stay.on }) { orig(me, s) }
        }
        method_setImplementation(m, imp_implementationWithBlock(block))
        return true
    }()
}
